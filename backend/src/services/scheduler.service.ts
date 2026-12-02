import crypto from 'node:crypto'
import { env } from '../config/env.ts'
import { AppError } from '../errors/AppError.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { ConfiguracionRepository, type PublicCommercialIntegration } from '../repositories/configuracion.repository.ts'
import { GastosRepository } from '../repositories/gastos.repository.ts'
import { assertSafeExternalUrl } from '../utils/urlSecurity.ts'

export interface SchedulerRunSummary {
  startedAt: string
  finishedAt: string
  organizationsScanned: number
  recurringExpensesProcessed: number
  generatedExpenseFolios: string[]
  integrationsDispatched: number
  integrationSuccessCount: number
  integrationErrorCount: number
  errors: Array<{ scope: string; message: string }>
}

export interface SchedulerStatusSnapshot {
  enabled: boolean
  running: boolean
  intervalMs: number
  totalRuns: number
  lastRunAt: string | null
  lastSummary: SchedulerRunSummary | null
}

const SYNC_INTERVAL_MS: Record<string, number | null> = {
  '5m': 5 * 60 * 1000,
  '15m': 15 * 60 * 1000,
  '30m': 30 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  manual: null,
}

export function parseSyncIntervalMs(syncInterval: string): number | null {
  return SYNC_INTERVAL_MS[syncInterval] ?? null
}

const configuracionRepo = new ConfiguracionRepository()
const gastosRepo = new GastosRepository()
const auditRepo = new AuditRepository()

export async function dispatchCommercialIntegrationSync(
  organizationId: string,
  integrationId: string,
  actorName: string,
  trigger: 'manual' | 'scheduled' = 'manual'
): Promise<{
  integration: PublicCommercialIntegration
  dispatched: boolean
  statusCode: number
  syncStatus: 'success' | 'error'
}> {
  const existing = await configuracionRepo.findCommercialIntegrationById(organizationId, integrationId)
  if (!existing) {
    throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Conector comercial no encontrado.')
  }
  if (!existing.enabled) {
    throw new AppError(409, 'INVALID_STATE_TRANSITION', 'El conector está deshabilitado.')
  }

  const safeUrl = assertSafeExternalUrl(existing.endpointUrl)
  const secretHash = await configuracionRepo.getCommercialIntegrationSigningKey(organizationId, integrationId)
  const signingKey = secretHash || env.jwtSecret
  const now = new Date().toISOString()

  const eventPayload = {
    event: trigger === 'manual' ? 'erp.sync.manual' : 'erp.sync.scheduled',
    organizationId,
    integrationId: existing.id,
    marketplaceId: existing.marketplaceId,
    environment: existing.environment,
    timestamp: now,
  }
  const rawBody = JSON.stringify(eventPayload)
  const signature = crypto.createHmac('sha256', signingKey).update(`${now}.${rawBody}`).digest('hex')

  let statusCode = 0
  let syncStatus: 'success' | 'error' = 'error'
  let summary = ''

  try {
    const response = await fetch(safeUrl, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(4500),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'AES-Nexus-ERP/1.0',
        'X-Nexus-Event': eventPayload.event,
        'X-Nexus-Timestamp': now,
        'X-Nexus-Organization-Id': organizationId,
        'X-Nexus-Signature-256': `sha256=${signature}`,
      },
      body: rawBody,
    })

    statusCode = response.status
    if (response.status >= 300 && response.status < 400) {
      syncStatus = 'error'
      summary = `Redirección bloqueada por seguridad (HTTP ${response.status}) en ${existing.name}.`
    } else if (response.ok) {
      syncStatus = 'success'
      summary = `Sincronización firmada entregada a ${existing.name} (HTTP ${response.status}).`
    } else {
      syncStatus = 'error'
      summary = `Respuesta HTTP ${response.status} desde ${existing.name}.`
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Host remoto inaccesible'
    statusCode = 0
    syncStatus = 'error'
    summary = `Despacho firmado sin entrega a ${existing.name}: ${reason}`
  }

  const logEntry = {
    id: `sync_${crypto.randomBytes(4).toString('hex')}`,
    method: 'POST',
    trigger,
    endpoint: safeUrl,
    statusCode,
    signed: true,
    summary,
    timestampIso: now,
  }

  const recentLogs = [logEntry, ...(existing.recentLogs || [])].slice(0, 20)
  const updated = await configuracionRepo.updateCommercialIntegration(organizationId, integrationId, {
    lastSyncAt: now,
    lastSyncStatus: syncStatus,
    recentLogs,
  })

  await auditRepo.append({
    organizationId,
    category: 'settings',
    operation: 'update',
    actorName,
    entityType: 'Conector Comercial',
    entityId: existing.id,
    summary:
      trigger === 'manual'
        ? `Sincronización manual ejecutada para '${existing.name}' (estado: ${syncStatus}, HTTP ${statusCode}).`
        : `Sincronización automática ejecutada para '${existing.name}' (estado: ${syncStatus}, HTTP ${statusCode}).`,
  })

  return {
    integration: updated!,
    dispatched: true,
    statusCode,
    syncStatus,
  }
}

class SchedulerService {
  private timer: NodeJS.Timeout | null = null
  private intervalMs = 60_000
  private running = false
  private totalRuns = 0
  private lastRunAt: string | null = null
  private lastSummary: SchedulerRunSummary | null = null

  getStatus(): SchedulerStatusSnapshot {
    return {
      enabled: Boolean(this.timer),
      running: this.running,
      intervalMs: this.intervalMs,
      totalRuns: this.totalRuns,
      lastRunAt: this.lastRunAt,
      lastSummary: this.lastSummary,
    }
  }

  async runDueJobs(options?: {
    now?: Date
    organizationId?: string
    actorName?: string
  }): Promise<SchedulerRunSummary> {
    if (this.running) {
      return (
        this.lastSummary || {
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          organizationsScanned: 0,
          recurringExpensesProcessed: 0,
          generatedExpenseFolios: [],
          integrationsDispatched: 0,
          integrationSuccessCount: 0,
          integrationErrorCount: 0,
          errors: [],
        }
      )
    }

    this.running = true
    const nowDate = options?.now || new Date()
    const startedAt = nowDate.toISOString()
    const todayIso = startedAt.slice(0, 10)
    const nowMs = nowDate.getTime()
    const actorName = options?.actorName || 'Scheduler Automático'

    const generatedExpenseFolios: string[] = []
    let recurringExpensesProcessed = 0
    let integrationsDispatched = 0
    let integrationSuccessCount = 0
    let integrationErrorCount = 0
    const errors: Array<{ scope: string; message: string }> = []

    try {
      const orgIds = options?.organizationId
        ? [options.organizationId]
        : await configuracionRepo.listActiveOrganizationIds()

      for (const orgId of orgIds) {
        // 1. Due recurring expenses
        try {
          const recurringPage = await gastosRepo.listRecurring(
            orgId,
            {
              page: 1,
              pageSize: 200,
              sortBy: 'nextRunDate',
              sortDir: 'asc',
              search: '',
              includeDeleted: false,
            },
            { activeOnly: true }
          )

          for (const rec of recurringPage.data) {
            if (!rec.active) continue
            if (rec.nextRunDate <= todayIso) {
              try {
                const res = await gastosRepo.runRecurring(orgId, rec.id, actorName, todayIso)
                recurringExpensesProcessed += 1
                generatedExpenseFolios.push(res.expense.folio)
                await auditRepo.append({
                  organizationId: orgId,
                  category: 'finance',
                  operation: 'create',
                  actorName,
                  entityType: 'Gasto Recurrente',
                  entityId: res.expense.id,
                  summary: `Generación automática programada de póliza ${res.expense.folio} desde '${rec.title}'.`,
                })
              } catch (err) {
                errors.push({
                  scope: `recurring:${rec.id}`,
                  message: err instanceof Error ? err.message : 'Error generando gasto recurrente',
                })
              }
            }
          }
        } catch (err) {
          errors.push({
            scope: `org:${orgId}:recurring`,
            message: err instanceof Error ? err.message : 'Error listando gastos recurrentes',
          })
        }

        // 2. Due commercial integrations
        try {
          const integrations = await configuracionRepo.listCommercialIntegrations(orgId)
          for (const conn of integrations) {
            if (!conn.enabled) continue
            const syncMs = parseSyncIntervalMs(conn.syncInterval)
            if (!syncMs) continue

            const lastMs = conn.lastSyncAt ? Date.parse(conn.lastSyncAt) : 0
            const isDue = !conn.lastSyncAt || Number.isNaN(lastMs) || nowMs - lastMs >= syncMs
            if (!isDue) continue

            try {
              const dispatched = await dispatchCommercialIntegrationSync(orgId, conn.id, actorName, 'scheduled')
              integrationsDispatched += 1
              if (dispatched.syncStatus === 'success') integrationSuccessCount += 1
              else integrationErrorCount += 1
            } catch (err) {
              errors.push({
                scope: `integration:${conn.id}`,
                message: err instanceof Error ? err.message : 'Error ejecutando integración',
              })
            }
          }
        } catch (err) {
          errors.push({
            scope: `org:${orgId}:integrations`,
            message: err instanceof Error ? err.message : 'Error listando integraciones',
          })
        }
      }

      const summary: SchedulerRunSummary = {
        startedAt,
        finishedAt: new Date().toISOString(),
        organizationsScanned: orgIds.length,
        recurringExpensesProcessed,
        generatedExpenseFolios,
        integrationsDispatched,
        integrationSuccessCount,
        integrationErrorCount,
        errors,
      }
      this.totalRuns += 1
      this.lastRunAt = summary.finishedAt
      this.lastSummary = summary
      return summary
    } finally {
      this.running = false
    }
  }

  start(intervalMs = 60_000): void {
    if (this.timer) return
    this.intervalMs = Math.max(5_000, intervalMs)
    this.timer = setInterval(() => {
      void this.runDueJobs().catch((err) => {
        console.error('[scheduler] Error en ciclo programado:', err)
      })
    }, this.intervalMs)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}

export const schedulerService = new SchedulerService()

export function startScheduler(intervalMs = 60_000): void {
  schedulerService.start(intervalMs)
}

export function stopScheduler(): void {
  schedulerService.stop()
}

export function getSchedulerStatus(): SchedulerStatusSnapshot {
  return schedulerService.getStatus()
}

import { Resend } from 'resend'
import * as webpush from 'web-push'
import { env } from '../config/env.ts'
import { AppError } from '../errors/AppError.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { ConfiguracionRepository } from '../repositories/configuracion.repository.ts'
import {
  NotificacionesRepository,
  toPublicPushSubscription,
} from '../repositories/notificaciones.repository.ts'
import { OperacionesRepository } from '../repositories/operaciones.repository.ts'
import type { TenantContext } from '../types/common.ts'
import { assertSafeExternalUrl } from '../utils/urlSecurity.ts'

export interface StockAlertItemSummary {
  sku: string
  name: string
  stock: number
  minStock: number
  unitOfMeasure?: string
  warehouseName?: string
}

interface ResolvedVapidKeys {
  publicKey: string
  privateKey: string
  subject: string
  source: 'env' | 'ephemeral-dev'
}

let cachedVapidKeys: ResolvedVapidKeys | null = null
const recentLowStockAlertCooldown = new Map<string, number>()
const LOW_STOCK_COOLDOWN_MS = 10 * 60 * 1000

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function resolveVapidKeys(): ResolvedVapidKeys {
  if (cachedVapidKeys) return cachedVapidKeys

  if (env.vapidPublicKey && env.vapidPrivateKey) {
    cachedVapidKeys = {
      publicKey: env.vapidPublicKey,
      privateKey: env.vapidPrivateKey,
      subject: env.vapidSubject,
      source: 'env',
    }
    webpush.setVapidDetails(cachedVapidKeys.subject, cachedVapidKeys.publicKey, cachedVapidKeys.privateKey)
    return cachedVapidKeys
  }

  // Ephemeral in-memory VAPID pair for non-configured dev preview (never persisted to disk)
  const generated = webpush.generateVAPIDKeys()
  cachedVapidKeys = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject: env.vapidSubject,
    source: 'ephemeral-dev',
  }
  webpush.setVapidDetails(cachedVapidKeys.subject, cachedVapidKeys.publicKey, cachedVapidKeys.privateKey)
  return cachedVapidKeys
}

function buildStockAlertEmailHtml(input: {
  companyName: string
  items: StockAlertItemSummary[]
  isTest: boolean
  includePurchaseLink: boolean
}): { subject: string; html: string; text: string } {
  const safeCompany = escapeHtml(input.companyName || 'AES Nexus ERP')
  const count = input.items.length
  const prefix = input.isTest ? '[PRUEBA] ' : ''
  const subject = `${prefix}Alerta de Stock Crítico (${count} SKU${count === 1 ? '' : 's'} bajo umbral) · ${input.companyName || 'AES Nexus ERP'}`

  const rowsHtml = input.items
    .slice(0, 20)
    .map((item, idx, arr) => {
      const sku = escapeHtml(item.sku)
      const name = escapeHtml(item.name)
      const warehouse = escapeHtml(item.warehouseName || 'Almacén principal')
      const unit = escapeHtml(item.unitOfMeasure || 'Pza')
      const borderBottom = idx === arr.length - 1 ? 'none' : '1px solid #e2e8f0'
      return `
        <tr>
          <td class="item-cell" style="padding:12px 14px;border-bottom:${borderBottom};vertical-align:top;word-break:break-word;">
            <span style="display:inline-block;padding:2px 6px;border-radius:4px;background:#edf4f1;border:1px solid #d1e3dc;color:#2f5d50;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:700;line-height:1.3;">${sku}</span>
            <div style="margin-top:5px;font-size:14px;font-weight:700;color:#0f172a;line-height:1.35;">${name}</div>
            <div style="margin-top:2px;font-size:12px;color:#64748b;line-height:1.35;">${warehouse}</div>
          </td>
          <td class="item-cell" style="padding:12px 14px;border-bottom:${borderBottom};vertical-align:top;text-align:right;white-space:nowrap;width:1%;">
            <div style="font-size:14px;font-weight:800;color:#b91c1c;line-height:1.3;">${item.stock} ${unit}</div>
            <div style="margin-top:3px;font-size:11.5px;color:#64748b;line-height:1.3;">Mín: ${item.minStock} ${unit}</div>
          </td>
        </tr>
      `
    })
    .join('')

  const html = `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="x-apple-disable-message-reformatting" />
    <title>${escapeHtml(subject)}</title>
    <style>
      @media only screen and (max-width: 600px) {
        .email-outer-pad {
          padding: 10px 8px !important;
        }
        .email-header-pad {
          padding: 16px 14px !important;
        }
        .email-body-pad {
          padding: 16px 12px !important;
        }
        .item-cell {
          padding: 10px 10px !important;
        }
      }
    </style>
  </head>
  <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;background-color:#f1f5f9;border-collapse:collapse;">
      <tr>
        <td align="center" class="email-outer-pad" style="padding:20px 12px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;max-width:620px;background-color:#ffffff;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;border-collapse:separate;">
            <tr>
              <td class="email-header-pad" style="background-color:#0f172a;color:#ffffff;padding:18px 20px;">
                <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#94a3b8;line-height:1.4;">${safeCompany} · Monitoreo de Inventario</div>
                <h2 style="margin:6px 0 0;font-size:18px;font-weight:700;line-height:1.3;color:#ffffff;">${input.isTest ? 'Prueba de Alerta de Stock Crítico' : 'Alerta de Existencias Bajo Umbral Mínimo'}</h2>
              </td>
            </tr>
            <tr>
              <td class="email-body-pad" style="padding:18px 20px;">
                <p style="margin:0 0 14px;font-size:14px;line-height:1.5;color:#334155;">
                  Se detectaron <strong>${count} producto(s)</strong> en o por debajo de su umbral mínimo de seguridad.
                </p>
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
                  <thead>
                    <tr style="background-color:#f8fafc;">
                      <th align="left" style="padding:9px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.04em;">Producto / Almacén</th>
                      <th align="right" style="padding:9px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.04em;white-space:nowrap;">Existencia</th>
                    </tr>
                  </thead>
                  <tbody>${rowsHtml}</tbody>
                </table>
                ${
                  input.includePurchaseLink
                    ? '<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#475569;">Ingresa a <strong>Compras → Requisiciones / Órdenes</strong> en AES Nexus ERP para generar el reabastecimiento.</p>'
                    : ''
                }
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`

  const textLines = input.items
    .slice(0, 20)
    .map(
      (i) =>
        `- ${i.sku} (${i.name}): ${i.stock} ${i.unitOfMeasure || 'Pza'} / mínimo ${i.minStock} [${i.warehouseName || 'Almacén'}]`
    )
    .join('\n')

  return {
    subject,
    html,
    text: `${subject}\n\n${textLines}`,
  }
}

export class NotificacionesService {
  private readonly repo = new NotificacionesRepository()
  private readonly configRepo = new ConfiguracionRepository()
  private readonly opsRepo = new OperacionesRepository()
  private readonly auditRepo = new AuditRepository()

  private getResendClient(): Resend | null {
    if (!env.resendApiKey) return null
    return new Resend(env.resendApiKey)
  }

  async getVapidPublicKey() {
    const keys = resolveVapidKeys()
    return {
      publicKey: keys.publicKey,
      source: keys.source,
    }
  }

  async getStatus(ctx: TenantContext) {
    const keys = resolveVapidKeys()
    const [settings, activeSubs, recentDeliveries] = await Promise.all([
      this.configRepo.getOrCreateSettings(ctx.organizationId),
      this.repo.listActivePushSubscriptions(ctx.organizationId),
      this.repo.listDeliveryLogs(ctx.organizationId, 20),
    ])

    return {
      email: {
        provider: 'resend' as const,
        configured: Boolean(env.resendApiKey),
        fromEmail: env.resendFromEmail,
      },
      webPush: {
        provider: 'web-push' as const,
        configured: true,
        vapidPublicKey: keys.publicKey,
        vapidSource: keys.source,
        activeSubscriptionsCount: activeSubs.length,
        subscriptions: activeSubs.map(toPublicPushSubscription),
      },
      notificationSettings: settings.notificationSettings,
      recentDeliveries,
    }
  }

  async listDeliveryLogs(ctx: TenantContext, limit?: number) {
    return this.repo.listDeliveryLogs(ctx.organizationId, limit)
  }

  async subscribeWebPush(
    ctx: TenantContext,
    input: {
      endpoint: string
      keys: {
        p256dh: string
        auth: string
      }
      userAgent?: string
    }
  ) {
    const safeEndpoint = assertSafeExternalUrl(input.endpoint)
    if (!safeEndpoint.startsWith('https://')) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'El endpoint de suscripción Web Push debe utilizar HTTPS.'
      )
    }

    const sub = await this.repo.upsertPushSubscription(ctx.organizationId, {
      userId: ctx.actorType === 'user' ? ctx.actorId : null,
      endpoint: safeEndpoint,
      p256dh: input.keys.p256dh.trim(),
      auth: input.keys.auth.trim(),
      userAgent: (input.userAgent || '').trim().slice(0, 300),
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Suscripción Web Push',
      entityId: sub.id,
      summary: `Registro de dispositivo Web Push (${toPublicPushSubscription(sub).endpointHost}).`,
    })

    return toPublicPushSubscription(sub)
  }

  async unsubscribeWebPush(ctx: TenantContext, endpoint: string) {
    const removed = await this.repo.deactivatePushSubscriptionByEndpoint(
      ctx.organizationId,
      endpoint.trim()
    )
    return { unsubscribed: removed }
  }

  async sendEmailViaResend(
    organizationId: string,
    input: {
      to: string[]
      subject: string
      html: string
      text: string
      eventType: string
      metadata?: Record<string, unknown>
    }
  ) {
    const recipients = Array.from(
      new Set(input.to.map((r) => r.trim().toLowerCase()).filter(Boolean))
    )
    if (recipients.length === 0) {
      const log = await this.repo.appendDeliveryLog(organizationId, {
        channel: 'email',
        provider: 'resend',
        eventType: input.eventType,
        recipient: 'none',
        subject: input.subject,
        status: 'skipped',
        errorMessage: 'Sin destinatarios configurados.',
        metadata: input.metadata,
      })
      return {
        sent: false,
        status: 'skipped' as const,
        provider: 'resend' as const,
        messageId: null,
        error: 'No hay destinatarios configurados.',
        log,
      }
    }

    const resend = this.getResendClient()
    if (!resend) {
      const log = await this.repo.appendDeliveryLog(organizationId, {
        channel: 'email',
        provider: 'resend',
        eventType: input.eventType,
        recipient: recipients.join(', '),
        subject: input.subject,
        status: 'unconfigured',
        errorMessage: 'RESEND_API_KEY no configurada en el entorno del servidor.',
        metadata: input.metadata,
      })
      return {
        sent: false,
        status: 'unconfigured' as const,
        provider: 'resend' as const,
        messageId: null,
        error: 'Configura RESEND_API_KEY en .env para despachar correos reales con Resend.',
        log,
      }
    }

    try {
      const result = await resend.emails.send({
        from: env.resendFromEmail,
        to: recipients,
        subject: input.subject,
        html: input.html,
        text: input.text,
      })

      if (result.error) {
        const errMsg = result.error.message || 'Error devuelto por Resend API.'
        const log = await this.repo.appendDeliveryLog(organizationId, {
          channel: 'email',
          provider: 'resend',
          eventType: input.eventType,
          recipient: recipients.join(', '),
          subject: input.subject,
          status: 'failed',
          errorMessage: errMsg,
          metadata: input.metadata,
        })
        return {
          sent: false,
          status: 'failed' as const,
          provider: 'resend' as const,
          messageId: null,
          error: errMsg,
          log,
        }
      }

      const messageId = result.data?.id ?? null
      const log = await this.repo.appendDeliveryLog(organizationId, {
        channel: 'email',
        provider: 'resend',
        eventType: input.eventType,
        recipient: recipients.join(', '),
        subject: input.subject,
        status: 'sent',
        providerMessageId: messageId,
        metadata: input.metadata,
      })
      return {
        sent: true,
        status: 'sent' as const,
        provider: 'resend' as const,
        messageId,
        error: null,
        log,
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Fallo de red comunicando con Resend.'
      const log = await this.repo.appendDeliveryLog(organizationId, {
        channel: 'email',
        provider: 'resend',
        eventType: input.eventType,
        recipient: recipients.join(', '),
        subject: input.subject,
        status: 'failed',
        errorMessage: errMsg,
        metadata: input.metadata,
      })
      return {
        sent: false,
        status: 'failed' as const,
        provider: 'resend' as const,
        messageId: null,
        error: errMsg,
        log,
      }
    }
  }

  async dispatchWebPush(
    organizationId: string,
    input: {
      title: string
      body: string
      tag?: string
      url?: string
      requireInteraction?: boolean
      vibrate?: boolean
      eventType: string
      metadata?: Record<string, unknown>
    }
  ) {
    resolveVapidKeys()
    const subscriptions = await this.repo.listActivePushSubscriptions(organizationId)

    if (subscriptions.length === 0) {
      const log = await this.repo.appendDeliveryLog(organizationId, {
        channel: 'web_push',
        provider: 'web-push',
        eventType: input.eventType,
        recipient: '0 suscripciones activas',
        subject: input.title,
        status: 'skipped',
        errorMessage: 'No hay dispositivos suscritos a Web Push en esta organización.',
        metadata: input.metadata,
      })
      return {
        sentCount: 0,
        failedCount: 0,
        totalSubscriptions: 0,
        status: 'skipped' as const,
        log,
      }
    }

    const payload = JSON.stringify({
      title: input.title,
      body: input.body,
      tag: input.tag || 'aes-nexus-alert',
      url: input.url || '/',
      requireInteraction: input.requireInteraction ?? true,
      vibrate: input.vibrate !== false ? [200, 100, 200] : undefined,
      timestamp: Date.now(),
    })

    let sentCount = 0
    let failedCount = 0
    let lastError: string | null = null

    await Promise.all(
      subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            payload,
            { TTL: 3600 }
          )
          sentCount += 1
          await this.repo.markPushSubscriptionNotified(organizationId, sub.id)
        } catch (err) {
          failedCount += 1
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0
          lastError = err instanceof Error ? err.message : 'Error entregando Web Push'
          if (statusCode === 404 || statusCode === 410) {
            await this.repo.deactivatePushSubscriptionByEndpoint(organizationId, sub.endpoint)
          }
        }
      })
    )

    const status: 'sent' | 'failed' = sentCount > 0 ? 'sent' : 'failed'
    const log = await this.repo.appendDeliveryLog(organizationId, {
      channel: 'web_push',
      provider: 'web-push',
      eventType: input.eventType,
      recipient: `${sentCount}/${subscriptions.length} dispositivos`,
      subject: input.title,
      status,
      errorMessage: status === 'failed' ? lastError : null,
      metadata: {
        sentCount,
        failedCount,
        totalSubscriptions: subscriptions.length,
        ...(input.metadata || {}),
      },
    })

    return {
      sentCount,
      failedCount,
      totalSubscriptions: subscriptions.length,
      status,
      log,
    }
  }

  private async resolveCriticalStockItems(
    organizationId: string,
    overrideItems?: StockAlertItemSummary[]
  ): Promise<StockAlertItemSummary[]> {
    if (overrideItems && overrideItems.length > 0) {
      return overrideItems.slice(0, 20)
    }

    const inventoryPage = await this.opsRepo.listInventory(
      organizationId,
      {
        page: 1,
        pageSize: 50,
        sortBy: 'stockQuantity',
        sortDir: 'asc',
        search: '',
      },
      'notif-service',
      { lowStockOnly: true }
    )
    const lowStock = inventoryPage.data
      .filter((i) => i.stockQuantity <= i.minStock)
      .slice(0, 20)
      .map((i) => ({
        sku: i.sku,
        name: i.productName || i.sku,
        stock: i.stockQuantity,
        minStock: i.minStock,
        unitOfMeasure: i.unitOfMeasure || 'Pza',
        warehouseName: i.warehouseName || 'Almacén principal',
      }))

    if (lowStock.length > 0) return lowStock

    return [
      {
        sku: 'HW-SRV-RACK',
        name: 'Servidor Rack 1U Xeon (Ejemplo de alerta)',
        stock: 1,
        minStock: 3,
        unitOfMeasure: 'Pza',
        warehouseName: 'Almacén Central Vallejo',
      },
    ]
  }

  async sendTestEmailAlert(
    ctx: TenantContext,
    input: {
      recipients?: string[]
      includePurchaseLink?: boolean
      items?: StockAlertItemSummary[]
    }
  ) {
    const settings = await this.configRepo.getOrCreateSettings(ctx.organizationId)
    const notif = settings.notificationSettings as Record<string, unknown>
    const emailAlerts = (notif.emailAlerts || {}) as Record<string, unknown>
    const savedRecipients = Array.isArray(emailAlerts.recipients)
      ? emailAlerts.recipients.filter((r): r is string => typeof r === 'string')
      : []

    const recipients = input.recipients && input.recipients.length > 0 ? input.recipients : savedRecipients
    const companyName = String(
      (settings.generalSettings as Record<string, unknown>)?.companyDisplayName || 'AES Nexus ERP'
    )
    const items = await this.resolveCriticalStockItems(ctx.organizationId, input.items)
    const rendered = buildStockAlertEmailHtml({
      companyName,
      items,
      isTest: true,
      includePurchaseLink:
        input.includePurchaseLink ?? Boolean(emailAlerts.includePurchaseLink ?? true),
    })

    const result = await this.sendEmailViaResend(ctx.organizationId, {
      to: recipients,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      eventType: 'stock_alert_test',
      metadata: {
        itemsCount: items.length,
        actor: ctx.actorName,
      },
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Prueba Email Resend',
      entityId: result.log.id,
      summary: `Prueba de alerta por correo (${result.status}) para ${recipients.join(', ') || 'sin destinatarios'}.`,
    })

    return result
  }

  async sendTestWebPush(
    ctx: TenantContext,
    input: {
      title?: string
      body?: string
      vibrate?: boolean
      highPriority?: boolean
      items?: StockAlertItemSummary[]
    }
  ) {
    const items = await this.resolveCriticalStockItems(ctx.organizationId, input.items)
    const first = items[0]
    const title = input.title?.trim() || 'AES Nexus ERP · Alerta de Stock Crítico'
    const body =
      input.body?.trim() ||
      `⚠️ ${items.length} producto(s) bajo umbral mínimo. Reorden necesario para ${first.sku} (${first.stock} disp. / mín. ${first.minStock}).`

    const result = await this.dispatchWebPush(ctx.organizationId, {
      title,
      body,
      tag: 'aes-nexus-stock-alert-test',
      url: '/',
      requireInteraction: input.highPriority ?? true,
      vibrate: input.vibrate ?? true,
      eventType: 'push_test',
      metadata: {
        itemsCount: items.length,
        actor: ctx.actorName,
      },
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Prueba Web Push',
      entityId: result.log.id,
      summary: `Disparo Web Push de prueba (${result.sentCount}/${result.totalSubscriptions} dispositivos).`,
    })

    return result
  }

  /**
   * Automatic low-stock trigger invoked when inventory drops at or below minStock.
   * Respects workspace notification preferences & deduplicates bursts with a 10-min cooldown.
   */
  async notifyLowStockBreach(
    organizationId: string,
    item: StockAlertItemSummary
  ): Promise<void> {
    if (item.stock > item.minStock) return
    const cooldownKey = `${organizationId}:${item.sku}`
    const now = Date.now()
    const lastSent = recentLowStockAlertCooldown.get(cooldownKey) || 0
    if (now - lastSent < LOW_STOCK_COOLDOWN_MS) return
    recentLowStockAlertCooldown.set(cooldownKey, now)

    const settings = await this.configRepo.getOrCreateSettings(organizationId)
    const notif = (settings.notificationSettings || {}) as Record<string, unknown>
    const pushAlerts = (notif.pushAlerts || {}) as Record<string, unknown>
    const emailAlerts = (notif.emailAlerts || {}) as Record<string, unknown>

    const pushEnabled =
      pushAlerts.enabled !== undefined
        ? Boolean(pushAlerts.enabled)
        : notif.lowStockAlerts !== false

    const emailEnabled =
      emailAlerts.enabled !== undefined
        ? Boolean(emailAlerts.enabled)
        : Boolean(notif.lowStockAlerts)

    if (pushEnabled) {
      await this.dispatchWebPush(organizationId, {
        title: `Stock crítico: ${item.sku}`,
        body: `${item.name} cayó a ${item.stock} ${item.unitOfMeasure || 'Pza'} (umbral mín. ${item.minStock}).`,
        tag: `stock-${item.sku}`,
        url: '/',
        requireInteraction: pushAlerts.highPriority !== false,
        vibrate: pushAlerts.vibrate !== false,
        eventType: 'stock_alert',
        metadata: { sku: item.sku, stock: item.stock, minStock: item.minStock },
      }).catch(() => {})
    }

    const frequency = String(emailAlerts.frequency || 'immediate')
    const recipients = Array.isArray(emailAlerts.recipients)
      ? emailAlerts.recipients.filter((r): r is string => typeof r === 'string')
      : []

    if (emailEnabled && frequency === 'immediate' && recipients.length > 0 && env.resendApiKey) {
      const companyName = String(
        (settings.generalSettings as Record<string, unknown>)?.companyDisplayName || 'AES Nexus ERP'
      )
      const rendered = buildStockAlertEmailHtml({
        companyName,
        items: [item],
        isTest: false,
        includePurchaseLink: Boolean(emailAlerts.includePurchaseLink ?? true),
      })
      await this.sendEmailViaResend(organizationId, {
        to: recipients,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        eventType: 'stock_alert',
        metadata: { sku: item.sku, stock: item.stock, minStock: item.minStock },
      }).catch(() => {})
    }
  }
}

export const notificacionesService = new NotificacionesService()

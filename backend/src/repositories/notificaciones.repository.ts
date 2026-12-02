import crypto from 'node:crypto'
import type { QueryResultRow } from 'pg'
import { isPostgresEnabled, queryPg, toIsoString, toNullableIsoString } from '../db/postgres.ts'
import {
  persistDb,
  readDb,
  type NotificationDeliveryLogEntity,
  type PushSubscriptionEntity,
} from '../db/storage.ts'

export interface PublicPushSubscription {
  id: string
  organizationId: string
  userId: string | null
  endpointHost: string
  endpointPreview: string
  userAgent: string
  active: boolean
  lastNotifiedAt: string | null
  createdAt: string
  updatedAt: string
}

interface PgPushSubRow extends QueryResultRow {
  id: string
  organization_id: string
  user_id: string | null
  endpoint: string
  p256dh: string
  auth: string
  user_agent: string
  active: boolean
  last_notified_at: Date | string | null
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
}

interface PgDeliveryLogRow extends QueryResultRow {
  id: string
  organization_id: string
  channel: 'email' | 'web_push'
  provider: 'resend' | 'web-push'
  event_type: string
  recipient: string
  subject: string
  status: 'sent' | 'failed' | 'unconfigured' | 'skipped'
  provider_message_id: string | null
  error_message: string | null
  metadata: Record<string, unknown> | null
  created_at: Date | string
}

function mapPgPushRow(r: PgPushSubRow): PushSubscriptionEntity {
  return {
    id: r.id,
    organizationId: r.organization_id,
    userId: r.user_id,
    endpoint: r.endpoint,
    p256dh: r.p256dh,
    auth: r.auth,
    userAgent: r.user_agent || '',
    active: Boolean(r.active),
    lastNotifiedAt: toNullableIsoString(r.last_notified_at),
    externalId: r.external_id,
    externalSource: r.external_source,
    externalSyncedAt: toNullableIsoString(r.external_synced_at),
    createdAt: toIsoString(r.created_at),
    updatedAt: toIsoString(r.updated_at),
    deletedAt: toNullableIsoString(r.deleted_at),
  }
}

function mapPgDeliveryRow(r: PgDeliveryLogRow): NotificationDeliveryLogEntity {
  return {
    id: r.id,
    organizationId: r.organization_id,
    channel: r.channel,
    provider: r.provider,
    eventType: r.event_type,
    recipient: r.recipient,
    subject: r.subject || '',
    status: r.status,
    providerMessageId: r.provider_message_id,
    errorMessage: r.error_message,
    metadata: r.metadata || {},
    createdAt: toIsoString(r.created_at),
  }
}

export function toPublicPushSubscription(entity: PushSubscriptionEntity): PublicPushSubscription {
  let host = 'push-endpoint'
  try {
    host = new URL(entity.endpoint).hostname
  } catch {
    // ignore invalid preview URL
  }
  const suffix = entity.endpoint.slice(-10)
  return {
    id: entity.id,
    organizationId: entity.organizationId,
    userId: entity.userId,
    endpointHost: host,
    endpointPreview: `https://${host}/...${suffix}`,
    userAgent: entity.userAgent,
    active: entity.active,
    lastNotifiedAt: entity.lastNotifiedAt,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  }
}

export class NotificacionesRepository {
  async upsertPushSubscription(
    organizationId: string,
    input: {
      userId: string | null
      endpoint: string
      p256dh: string
      auth: string
      userAgent: string
    }
  ): Promise<PushSubscriptionEntity> {
    if (isPostgresEnabled()) {
      const res = await queryPg<PgPushSubRow>(
        `
          INSERT INTO ntf_push_subscriptions (
            id, organization_id, user_id, endpoint, p256dh, auth, user_agent, active
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
          ON CONFLICT (organization_id, endpoint) WHERE deleted_at IS NULL
          DO UPDATE SET
            user_id = COALESCE(EXCLUDED.user_id, ntf_push_subscriptions.user_id),
            p256dh = EXCLUDED.p256dh,
            auth = EXCLUDED.auth,
            user_agent = EXCLUDED.user_agent,
            active = TRUE,
            updated_at = NOW()
          RETURNING id, organization_id, user_id, endpoint, p256dh, auth, user_agent, active,
                    last_notified_at, external_id, external_source, external_synced_at,
                    created_at, updated_at, deleted_at
        `,
        [
          crypto.randomUUID(),
          organizationId,
          input.userId,
          input.endpoint,
          input.p256dh,
          input.auth,
          input.userAgent,
        ]
      )
      return mapPgPushRow(res.rows[0])
    }

    const db = readDb()
    const now = new Date().toISOString()
    const existingIdx = db.pushSubscriptions.findIndex(
      (s) => s.organizationId === organizationId && s.endpoint === input.endpoint && !s.deletedAt
    )

    if (existingIdx !== -1) {
      const curr = db.pushSubscriptions[existingIdx]
      db.pushSubscriptions[existingIdx] = {
        ...curr,
        userId: input.userId || curr.userId,
        p256dh: input.p256dh,
        auth: input.auth,
        userAgent: input.userAgent || curr.userAgent,
        active: true,
        updatedAt: now,
      }
      persistDb(db)
      return db.pushSubscriptions[existingIdx]
    }

    const created: PushSubscriptionEntity = {
      id: crypto.randomUUID(),
      organizationId,
      userId: input.userId,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      userAgent: input.userAgent,
      active: true,
      lastNotifiedAt: null,
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.pushSubscriptions.push(created)
    persistDb(db)
    return created
  }

  async listActivePushSubscriptions(organizationId: string): Promise<PushSubscriptionEntity[]> {
    if (isPostgresEnabled()) {
      const res = await queryPg<PgPushSubRow>(
        `
          SELECT id, organization_id, user_id, endpoint, p256dh, auth, user_agent, active,
                 last_notified_at, external_id, external_source, external_synced_at,
                 created_at, updated_at, deleted_at
          FROM ntf_push_subscriptions
          WHERE organization_id = $1 AND active = TRUE AND deleted_at IS NULL
          ORDER BY updated_at DESC
        `,
        [organizationId]
      )
      return res.rows.map(mapPgPushRow)
    }

    return readDb().pushSubscriptions.filter(
      (s) => s.organizationId === organizationId && s.active && !s.deletedAt
    )
  }

  async markPushSubscriptionNotified(organizationId: string, id: string): Promise<void> {
    if (isPostgresEnabled()) {
      await queryPg(
        `
          UPDATE ntf_push_subscriptions
          SET last_notified_at = NOW(), updated_at = NOW()
          WHERE organization_id = $1 AND id = $2
        `,
        [organizationId, id]
      )
      return
    }

    const db = readDb()
    const idx = db.pushSubscriptions.findIndex((s) => s.organizationId === organizationId && s.id === id)
    if (idx !== -1) {
      const now = new Date().toISOString()
      db.pushSubscriptions[idx] = {
        ...db.pushSubscriptions[idx],
        lastNotifiedAt: now,
        updatedAt: now,
      }
      persistDb(db)
    }
  }

  async deactivatePushSubscriptionByEndpoint(organizationId: string, endpoint: string): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg(
        `
          UPDATE ntf_push_subscriptions
          SET active = FALSE, updated_at = NOW()
          WHERE organization_id = $1 AND endpoint = $2 AND deleted_at IS NULL
        `,
        [organizationId, endpoint]
      )
      return (res.rowCount ?? 0) > 0
    }

    const db = readDb()
    const idx = db.pushSubscriptions.findIndex(
      (s) => s.organizationId === organizationId && s.endpoint === endpoint && !s.deletedAt
    )
    if (idx === -1) return false
    db.pushSubscriptions[idx] = {
      ...db.pushSubscriptions[idx],
      active: false,
      updatedAt: new Date().toISOString(),
    }
    persistDb(db)
    return true
  }

  async appendDeliveryLog(
    organizationId: string,
    input: {
      channel: 'email' | 'web_push'
      provider: 'resend' | 'web-push'
      eventType: string
      recipient: string
      subject: string
      status: 'sent' | 'failed' | 'unconfigured' | 'skipped'
      providerMessageId?: string | null
      errorMessage?: string | null
      metadata?: Record<string, unknown>
    }
  ): Promise<NotificationDeliveryLogEntity> {
    if (isPostgresEnabled()) {
      const id = crypto.randomUUID()
      const res = await queryPg<PgDeliveryLogRow>(
        `
          INSERT INTO ntf_delivery_logs (
            id, organization_id, channel, provider, event_type, recipient, subject,
            status, provider_message_id, error_message, metadata
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
          RETURNING id, organization_id, channel, provider, event_type, recipient, subject,
                    status, provider_message_id, error_message, metadata, created_at
        `,
        [
          id,
          organizationId,
          input.channel,
          input.provider,
          input.eventType,
          input.recipient,
          input.subject,
          input.status,
          input.providerMessageId ?? null,
          input.errorMessage ?? null,
          JSON.stringify(input.metadata || {}),
        ]
      )
      return mapPgDeliveryRow(res.rows[0])
    }

    const db = readDb()
    const entry: NotificationDeliveryLogEntity = {
      id: crypto.randomUUID(),
      organizationId,
      channel: input.channel,
      provider: input.provider,
      eventType: input.eventType,
      recipient: input.recipient,
      subject: input.subject,
      status: input.status,
      providerMessageId: input.providerMessageId ?? null,
      errorMessage: input.errorMessage ?? null,
      metadata: input.metadata || {},
      createdAt: new Date().toISOString(),
    }
    db.notificationDeliveryLogs = [entry, ...db.notificationDeliveryLogs].slice(0, 500)
    persistDb(db)
    return entry
  }

  async listDeliveryLogs(organizationId: string, limit = 50): Promise<NotificationDeliveryLogEntity[]> {
    const safeLimit = Math.min(Math.max(1, limit), 100)
    if (isPostgresEnabled()) {
      const res = await queryPg<PgDeliveryLogRow>(
        `
          SELECT id, organization_id, channel, provider, event_type, recipient, subject,
                 status, provider_message_id, error_message, metadata, created_at
          FROM ntf_delivery_logs
          WHERE organization_id = $1
          ORDER BY created_at DESC
          LIMIT $2
        `,
        [organizationId, safeLimit]
      )
      return res.rows.map(mapPgDeliveryRow)
    }

    return readDb().notificationDeliveryLogs
      .filter((l) => l.organizationId === organizationId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, safeLimit)
  }
}

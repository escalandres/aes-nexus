import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export type DbProviderSetting = 'auto' | 'neon' | 'docker' | 'local'

export interface DatabaseConnectionParams {
  host: string
  port: number
  database: string
  user: string
  password: string
  sslMode: string
}

const VALID_SSL_MODES = new Set(['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'])
const VALID_PROVIDERS = new Set<DbProviderSetting>(['auto', 'neon', 'docker', 'local'])

function isAdoNetPostgresString(raw: string): boolean {
  return /(?:^|;)\s*(?:Host|Server)\s*=/i.test(raw)
}

function isPlaceholderValue(_key: string, trimmed: string): boolean {
  if (!trimmed) return true
  if (trimmed.length === 1 && !/^\d$/.test(trimmed)) return true
  return false
}

function isRealEnvValue(key: string, val: string | undefined): boolean {
  if (!val) return false
  const trimmed = val.trim()
  if (isPlaceholderValue(key, trimmed)) return false
  if (key === 'DATABASE_URL' || key === 'DATABASE_URL_UNPOOLED' || key === 'DOCKER_DATABASE_URL') {
    return /^postgres(?:ql)?:\/\//i.test(trimmed) || isAdoNetPostgresString(trimmed)
  }
  if (key === 'AWS_ENDPOINT_URL_S3' || key === 'OIDC_JWKS_URI') {
    return /^https?:\/\//i.test(trimmed)
  }
  if (key === 'DB_PORT' || key === 'PGPORT' || key === 'PORT') {
    const n = Number(trimmed)
    return Number.isInteger(n) && n > 0 && n <= 65535
  }
  return true
}

function scrubKnownPlaceholderEnvVars(): void {
  const keys = [
    'DB_HOST',
    'DB_PORT',
    'DB_NAME',
    'DB_USER',
    'DB_PASSWORD',
    'DB_PROVIDER',
    'DB_SSL_MODE',
    'DATABASE_URL',
    'DATABASE_URL_UNPOOLED',
    'DOCKER_DATABASE_URL',
    'PGHOST',
    'PGPORT',
    'PGDATABASE',
    'PGUSER',
    'PGPASSWORD',
    'PGSSLMODE',
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_ENDPOINT_URL_S3',
    'AWS_REGION',
    'NEON_OBJECT_STORAGE_BUCKET',
    'CORS_ORIGIN',
    'JWT_SECRET',
    'SESSION_SECRET',
    'OIDC_JWKS_URI',
    'OIDC_ISSUER',
    'OIDC_AUDIENCE',
    'ADMIN_BOOTSTRAP_PASSCODE',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'VAPID_PUBLIC_KEY',
    'VAPID_PRIVATE_KEY',
    'VAPID_SUBJECT',
  ]
  for (const key of keys) {
    const cur = process.env[key]
    if (cur !== undefined && isPlaceholderValue(key, cur.trim())) {
      delete process.env[key]
    }
  }
}

function loadDotEnvIfPresent(): void {
  scrubKnownPlaceholderEnvVars()
  const envPath = path.resolve(import.meta.dirname, '../../../.env')
  if (!fs.existsSync(envPath)) return
  try {
    const content = fs.readFileSync(envPath, 'utf8')
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#')) continue
      const eqIdx = line.indexOf('=')
      if (eqIdx <= 0) continue
      const key = line.slice(0, eqIdx).trim()
      let val = line.slice(eqIdx + 1).trim()
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1)
      }
      if (val !== '' && !isRealEnvValue(key, process.env[key])) {
        process.env[key] = val
      }
    }
  } catch {
    // Ignore unreadable .env and fall back to process.env
  }
}

loadDotEnvIfPresent()

const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32).toString('hex')

function normalizeEnvString(raw: string | undefined): string {
  const trimmed = raw?.trim() || ''
  if (trimmed.length === 1 && !/^\d$/.test(trimmed)) return ''
  return trimmed
}

function parsePort(raw: string | undefined, fallback: number): number {
  const n = Number(raw?.trim())
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : fallback
}

function parseSslMode(raw: string | undefined): string {
  const mode = raw?.trim().toLowerCase().replace(/_/g, '-') || ''
  if (mode === 'verifyca') return 'verify-ca'
  if (mode === 'verifyfull') return 'verify-full'
  return VALID_SSL_MODES.has(mode) ? mode : ''
}

function toAdoNetSslMode(sslMode?: string): string {
  const normalized = parseSslMode(sslMode)
  switch (normalized) {
    case 'disable':
      return 'Disable'
    case 'allow':
      return 'Allow'
    case 'prefer':
      return 'Prefer'
    case 'verify-ca':
      return 'VerifyCA'
    case 'verify-full':
      return 'VerifyFull'
    case 'require':
    default:
      return 'Require'
  }
}

function parseDbProvider(raw: string | undefined): DbProviderSetting {
  const normalized = normalizeEnvString(raw).toLowerCase() as DbProviderSetting
  return VALID_PROVIDERS.has(normalized) ? normalized : 'auto'
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(normalizeEnvString(raw))
  return Number.isInteger(n) && n > 0 ? n : fallback
}

export function isValidPostgresUrl(raw: string): boolean {
  if (!raw || !/^postgres(?:ql)?:\/\//i.test(raw)) return false
  try {
    const parsed = new URL(raw)
    return Boolean(parsed.hostname && parsed.hostname.length > 0)
  } catch {
    return false
  }
}

/**
 * Builds the backend database_url string in Npgsql / ADO.NET format:
 * $"Host={dbHost};Port={dbPort};Database={dbName};Username={dbUser};Password={dbPassword};SslMode=Require"
 */
export function buildAdoNetDatabaseUrl(params: {
  host: string
  port: number
  database: string
  user: string
  password: string
  sslMode?: string
}): string {
  const sslModeLabel = toAdoNetSslMode(params.sslMode)
  return `Host=${params.host};Port=${params.port};Database=${params.database};Username=${params.user};Password=${params.password};SslMode=${sslModeLabel}`
}

export function parseAdoNetDatabaseUrl(raw: string): DatabaseConnectionParams | null {
  if (!raw || !isAdoNetPostgresString(raw)) return null
  const fields = new Map<string, string>()

  for (const segment of raw.split(';')) {
    const part = segment.trim()
    if (!part) continue
    const eqIdx = part.indexOf('=')
    if (eqIdx <= 0) continue
    const key = part.slice(0, eqIdx).trim().toLowerCase().replace(/\s+/g, '')
    let val = part.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    fields.set(key, val)
  }

  const host = fields.get('host') || fields.get('server') || ''
  const port = parsePort(fields.get('port'), 5432)
  const database = fields.get('database') || fields.get('initialcatalog') || ''
  const user = fields.get('username') || fields.get('user') || fields.get('userid') || ''
  const password = fields.get('password') || fields.get('pwd') || ''
  const sslMode = parseSslMode(fields.get('sslmode')) || 'require'

  if (!host || !database || !user || !password) return null

  return { host, port, database, user, password, sslMode }
}

export function toPostgresConnectionUri(params: {
  host: string
  port: number
  database: string
  user: string
  password: string
  sslMode?: string
}): string {
  if (!params.host || !params.database || !params.user || !params.password) return ''
  const safeHost =
    params.host.includes(':') && !params.host.startsWith('[')
      ? `[${params.host}]`
      : params.host
  const effectiveSslMode = parseSslMode(params.sslMode) || 'require'
  const uri = `postgresql://${encodeURIComponent(params.user)}:${encodeURIComponent(params.password)}@${safeHost}:${params.port}/${encodeURIComponent(params.database)}?sslmode=${effectiveSslMode}`
  return isValidPostgresUrl(uri) ? uri : ''
}

function parsePostgresUriToParams(raw: string): DatabaseConnectionParams | null {
  if (!isValidPostgresUrl(raw)) return null
  try {
    const parsed = new URL(raw)
    const host = parsed.hostname
    const port = parsePort(parsed.port || '5432', 5432)
    const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))
    const user = decodeURIComponent(parsed.username)
    const password = decodeURIComponent(parsed.password)
    const sslMode = parseSslMode(parsed.searchParams.get('sslmode') || undefined)
    if (!host || !database || !user) return null
    return { host, port, database, user, password, sslMode }
  } catch {
    return null
  }
}

// Primary discrete DB_* variables (from .env) with PG* fallback
const rawDbHost = normalizeEnvString(process.env.DB_HOST)
const rawDbPort = normalizeEnvString(process.env.DB_PORT)
const rawDbName = normalizeEnvString(process.env.DB_NAME)
const rawDbUser = normalizeEnvString(process.env.DB_USER)
const rawDbPassword = normalizeEnvString(process.env.DB_PASSWORD)
const rawDbSslMode = parseSslMode(process.env.DB_SSL_MODE) || parseSslMode(process.env.PGSSLMODE)

const usesPrimaryDbVars = Boolean(rawDbHost || rawDbName || rawDbUser || rawDbPassword)

const discreteHost = rawDbHost || normalizeEnvString(process.env.PGHOST)
const discretePort = parsePort(rawDbPort, parsePort(process.env.PGPORT, 5432))
const discreteDatabase = rawDbName || normalizeEnvString(process.env.PGDATABASE)
const discreteUser = rawDbUser || normalizeEnvString(process.env.PGUSER)
const discretePassword = rawDbPassword || normalizeEnvString(process.env.PGPASSWORD)
const discreteSslMode = rawDbSslMode || (usesPrimaryDbVars ? 'require' : '')

const hasDiscreteDbConfig = Boolean(
  discreteHost.length > 0 &&
    discreteDatabase.length > 0 &&
    discreteUser.length > 0 &&
    discretePassword.length > 0
)

const rawDatabaseUrl = normalizeEnvString(process.env.DATABASE_URL)
const rawDatabaseUrlUnpooled = normalizeEnvString(process.env.DATABASE_URL_UNPOOLED)
const rawDockerDatabaseUrl = normalizeEnvString(process.env.DOCKER_DATABASE_URL)
const parsedAdoNetFromEnv = parseAdoNetDatabaseUrl(rawDatabaseUrl)

// Resolve both:
// 1. `database_url` in exact Npgsql / ADO.NET format:
//    Host={dbHost};Port={dbPort};Database={dbName};Username={dbUser};Password={dbPassword};SslMode=Require
// 2. `databaseUrl` as standard PostgreSQL URI (`postgresql://...`) for pg & Prisma drivers
let resolvedAdoNetDatabaseUrl = ''
let resolvedPostgresUri = ''
let resolvedPgParams: DatabaseConnectionParams = {
  host: discreteHost,
  port: discretePort,
  database: discreteDatabase,
  user: discreteUser,
  password: discretePassword,
  sslMode: discreteSslMode,
}

if (hasDiscreteDbConfig) {
  resolvedPgParams = {
    host: discreteHost,
    port: discretePort,
    database: discreteDatabase,
    user: discreteUser,
    password: discretePassword,
    sslMode: discreteSslMode || 'require',
  }
  resolvedAdoNetDatabaseUrl = buildAdoNetDatabaseUrl(resolvedPgParams)
  resolvedPostgresUri = toPostgresConnectionUri(resolvedPgParams)
  if (resolvedPostgresUri && !isValidPostgresUrl(process.env.DATABASE_URL || '')) {
    process.env.DATABASE_URL = resolvedPostgresUri
  }
} else if (parsedAdoNetFromEnv) {
  resolvedPgParams = parsedAdoNetFromEnv
  resolvedAdoNetDatabaseUrl = buildAdoNetDatabaseUrl(parsedAdoNetFromEnv)
  resolvedPostgresUri = toPostgresConnectionUri(parsedAdoNetFromEnv)
  if (resolvedPostgresUri) {
    process.env.DATABASE_URL = resolvedPostgresUri
  }
} else if (isValidPostgresUrl(rawDatabaseUrl)) {
  resolvedPostgresUri = rawDatabaseUrl
  const parsedFromUri = parsePostgresUriToParams(rawDatabaseUrl)
  if (parsedFromUri) {
    resolvedAdoNetDatabaseUrl = buildAdoNetDatabaseUrl(parsedFromUri)
  }
}

const resolvedDatabaseUrlUnpooled = isValidPostgresUrl(rawDatabaseUrlUnpooled)
  ? rawDatabaseUrlUnpooled
  : resolvedPostgresUri

if (resolvedDatabaseUrlUnpooled && !isValidPostgresUrl(process.env.DATABASE_URL_UNPOOLED || '')) {
  process.env.DATABASE_URL_UNPOOLED = resolvedDatabaseUrlUnpooled
}

const resolvedAwsAccessKeyId = normalizeEnvString(process.env.AWS_ACCESS_KEY_ID)
const resolvedAwsSecretAccessKey = normalizeEnvString(process.env.AWS_SECRET_ACCESS_KEY)
const resolvedAwsEndpointUrlS3 = normalizeEnvString(process.env.AWS_ENDPOINT_URL_S3)
const resolvedAwsRegion = normalizeEnvString(process.env.AWS_REGION) || 'us-east-1'
const resolvedObjectStorageBucket = normalizeEnvString(process.env.NEON_OBJECT_STORAGE_BUCKET) || 'uploads'

const resolvedJwtSecret =
  normalizeEnvString(process.env.JWT_SECRET) ||
  normalizeEnvString(process.env.SESSION_SECRET) ||
  EPHEMERAL_SIGNING_SECRET

export const env = {
  nodeEnv: normalizeEnvString(process.env.NODE_ENV) || 'development',
  port: parsePort(process.env.PORT, 3000),
  dbProvider: parseDbProvider(process.env.DB_PROVIDER),
  // Exact ADO.NET / Npgsql format built from DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD
  database_url: resolvedAdoNetDatabaseUrl,
  // Pooled PostgreSQL URI (`-pooler`) for runtime application queries
  databaseUrl: resolvedPostgresUri,
  // Direct (non-pooled) PostgreSQL URI (`DATABASE_URL_UNPOOLED`) for schema migrations
  databaseUrlUnpooled: resolvedDatabaseUrlUnpooled,
  dockerDatabaseUrl: isValidPostgresUrl(rawDockerDatabaseUrl) ? rawDockerDatabaseUrl : '',
  db: {
    host: discreteHost,
    port: discretePort,
    name: discreteDatabase,
    user: discreteUser,
    password: discretePassword,
    sslMode: resolvedPgParams.sslMode,
  },
  pg: resolvedPgParams,
  objectStorage: {
    bucket: resolvedObjectStorageBucket,
    accessKeyId: resolvedAwsAccessKeyId,
    secretAccessKey: resolvedAwsSecretAccessKey,
    endpoint: resolvedAwsEndpointUrlS3,
    region: resolvedAwsRegion,
    configured: Boolean(
      resolvedAwsAccessKeyId &&
        resolvedAwsSecretAccessKey &&
        resolvedAwsEndpointUrlS3 &&
        normalizeEnvString(process.env.AWS_REGION)
    ),
  },
  corsOrigin: normalizeEnvString(process.env.CORS_ORIGIN),
  jwtSecret: resolvedJwtSecret,
  jwtIssuer: normalizeEnvString(process.env.JWT_ISSUER) || 'aes-nexus-api',
  jwtAudience: normalizeEnvString(process.env.JWT_AUDIENCE) || 'aes-nexus-app',
  jwtExpiresInSeconds: parsePositiveInt(
    process.env.JWT_ACCESS_EXPIRES_IN_SECONDS || process.env.JWT_EXPIRES_IN_SECONDS,
    15 * 60
  ),
  jwtRefreshExpiresInSeconds: parsePositiveInt(
    process.env.JWT_REFRESH_EXPIRES_IN_SECONDS,
    7 * 24 * 60 * 60
  ),
  refreshCookieName: 'aes_nexus_rt',
  sessionSigningSecret: resolvedJwtSecret,
  adminBootstrapPasscode: normalizeEnvString(process.env.ADMIN_BOOTSTRAP_PASSCODE),
  oidcJwksUri: normalizeEnvString(process.env.OIDC_JWKS_URI),
  oidcIssuer: normalizeEnvString(process.env.OIDC_ISSUER),
  oidcAudience: normalizeEnvString(process.env.OIDC_AUDIENCE),
  rateLimitWindowMs: parsePositiveInt(process.env.API_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  rateLimitMax: parsePositiveInt(process.env.API_RATE_LIMIT_MAX, 600),
  authRateLimitMax: parsePositiveInt(process.env.AUTH_RATE_LIMIT_MAX, 25),
  resendApiKey: normalizeEnvString(process.env.RESEND_API_KEY),
  resendFromEmail:
    normalizeEnvString(process.env.RESEND_FROM_EMAIL) || 'AES Nexus ERP <onboarding@resend.dev>',
  vapidPublicKey: normalizeEnvString(process.env.VAPID_PUBLIC_KEY),
  vapidPrivateKey: normalizeEnvString(process.env.VAPID_PRIVATE_KEY),
  vapidSubject: normalizeEnvString(process.env.VAPID_SUBJECT) || 'mailto:soporte@aes-nexus.local',
} as const

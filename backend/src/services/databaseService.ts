import type { PrismaClient } from '@prisma/client'
import { Pool, type PoolClient, type PoolConfig, type QueryResult, type QueryResultRow } from 'pg'
import {
  buildAdoNetDatabaseUrl,
  env,
  parseAdoNetDatabaseUrl,
  toPostgresConnectionUri,
  type DatabaseConnectionParams,
} from '../config/env.ts'
import {
  checkDatabaseHealth,
  closePgPool,
  ensurePostgresReady,
  getActiveDbMode,
  getPgPool,
  isPostgresEnabled,
  queryPg,
  resolvePostgresTarget,
  withPgTransaction,
  type DbConnectionMode,
} from '../db/postgres.ts'
import { getPrismaClient, getPrismaClientReady } from '../db/prisma.ts'
import { AppError } from '../errors/AppError.ts'

export const REQUIRED_DB_ENV_VARS = [
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD',
] as const

export interface DatabaseEnvVariables {
  DB_HOST: string
  DB_PORT: number
  DB_NAME: string
  DB_USER: string
  DB_PASSWORD: string
}

export interface DatabaseEnvValidationResult {
  valid: boolean
  missing: string[]
  invalid: string[]
  errors: string[]
  values: DatabaseEnvVariables | null
}

export interface DatabaseConnectionStatus {
  configured: boolean
  connected: boolean
  mode: DbConnectionMode
  host: string | null
  port: number | null
  database: string | null
  sslMode: 'Require'
  maskedConnectionString: string | null
  validation: {
    valid: boolean
    missing: string[]
    invalid: string[]
    errors: string[]
  }
  timestamp: string
}

function cleanEnvValue(value: string | undefined): string {
  const trimmed = value?.trim() || ''
  if (trimmed.length === 1 && !/^\d$/.test(trimmed)) return ''
  return trimmed
}

function hasOnlyContainerPlaceholders(sourceEnv: Record<string, string | undefined>): boolean {
  const vals = REQUIRED_DB_ENV_VARS.map((key) => sourceEnv[key]?.trim() || '')
  const nonEmpty = vals.filter((v) => v.length > 0)
  if (nonEmpty.length === 0) return false
  const portVal = sourceEnv.DB_PORT?.trim() || ''
  return nonEmpty.every((v) => v.length === 1) && !/^\d+$/.test(portVal)
}

/**
 * Formats the connection string using the required template:
 * `Host=${DB_HOST};Port=${DB_PORT};Database=${DB_NAME};Username=${DB_USER};Password=${DB_PASSWORD};SslMode=Require`
 */
export function buildDatabaseConnectionString(vars: {
  DB_HOST: string
  DB_PORT: number | string
  DB_NAME: string
  DB_USER: string
  DB_PASSWORD: string
}): string {
  const { DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD } = vars
  return `Host=${DB_HOST};Port=${DB_PORT};Database=${DB_NAME};Username=${DB_USER};Password=${DB_PASSWORD};SslMode=Require`
}

export class DatabaseService {
  private customPool: Pool | null = null
  private readonly customEnv?: Record<string, string | undefined>

  constructor(customEnv?: Record<string, string | undefined>) {
    this.customEnv = customEnv
  }

  private getSourceEnv(
    overrideEnv?: Record<string, string | undefined>
  ): Record<string, string | undefined> {
    return overrideEnv ?? this.customEnv ?? process.env
  }

  /**
   * Validates DB_HOST, DB_PORT, DB_NAME, DB_USER, and DB_PASSWORD before
   * constructing a connection string or establishing a database connection.
   */
  validateEnv(
    overrideEnv?: Record<string, string | undefined>
  ): DatabaseEnvValidationResult {
    const sourceEnv = this.getSourceEnv(overrideEnv)
    const missing: string[] = []
    const invalid: string[] = []
    const errors: string[] = []

    const treatAsUnset = hasOnlyContainerPlaceholders(sourceEnv)
    const DB_HOST = treatAsUnset ? '' : cleanEnvValue(sourceEnv.DB_HOST)
    const rawPort = treatAsUnset ? '' : cleanEnvValue(sourceEnv.DB_PORT)
    const DB_NAME = treatAsUnset ? '' : cleanEnvValue(sourceEnv.DB_NAME)
    const DB_USER = treatAsUnset ? '' : cleanEnvValue(sourceEnv.DB_USER)
    const DB_PASSWORD = treatAsUnset ? '' : cleanEnvValue(sourceEnv.DB_PASSWORD)

    if (!DB_HOST) {
      missing.push('DB_HOST')
      errors.push('Missing required environment variable: DB_HOST')
    } else if (/[\s;/\\]/.test(DB_HOST)) {
      invalid.push('DB_HOST')
      errors.push('Invalid DB_HOST: hostname must not contain whitespace, slashes, or semicolons')
    }

    let parsedPort = 0
    if (!rawPort) {
      missing.push('DB_PORT')
      errors.push('Missing required environment variable: DB_PORT')
    } else {
      const numericPort = Number(rawPort)
      if (!/^\d+$/.test(rawPort) || !Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
        invalid.push('DB_PORT')
        errors.push('Invalid DB_PORT: must be an integer between 1 and 65535')
      } else {
        parsedPort = numericPort
      }
    }

    if (!DB_NAME) {
      missing.push('DB_NAME')
      errors.push('Missing required environment variable: DB_NAME')
    } else if (/[;]/.test(DB_NAME)) {
      invalid.push('DB_NAME')
      errors.push('Invalid DB_NAME: must not contain semicolons')
    }

    if (!DB_USER) {
      missing.push('DB_USER')
      errors.push('Missing required environment variable: DB_USER')
    } else if (/[;]/.test(DB_USER)) {
      invalid.push('DB_USER')
      errors.push('Invalid DB_USER: must not contain semicolons')
    }

    if (!DB_PASSWORD) {
      missing.push('DB_PASSWORD')
      errors.push('Missing required environment variable: DB_PASSWORD')
    }

    const valid = missing.length === 0 && invalid.length === 0
    return {
      valid,
      missing,
      invalid,
      errors,
      values: valid
        ? {
            DB_HOST,
            DB_PORT: parsedPort,
            DB_NAME,
            DB_USER,
            DB_PASSWORD,
          }
        : null,
    }
  }

  /**
   * Asserts that all required DB_* environment variables are valid, throwing
   * an explicit error before any connection attempt is made.
   */
  assertValidEnv(
    overrideEnv?: Record<string, string | undefined>
  ): DatabaseEnvVariables {
    const result = this.validateEnv(overrideEnv)
    if (!result.valid || !result.values) {
      throw new AppError(
        500,
        'INTERNAL_ERROR',
        `Database environment validation failed: ${result.errors.join('; ')}`,
        {
          missing: result.missing,
          invalid: result.invalid,
        }
      )
    }
    return result.values
  }

  /**
   * Validates environment variables and returns the formatted connection string:
   * `Host=${DB_HOST};Port=${DB_PORT};Database=${DB_NAME};Username=${DB_USER};Password=${DB_PASSWORD};SslMode=Require`
   */
  getConnectionString(
    overrideEnv?: Record<string, string | undefined>
  ): string {
    const vars = this.assertValidEnv(overrideEnv)
    return buildDatabaseConnectionString(vars)
  }

  /**
   * Returns a redacted connection string safe for diagnostics (`Password=***`),
   * or null if required DB_* variables are not set.
   */
  getMaskedConnectionString(
    overrideEnv?: Record<string, string | undefined>
  ): string | null {
    const validation = this.validateEnv(overrideEnv)
    if (!validation.valid || !validation.values) {
      return null
    }
    return buildDatabaseConnectionString({
      ...validation.values,
      DB_PASSWORD: '***',
    })
  }

  parseConnectionString(connectionString: string): DatabaseConnectionParams | null {
    return parseAdoNetDatabaseUrl(connectionString)
  }

  /**
   * Validates DB_* variables and returns a driver-ready PostgreSQL URI
   * (`postgresql://...`) with `sslmode=require` for `pg` and Prisma Client.
   */
  getPostgresUri(
    overrideEnv?: Record<string, string | undefined>
  ): string {
    const vars = this.assertValidEnv(overrideEnv)
    return toPostgresConnectionUri({
      host: vars.DB_HOST,
      port: vars.DB_PORT,
      database: vars.DB_NAME,
      user: vars.DB_USER,
      password: vars.DB_PASSWORD,
      sslMode: 'require',
    })
  }

  /**
   * Validates DB_* variables, constructs the `Host=...;SslMode=Require` connection string,
   * and returns a `pg.PoolConfig` enforcing TLS (`ssl: { rejectUnauthorized: true }`).
   */
  getPoolConfig(
    overrideEnv?: Record<string, string | undefined>
  ): PoolConfig {
    const connStr = this.getConnectionString(overrideEnv)
    const parsed = this.parseConnectionString(connStr)
    if (!parsed) {
      throw new AppError(
        500,
        'INTERNAL_ERROR',
        'Unable to parse constructed database connection string.'
      )
    }
    return {
      host: parsed.host,
      port: parsed.port,
      database: parsed.database,
      user: parsed.user,
      password: parsed.password,
      ssl: { rejectUnauthorized: true },
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
    }
  }

  isConfigured(overrideEnv?: Record<string, string | undefined>): boolean {
    const validation = this.validateEnv(overrideEnv)
    if (validation.valid) return true
    if (!this.customEnv && !overrideEnv) {
      return isPostgresEnabled()
    }
    return false
  }

  hasPartialDbEnv(overrideEnv?: Record<string, string | undefined>): boolean {
    const sourceEnv = this.getSourceEnv(overrideEnv)
    if (hasOnlyContainerPlaceholders(sourceEnv)) return false
    const anySet = REQUIRED_DB_ENV_VARS.some((key) => cleanEnvValue(sourceEnv[key]).length > 0)
    return anySet && !this.validateEnv(overrideEnv).valid
  }

  getMode(): DbConnectionMode {
    if (this.customEnv) {
      return this.validateEnv().valid ? 'neon-postgres' : 'local-store'
    }
    return getActiveDbMode()
  }

  getPool(): Pool {
    const config = this.getPoolConfig()
    if (!this.customEnv) {
      const shared = getPgPool()
      if (shared) return shared
    }
    if (!this.customPool) {
      this.customPool = new Pool(config)
      this.customPool.on('error', (err) => {
        console.error('Unexpected error on idle database pool client:', err.message)
      })
    }
    return this.customPool
  }

  /**
   * Validates environment variables first, then establishes and verifies
   * the PostgreSQL connection (and runs schema readiness when using app config).
   */
  async connect(): Promise<Pool> {
    this.assertValidEnv()
    if (!this.customEnv && resolvePostgresTarget() !== null) {
      const pool = await ensurePostgresReady()
      if (pool) {
        await pool.query('SELECT 1')
        return pool
      }
    }
    const pool = this.getPool()
    await pool.query('SELECT 1')
    return pool
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = []
  ): Promise<QueryResult<T>> {
    this.assertValidEnv()
    if (!this.customEnv && resolvePostgresTarget() !== null) {
      return queryPg<T>(sql, params)
    }
    const pool = this.getPool()
    return pool.query<T>(sql, params)
  }

  async withTransaction<T>(
    organizationId: string | null,
    fn: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    this.assertValidEnv()
    if (!this.customEnv && resolvePostgresTarget() !== null) {
      return withPgTransaction(organizationId, fn)
    }
    const pool = this.getPool()
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      if (organizationId) {
        await client.query(`SELECT set_config('app.current_organization_id', $1, true)`, [organizationId])
      }
      const result = await fn(client)
      await client.query('COMMIT')
      return result
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      client.release()
    }
  }

  getPrisma(): PrismaClient | null {
    if (this.validateEnv().valid) {
      const uri = this.getPostgresUri()
      if (!this.customEnv) {
        process.env.DATABASE_URL = uri
      }
    }
    return getPrismaClient()
  }

  async getPrismaReady(): Promise<PrismaClient | null> {
    this.assertValidEnv()
    process.env.DATABASE_URL = this.getPostgresUri()
    return getPrismaClientReady()
  }

  async getStatus(): Promise<DatabaseConnectionStatus> {
    const validation = this.validateEnv()
    const partialError = this.hasPartialDbEnv()
    const configured = validation.valid || (!this.customEnv && isPostgresEnabled())

    let mode: DbConnectionMode = this.getMode()
    let connected = false

    if (partialError) {
      connected = false
    } else if (!this.customEnv && isPostgresEnabled()) {
      const health = await checkDatabaseHealth()
      mode = health.mode
      connected = health.ok
    } else if (validation.valid) {
      try {
        const pool = this.getPool()
        await pool.query('SELECT 1')
        connected = true
      } catch {
        connected = false
      }
    } else {
      // Unconfigured dev/local fallback mode
      connected = true
    }

    const adoNetPreview =
      validation.valid && validation.values
        ? buildAdoNetDatabaseUrl({
            host: validation.values.DB_HOST,
            port: validation.values.DB_PORT,
            database: validation.values.DB_NAME,
            user: validation.values.DB_USER,
            password: '***',
            sslMode: 'require',
          })
        : null

    return {
      configured,
      connected,
      mode,
      host: validation.values?.DB_HOST ?? (env.db.host || null),
      port: validation.values?.DB_PORT ?? (env.db.host ? env.db.port : null),
      database: validation.values?.DB_NAME ?? (env.db.name || null),
      sslMode: 'Require',
      maskedConnectionString: adoNetPreview,
      validation: {
        valid: validation.valid,
        missing: validation.missing,
        invalid: validation.invalid,
        errors: validation.errors,
      },
      timestamp: new Date().toISOString(),
    }
  }

  async disconnect(): Promise<void> {
    if (this.customPool) {
      await this.customPool.end().catch(() => {})
      this.customPool = null
      return
    }
    await closePgPool()
  }
}

export const databaseService = new DatabaseService()

import { parseEnv } from '@neon/env'
import neonConfig from '../../../neon.ts'

export interface NeonPostgresConfig {
  databaseUrl: string
  databaseUrlUnpooled?: string
}

export interface NeonStorageConfig {
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  endpoint: string
  region: string
}

const configuredBucketNames = Object.keys(neonConfig.buckets ?? {})

export function getDefaultNeonBucketName(): string {
  return configuredBucketNames[0] || 'uploads'
}

export function hasNeonStorageEnv(): boolean {
  return Boolean(
    process.env.AWS_ACCESS_KEY_ID?.trim() &&
      process.env.AWS_SECRET_ACCESS_KEY?.trim() &&
      process.env.AWS_ENDPOINT_URL_S3?.trim() &&
      process.env.AWS_REGION?.trim()
  )
}

export function getNeonPostgresConfig(): NeonPostgresConfig | null {
  const hasUrl = Boolean(process.env.DATABASE_URL?.trim())
  if (!hasUrl) return null

  const hasUnpooled = Boolean(process.env.DATABASE_URL_UNPOOLED?.trim())
  if (hasUnpooled) {
    const parsed = parseEnv(neonConfig, ['DATABASE_URL', 'DATABASE_URL_UNPOOLED'])
    return {
      databaseUrl: parsed.postgres.databaseUrl,
      databaseUrlUnpooled: parsed.postgres.databaseUrlUnpooled,
    }
  }

  const parsed = parseEnv(neonConfig, ['DATABASE_URL'])
  return {
    databaseUrl: parsed.postgres.databaseUrl,
  }
}

export function getNeonStorageConfig(bucketOverride?: string): NeonStorageConfig | null {
  if (!hasNeonStorageEnv()) return null

  const parsed = parseEnv(neonConfig, [
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_ENDPOINT_URL_S3',
    'AWS_REGION',
  ])

  const bucket = bucketOverride?.trim() || getDefaultNeonBucketName()
  return {
    bucket,
    accessKeyId: parsed.storage.accessKeyId,
    secretAccessKey: parsed.storage.secretAccessKey,
    endpoint: parsed.storage.endpoint,
    region: parsed.storage.region,
  }
}

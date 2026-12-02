import { closePgPool, getActiveDbMode, isPostgresEnabled, migratePostgresSchema } from './postgres.ts'

async function main() {
  if (!isPostgresEnabled()) {
    console.error(
      'No hay una base PostgreSQL configurada en .env. Configura DB_HOST, DB_PORT, DB_NAME, DB_USER y DB_PASSWORD (o DATABASE_URL / DOCKER_DATABASE_URL).'
    )
    process.exit(1)
  }

  const mode = getActiveDbMode()
  await migratePostgresSchema()
  await closePgPool()
  console.log(`Esquema maestro e índices de ID externo aplicados correctamente en ${mode}.`)
  process.exit(0)
}

main().catch(async (err) => {
  console.error('Error ejecutando migración en PostgreSQL:', err instanceof Error ? err.message : err)
  await closePgPool().catch(() => {})
  process.exit(1)
})

import type { DbAdapter } from './index'

/** 按版本顺序执行的小步迁移；DDL 新增表仍由 schema.ts 负责。 */
const MIGRATIONS: string[] = [
  'ALTER TABLE users ADD COLUMN username TEXT',
  'ALTER TABLE users ADD COLUMN amount_permission INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE user_avatars ADD COLUMN persona TEXT NOT NULL DEFAULT 'playful'",
  'DELETE FROM user_avatars WHERE id NOT IN (SELECT MAX(id) FROM user_avatars GROUP BY tenant_id, user_id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_user_avatars_tenant_user ON user_avatars(tenant_id, user_id)',
]

function isAlreadyApplied(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return /duplicate column|already exists/i.test(message)
}

export async function runMigrations(db: DbAdapter) {
  if (db.driver === 'sqlite') {
    const rows = await db.query<{ user_version: number }>('PRAGMA user_version')
    const current = Number(rows[0]?.user_version || 0)
    for (let index = current; index < MIGRATIONS.length; index += 1) {
      try {
        await db.execute(MIGRATIONS[index])
      } catch (error) {
        if (!isAlreadyApplied(error)) throw error
      }
    }
    if (current < MIGRATIONS.length) {
      await db.execute(`PRAGMA user_version = ${MIGRATIONS.length}`)
    }
    return
  }

  await db.execute('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)')
  const rows = await db.query<{ version: number }>('SELECT MAX(version) AS version FROM schema_migrations')
  const current = Number(rows[0]?.version || 0)
  for (let index = current; index < MIGRATIONS.length; index += 1) {
    try {
      await db.execute(MIGRATIONS[index])
    } catch (error) {
      if (!isAlreadyApplied(error)) throw error
    }
    await db.execute('INSERT INTO schema_migrations(version) VALUES(?)', [index + 1])
  }
}

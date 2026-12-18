import fs from 'node:fs'

export async function setup() {
  // 固定测试环境，避免本地 .env 的 DB_DRIVER=postgres 等污染导致单测连到真实库。
  process.env.DATABASE_URL = 'file:./test.db'
  process.env.DB_DRIVER = 'sqlite'
  process.env.NODE_ENV = 'test'
  fs.rmSync('test.db', { force: true })
  const { db } = await import('./apps/api/src/db/index.ts')
  const { seed } = await import('./apps/api/src/seed.ts')
  await db.init()
  await seed()
}

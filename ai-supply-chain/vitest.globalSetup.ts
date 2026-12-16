import fs from 'node:fs'

export async function setup() {
  process.env.DATABASE_URL = 'file:./test.db'
  fs.rmSync('test.db', { force: true })
  const { db } = await import('./apps/api/src/db/index.ts')
  const { seed } = await import('./apps/api/src/seed.ts')
  await db.init()
  await seed()
}

import fs from 'node:fs'

process.env.DATABASE_URL = 'file:./e2e.db'
fs.rmSync('e2e.db', { force: true })

const { db } = await import('../apps/api/src/db/index.ts')
const { seed } = await import('../apps/api/src/seed.ts')

await db.init()
await seed()
console.log('E2E database seeded: e2e.db')

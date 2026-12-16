import { config } from './config'
import { db } from './db'
import { createApp } from './app'
import { seed } from './seed'
import { startScheduler } from './modules/scheduler/scheduler'

await db.init()
if (process.env.NODE_ENV !== 'production' || process.env.SEED_ON_START === 'true') {
  await seed()
}
startScheduler()

const app = createApp()
app.listen(config.apiPort, () => {
  console.log(`API 已启动：http://localhost:${config.apiPort}  (DB: ${config.dbDriver}, AI: ${config.aiMode})`)
})

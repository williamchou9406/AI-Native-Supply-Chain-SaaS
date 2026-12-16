import { config } from './config'
import { db } from './db'
import { createApp } from './app'
import { seed } from './seed'

await db.init()
await seed()

const app = createApp()
app.listen(config.apiPort, () => {
  console.log(`API 已启动：http://localhost:${config.apiPort}  (DB: ${config.dbDriver}, AI: ${config.aiMode})`)
})

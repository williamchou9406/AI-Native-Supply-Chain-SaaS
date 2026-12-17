import { config } from './config'
import { db } from './db'
import { createApp } from './app'
import { seed } from './seed'
import { startScheduler } from './modules/scheduler/scheduler'
import { trimRateLimitBuckets } from './middleware/rateLimit'
import { cleanupRevokedTokens } from './middleware/auth'

await db.init()
if (process.env.NODE_ENV !== 'production' || process.env.SEED_ON_START === 'true') {
  await seed()
}
startScheduler()
const cleanupTimer = setInterval(trimRateLimitBuckets, 60_000)
cleanupTimer.unref?.()
const tokenCleanupTimer = setInterval(() => {
  cleanupRevokedTokens().catch((err) => console.error('清理撤销令牌失败：', err))
}, 60 * 60_000)
tokenCleanupTimer.unref?.()

const app = createApp()
app.listen(config.apiPort, () => {
  console.log(`API 已启动：http://localhost:${config.apiPort}  (DB: ${config.dbDriver}, AI: ${config.aiMode})`)
})

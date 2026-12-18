import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { config } from './config'
import { db } from './db'
import { requestLogger } from './middleware/logger'
import { rateLimit } from './middleware/rateLimit'
import { notFound, errorHandler } from './middleware/error'
import { authRouter } from './routes/auth'
import { issuesRouter } from './routes/issues'
import { tasksRouter } from './routes/tasks'
import { shipmentsRouter } from './routes/shipments'
import { auditRouter } from './routes/audit'
import { aiRouter } from './routes/ai'
import { agentRouter } from './routes/agent'
import { avatarRouter } from './routes/avatar'
import { eventsRouter } from './routes/events'
import { reportsRouter } from './routes/reports'
import { adminRouter } from './routes/admin'
import { catalogRouter } from './routes/catalog'
import { playbookRouter } from './routes/playbook'
import { organizationRouter } from './routes/organization'
import { orgHierarchyRouter } from './routes/orgHierarchy'
import { connectorsRouter } from './routes/connectors'
import { recheckRouter } from './routes/recheck'
import { planningRouter } from './routes/planning'
import { portalRouter } from './routes/portal'
import { foundationRouter } from './routes/foundation'
import { receiptExceptionsRouter } from './routes/receiptExceptions'

export function createApp() {
  const app = express()
  app.set('trust proxy', config.trustProxy ? 1 : false)
  app.use(helmet())
  // 动态 CORS：基础来源 + 各租户在品牌门户配置的允许来源，令 allowedOrigins 配置真实生效。
  // 缓存 60 秒，避免每个请求查库。
  let allowedCache: Set<string> = new Set([config.corsOrigin])
  let allowedCacheAt = 0
  app.use(cors({
    origin: async (origin, callback) => {
      if (!origin) { callback(null, true); return }
      const now = Date.now()
      if (now - allowedCacheAt > 60_000) {
        allowedCacheAt = now
        const next = new Set<string>([config.corsOrigin])
        try {
          const rows = await db.query<{ allowed_origins: string }>('SELECT allowed_origins FROM tenant_portals')
          for (const row of rows) {
            const parsed = JSON.parse(row.allowed_origins || '[]') as unknown
            if (Array.isArray(parsed)) for (const o of parsed) if (typeof o === 'string') next.add(o)
          }
          allowedCache = next
        } catch { /* 首次启动表可能尚未就绪，保留上一次缓存 */ }
      }
      callback(null, allowedCache.has(origin))
    },
    credentials: true,
  }))
  app.use(express.json({ limit: '2mb' }))
  app.use(requestLogger)
  app.use(rateLimit('global', config.rateLimit.globalMax, 60_000))

  app.get('/health', async (_req, res) => {
    try {
      await db.query('SELECT 1 AS ok')
      res.json({ status: 'ok', driver: config.dbDriver, aiMode: config.aiMode })
    } catch {
      res.status(503).json({ status: 'degraded', driver: config.dbDriver, aiMode: config.aiMode })
    }
  })
  app.use('/api/auth', authRouter)
  app.use('/api/issues', issuesRouter)
  app.use('/api/tasks', tasksRouter)
  app.use('/api/shipments', shipmentsRouter)
  app.use('/api/audit', auditRouter)
  app.use('/api/ai', rateLimit('ai', config.rateLimit.aiMax, 60_000), aiRouter)
  app.use('/api/agent', rateLimit('agent', config.rateLimit.agentMax, 60_000), agentRouter)
  app.use('/api/avatar', avatarRouter)
  app.use('/api/events', eventsRouter)
  app.use('/api/reports', reportsRouter)
  app.use('/api/admin', adminRouter)
  app.use('/api/catalog', catalogRouter)
  app.use('/api/playbook', playbookRouter)
  app.use('/api/org', organizationRouter)
  app.use('/api/org', orgHierarchyRouter)
  app.use('/api/connectors', connectorsRouter)
  app.use('/api/recheck', recheckRouter)
  app.use('/api/planning', planningRouter)
  app.use('/api/portal', portalRouter)
  app.use('/api/foundation', foundationRouter)
  app.use('/api/receipt-exceptions', receiptExceptionsRouter)

  app.use(notFound)
  app.use(errorHandler)
  return app
}

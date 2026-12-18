import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { config } from './config'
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
  app.use(cors({ origin: config.corsOrigin, credentials: true }))
  app.use(express.json({ limit: '2mb' }))
  app.use(requestLogger)
  app.use(rateLimit('global', config.rateLimit.globalMax, 60_000))

  app.get('/health', (_req, res) => res.json({ status: 'ok', driver: config.dbDriver, aiMode: config.aiMode }))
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

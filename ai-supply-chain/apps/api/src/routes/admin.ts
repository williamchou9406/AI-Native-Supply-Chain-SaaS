import { Router } from 'express'
import { ok, fail } from '../http'
import { authMiddleware, requireRole } from '../middleware/auth'
import { listJobRuns, triggerJob } from '../modules/scheduler/scheduler'

export const adminRouter = Router()
adminRouter.use(authMiddleware, requireRole('系统管理员'))

adminRouter.post('/agent/jobs/:name/trigger', async (req, res) => {
  const processed = await triggerJob(req.params.name)
  if (processed === null) { fail(res, 404, '任务不存在'); return }
  ok(res, { jobName: req.params.name, processed })
})

adminRouter.get('/agent/jobs', async (_req, res) => {
  ok(res, await listJobRuns())
})

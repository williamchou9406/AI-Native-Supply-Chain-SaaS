import { Router } from 'express'
import { ok, fail } from '../http'
import { authMiddleware, requireRole } from '../middleware/auth'
import { getFoundationSummary, regenerateInitialData } from '../modules/foundation/initialDataService'

export const foundationRouter = Router()
foundationRouter.use(authMiddleware)

foundationRouter.get('/summary', async (req, res) => {
  ok(res, await getFoundationSummary(req.user!.tenantId))
})

foundationRouter.post('/regenerate', requireRole('系统管理员'), async (req, res) => {
  if (String(req.body?.confirm || '') !== '重新生成') {
    fail(res, 400, '请确认输入「重新生成」后再执行')
    return
  }
  ok(res, await regenerateInitialData(req.user!))
})

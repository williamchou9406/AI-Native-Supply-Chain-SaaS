import { Router } from 'express'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { db } from '../db'
import { buildBriefing, buildFullScan, saveReport } from '../modules/analytics/reportService'
import { getFinanceSummary } from '../modules/analytics/financeAnalytics'
import { resolveScope } from '../modules/auth/scopeService'

export const reportsRouter = Router()
reportsRouter.use(authMiddleware)

reportsRouter.get('/briefing', async (req, res) => {
  const report = await buildBriefing(req.user!)
  await saveReport(req.user!, 'briefing', report as unknown as Record<string, unknown>)
  ok(res, report)
})

reportsRouter.get('/full-scan', async (req, res) => {
  const report = await buildFullScan(req.user!)
  await saveReport(req.user!, 'fullScan', report as unknown as Record<string, unknown>)
  ok(res, report)
})

reportsRouter.get('/finance', async (req, res) => {
  if (!req.user!.amountPermission) { fail(res, 403, '当前角色无金额权限'); return }
  const period = (req.query.period as 'day' | 'week' | 'month') || 'day'
  if (!['day', 'week', 'month'].includes(period)) { fail(res, 400, 'period 参数无效'); return }
  const scope = await resolveScope(req.user!)
  ok(res, await getFinanceSummary(req.user!.tenantId, period, scope.locationIds))
})

reportsRouter.get('/', async (req, res) => {
  const rows = await db.query('SELECT id,kind,title,created_at FROM agent_reports WHERE tenant_id=? AND user_id=? ORDER BY created_at DESC LIMIT 20',
    [req.user!.tenantId, req.user!.id])
  ok(res, rows)
})

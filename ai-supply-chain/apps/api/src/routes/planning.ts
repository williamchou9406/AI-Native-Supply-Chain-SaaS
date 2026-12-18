import { Router } from 'express'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { buildPlanningContext } from '../modules/planning/context'
import { buildPlanningOverview, getPlanningParamsView, savePlanningParams } from '../modules/planning/planningService'
import { buildPlanningExportWorkbook } from '../modules/export/excelExport'

export const planningRouter = Router()
planningRouter.use(authMiddleware)

function queryText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

planningRouter.get('/context', (req, res) => {
  ok(res, buildPlanningContext(queryText(req.query.date), queryText(req.query.phase), queryText(req.query.time)))
})

planningRouter.get('/overview', async (req, res) => {
  const overview = await buildPlanningOverview(req.user!, {
    industry: queryText(req.query.industry),
    date: queryText(req.query.date),
    phase: queryText(req.query.phase),
    time: queryText(req.query.time),
    locationId: queryText(req.query.locationId),
    scene: queryText(req.query.scene),
  })
  ok(res, overview)
})

planningRouter.get('/export', async (req, res) => {
  const overview = await buildPlanningOverview(req.user!, {
    industry: queryText(req.query.industry),
    date: queryText(req.query.date),
    phase: queryText(req.query.phase),
    time: queryText(req.query.time),
    scene: queryText(req.query.scene),
  })
  const buffer = buildPlanningExportWorkbook(overview)
  const filename = `planning_${overview.industry.id}_${overview.date}.xlsx`
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.setHeader('Content-Length', String(buffer.length))
  res.send(buffer)
})

planningRouter.get('/params', async (req, res) => {
  ok(res, await getPlanningParamsView(req.user!, queryText(req.query.industry)))
})

planningRouter.put('/params', async (req, res) => {
  const body = req.body as { industry?: string; params?: Record<string, unknown> }
  if (!body || typeof body.params !== 'object' || body.params === null) { fail(res, 400, '参数格式无效'); return }
  try {
    ok(res, await savePlanningParams(req.user!, body.industry, body.params))
  } catch (error) { fail(res, 400, error instanceof Error ? error.message : '保存参数失败') }
})

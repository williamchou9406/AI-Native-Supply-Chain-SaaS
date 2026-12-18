import { Router } from 'express'
import { ok, fail } from '../http'
import { authMiddleware, requireRole } from '../middleware/auth'
import { audit } from '../modules/audit/auditService'
import { listRecheckDiffs, resolveRecheckDiff, runFullRecheck } from '../modules/recheck/recheckService'

export const recheckRouter = Router()
recheckRouter.use(authMiddleware)
const MANAGE = requireRole('系统管理员', '城市经理', '供应链计划')
const ADMIN = requireRole('系统管理员')

recheckRouter.get('/diffs', MANAGE, async (req, res) => {
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
  const objectType = typeof req.query.objectType === 'string' && req.query.objectType ? req.query.objectType : undefined
  ok(res, await listRecheckDiffs(req.user!, status, objectType))
})

recheckRouter.post('/diffs/:id/resolve', MANAGE, async (req, res) => {
  const decision = req.body?.decision === 'reject' ? 'reject' : 'confirm'
  const note = typeof req.body?.note === 'string' ? req.body.note : ''
  const result = await resolveRecheckDiff(req.user!, String(req.params.id), decision, note)
  if (!result.ok) { fail(res, result.code, result.message); return }
  ok(res, { status: result.status })
})

recheckRouter.post('/run', ADMIN, async (req, res) => {
  const result = await runFullRecheck(req.user!.tenantId, 'manual')
  await audit(req.user!, 'recheck.run', `manual/${result.created}`)
  ok(res, result)
})

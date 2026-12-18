import { Router } from 'express'
import { db } from '../db'
import { ok, fail } from '../http'
import { authMiddleware, requireRole } from '../middleware/auth'
import { resolveScope, type ScopeInfo } from '../modules/auth/scopeService'
import { audit } from '../modules/audit/auditService'

export const tasksRouter = Router()
tasksRouter.use(authMiddleware)

function scopeClause(scope: ScopeInfo): { sql: string; params: string[] } {
  if (scope.allLocations) return { sql: '', params: [] }
  if (!scope.locationIds.length) return { sql: ' AND 1=0', params: [] }
  return { sql: ` AND i.location_id IN (${scope.locationIds.map(() => '?').join(',')})`, params: scope.locationIds }
}

function toTask(t: Record<string, unknown>) {
  return {
    id: t.id, issueId: t.issue_id, solutionId: t.solution_id, status: t.status,
    approver: t.approver_name, createdAt: t.created_at, updatedAt: t.updated_at,
    receiptRefs: JSON.parse(t.receipt_refs as string),
  }
}

tasksRouter.get('/', async (req, res) => {
  const filter = scopeClause(await resolveScope(req.user!))
  const rows = await db.query(`SELECT t.* FROM tasks t JOIN issues i ON i.id=t.issue_id
    WHERE t.tenant_id=?${filter.sql} ORDER BY t.created_at DESC LIMIT 50`,
  [req.user!.tenantId, ...filter.params])
  ok(res, rows.map(toTask))
})

tasksRouter.get('/:id', async (req, res) => {
  const filter = scopeClause(await resolveScope(req.user!))
  const rows = await db.query(`SELECT t.* FROM tasks t JOIN issues i ON i.id=t.issue_id
    WHERE t.id=? AND t.tenant_id=?${filter.sql}`,
  [req.params.id, req.user!.tenantId, ...filter.params])
  if (rows.length === 0) { fail(res, 404, '任务不存在或超出数据范围'); return }
  ok(res, toTask(rows[0]))
})

tasksRouter.patch('/:id/advance', requireRole('仓库主管', '城市经理', '供应链计划', '系统管理员'), async (req, res) => {
  const filter = scopeClause(await resolveScope(req.user!))
  const rows = await db.query(`SELECT t.* FROM tasks t JOIN issues i ON i.id=t.issue_id
    WHERE t.id=? AND t.tenant_id=?${filter.sql}`,
  [req.params.id, req.user!.tenantId, ...filter.params])
  if (rows.length === 0) { fail(res, 404, '任务不存在或超出数据范围'); return }

  const flow = ['pending', 'approved', 'executing', 'done']
  const current = String(rows[0].status)
  const index = flow.indexOf(current)
  // 非法/未来状态直接拒绝，不再静默回退到 pending；done 为终态，按幂等返回。
  if (index < 0) { fail(res, 409, '任务状态异常，请刷新后重试'); return }
  if (index === flow.length - 1) { ok(res, { status: current }); return }
  const next = flow[index + 1]

  const receipts = JSON.parse(rows[0].receipt_refs as string) as string[]
  if (next === 'executing') receipts.push(`SO-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`)
  const updated = await db.query(`UPDATE tasks SET status=?,receipt_refs=?,updated_at=?
    WHERE id=? AND tenant_id=? AND status=? RETURNING status`,
  [next, JSON.stringify(receipts), new Date().toISOString(), req.params.id, req.user!.tenantId, current])
  if (!updated.length) { fail(res, 409, '任务状态已变更，请刷新后重试'); return }
  await audit(req.user!, 'task.advance', `${req.params.id}->${next}`)
  ok(res, { status: next })
})

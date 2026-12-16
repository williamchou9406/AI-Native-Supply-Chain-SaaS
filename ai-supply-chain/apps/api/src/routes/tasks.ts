import { Router } from 'express'
import { db } from '../db'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { audit } from '../modules/audit/auditService'

export const tasksRouter = Router()
tasksRouter.use(authMiddleware)

tasksRouter.get('/', async (req, res) => {
  const rows = await db.query('SELECT * FROM tasks WHERE tenant_id=? ORDER BY created_at DESC LIMIT 50', [req.user!.tenantId])
  ok(res, rows.map((t) => ({
    id: t.id, issueId: t.issue_id, solutionId: t.solution_id, status: t.status,
    approver: t.approver_name, createdAt: t.created_at, updatedAt: t.updated_at,
    receiptRefs: JSON.parse(t.receipt_refs as string),
  })))
})

tasksRouter.get('/:id', async (req, res) => {
  const rows = await db.query('SELECT * FROM tasks WHERE id=? AND tenant_id=?', [req.params.id, req.user!.tenantId])
  if (rows.length === 0) { fail(res, 404, '任务不存在'); return }
  const t = rows[0]
  ok(res, {
    id: t.id, issueId: t.issue_id, solutionId: t.solution_id, status: t.status,
    approver: t.approver_name, createdAt: t.created_at, updatedAt: t.updated_at,
    receiptRefs: JSON.parse(t.receipt_refs as string),
  })
})

tasksRouter.patch('/:id/advance', async (req, res) => {
  const rows = await db.query('SELECT * FROM tasks WHERE id=? AND tenant_id=?', [req.params.id, req.user!.tenantId])
  if (rows.length === 0) { fail(res, 404, '任务不存在'); return }
  const flow = ['pending', 'approved', 'executing', 'done']
  const current = flow.indexOf(rows[0].status as string)
  const next = flow[Math.min(current + 1, flow.length - 1)]
  await db.execute('UPDATE tasks SET status=?, updated_at=? WHERE id=?', [next, new Date().toISOString(), req.params.id])
  await audit(req.user!, 'task.advance', `${req.params.id}->${next}`)

  // 执行阶段生成物流模拟回执（第一批：模拟，不伪造真实实时）
  if (next === 'executing') {
    const receipts = JSON.parse(rows[0].receipt_refs as string)
    receipts.push(`SO-${String(Date.now()).slice(-4)}`)
    await db.execute('UPDATE tasks SET receipt_refs=? WHERE id=?', [JSON.stringify(receipts), req.params.id])
  }
  ok(res, { status: next })
})

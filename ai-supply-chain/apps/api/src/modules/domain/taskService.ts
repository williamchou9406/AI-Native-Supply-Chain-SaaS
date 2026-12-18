import { db } from '../../db'
import { audit } from '../audit/auditService'
import type { AuthUser } from '../../middleware/auth'

export async function listTasks(tenantId: string, limit = 20) {
  return db.query('SELECT * FROM tasks WHERE tenant_id=? ORDER BY created_at DESC LIMIT ?', [tenantId, limit])
}

export async function advanceTask(user: AuthUser, taskId: string) {
  const rows = await db.query('SELECT * FROM tasks WHERE id=? AND tenant_id=?', [taskId, user.tenantId])
  if (!rows.length) return { ok: false as const, code: 404, message: '任务不存在' }
  const current = String(rows[0].status)
  const flow = ['pending', 'approved', 'executing', 'done']
  if (current === 'done' || !flow.includes(current)) {
    return { ok: false as const, code: 409, message: '任务已完成或状态异常，无法继续推进' }
  }
  const next = flow[flow.indexOf(current) + 1]
  let updatedCount = 0
  await db.transaction(async (tx) => {
    const updated = await tx.query<{ id: string }>(
      'UPDATE tasks SET status=?, updated_at=? WHERE id=? AND tenant_id=? AND status=? RETURNING id',
      [next, new Date().toISOString(), taskId, user.tenantId, current],
    )
    updatedCount = updated.length
    if (!updated.length) return
    if (next === 'executing') {
      const receipts = JSON.parse(rows[0].receipt_refs as string) as string[]
      receipts.push(`SO-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`)
      await tx.execute('UPDATE tasks SET receipt_refs=? WHERE id=? AND tenant_id=?', [JSON.stringify(receipts), taskId, user.tenantId])
    }
  })
  if (!updatedCount) return { ok: false as const, code: 409, message: '任务状态已被其他操作更新，请刷新后重试' }
  await audit(user, 'task.advance', `${taskId}->${next}`)
  return { ok: true as const, status: next }
}

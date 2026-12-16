import { db } from '../../db'
import { audit } from '../audit/auditService'
import type { AuthUser } from '../../middleware/auth'

export async function listTasks(tenantId: string, limit = 20) {
  return db.query('SELECT * FROM tasks WHERE tenant_id=? ORDER BY created_at DESC LIMIT ?', [tenantId, limit])
}

export async function advanceTask(user: AuthUser, taskId: string) {
  const rows = await db.query('SELECT * FROM tasks WHERE id=? AND tenant_id=?', [taskId, user.tenantId])
  if (!rows.length) return { ok: false as const, code: 404, message: '任务不存在' }
  const flow = ['pending', 'approved', 'executing', 'done']
  const next = flow[Math.min(flow.indexOf(rows[0].status as string) + 1, flow.length - 1)]
  await db.execute('UPDATE tasks SET status=?, updated_at=? WHERE id=?', [next, new Date().toISOString(), taskId])
  if (next === 'executing') {
    const receipts = JSON.parse(rows[0].receipt_refs as string) as string[]
    receipts.push(`SO-${String(Date.now()).slice(-4)}`)
    await db.execute('UPDATE tasks SET receipt_refs=? WHERE id=?', [JSON.stringify(receipts), taskId])
  }
  await audit(user, 'task.advance', `${taskId}->${next}`)
  return { ok: true as const, status: next }
}

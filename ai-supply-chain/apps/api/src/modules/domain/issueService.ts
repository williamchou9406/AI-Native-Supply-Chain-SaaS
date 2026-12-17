import { db } from '../../db'
import { audit } from '../audit/auditService'
import { resolveScope, withinScope } from '../auth/scopeService'
import { canConfirmCrossStore, type AuthUser } from '../../middleware/auth'

export interface IssueRow {
  id: string; title: string; level: string; status: string; confidence: number
  location_id: string; sku_id: string | null; root_cause: string; description: string
}

export async function listIssues(tenantId: string, limit = 3, allowedLocationIds?: string[], status = 'open'): Promise<IssueRow[]> {
  const scopeSql = allowedLocationIds
    ? (allowedLocationIds.length ? ` AND location_id IN (${allowedLocationIds.map(() => '?').join(',')})` : ' AND 1=0')
    : ''
  const statusSql = status === 'all' ? '' : ' AND status=?'
  return db.query<IssueRow>(
    `SELECT * FROM issues WHERE tenant_id=?${statusSql}${scopeSql} ORDER BY detected_at DESC LIMIT ?`,
    [tenantId, ...(status === 'all' ? [] : [status]), ...(allowedLocationIds || []), limit],
  )
}

export async function getIssue(tenantId: string, issueId: string): Promise<IssueRow | null> {
  const rows = await db.query<IssueRow>('SELECT * FROM issues WHERE id=? AND tenant_id=?', [issueId, tenantId])
  return rows[0] || null
}

export async function listSolutions(issueId: string, limit = 3) {
  return db.query('SELECT * FROM solutions WHERE issue_id=? ORDER BY kind DESC LIMIT ?', [issueId, limit])
}

export async function confirmIssue(user: AuthUser, issueId: string, solutionId: string, action: 'confirm' | 'reject') {
  const issue = await getIssue(user.tenantId, issueId)
  if (!issue) return { ok: false as const, code: 404, message: '预警不存在或无权访问' }
  if (issue.status === 'rejected') return { ok: false as const, code: 409, message: '该预警已驳回，不能再次确认' }
  const scope = await resolveScope(user)
  if (!withinScope(scope, issue.location_id)) {
    return { ok: false as const, code: 403, message: '超出当前数据权限范围' }
  }
  const solRows = await db.query('SELECT * FROM solutions WHERE id=? AND issue_id=?', [solutionId, issueId])
  if (!solRows.length) return { ok: false as const, code: 404, message: '方案不存在或不属于该预警' }
  const quantities = JSON.parse(solRows[0].quantities as string) as { from?: string; to?: string }[]
  const crossStore = quantities.some((q) => q.from && q.to && q.from !== q.to)
  if (crossStore && !canConfirmCrossStore(user)) return { ok: false as const, code: 403, message: '跨店调货需城市经理 / 供应链计划 / 管理员权限' }
  const now = new Date().toISOString()
  if (action === 'reject') {
    const generated = await db.query<{ id: string }>('SELECT id FROM tasks WHERE issue_id=? AND tenant_id=?', [issueId, user.tenantId])
    if (generated.length) return { ok: false as const, code: 400, message: '该预警已生成任务，驳回前请先撤销任务' }
    await db.execute('UPDATE issues SET status=? WHERE id=? AND tenant_id=?', ['rejected', issueId, user.tenantId])
    await audit(user, 'issue.reject', issueId)
    return { ok: true as const, status: 'rejected' as const }
  }
  const existing = await db.query<{ id: string }>('SELECT id FROM tasks WHERE issue_id=? AND tenant_id=?', [issueId, user.tenantId])
  if (existing.length) {
    return { ok: true as const, status: 'confirmed' as const, taskGenerated: false, taskId: String(existing[0].id) }
  }
  const taskId = crypto.randomUUID()
  try {
    await db.transaction(async (tx) => {
      await tx.execute(`INSERT INTO tasks(id,tenant_id,issue_id,solution_id,status,approver_id,approver_name,created_at,updated_at,receipt_refs)
        VALUES(?,?,?,?,?,?,?,?,?,?)`, [taskId, user.tenantId, issueId, solutionId, 'approved', user.id, user.name, now, now, '[]'])
      await tx.execute('UPDATE issues SET status=? WHERE id=? AND tenant_id=?', ['confirmed', issueId, user.tenantId])
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/UNIQUE constraint failed|duplicate key value/i.test(message)) {
      const rows = await db.query<{ id: string }>('SELECT id FROM tasks WHERE issue_id=? AND tenant_id=?', [issueId, user.tenantId])
      if (rows.length) {
        return { ok: true as const, status: 'confirmed' as const, taskGenerated: false, taskId: String(rows[0].id) }
      }
    }
    throw error
  }
  await audit(user, 'issue.confirm', `${issueId}/${solutionId}`)
  return { ok: true as const, status: 'confirmed' as const, taskGenerated: true, taskId }
}

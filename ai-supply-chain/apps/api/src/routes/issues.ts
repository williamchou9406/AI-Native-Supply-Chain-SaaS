import { Router } from 'express'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { db } from '../db'
import { ok, fail } from '../http'
import { authMiddleware, canConfirmCrossStore } from '../middleware/auth'
import { audit } from '../modules/audit/auditService'
import { getIssue, listIssues } from '../modules/domain/issueService'
import { resolveScope, withinScope } from '../modules/auth/scopeService'

export const issuesRouter = Router()
issuesRouter.use(authMiddleware)

function rowToIssue(value: unknown) {
  const r = value as Record<string, unknown>
  return {
    id: r.id, level: r.level, title: r.title, description: r.description,
    metrics: JSON.parse(r.metrics as string), rootCause: r.root_cause,
    confidence: r.confidence, detectedAt: r.detected_at, status: r.status,
    ruleVersion: r.rule_version, locationId: r.location_id, skuId: r.sku_id,
    ruleSource: 'deterministic-calculation', synthetic: r.synthetic === 1,
  }
}

issuesRouter.get('/', async (req, res) => {
  const status = (req.query.status as string) || 'open'
  const scope = await resolveScope(req.user!)
  const rows = await listIssues(req.user!.tenantId, 20, scope.locationIds, status)
  ok(res, rows.map(rowToIssue))
})

async function loadScopedIssue(req: Request, res: Response) {
  const issue = await getIssue(req.user!.tenantId, req.params.id as string)
  const scope = await resolveScope(req.user!)
  if (!issue || !withinScope(scope, issue.location_id)) {
    fail(res, 404, '预警不存在或超出当前权限范围')
    return null
  }
  return { issue, scope }
}

issuesRouter.get('/:id', async (req, res) => {
  const loaded = await loadScopedIssue(req, res)
  if (loaded) ok(res, rowToIssue(loaded.issue as unknown as Record<string, unknown>))
})

issuesRouter.get('/:id/solutions', async (req, res) => {
  const loaded = await loadScopedIssue(req, res)
  if (!loaded) return
  const rows = await db.query('SELECT * FROM solutions WHERE issue_id=? ORDER BY kind DESC', [req.params.id])
  ok(res, rows.map((s) => ({
    id: s.id, kind: s.kind, title: s.title, description: s.description, eta: s.eta,
    quantities: JSON.parse(s.quantities as string), synthetic: s.synthetic === 1,
  })))
})

const confirmSchema = z.object({ solutionId: z.string().min(1), action: z.enum(['confirm', 'reject']) })

issuesRouter.post('/:id/confirm', async (req, res) => {
  const parsed = confirmSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }

  const issueRows = await db.query('SELECT * FROM issues WHERE id=? AND tenant_id=?', [req.params.id, req.user!.tenantId])
  if (issueRows.length === 0) { fail(res, 404, '预警不存在'); return }
  const scope = await resolveScope(req.user!)
  if (!withinScope(scope, String(issueRows[0].location_id))) { fail(res, 403, '超出当前数据权限范围'); return }

  // ABAC：跨店调货（方案含 from≠to）要求城市经理及以上；方案必须归属当前预警
  const solRows = await db.query('SELECT * FROM solutions WHERE id=? AND issue_id=?', [parsed.data.solutionId, req.params.id])
  if (solRows.length === 0) { fail(res, 404, '方案不存在或不属于该预警'); return }
  const quantities = JSON.parse(solRows[0].quantities as string) as { from: string; to: string }[]
  const crossStore = quantities.some((q) => q.from !== q.to && q.from)
  if (crossStore && !canConfirmCrossStore(req.user!)) {
    fail(res, 403, '跨店调货需城市经理 / 供应链计划 / 管理员权限'); return
  }

  if (parsed.data.action === 'reject') {
    await db.execute('UPDATE issues SET status=? WHERE id=?', ['rejected', req.params.id])
    await audit(req.user!, 'issue.reject', req.params.id)
    ok(res, { status: 'rejected' }); return
  }

  const now = new Date().toISOString()
  await db.execute(`INSERT INTO tasks(id,tenant_id,issue_id,solution_id,status,approver_id,approver_name,created_at,updated_at,receipt_refs)
    VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), req.user!.tenantId, req.params.id, parsed.data.solutionId,
    'approved', req.user!.id, req.user!.name, now, now, '[]'])
  await db.execute('UPDATE issues SET status=? WHERE id=?', ['confirmed', req.params.id])
  await audit(req.user!, 'issue.confirm', `${req.params.id}/${parsed.data.solutionId}`)
  ok(res, { status: 'confirmed', taskGenerated: true })
})

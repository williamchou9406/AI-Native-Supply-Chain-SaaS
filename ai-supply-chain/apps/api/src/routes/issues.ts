import { Router } from 'express'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { db } from '../db'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { confirmIssue, getIssue, listIssues } from '../modules/domain/issueService'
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
    ruleSource: 'deterministic-calculation', synthetic: r.synthetic === 1 || r.synthetic === true,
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

  const result = await confirmIssue(req.user!, req.params.id as string, parsed.data.solutionId, parsed.data.action)
  if (!result.ok) { fail(res, result.code, result.message); return }
  const data = 'taskId' in result
    ? { status: result.status, taskGenerated: result.taskGenerated, taskId: result.taskId }
    : { status: result.status }
  ok(res, data)
})

import { Router } from 'express'
import { db } from '../db'
import { ok } from '../http'
import { authMiddleware, requireRole } from '../middleware/auth'

export const auditRouter = Router()
auditRouter.use(authMiddleware)

auditRouter.get('/', requireRole('系统管理员', '供应链计划'), async (req, res) => {
  const rows = await db.query('SELECT * FROM audit_records WHERE tenant_id=? ORDER BY occurred_at DESC LIMIT 100', [req.user!.tenantId])
  ok(res, rows.map((r) => ({
    id: r.id, actor: r.actor, action: r.action, target: r.target, occurredAt: r.occurred_at,
  })))
})

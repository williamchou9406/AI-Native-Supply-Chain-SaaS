import { Router } from 'express'
import { db } from '../db'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { resolveScope, type ScopeInfo } from '../modules/auth/scopeService'
import { normalizeShipmentItems } from './catalog'

export const shipmentsRouter = Router()
shipmentsRouter.use(authMiddleware)

function scopeClause(scope: ScopeInfo): { sql: string; params: string[] } {
  if (scope.allLocations) return { sql: '', params: [] }
  if (!scope.locationNames.length) return { sql: ' AND 1=0', params: [] }
  const slots = scope.locationNames.map(() => '?').join(',')
  return { sql: ` AND ((from_loc IN (${slots})) OR (to_loc IN (${slots})))`, params: [...scope.locationNames, ...scope.locationNames] }
}

function toShipment(r: Record<string, unknown>) {
  const items = normalizeShipmentItems(String(r.items || '[]'), {
    sku: String(r.sku || ''), quantity: Number(r.quantity || 0), temperature: r.temperature === null || r.temperature === undefined ? null : Number(r.temperature),
  })
  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0)
  return {
    id: r.id, code: r.code, from: r.from_loc, to: r.to_loc, sku: r.sku,
    quantity: totalQuantity || r.quantity, progress: r.progress, eta: r.eta, status: r.status,
    temperature: r.temperature, checkpoints: JSON.parse(r.checkpoints as string),
    items, itemCount: items.length, totalQuantity: totalQuantity || Number(r.quantity || 0),
    synthetic: r.synthetic === 1,
  }
}

shipmentsRouter.get('/', async (req, res) => {
  const filter = scopeClause(await resolveScope(req.user!))
  const rows = await db.query(`SELECT * FROM shipments WHERE tenant_id=?${filter.sql} ORDER BY code`,
    [req.user!.tenantId, ...filter.params])
  ok(res, rows.map(toShipment))
})

shipmentsRouter.get('/:id', async (req, res) => {
  const filter = scopeClause(await resolveScope(req.user!))
  const rows = await db.query(`SELECT * FROM shipments WHERE id=? AND tenant_id=?${filter.sql}`,
    [req.params.id, req.user!.tenantId, ...filter.params])
  if (rows.length === 0) { fail(res, 404, '运单不存在或超出数据范围'); return }
  ok(res, toShipment(rows[0]))
})

shipmentsRouter.get('/code/:code', async (req, res) => {
  const filter = scopeClause(await resolveScope(req.user!))
  const rows = await db.query(`SELECT * FROM shipments WHERE code=? AND tenant_id=?${filter.sql}`,
    [req.params.code, req.user!.tenantId, ...filter.params])
  if (rows.length === 0) { fail(res, 404, '运单不存在或超出数据范围'); return }
  ok(res, toShipment(rows[0]))
})

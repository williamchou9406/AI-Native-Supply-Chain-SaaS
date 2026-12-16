import { Router } from 'express'
import { db } from '../db'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'

export const shipmentsRouter = Router()
shipmentsRouter.use(authMiddleware)

function toShipment(r: Record<string, unknown>) {
  return {
    id: r.id, code: r.code, from: r.from_loc, to: r.to_loc, sku: r.sku,
    quantity: r.quantity, progress: r.progress, eta: r.eta, status: r.status,
    temperature: r.temperature, checkpoints: JSON.parse(r.checkpoints as string),
    synthetic: r.synthetic === 1,
  }
}

shipmentsRouter.get('/', async (req, res) => {
  const rows = await db.query('SELECT * FROM shipments WHERE tenant_id=? ORDER BY code', [req.user!.tenantId])
  ok(res, rows.map(toShipment))
})

shipmentsRouter.get('/:id', async (req, res) => {
  const rows = await db.query('SELECT * FROM shipments WHERE id=? AND tenant_id=?', [req.params.id, req.user!.tenantId])
  if (rows.length === 0) { fail(res, 404, '运单不存在'); return }
  ok(res, toShipment(rows[0]))
})

shipmentsRouter.get('/code/:code', async (req, res) => {
  const rows = await db.query('SELECT * FROM shipments WHERE code=? AND tenant_id=?', [req.params.code, req.user!.tenantId])
  if (rows.length === 0) { fail(res, 404, '运单不存在'); return }
  ok(res, toShipment(rows[0]))
})

import { Router } from 'express'
import { db } from '../db'
import { ok } from '../http'
import { authMiddleware } from '../middleware/auth'
import { resolveScope } from '../modules/auth/scopeService'
import {
  chain, defaultShipmentNote, goodsFlow, industries, permissionRows, plans, reconRows, sceneInfo, sceneOrder, shipmentNotes,
} from '../modules/catalog/catalogFixtures'

export const catalogRouter = Router()
catalogRouter.use(authMiddleware)

interface LocationRow { id: string; name: string; type: string }
interface SnapshotRow {
  id: string; location_id: string; location_name: string; location_type: string
  sku_id: string; sku_code: string; sku_name: string; unit: string
  quantity: number; available: number; locked: number; in_transit: number
  source: string; captured_at: string; synthetic: number
}
interface ShipmentRow {
  id: string; code: string; from_loc: string; to_loc: string; sku: string
  quantity: number; progress: number; eta: string; status: string
  temperature: number | null; checkpoints: string; synthetic: number
}

catalogRouter.get('/', async (req, res) => {
  const tenantId = req.user!.tenantId
  const scope = await resolveScope(req.user!)
  const allLocations = await db.query<LocationRow>(
    'SELECT id,name,type FROM locations WHERE tenant_id=? ORDER BY name', [tenantId],
  )
  const locations = allLocations.filter((row) => scope.allLocations || scope.locationIds.includes(row.id))
  const visibleIds = new Set(locations.map((row) => row.id))
  const visibleNames = new Set(locations.map((row) => row.name))
  const inScopeLocation = (id: string) => scope.allLocations || visibleIds.has(id)
  const inScopeName = (name: string) => scope.allLocations || visibleNames.has(name)

  const userRows = await db.query<{ id: string; name: string; role: string; scope: string }>(
    'SELECT id,name,role,scope FROM users WHERE tenant_id=? ORDER BY role,name', [tenantId],
  )
  const users = userRows.filter((row) => scope.allLocations
    || row.id === req.user!.id
    || [...visibleNames].some((name) => row.scope.includes(name)))

  const snapshotRows = await db.query<SnapshotRow>(
    `SELECT sn.id,sn.location_id,sn.quantity,sn.available,sn.locked,sn.in_transit,sn.source,sn.captured_at,sn.synthetic,
      sk.code AS sku_code,sk.name AS sku_name,sk.unit,l.name AS location_name,l.type AS location_type
     FROM snapshots sn
     JOIN skus sk ON sk.id=sn.sku_id
     JOIN locations l ON l.id=sn.location_id
     WHERE l.tenant_id=? ORDER BY l.name,sk.code`, [tenantId],
  )
  const goods = snapshotRows.filter((row) => inScopeLocation(row.location_id)).map((row) => ({
    id: row.id, locationId: row.location_id, locationName: row.location_name, locationType: row.location_type,
    skuId: row.sku_id, skuCode: row.sku_code, skuName: row.sku_name, unit: row.unit,
    quantity: row.quantity, available: row.available, locked: row.locked, inTransit: row.in_transit,
    source: row.source, capturedAt: row.captured_at, synthetic: row.synthetic === 1,
  }))

  const shipmentRows = await db.query<ShipmentRow>(
    'SELECT * FROM shipments WHERE tenant_id=? ORDER BY code', [tenantId],
  )
  const shipments = shipmentRows.filter((row) => inScopeName(row.from_loc) || inScopeName(row.to_loc)).map((row) => ({
    id: row.id, code: row.code, from: row.from_loc, to: row.to_loc, sku: row.sku,
    quantity: row.quantity, progress: row.progress, eta: row.eta, status: row.status,
    temperature: row.temperature,
    checkpoints: JSON.parse(row.checkpoints) as unknown[],
    note: shipmentNotes[row.code] || defaultShipmentNote,
    synthetic: row.synthetic === 1,
  }))

  const issueRows = await db.query<{ id: string; location_id: string; level: string; status: string }>(
    'SELECT id,location_id,level,status FROM issues WHERE tenant_id=?', [tenantId],
  )
  const taskRows = await db.query<{ id: string; issue_id: string; status: string }>(
    'SELECT id,issue_id,status FROM tasks WHERE tenant_id=?', [tenantId],
  )
  const visibleIssueIds = new Set(issueRows.filter((row) => inScopeLocation(row.location_id)).map((row) => row.id))
  const issues = issueRows.filter((row) => visibleIssueIds.has(row.id))
  const tasks = taskRows.filter((row) => visibleIssueIds.has(row.issue_id))

  const venues = locations.map((location) => {
    const rows = goods.filter((row) => row.locationId === location.id)
    const total = rows.reduce((sum, row) => sum + row.quantity, 0)
    const available = rows.reduce((sum, row) => sum + row.available, 0)
    const relatedShipments = shipments.filter((row) => row.from === location.name || row.to === location.name)
    const shelf = Array.from({ length: 16 }, (_, index) => {
      const factor = 0.55 + ((index * 7) % 9) / 10
      return Math.max(0, Math.round((total / Math.max(rows.length, 1)) * factor))
    })
    return {
      id: location.id, name: location.name, type: location.type,
      occupancy: total ? `${Math.min(99, Math.round(total / 3))}%` : '0%',
      batches: String(rows.length),
      pending: `0 / ${rows.length}`,
      trucks: String(relatedShipments.length),
      total, available, shelf,
      zones: ['常温区 A', '常温区 B', '冷藏区 C', '冷冻区 D'],
      synthetic: rows.some((row) => row.synthetic),
    }
  })

  ok(res, {
    source: '权限内数据库', generatedAt: new Date().toISOString(),
    synthetic: goods.some((row) => row.synthetic) || shipments.some((row) => row.synthetic),
    locations, users, goods, shipments, issues, tasks, venues,
    chain, reconRows, goodsFlow, sceneInfo, sceneOrder, industries, plans, permissionRows,
    shipmentNotes,
  })
})

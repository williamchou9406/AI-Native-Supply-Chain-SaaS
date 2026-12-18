import { Router } from 'express'
import { db } from '../db'
import { ok } from '../http'
import { authMiddleware, requirePermission } from '../middleware/auth'
import { resolveScope, withinCategoryScope } from '../modules/auth/scopeService'
import { maskForScope } from '../modules/auth/fieldMasking'
import { buildVenueLayout } from '../modules/venue/venueLayout'
import {
  chain, defaultShipmentNote, goodsFlow, industries, permissionRows, plans, reconRows, sceneInfo, sceneOrder, sceneGroups, shipmentNotes,
} from '../modules/catalog/catalogFixtures'

export const catalogRouter = Router()
catalogRouter.use(authMiddleware)

interface LocationRow { id: string; name: string; type: string; code: string | null; area: number | null; temp_zones: string; industry: string; staff_count: number }
interface SnapshotRow {
  id: string; location_id: string; location_name: string; location_type: string
  sku_id: string; sku_code: string; sku_name: string; unit: string
  sku_category: string; purchase_cost: number | null; supplier_quote: number | null; contract_price: number | null
  sku_temp_zone: string; batch_code: string | null; expiry_at: string | null; stock_status: string
  quantity: number; available: number; locked: number; in_transit: number
  source: string; captured_at: string; synthetic: number
}
interface ShipmentRow {
  id: string; code: string; from_loc: string; to_loc: string; sku: string
  quantity: number; progress: number; eta: string; status: string
  temperature: number | null; checkpoints: string; items: string; synthetic: number
}

export interface ShipmentItemView {
  skuCode: string; skuName: string; category: string; quantity: number; unit: string
  tempZone: string; temperature: number | null
}

export function normalizeShipmentItems(rawItems: string, fallback: { sku: string; quantity: number; temperature: number | null }): ShipmentItemView[] {
  try {
    const parsed = JSON.parse(rawItems || '[]')
    if (Array.isArray(parsed) && parsed.length) {
      return parsed.map((item) => {
        const row = item as Record<string, unknown>
        return {
          skuCode: String(row.skuCode ?? ''), skuName: String(row.skuName ?? row.sku ?? '商品'),
          category: String(row.category ?? ''), quantity: Number(row.quantity ?? 0), unit: String(row.unit ?? '件'),
          tempZone: String(row.tempZone ?? ''), temperature: row.temperature === null || row.temperature === undefined ? null : Number(row.temperature),
        }
      })
    }
  } catch { /* 兼容旧数据回退单商品 */ }
  return [{ skuCode: '', skuName: fallback.sku || '商品', category: '', quantity: Number(fallback.quantity || 0), unit: '件', tempZone: '', temperature: fallback.temperature }]
}

catalogRouter.get('/', requirePermission('goods.view'), async (req, res) => {
  const tenantId = req.user!.tenantId
  const scope = await resolveScope(req.user!)
  const allLocations = await db.query<LocationRow>(
    'SELECT id,name,type,code,area,temp_zones,industry,staff_count FROM locations WHERE tenant_id=? ORDER BY name', [tenantId],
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
      sk.code AS sku_code,sk.name AS sku_name,sk.unit,sk.category AS sku_category,
      sk.purchase_cost,sk.supplier_quote,sk.contract_price,sk.temp_zone AS sku_temp_zone,
      b.code AS batch_code,b.expiry_at,sn.stock_status,l.name AS location_name,l.type AS location_type
     FROM snapshots sn
     JOIN skus sk ON sk.id=sn.sku_id
     JOIN locations l ON l.id=sn.location_id
     LEFT JOIN batches b ON b.id=sn.batch_id
     WHERE l.tenant_id=? ORDER BY l.name,sk.code`, [tenantId],
  )
  const goods = snapshotRows
    .filter((row) => inScopeLocation(row.location_id) && withinCategoryScope(scope, row.sku_category))
    .map((row) => ({
      id: row.id, locationId: row.location_id, locationName: row.location_name, locationType: row.location_type,
      skuId: row.sku_id, skuCode: row.sku_code, skuName: row.sku_name, unit: row.unit, category: row.sku_category,
      tempZone: row.sku_temp_zone, batchCode: row.batch_code || '', expiryAt: row.expiry_at || null,
      purchase_cost: row.purchase_cost, supplier_quote: row.supplier_quote, contract_price: row.contract_price,
      quantity: row.quantity, available: row.available, locked: row.locked, inTransit: row.in_transit,
      stockStatus: row.stock_status,
      source: row.source, capturedAt: row.captured_at, synthetic: row.synthetic === 1,
    }))
  const visibleGoods = maskForScope(scope, goods)

  const shipmentRows = await db.query<ShipmentRow>(
    'SELECT * FROM shipments WHERE tenant_id=? ORDER BY code', [tenantId],
  )
  const shipments = shipmentRows.filter((row) => inScopeName(row.from_loc) || inScopeName(row.to_loc)).map((row) => {
    const items = normalizeShipmentItems(row.items, { sku: row.sku, quantity: row.quantity, temperature: row.temperature })
    const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0)
    return {
      id: row.id, code: row.code, from: row.from_loc, to: row.to_loc, sku: row.sku,
      quantity: totalQuantity || row.quantity, progress: row.progress, eta: row.eta, status: row.status,
      temperature: row.temperature,
      checkpoints: JSON.parse(row.checkpoints) as unknown[],
      items, itemCount: items.length, totalQuantity: totalQuantity || row.quantity,
      note: shipmentNotes[row.code] || defaultShipmentNote,
      synthetic: row.synthetic === 1,
    }
  })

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
    const rows = visibleGoods.filter((row) => row.locationId === location.id)
    const relatedShipments = shipments.filter((row) => row.from === location.name || row.to === location.name)
    const layout = buildVenueLayout(location.temp_zones, rows.map((row) => ({
      id: row.id, skuCode: row.skuCode, skuName: row.skuName, category: row.category, unit: row.unit,
      tempZone: row.tempZone || '', quantity: Number(row.quantity) || 0, available: Number(row.available) || 0,
      locked: Number(row.locked) || 0, inTransit: Number(row.inTransit) || 0, source: row.source,
      batchCode: row.batchCode || '', expiryAt: row.expiryAt || null, stockStatus: row.stockStatus || '可售',
    })))
    return {
      id: location.id, name: location.name, type: location.type, code: location.code || '', area: Number(location.area) || 0,
      industry: location.industry || '', tempZones: layout.zones.map((zone) => zone.tempZone),
      occupancy: `${layout.occupancyPct}%`, occupancyPct: layout.occupancyPct,
      batches: String(layout.snapshotCount), snapshotCount: layout.snapshotCount,
      pending: `${layout.pendingRows} / ${layout.snapshotCount}`, pendingRows: layout.pendingRows,
      pendingDetail: layout.pendingRowsDetail.map((row) => ({ skuCode: row.skuCode, skuName: row.skuName, quantity: row.quantity, available: row.available, locked: row.locked, expiryAt: row.expiryAt })),
      trucks: String(relatedShipments.length), shipmentCount: relatedShipments.length,
      total: layout.total, available: layout.available, capacity: layout.capacity,
      lowStockCount: layout.lowStockCount, outOfStockCount: layout.outOfStockCount, expiringCount: layout.expiringCount,
      shelf: layout.shelf, zones: layout.zones,
      synthetic: rows.some((row) => row.synthetic),
    }
  })

  ok(res, {
    source: '权限内数据库', generatedAt: new Date().toISOString(),
    synthetic: goods.some((row) => row.synthetic) || shipments.some((row) => row.synthetic),
    locations, users, goods: visibleGoods, shipments, issues, tasks, venues,
    chain, reconRows, goodsFlow, sceneInfo, sceneOrder, sceneGroups, industries, plans, permissionRows,
    shipmentNotes,
  })
})

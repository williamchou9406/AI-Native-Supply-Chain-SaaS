export interface VenueRow {
  id: string
  skuCode: string
  skuName: string
  category: string
  unit: string
  tempZone: string
  quantity: number
  available: number
  locked: number
  inTransit: number
  source: string
  batchCode: string
  expiryAt: string | null
  stockStatus: string
}

export interface VenueShelfSku {
  skuCode: string
  skuName: string
  category: string
  unit: string
  quantity: number
  available: number
  locked: number
  batchCode: string
  expiryAt: string | null
}

export interface VenueShelf {
  id: string
  code: string
  zoneId: string
  capacity: number
  quantity: number
  available: number
  status: 'normal' | 'low' | 'out'
  fifo: boolean
  skus: VenueShelfSku[]
}

export interface VenueZonePosition {
  /** 区域在平面图中的相对位置：由场地来源 temp_zones 顺序推导（1 起始）。 */
  col: number
  row: number
  colSpan: number
  rowSpan: number
}

export interface VenueZone {
  id: string
  name: string
  tempZone: string
  code: string
  capacity: number
  quantity: number
  available: number
  position: VenueZonePosition
  shelves: VenueShelf[]
}

export interface VenueLayout {
  zones: VenueZone[]
  shelf: number[]
  total: number
  available: number
  capacity: number
  occupancyPct: number
  snapshotCount: number
  pendingRows: number
  lowStockCount: number
  outOfStockCount: number
  expiringCount: number
  pendingRowsDetail: VenueRow[]
  lowStockRows: VenueRow[]
}

const ZONE_CODES: Record<string, string> = { 常温: 'A', 冷藏: 'C', 冷冻: 'D' }
const ISO_DAY = 86_400_000

function normalizeZone(value: string, zones: string[]): string {
  const raw = String(value || '').trim()
  if (raw && zones.some((zone) => raw.includes(zone) || zone.includes(raw))) {
    return zones.find((zone) => raw.includes(zone) || zone.includes(raw)) || zones[0]
  }
  return zones.includes('常温') ? '常温' : zones[0] || '常温'
}

function daysUntil(date: string | null): number | null {
  if (!date) return null
  const target = Date.parse(`${date.slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(target)) return null
  const now = new Date()
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((target - today) / ISO_DAY)
}

/** 生成场地分区/货架布局与真实口径指标；保证货架数量之和等于场地总量。 */
export function buildVenueLayout(tempZonesRaw: string, rows: VenueRow[]): VenueLayout {
  let parsedZones: string[] = []
  try {
    const parsed = JSON.parse(tempZonesRaw || '[]')
    if (Array.isArray(parsed)) parsedZones = parsed.map(String).map((item) => item.replace(/区$/, '')).filter(Boolean)
  } catch { parsedZones = [] }
  if (!parsedZones.length) parsedZones = ['常温', '冷藏', '冷冻']
  const zonesOrder = [...new Set(parsedZones)]

  // 最早到期批次优先标记 FIFO 货架
  const sortedByExpiry = [...rows].filter((row) => row.expiryAt).sort((a, b) => String(a.expiryAt).localeCompare(String(b.expiryAt)))
  const fifoRowId = sortedByExpiry[0]?.id

  // 平面图位置严格按场地来源温区顺序分配：1/2 个温区并排；3 个温区呈 2×2 网格（空位由收货区补齐）；4 个温区 2×2；更多温区按 3 列顺延。
  const positionOf = (index: number): VenueZonePosition => {
    const count = zonesOrder.length
    if (count <= 1) return { col: 1, row: 1, colSpan: 1, rowSpan: 1 }
    if (count === 2) return { col: index + 1, row: 1, colSpan: 1, rowSpan: 1 }
    if (count <= 4) return { col: (index % 2) + 1, row: Math.floor(index / 2) + 1, colSpan: 1, rowSpan: 1 }
    return { col: (index % 3) + 1, row: Math.floor(index / 3) + 1, colSpan: 1, rowSpan: 1 }
  }
  const zones: VenueZone[] = zonesOrder.map((tempZone, zoneIndex) => {
    const zoneRows = rows.filter((row) => normalizeZone(row.tempZone, zonesOrder) === tempZone)
    const shelfCount = Math.max(1, Math.min(4, zoneRows.length))
    const shelves: VenueShelf[] = Array.from({ length: shelfCount }, (_, index) => {
      const code = `${ZONE_CODES[tempZone] || 'A'}-${String(index + 1).padStart(2, '0')}`
      const shelfRows = zoneRows.filter((_, rowIndex) => rowIndex % shelfCount === index)
      const quantity = shelfRows.reduce((sum, row) => sum + row.quantity, 0)
      const available = shelfRows.reduce((sum, row) => sum + row.available, 0)
      const capacity = quantity > 0 ? Math.max(20, Math.ceil(quantity / 0.78 / 10) * 10) : 40
      const ratio = capacity > 0 ? quantity / capacity : 0
      const status: VenueShelf['status'] = quantity <= 0 ? 'out' : ratio < 0.35 ? 'low' : 'normal'
      return {
        id: `${tempZone}-${index + 1}`,
        code, zoneId: tempZone, capacity, quantity, available, status,
        fifo: Boolean(fifoRowId && shelfRows.some((row) => row.id === fifoRowId)),
        skus: shelfRows.map((row) => ({
          skuCode: row.skuCode, skuName: row.skuName, category: row.category, unit: row.unit,
          quantity: row.quantity, available: row.available, locked: row.locked,
          batchCode: row.batchCode, expiryAt: row.expiryAt,
        })),
      }
    })
    const zoneCapacity = shelves.reduce((sum, shelf) => sum + shelf.capacity, 0)
    return {
      id: tempZone, name: `${tempZone}区`, tempZone, code: ZONE_CODES[tempZone] || 'A',
      capacity: zoneCapacity,
      quantity: shelves.reduce((sum, shelf) => sum + shelf.quantity, 0),
      available: shelves.reduce((sum, shelf) => sum + shelf.available, 0),
      position: positionOf(zoneIndex),
      shelves,
    }
  })

  const capacity = zones.reduce((sum, zone) => sum + zone.capacity, 0)
  const total = zones.reduce((sum, zone) => sum + zone.quantity, 0)
  const available = zones.reduce((sum, zone) => sum + zone.available, 0)
  const occupancyPct = capacity > 0 ? Math.min(100, Math.round((total / capacity) * 100)) : 0
  const expiringRows = rows.filter((row) => {
    const days = daysUntil(row.expiryAt)
    return days !== null && days <= 7
  })
  const lowStockRows = rows.filter((row) => row.available > 0 && row.available <= Math.max(5, row.quantity * 0.3) || row.locked > 0)
  const pendingRowsDetail = rows.filter((row) => row.locked > 0 || row.stockStatus !== '可售' || expiringRows.includes(row))
  const outOfStockCount = rows.filter((row) => row.quantity <= 0 || row.available <= 0).length

  return {
    zones,
    shelf: zones.flatMap((zone) => zone.shelves.map((shelf) => shelf.quantity)),
    total, available, capacity, occupancyPct,
    snapshotCount: rows.length,
    pendingRows: pendingRowsDetail.length,
    lowStockCount: lowStockRows.length,
    outOfStockCount,
    expiringCount: expiringRows.length,
    pendingRowsDetail,
    lowStockRows,
  }
}

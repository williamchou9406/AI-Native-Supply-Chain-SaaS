import { api } from './client'

export interface CatalogLocation { id: string; name: string; type: string }

export interface CatalogGood {
  id: string; locationId: string; locationName: string; locationType: string
  skuId: string; skuCode: string; skuName: string; unit: string; category: string
  tempZone: string; batchCode: string; expiryAt: string | null
  quantity: number; available: number; locked: number; inTransit: number
  stockStatus?: string; source: string; capturedAt: string; synthetic: boolean
}

export interface ShipmentItem {
  skuCode: string; skuName: string; category: string; quantity: number; unit: string
  tempZone: string; temperature: number | null
}

export interface CatalogShipment {
  id: string; code: string; from: string; to: string; sku: string
  quantity: number; progress: number; eta: string; status: string
  temperature: number | null; checkpoints: unknown[]; note: string; synthetic: boolean
  items: ShipmentItem[]; itemCount: number; totalQuantity: number
}

export interface VenueShelfSku {
  skuCode: string; skuName: string; category: string; unit: string
  quantity: number; available: number; locked: number; batchCode: string; expiryAt: string | null
}

export interface VenueShelf {
  id: string; code: string; zoneId: string; capacity: number; quantity: number; available: number
  status: 'normal' | 'low' | 'out'; fifo: boolean; skus: VenueShelfSku[]
}

export interface VenueZonePosition { col: number; row: number; colSpan: number; rowSpan: number }

export interface VenueZone {
  id: string; name: string; tempZone: string; code: string
  capacity: number; quantity: number; available: number
  position?: VenueZonePosition; shelves: VenueShelf[]
}

export interface VenuePendingRow {
  skuCode: string; skuName: string; quantity: number; available: number; locked: number; expiryAt: string | null
}

export interface CatalogVenue {
  id: string; name: string; type: string; code: string; area: number; industry: string
  tempZones: string[]
  occupancy: string; occupancyPct: number
  batches: string; snapshotCount: number
  pending: string; pendingRows: number; pendingDetail: VenuePendingRow[]
  trucks: string; shipmentCount: number
  total: number; available: number; capacity: number
  lowStockCount: number; outOfStockCount: number; expiringCount: number
  shelf: number[]; zones: VenueZone[]; synthetic: boolean
}

export interface CatalogUser { id: string; name: string; role: string; scope: string }
export interface CatalogIssue { id: string; location_id: string; level: string; status: string }
export interface CatalogTask { id: string; issue_id: string; status: string }

export interface IndustryTemplate {
  id: string; name: string; desc: string; focus: string
  people: string; field: string; goods: string; logistics: string; risk: string; execution: string; sla: string
}

export interface CatalogBundle {
  source: string; generatedAt: string; synthetic: boolean
  locations: CatalogLocation[]; users: CatalogUser[]; goods: CatalogGood[]
  shipments: CatalogShipment[]; issues: CatalogIssue[]; tasks: CatalogTask[]; venues: CatalogVenue[]
  chain: [string, string, string, string][]
  reconRows: [string, string, string, string, string, string][]
  goodsFlow: [string, string, string, string, string][]
  sceneInfo: Record<string, [string, string, string, string[]]>
  sceneOrder: string[]
  sceneGroups?: Array<{ month: number; label: string; scenes: string[] }>
  industries: IndustryTemplate[]
  plans: [string, string, string, string, string, string, string[]][]
  permissionRows: [string, string, string, string, string, string][]
  shipmentNotes: Record<string, string>
}

export function getCatalog() { return api<CatalogBundle>('/api/catalog') }

import { api } from './client'

export interface CatalogLocation { id: string; name: string; type: string }

export interface CatalogGood {
  id: string; locationId: string; locationName: string; locationType: string
  skuId: string; skuCode: string; skuName: string; unit: string
  quantity: number; available: number; locked: number; inTransit: number
  source: string; capturedAt: string; synthetic: boolean
}

export interface CatalogShipment {
  id: string; code: string; from: string; to: string; sku: string
  quantity: number; progress: number; eta: string; status: string
  temperature: number | null; checkpoints: unknown[]; note: string; synthetic: boolean
}

export interface CatalogVenue {
  id: string; name: string; type: string; occupancy: string; batches: string
  pending: string; trucks: string; total: number; available: number
  shelf: number[]; zones: string[]; synthetic: boolean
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
  industries: IndustryTemplate[]
  plans: [string, string, string, string, string, string, string[]][]
  permissionRows: [string, string, string, string, string, string][]
  shipmentNotes: Record<string, string>
}

export function getCatalog() { return api<CatalogBundle>('/api/catalog') }

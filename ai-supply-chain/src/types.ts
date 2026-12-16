export type Metric = [label: string, value: string]
export type Solution = [kind: string, title: string, desc: string, eta: string]
export type Person = [name: string, state: string]

export interface Issue {
  id: number
  apiId?: string
  level: 'urgent' | 'mid' | 'low'
  badge: string
  title: string
  meta: string
  time: string
  diag: string
  metrics: Metric[]
  cause: string
  sols: Solution[]
  people: Person[]
  execText: string
}

export interface ChatMessage {
  id: number
  from: 'ai' | 'me'
  text: string
  source?: string
}

export interface VenueData {
  occ: string
  batches: string
  pending: string
  trucks: string
  shelf: number[]
  zones: string[]
}

export interface GoodsItem {
  icon: string
  name: string
  sku: string
  a: string
  b: string
  c: string
  d: string
  stat: string
  cl: string
}

export interface GoodsSide {
  url: string
  kpi: [string, string, string, string][]
  items: GoodsItem[]
}

export interface Shipment {
  name: string
  rows: [string, string, string][]
  note: string
}

export type ScreenId = 'login' | 'home' | 'plan' | 'ren' | 'chang' | 'huo' | 'logi' | 'settings'

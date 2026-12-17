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
  confidence?: number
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

export type ScreenId = 'login' | 'home' | 'plan' | 'ren' | 'chang' | 'huo' | 'logi' | 'settings' | 'expiry' | 'insights' | 'ops'

export type HumanState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'executing' | 'error'

export interface AvatarConfig {
  name: string
  presetId: string
  assetType: 'glb' | 'vrm'
  primaryColor: string
  accentColor: string
  hairColor: string
  outfitColor: string
  accessory: 'badge' | 'glowRing' | 'headset' | 'none'
  expressionSet: string[]
  voiceEnabled: boolean
  persona: 'professional' | 'warm' | 'playful' | 'witty'
}

export type TaskCardPriority = 'urgent' | 'high' | 'mid' | 'low'
export type TaskCardKind = 'issue' | 'task' | 'expiry' | 'finance' | 'memory' | 'inspection'
export type TaskCardStatus = 'pending' | 'running' | 'awaiting_confirm' | 'done' | 'failed'

/** 主动型 Agent 的任务卡：登录后按优先级呈现，点击即触发执行。 */
export interface AgentTaskCard {
  id: string
  kind: TaskCardKind
  priority: TaskCardPriority
  priorityLabel: string
  title: string
  summary: string
  suggestion: string
  impact?: string
  locationId?: string
  locationName?: string
  source: string
  prompt: string
  status: TaskCardStatus
  confirmationId?: string
}

export interface AgentMessage {
  id: string
  from: 'me' | 'ai'
  text: string
  source?: string
  reasoning?: string[]
  toolCalls?: { id: string; name: string; risk: string; argsSummary: string; status: string; result?: string }[]
  plans?: PlanView[]
  confirmation?: { id: string; title: string; message: string; argsSummary: string; planId?: string; stage?: 'plan' | 'execute' | 'revision'; checklist?: import('./contracts').ConfirmationChecklistItem[] }
  taskCards?: AgentTaskCard[]
}

export interface InsightCard {
  id: string
  kind: 'risk' | 'expiry' | 'stock' | 'logistics' | 'finance' | 'demand' | 'coverage'
  title: string
  signal: string
  prediction: string
  suggestion: string
  confidence: number
  priority: 'urgent' | 'high' | 'mid' | 'low'
  locationId: string
  locationName: string
  prompt: string
  synthetic: boolean
}

export interface PlanView {
  planId: string
  scenario: string
  status: string
  items: { id: string; title: string; action: string; risk: string; status: string; progress: number; result?: string; screen?: string; navLabel?: string; currentValue?: string; suggestion?: string; evidence?: string; edited?: boolean; fieldType?: 'fixed' | 'select' | 'number' | 'text'; options?: string[]; unit?: string }[]
}

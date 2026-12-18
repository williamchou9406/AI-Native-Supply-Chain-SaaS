import { api, getToken } from './client'

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:3001'

export interface ShiftWindow { id: string; label: string; hours: string; traffic: number; focus: string; recommendedStaffRatio?: number }
export interface HolidayPhase {
  id: 'pre' | 'peak' | 'post'
  name: string
  label: string
  trafficLevel: string
  demandMultiplier: number
  horizonDays: number
  preparation: string
  focus: string
  marketingThemes: string[]
  staffingNote: string
}
export interface PlanningContext {
  date: string; time: string; asOf: string; timezone: string
  phase: HolidayPhase
  phases: HolidayPhase[]
  shiftWindows: ShiftWindow[]
  peakWindow: ShiftWindow
  industries: Array<{ id: string; name: string; desc: string; focusCategories: string[]; businessNeed: string }>
}
export interface PlanningRisk {
  id: string; type: string; typeLabel: string; severity: 'urgent' | 'high' | 'mid' | 'low'; severityLabel: string
  title: string; locationId: string; locationName: string; skuCode?: string; skuName?: string
  signal: string; prediction: string; suggestion: string; basis: string; confidence: number; slot?: string; synthetic: boolean
}
export interface PlanningEditableParam {
  key: string; label: string; value: number; unit: string; min: number; max: number; step: number
  confidenceImpact: number; feasibilityImpact: number; source: '行业标准' | '用户历史' | '实时数据'; description: string
}
export interface PlanPillar {
  key: 'ren' | 'chang' | 'huo'; title: string; current: string; target: string; gap: string; gapValue: number
  allocation: string[]; steps: string[]
}
export interface PlanningPlanRisk { level: 'high' | 'mid' | 'low'; label: string; description: string }
export interface PlanningTaskItem {
  id: string; title: string; pillar: 'ren' | 'chang' | 'huo' | 'risk'; ownerRole: string; sla: string
  priority: 'P0' | 'P1' | 'P2'; qtyParam?: string; qtyUnit?: string; detail?: string
}
export interface PlanningPlan {
  planId: string; riskId: string; forRisk: string; kind: 'recommended' | 'alternative'; title: string
  steps: string[]; expectedImpact: string; ownerRole: string; sla: string
  quantities: { skuCode?: string; skuName?: string; qty: number; unit: string; from?: string; to?: string }[]
  basis: string; status: string; synthetic: boolean
  confidence?: number; baseConfidence?: number; feasibility?: number; baseFeasibility?: number
  feasibilityLabel?: string; risks?: PlanningPlanRisk[]; editableParams?: PlanningEditableParam[]
  pillars?: PlanPillar[]; tasks?: PlanningTaskItem[]; planType?: 'steady' | 'cost' | 'experience'
}
export interface PlanningSceneProbability {
  score: number; level: '高' | '中' | '低'; label: string
  factors: Array<{ key: string; label: string; score: number; detail: string }>
}
export interface PlanningBattlePlan {
  plans: PlanningPlan[]; bestPlan: PlanningPlan; alternatives: PlanningPlan[]
  pillars: PlanPillar[]; tasks: PlanningTaskItem[]
  parameterSources: { standardKeys: string[]; userOverrideKeys: string[]; realtimeKeys: string[]; updatedAt?: string; userHistory: boolean }
}
export interface PlanningParamsView {
  industry: string
  standard: Record<string, number>
  user: Record<string, number>
  merged: Record<string, number>
  updatedAt?: string
  sources: Record<string, '行业标准' | '用户历史'>
}
export interface PlanningOverview {
  source: string; synthetic: boolean; asOf: string; date: string
  industry: { id: string; name: string; desc: string; businessNeed: string }
  context: { date: string; time: string; timezone: string; phase: HolidayPhase; phases: HolidayPhase[]; shiftWindows: ShiftWindow[]; peakWindow: ShiftWindow }
  shifts: ShiftWindow[]
  marketing: { phase: string; phaseId: string; trafficLevel: string; themes: string[]; industryActions: string[] }
  people: Array<{ locationId: string; locationName: string; baseStaff: number; peakRecommended: number; slots: Array<{ slotId: string; label: string; hours: string; traffic: number; recommendedStaff: number; roles: string[] }> }>
  venues: Array<{ locationId: string; locationName: string; type: string; area: number; occupancyPct: number; snapshotRows: number; totalAvailable: number; peakSlot: string; suggestions: string[] }>
  goods: Array<{
    locationId: string; locationName: string; skuCode: string; skuName: string; category: string; unit: string
    quantity: number; available: number; locked: number; inTransit: number; businessDate: string; source: string
    avgDailySales: number | null; demandMultiplier: number; projectedDaily: number; horizonDays: number
    projectedDemand: number; gap: number; daysOfCover: number | null; expiryAt: string | null; expiryDays: number | null
    status: string; coldStart: boolean
  }>
  logistics: { total: number; anomalies: number; shipments: Array<{ id: string; code: string; from: string; to: string; sku: string; quantity: number; progress: number; eta: string; status: string; temperature: number | null }>; tips: string[] }
  risks: PlanningRisk[]
  plans: PlanningPlan[]
  scene: { name: string; month: number; level: string; description: string; date?: string } | null
  sceneProbability: PlanningSceneProbability
  parameterSources: { standardKeys: string[]; userOverrideKeys: string[]; realtimeKeys: string[]; updatedAt?: string; userHistory: boolean }
  battlePlan: PlanningBattlePlan
  summary: { locations: number; skus: number; snapshots: number; risks: number; urgentRisks: number; plans: number; phase: string; peakWindow: string }
}

export function getPlanningContext(options: { date?: string; phase?: string; time?: string } = {}) {
  const qs = new URLSearchParams()
  if (options.date) qs.set('date', options.date)
  if (options.phase) qs.set('phase', options.phase)
  if (options.time) qs.set('time', options.time)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return api<PlanningContext>(`/api/planning/context${suffix}`)
}

export function getPlanningOverview(industry: string, options: { date?: string; phase?: string; time?: string; scene?: string } = {}) {
  const qs = new URLSearchParams({ industry })
  if (options.date) qs.set('date', options.date)
  if (options.phase) qs.set('phase', options.phase)
  if (options.time) qs.set('time', options.time)
  if (options.scene) qs.set('scene', options.scene)
  return api<PlanningOverview>(`/api/planning/overview?${qs.toString()}`)
}

export async function downloadPlanningExport(industry: string, options: { date?: string; phase?: string; time?: string; scene?: string } = {}): Promise<{ blob: Blob; filename: string }> {
  const qs = new URLSearchParams({ industry })
  if (options.date) qs.set('date', options.date)
  if (options.phase) qs.set('phase', options.phase)
  if (options.time) qs.set('time', options.time)
  if (options.scene) qs.set('scene', options.scene)
  const token = getToken()
  const res = await fetch(`${API_BASE}/api/planning/export?${qs.toString()}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!res.ok) throw new Error(`导出失败 (${res.status})`)
  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^";]+)"?/)
  return { blob, filename: match?.[1] || `planning_${industry}.xlsx` }
}

export function getPlanningParams(industry: string) {
  return api<PlanningParamsView>(`/api/planning/params?industry=${encodeURIComponent(industry)}`)
}
export function savePlanningParams(industry: string, params: Record<string, number>) {
  return api<PlanningParamsView>('/api/planning/params', { method: 'PUT', body: { industry, params } })
}

/**
 * P4 人-场-货规划服务：基于权限内标准对象（库存快照、销售事实、批次效期、在途单、运单）
 * + 业态业务需求 + 当前时段（早市/午高峰/下午平峰/晚高峰/夜间）与分时段营销策略，
 * 产出确定性风险预测与多套建议方案。所有数值来自规则计算（可复核），不调用外部大模型/第三方系统。
 */
import { db } from '../../db'
import type { AuthUser } from '../../middleware/auth'
import { resolveScope, withinCategoryScope } from '../auth/scopeService'
import { sceneInfo } from '../catalog/catalogFixtures'
import { sceneMonthOf } from '../catalog/sceneCalendar'
import {
  buildPlanningContext, getIndustryProfile, SHIFT_WINDOWS,
  type IndustryPlanProfile, type PlanningContext,
} from './context'

interface LocationRow {
  id: string; name: string; type: string; code: string | null; area: number | null; staff_count: number; industry: string
}
interface SkuRow {
  id: string; code: string; name: string; unit: string; category: string; industry: string
  shelf_life_days: number | null; temp_zone: string; purchase_cost: number | null
}
interface SnapshotRow {
  location_id: string; sku_id: string; quantity: number; available: number; locked: number; in_transit: number
  business_date: string; captured_at: string; source: string; synthetic: number; batch_code: string | null; expiry_at: string | null
}
interface SalesRow {
  location_id: string; sku_id: string; quantity: number; amount: number; business_date: string; occurred_at: string; record_type: string
}
interface ShipmentRow {
  id: string; code: string; from_loc: string; to_loc: string; sku: string; quantity: number; progress: number
  eta: string; status: string; temperature: number | null; industry: string; synthetic: number
}

export interface PlanningEditableParam {
  key: string
  label: string
  value: number
  unit: string
  min: number
  max: number
  step: number
  confidenceImpact: number
  feasibilityImpact: number
  source: '行业标准' | '用户历史' | '实时数据'
  description: string
}

export interface PlanPillar {
  key: 'ren' | 'chang' | 'huo'
  title: string
  current: string
  target: string
  gap: string
  gapValue: number
  allocation: string[]
  steps: string[]
}

export interface PlanningPlanRisk { level: 'high' | 'mid' | 'low'; label: string; description: string }

export interface PlanningTaskItem {
  id: string
  title: string
  pillar: 'ren' | 'chang' | 'huo' | 'risk'
  ownerRole: string
  sla: string
  priority: 'P0' | 'P1' | 'P2'
  qtyParam?: string
  qtyUnit?: string
  detail?: string
}

export interface PlanningSceneProbability {
  score: number
  level: '高' | '中' | '低'
  label: string
  factors: Array<{ key: string; label: string; score: number; detail: string }>
}

export interface PlanningBattlePlan {
  plans: PlanningPlan[]
  bestPlan: PlanningPlan
  alternatives: PlanningPlan[]
  pillars: PlanPillar[]
  tasks: PlanningTaskItem[]
  parameterSources: {
    standardKeys: string[]
    userOverrideKeys: string[]
    realtimeKeys: string[]
    updatedAt?: string
    userHistory: boolean
  }
}

export type RiskSeverity = 'urgent' | 'high' | 'mid' | 'low'
const SEVERITY_RANK: Record<RiskSeverity, number> = { urgent: 4, high: 3, mid: 2, low: 1 }
const SEVERITY_LABEL: Record<RiskSeverity, string> = { urgent: '紧急', high: '高', mid: '中', low: '低' }

export interface PlanningRisk {
  id: string
  type: 'stockout' | 'expiry' | 'overstock' | 'staffing' | 'venue' | 'logistics'
  typeLabel: string
  severity: RiskSeverity
  severityLabel: string
  title: string
  locationId: string
  locationName: string
  skuCode?: string
  skuName?: string
  signal: string
  prediction: string
  suggestion: string
  basis: string
  confidence: number
  slot?: string
  synthetic: boolean
}

export interface PlanningPlan {
  planId: string
  riskId: string
  forRisk: string
  kind: 'recommended' | 'alternative'
  title: string
  steps: string[]
  expectedImpact: string
  ownerRole: string
  sla: string
  quantities: { skuCode?: string; skuName?: string; qty: number; unit: string; from?: string; to?: string }[]
  basis: string
  status: 'draft'
  synthetic: boolean
  /** 作战计划扩展字段（风险评估方案不返回） */
  confidence?: number
  baseConfidence?: number
  feasibility?: number
  baseFeasibility?: number
  feasibilityLabel?: string
  risks?: PlanningPlanRisk[]
  editableParams?: PlanningEditableParam[]
  pillars?: PlanPillar[]
  tasks?: PlanningTaskItem[]
  planType?: 'steady' | 'cost' | 'experience'
}

export interface PlanningOverview {
  source: string
  synthetic: boolean
  asOf: string
  date: string
  industry: { id: string; name: string; desc: string; businessNeed: string }
  context: {
    date: string
    time: string
    timezone: string
    phase: PlanningContext['phase']
    phases: PlanningContext['phases']
    shiftWindows: PlanningContext['shiftWindows']
    peakWindow: PlanningContext['peakWindow']
  }
  shifts: { id: string; label: string; hours: string; traffic: number; focus: string; recommendedStaffRatio: number }[]
  marketing: { phase: string; phaseId: string; trafficLevel: string; themes: string[]; industryActions: string[] }
  people: Array<{
    locationId: string; locationName: string; baseStaff: number; peakRecommended: number
    slots: Array<{ slotId: string; label: string; hours: string; traffic: number; recommendedStaff: number; roles: string[] }>
  }>
  venues: Array<{
    locationId: string; locationName: string; type: string; area: number; occupancyPct: number
    snapshotRows: number; totalAvailable: number; peakSlot: string; suggestions: string[]
  }>
  goods: Array<{
    locationId: string; locationName: string; skuCode: string; skuName: string; category: string; unit: string
    quantity: number; available: number; locked: number; inTransit: number; businessDate: string; source: string
    avgDailySales: number | null; demandMultiplier: number; projectedDaily: number; horizonDays: number
    projectedDemand: number; gap: number; daysOfCover: number | null; expiryAt: string | null; expiryDays: number | null
    status: '缺货风险' | '偏低' | '临期' | '积压' | '正常'; coldStart: boolean
  }>
  logistics: {
    total: number; anomalies: number
    shipments: Array<{ id: string; code: string; from: string; to: string; sku: string; quantity: number; progress: number; eta: string; status: string; temperature: number | null }>
    tips: string[]
  }
  risks: PlanningRisk[]
  plans: PlanningPlan[]
  scene: { name: string; month: number; level: string; description: string; date?: string } | null
  sceneProbability: PlanningSceneProbability
  parameterSources: {
    standardKeys: string[]
    userOverrideKeys: string[]
    realtimeKeys: string[]
    updatedAt?: string
    userHistory: boolean
  }
  battlePlan: PlanningBattlePlan
  summary: { locations: number; skus: number; snapshots: number; risks: number; urgentRisks: number; plans: number; phase: string; peakWindow: string }
}

function shiftDate(date: string, delta: number): string {
  const t = Date.parse(`${date}T00:00:00Z`) + delta * 86_400_000
  return new Date(t).toISOString().slice(0, 10)
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

function industryMatches(value: string | null | undefined, industryId: string): boolean {
  const normalized = value || ''
  if (normalized) return normalized === industryId
  return industryId === 'supermarket'
}

const PERSISTED_PARAM_KEYS = ['safetyStockDays', 'venueBufferPct', 'leadTimeHours', 'serviceLevel'] as const
type PersistedParamKey = typeof PERSISTED_PARAM_KEYS[number]
export type PlanningUserParams = Partial<Record<PersistedParamKey, number>>

export function standardPlanningParams(industryId?: string): Record<PersistedParamKey, number> {
  const profile = getIndustryProfile(industryId)
  return {
    safetyStockDays: profile.standardParams.safetyStockDays,
    venueBufferPct: 15,
    leadTimeHours: profile.standardParams.leadTimeHours,
    serviceLevel: Math.round(profile.standardParams.serviceLevel * 100),
  }
}

export async function getUserPlanningParams(tenantId: string, userId: string, industryId: string): Promise<{ params: PlanningUserParams; updatedAt?: string }> {
  const rows = await db.query<{ params_json: string; updated_at: string }>(
    'SELECT params_json,updated_at FROM planning_param_profiles WHERE tenant_id=? AND user_id=? AND industry=?',
    [tenantId, userId, industryId],
  )
  if (!rows.length) return { params: {} }
  try {
    const parsed = JSON.parse(rows[0].params_json || '{}') as Record<string, unknown>
    const params: PlanningUserParams = {}
    for (const key of PERSISTED_PARAM_KEYS) {
      const value = Number(parsed[key])
      if (Number.isFinite(value)) params[key] = value
    }
    return { params, updatedAt: rows[0].updated_at }
  } catch { return { params: {} } }
}

export async function getPlanningParamsView(user: AuthUser, industryId?: string): Promise<{
  industry: string; standard: Record<PersistedParamKey, number>; user: PlanningUserParams
  merged: Record<PersistedParamKey, number>; updatedAt?: string; sources: Record<PersistedParamKey, '行业标准' | '用户历史'>
}> {
  const profile = getIndustryProfile(industryId)
  const standard = standardPlanningParams(profile.id)
  const { params: userParams, updatedAt } = await getUserPlanningParams(user.tenantId, user.id, profile.id)
  const merged = { ...standard, ...userParams }
  const sources = Object.fromEntries(PERSISTED_PARAM_KEYS.map((key) => [key, key in userParams ? '用户历史' : '行业标准'])) as Record<PersistedParamKey, '行业标准' | '用户历史'>
  return { industry: profile.id, standard, user: userParams, merged, updatedAt, sources }
}

export async function savePlanningParams(user: AuthUser, industryId: string | undefined, input: Record<string, unknown>): Promise<ReturnType<typeof getPlanningParamsView>> {
  const profile = getIndustryProfile(industryId)
  const standard = standardPlanningParams(profile.id)
  const clean: PlanningUserParams = {}
  for (const key of PERSISTED_PARAM_KEYS) {
    const value = Number(input[key])
    if (!Number.isFinite(value)) continue
    if (key === 'safetyStockDays') clean[key] = Math.min(14, Math.max(1, Math.round(value)))
    else if (key === 'venueBufferPct') clean[key] = Math.min(50, Math.max(0, Math.round(value)))
    else if (key === 'leadTimeHours') clean[key] = Math.min(96, Math.max(1, Math.round(value)))
    else clean[key] = Math.min(99, Math.max(70, Math.round(value)))
  }
  if (!Object.keys(clean).length) clean.safetyStockDays = standard.safetyStockDays
  const now = new Date().toISOString()
  const existing = await getUserPlanningParams(user.tenantId, user.id, profile.id)
  const merged = { ...existing.params, ...clean }
  await db.execute(
    `INSERT INTO planning_param_profiles(tenant_id,user_id,industry,params_json,updated_at) VALUES(?,?,?,?,?)
     ON CONFLICT(tenant_id,user_id,industry) DO UPDATE SET params_json=excluded.params_json,updated_at=excluded.updated_at`,
    [user.tenantId, user.id, profile.id, JSON.stringify(merged), now],
  )
  return getPlanningParamsView(user, profile.id)
}

function sceneMeta(sceneName?: string) {
  if (!sceneName) return null
  const info = sceneInfo[sceneName]
  const level = info?.[2] || 'L2 常规'
  return {
    name: sceneName,
    month: sceneMonthOf(sceneName),
    level,
    description: info?.[1] || '按当前业态与实时态势生成的节假日场景',
  }
}

function sceneTrafficBoost(level?: string): number {
  if (!level) return 1
  if (level.includes('L5')) return 1.12
  if (level.includes('L4')) return 1.07
  if (level.includes('L3')) return 1.03
  return 1
}

function levelOfScore(score: number): '高' | '中' | '低' {
  if (score >= 80) return '高'
  if (score >= 65) return '中'
  return '低'
}

function clampScore(value: number, min = 5, max = 99): number {
  return Math.min(max, Math.max(min, Math.round(value)))
}

export async function buildPlanningOverview(
  user: AuthUser, options: { industry?: string; date?: string; phase?: string; time?: string; locationId?: string; scene?: string } = {},
): Promise<PlanningOverview> {
  const scope = await resolveScope(user)
  const context = buildPlanningContext(options.date, options.phase, options.time)
  const industry = getIndustryProfile(options.industry)
  const date = context.date
  const selectedScene = sceneMeta(options.scene)
  const userParamState = await getUserPlanningParams(user.tenantId, user.id, industry.id)
  const standardParams = standardPlanningParams(industry.id)
  const effectiveSafetyStockDays = userParamState.params.safetyStockDays ?? standardParams.safetyStockDays
  const effectiveVenueBufferPct = userParamState.params.venueBufferPct ?? (context.phase.id === 'peak' ? 20 : context.phase.id === 'pre' ? 15 : 8)
  const effectiveLeadTimeHours = userParamState.params.leadTimeHours ?? standardParams.leadTimeHours
  const effectiveServiceLevel = userParamState.params.serviceLevel ?? standardParams.serviceLevel
  const userOverrideKeys = PERSISTED_PARAM_KEYS.filter((key) => key in userParamState.params)
  const cutoffStart = shiftDate(date, -6)
  const cutoffOccurred = `${shiftDate(date, -13)}T00:00:00.000Z`

  const [locRows, skuRows, snapRows, salesRows, shipmentRows] = await Promise.all([
    db.query<LocationRow>('SELECT id,name,type,code,area,staff_count,industry FROM locations WHERE tenant_id=? ORDER BY name', [user.tenantId]),
    db.query<SkuRow>('SELECT id,code,name,unit,category,industry,shelf_life_days,temp_zone,purchase_cost FROM skus WHERE tenant_id=?', [user.tenantId]),
    db.query<SnapshotRow>(`SELECT sn.location_id,sn.sku_id,sn.quantity,sn.available,sn.locked,sn.in_transit,sn.business_date,sn.captured_at,sn.source,sn.synthetic,
        b.code AS batch_code,b.expiry_at
      FROM snapshots sn LEFT JOIN batches b ON b.id=sn.batch_id
      WHERE sn.location_id IN (SELECT id FROM locations WHERE tenant_id=?)`, [user.tenantId]),
    db.query<SalesRow>(`SELECT location_id,sku_id,quantity,amount,business_date,occurred_at,record_type FROM sales_facts
      WHERE tenant_id=? AND occurred_at>=?`, [user.tenantId, cutoffOccurred]),
    db.query<ShipmentRow>('SELECT id,code,from_loc,to_loc,sku,quantity,progress,eta,status,temperature,industry,synthetic FROM shipments WHERE tenant_id=?', [user.tenantId]),
  ])

  const locations = locRows.filter((loc) => industryMatches(loc.industry, industry.id)
    && (scope.allLocations || scope.locationIds.includes(loc.id))
    && (!options.locationId || loc.id === options.locationId))
  const locIds = new Set(locations.map((loc) => loc.id))
  const scopeNames = new Set(locations.map((loc) => loc.name))

  const skus = skuRows.filter((sku) => industryMatches(sku.industry, industry.id) && withinCategoryScope(scope, sku.category))
  const skuMap = new Map(skus.map((sku) => [sku.id, sku]))

  // 同一 位置×SKU×批次 只取最新业务日期快照，避免跨日快照累加导致库存虚高。
  const latestSnapshotMap = new Map<string, SnapshotRow>()
  for (const row of snapRows) {
    if (!locIds.has(row.location_id) || !skuMap.has(row.sku_id)) continue
    const key = `${row.location_id}::${row.sku_id}::${row.batch_code || ''}`
    const current = latestSnapshotMap.get(key)
    const rowDate = row.business_date || String(row.captured_at || '').slice(0, 10)
    const currentDate = current ? (current.business_date || String(current.captured_at || '').slice(0, 10)) : ''
    if (!current || rowDate > currentDate
      || (rowDate === currentDate && String(row.captured_at || '') >= String(current.captured_at || ''))) {
      latestSnapshotMap.set(key, row)
    }
  }
  const snapshots = [...latestSnapshotMap.values()]
  const sales = salesRows.filter((row) => locIds.has(row.location_id) && skuMap.has(row.sku_id)
    && (row.business_date || row.occurred_at.slice(0, 10)) >= cutoffStart)
  const shipments = shipmentRows.filter((row) => industryMatches(row.industry, industry.id)
    && (scope.allLocations || scopeNames.has(row.from_loc) || scopeNames.has(row.to_loc)))

  // 近 7 天日均销量（按 门店×SKU）
  const salesAgg = new Map<string, number>()
  for (const row of sales) {
    if (row.record_type && row.record_type !== '销售') continue
    const key = `${row.location_id}::${row.sku_id}`
    salesAgg.set(key, (salesAgg.get(key) || 0) + Number(row.quantity || 0))
  }

  // 库存快照按 位置×SKU 汇总，并记录最早到期批次
  const stockAgg = new Map<string, {
    quantity: number; available: number; locked: number; inTransit: number; businessDate: string
    source: string; synthetic: boolean; rows: number; expiryAt: string | null
  }>()
  for (const row of snapshots) {
    const key = `${row.location_id}::${row.sku_id}`
    const current = stockAgg.get(key) || {
      quantity: 0, available: 0, locked: 0, inTransit: 0, businessDate: row.business_date || row.captured_at.slice(0, 10),
      source: row.source, synthetic: Number(row.synthetic) === 1, rows: 0, expiryAt: null,
    }
    current.quantity += Number(row.quantity || 0)
    current.available += Number(row.available || 0)
    current.locked += Number(row.locked || 0)
    current.inTransit += Number(row.in_transit || 0)
    current.rows += 1
    if (Number(row.synthetic) !== 1) current.synthetic = false
    if (row.expiry_at && (!current.expiryAt || row.expiry_at < current.expiryAt)) current.expiryAt = row.expiry_at
    stockAgg.set(key, current)
  }

  const phase = context.phase
  const horizonDays = phase.horizonDays
  const sceneBoost = sceneTrafficBoost(selectedScene?.level)
  const multiplierFor = (category: string) => {
    const base = industry.categoryMultipliers[category] ?? profileDefault(industry)
    // 依据为节假日时段 × 节假日场景 × 业态品类系数（确定性公式，可复核）
    return Math.round((1 + (base - 1) * 0.65 + (phase.demandMultiplier - 1) * 0.35) * sceneBoost * 100) / 100
  }
  const risks: PlanningRisk[] = []
  const goods: PlanningOverview['goods'] = []
  const riskPush = (risk: Omit<PlanningRisk, 'id' | 'severityLabel' | 'synthetic'>) => {
    risks.push({ ...risk, id: `RISK-${industry.id.toUpperCase()}-${risks.length + 1}`, severityLabel: SEVERITY_LABEL[risk.severity], synthetic: true })
  }

  for (const loc of locations) {
    for (const sku of skus) {
      const key = `${loc.id}::${sku.id}`
      const stock = stockAgg.get(key)
      if (!stock) continue
      const salesTotal = salesAgg.get(key)
      const coldStart = salesTotal === undefined || salesTotal <= 0
      const avgDaily = coldStart ? null : Math.round((salesTotal / 7) * 100) / 100
      const multiplier = multiplierFor(sku.category)
      const projectedDaily = coldStart
        ? Math.max(2, Math.round(stock.quantity * 0.06 * multiplier))
        : Math.round((avgDaily as number) * multiplier * 100) / 100
      const projectedDemand = Math.ceil(projectedDaily * horizonDays)
      const gap = Math.max(0, projectedDemand - stock.available)
      const daysOfCover = projectedDaily > 0 ? Math.round((stock.available / projectedDaily) * 10) / 10 : null
      const expiryDays = stock.expiryAt ? daysBetween(date, stock.expiryAt.slice(0, 10)) : null
      const isStore = loc.type === 'store'

      let status: PlanningOverview['goods'][number]['status'] = '正常'
      if (isStore && daysOfCover !== null && daysOfCover < 1) status = '缺货风险'
      else if (isStore && daysOfCover !== null && daysOfCover < 2) status = '偏低'
      else if (expiryDays !== null && expiryDays <= 7) status = '临期'
      else if (isStore && daysOfCover !== null && daysOfCover > 20) status = '积压'

      goods.push({
        locationId: loc.id, locationName: loc.name, skuCode: sku.code, skuName: sku.name, category: sku.category, unit: sku.unit,
        quantity: stock.quantity, available: stock.available, locked: stock.locked, inTransit: stock.inTransit,
        businessDate: stock.businessDate, source: stock.source, avgDailySales: avgDaily, demandMultiplier: multiplier,
        projectedDaily, horizonDays, projectedDemand, gap, daysOfCover, expiryAt: stock.expiryAt, expiryDays, status, coldStart,
      })

      if (isStore && daysOfCover !== null && daysOfCover < 2 && gap > 0) {
        const severity: RiskSeverity = daysOfCover < 1 ? 'urgent' : daysOfCover < 1.5 ? 'high' : 'mid'
        riskPush({
          type: 'stockout', typeLabel: '缺货风险', severity,
          title: `${loc.name} · ${sku.name} 预计 ${daysOfCover.toFixed(1)} 天售罄`,
          locationId: loc.id, locationName: loc.name, skuCode: sku.code, skuName: sku.name,
          signal: `可用 ${stock.available}${sku.unit}，近 7 天日均 ${avgDaily ?? '—'}，节假日时段系数 ×${multiplier}`,
          prediction: `${phase.name}日均需求约 ${projectedDaily.toFixed(1)}${sku.unit}，未来 ${horizonDays} 天缺口约 ${gap}${sku.unit}`,
          suggestion: `优先从本业态仓库调拨 ${gap}${sku.unit}，或启动紧急补货/替代品上架`,
          basis: `实时库存快照 + 近 7 天销售 + ${phase.name}系数${coldStart ? ' + 冷启动规则基线' : ''}`,
          confidence: coldStart ? 0.72 : severity === 'urgent' ? 0.93 : 0.86,
        })
      }
      if (expiryDays !== null && expiryDays <= 7 && stock.available > 0) {
        riskPush({
          type: 'expiry', typeLabel: '临期风险', severity: expiryDays <= 2 ? 'high' : 'mid',
          title: `${loc.name} · ${sku.name} 批次 ${expiryDays} 天后到期`,
          locationId: loc.id, locationName: loc.name, skuCode: sku.code, skuName: sku.name,
          signal: `最早到期批次 ${stock.expiryAt?.slice(0, 10)}，可售 ${stock.available}${sku.unit}`,
          prediction: `按当前动销，到期前存在临期损耗风险`,
          suggestion: `执行先到期先出，叠加${phase.name}促销或跨店调拨消化 ${stock.available}${sku.unit}`,
          basis: `批次效期 + 当前可售库存 + ${phase.name}营销策略`,
          confidence: 0.9,
        })
      }
      if (isStore && daysOfCover !== null && daysOfCover > 20 && stock.available > 0) {
        riskPush({
          type: 'overstock', typeLabel: '积压风险', severity: 'low',
          title: `${loc.name} · ${sku.name} 覆盖天数偏高（${daysOfCover.toFixed(0)} 天）`,
          locationId: loc.id, locationName: loc.name, skuCode: sku.code, skuName: sku.name,
          signal: `可售 ${stock.available}${sku.unit}，预计日均 ${projectedDaily.toFixed(1)}${sku.unit}`,
          prediction: `${phase.name}后可能形成库存积压，占用资金与货架`,
          suggestion: '暂缓补货，按节假日时段分波促销或调拨至需求更高的门店',
          basis: `实时库存 + 近 7 天销售 + ${phase.name}需求系数`, confidence: 0.78,
        })
      }
    }
  }

  // 人（排班）与场（容量）按场地计算；需求与风险依据为节假日时段，营业窗口用于排班细化
  const people: PlanningOverview['people'] = []
  const venues: PlanningOverview['venues'] = []
  const peakWindow = context.peakWindow
  const phaseBoost = phase.id === 'peak' ? 1.15 : phase.id === 'pre' ? 1.05 : 0.85
  for (const loc of locations) {
    const baseStaff = Number(loc.staff_count) > 0 ? Number(loc.staff_count) : loc.type === 'store' ? 8 : 12
    const slotPlans = SHIFT_WINDOWS.map((slot) => ({
      slotId: slot.id, label: slot.label, hours: slot.hours, traffic: slot.traffic,
      recommendedStaff: Math.max(2, Math.ceil(baseStaff * (0.85 + (slot.traffic - 1) * 0.5) * industry.staffFactor * phaseBoost)),
      roles: industry.staffRoles,
    }))
    const peakRecommended = Math.max(...slotPlans.map((slot) => slot.recommendedStaff))
    people.push({ locationId: loc.id, locationName: loc.name, baseStaff, peakRecommended, slots: slotPlans })
    if (loc.type === 'store' && peakRecommended > baseStaff && phase.id !== 'post') {
      riskPush({
        type: 'staffing', typeLabel: '人员排班缺口', severity: peakRecommended - baseStaff >= 4 ? 'high' : 'mid',
        title: `${loc.name} ${phase.name}预计人力缺口 ${peakRecommended - baseStaff} 人`,
        locationId: loc.id, locationName: loc.name,
        signal: `基础编制 ${baseStaff} 人，${phase.name}（${phase.trafficLevel}）+ ${peakWindow.label}（${peakWindow.hours}）流量 ×${peakWindow.traffic}`,
        prediction: `${phase.name}排队与出餐/补货时效下降`,
        suggestion: `增配 ${peakRecommended - baseStaff} 名${industry.staffRoles.slice(0, 2).join('/')}人员，重点覆盖${peakWindow.label}`,
        basis: `人员编制 + ${phase.name}需求系数 + ${industry.name}业务需求`, confidence: 0.84, slot: peakWindow.label,
      })
    }
    const locSnaps = snapshots.filter((row) => row.location_id === loc.id)
    const totalAvailable = locSnaps.reduce((sum, row) => sum + Number(row.available || 0), 0)
    const area = Number(loc.area) > 0 ? Number(loc.area) : 500
    const capacityFactor = industry.standardParams.venueCapacityFactor
    const occupancyPct = Math.min(99, Math.round((totalAvailable / Math.max(area * capacityFactor, 1)) * 100))
    venues.push({
      locationId: loc.id, locationName: loc.name, type: loc.type, area, occupancyPct,
      snapshotRows: locSnaps.length, totalAvailable, peakSlot: `${peakWindow.label} ${peakWindow.hours}`,
      suggestions: industry.venueTips,
    })
    if (loc.type === 'store' && occupancyPct >= 75 && phase.id !== 'post') {
      riskPush({
        type: 'venue', typeLabel: '场地承载压力', severity: occupancyPct >= 90 ? 'high' : 'mid',
        title: `${loc.name} ${phase.name}负载率 ${occupancyPct}%`,
        locationId: loc.id, locationName: loc.name,
        signal: `可售库存 ${totalAvailable}，场地面积 ${area}㎡，负载率 ${occupancyPct}%`,
        prediction: `${peakWindow.label}可能出行货架拥堵、拣货与收银排队`,
        suggestion: industry.venueTips[0],
        basis: `场地容量 + 当前库存分布 + ${phase.name}时段`, confidence: 0.8, slot: peakWindow.label,
      })
    }
  }

  // 物流风险
  const logisticsAnomalies = shipments.filter((row) => /延误|温控/.test(row.status))
  for (const shipment of logisticsAnomalies) {
    const isTemp = /温控/.test(shipment.status)
    riskPush({
      type: 'logistics', typeLabel: '物流异常', severity: isTemp ? 'urgent' : 'high',
      title: `${shipment.code} ${shipment.status}：${shipment.from_loc} → ${shipment.to_loc}`,
      locationId: locations.find((loc) => loc.name === shipment.to_loc)?.id || '',
      locationName: shipment.to_loc,
      signal: `进度 ${shipment.progress}% · 预计到达 ${shipment.eta.replace(/h$/i, ' 小时')}${shipment.temperature !== null ? ` · 温度 ${shipment.temperature}℃` : ''}`,
      prediction: isTemp ? '冷链商品存在温控超限风险，不能作为正常可售库存' : '预计到店时间延后，可能影响节假日备货与销售',
      suggestion: isTemp ? '隔离待审批次并通知质量负责人，评估近效/替代品' : '启用备用线路或就近仓调拨，重算预计到达时间并通知收货方',
      basis: `在途运单回执 + ${phase.name}备货窗口`, confidence: 0.88,
    })
  }

  risks.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence)

  // 方案：对前 6 个风险分别生成推荐方案 + 备选方案
  const plans: PlanningPlan[] = []
  for (const risk of risks.slice(0, 6)) {
    const goodsItem = risk.skuCode
      ? goods.find((item) => item.skuCode === risk.skuCode && item.locationId === risk.locationId)
      : undefined
    const unit = goodsItem?.unit || '件'
    const qty = goodsItem?.gap && goodsItem.gap > 0 ? goodsItem.gap : Math.max(10, goodsItem?.available ? Math.round(goodsItem.available * 0.3) : 20)
    const planBase = { riskId: risk.id, forRisk: risk.title, basis: `实时数据 + ${industry.name}业务需求 + ${phase.name}（节假日时段）`, status: 'draft' as const, synthetic: true }
    if (risk.type === 'stockout') {
      plans.push({ ...planBase, planId: `PLAN-${industry.id.toUpperCase()}-${plans.length + 1}`, kind: 'recommended',
        title: `就近仓调拨 + 节前/节中前置备货：${risk.skuName}`,
        steps: ['生成本业态仓库可供量核对（权限内）', `创建调拨/补货草稿 ${qty}${unit} → ${risk.locationName}`, '人工确认后执行并追踪到店', '到店后复核上架并更新可售'],
        expectedImpact: `预计覆盖 ${horizonDays} 天节假日需求，售罄风险降至低`, ownerRole: '店长 / 城市经理', sla: '30 分钟',
        quantities: [{ skuCode: risk.skuCode, skuName: risk.skuName, qty, unit, to: risk.locationName }] })
      plans.push({ ...planBase, planId: `PLAN-${industry.id.toUpperCase()}-${plans.length + 1}`, kind: 'alternative',
        title: `替代品/组合促销承接：${risk.skuName}`,
        steps: ['在同类目中选择可替代商品前置到货架/菜单', '配置节假日组合价或套餐', '通知门店导购/服务员引导推荐'],
        expectedImpact: '降低缺货感知与流失，但单品销量可能分流', ownerRole: risk.locationName.includes('餐厅') ? '店长' : '门店店长', sla: '15 分钟',
        quantities: [{ skuCode: risk.skuCode, skuName: risk.skuName, qty: Math.ceil(qty * 0.6), unit }] })
    } else if (risk.type === 'expiry') {
      plans.push({ ...planBase, planId: `PLAN-${industry.id.toUpperCase()}-${plans.length + 1}`, kind: 'recommended',
        title: `先到期先出 + 节假日临期专区：${risk.skuName}`,
        steps: ['按到期日排序出库，优先消耗临期批次', '设置节假日临期专区/组合折扣', '跨店调拨至动销更快门店'],
        expectedImpact: `预计消化 ${qty}${unit}，临期损耗显著下降`, ownerRole: '仓库主管 / 店长', sla: '1 小时',
        quantities: [{ skuCode: risk.skuCode, skuName: risk.skuName, qty, unit }] })
      plans.push({ ...planBase, planId: `PLAN-${industry.id.toUpperCase()}-${plans.length + 1}`, kind: 'alternative',
        title: '报损预案与供应端协商',
        steps: ['评估无法消化数量并生成报损草稿', '联系供应商协商换货/退货条款', '复盘订货节奏避免节后重复积压'],
        expectedImpact: '控制损耗但存在折价/报损成本', ownerRole: '供应链计划', sla: '4 小时',
        quantities: [{ skuCode: risk.skuCode, skuName: risk.skuName, qty: Math.ceil(qty * 0.5), unit }] })
    } else if (risk.type === 'staffing') {
      const gapPeople = Math.max(1, Math.round(qty / 20))
      plans.push({ ...planBase, planId: `PLAN-${industry.id.toUpperCase()}-${plans.length + 1}`, kind: 'recommended',
        title: `跨店支援与弹性排班：${risk.locationName}`,
        steps: ['生成节假日时段排班调整草案', '从相邻低峰门店/总部支援人员', '设置通岗与高峰增援岗'],
        expectedImpact: `覆盖${peakWindow.label}峰值，减少排队与出餐等待`, ownerRole: '城市经理', sla: '1 小时',
        quantities: [{ qty: gapPeople, unit: '人' }] })
      plans.push({ ...planBase, planId: `PLAN-${industry.id.toUpperCase()}-${plans.length + 1}`, kind: 'alternative',
        title: '前端流程提效与自助分流', steps: ['开启自助收银/扫码点单', '简化节假日主推商品/菜单', '高峰前预打包与备餐'],
        expectedImpact: '无需新增人力但高峰仍可能拥堵', ownerRole: '店长', sla: '30 分钟', quantities: [{ qty: 1, unit: '套' }] })
    } else if (risk.type === 'logistics') {
      plans.push({ ...planBase, planId: `PLAN-${industry.id.toUpperCase()}-${plans.length + 1}`, kind: 'recommended',
        title: '备用线路 / 就近仓改派', steps: ['重算预计到达时间并通知收货方', '评估备用承运方与就近仓可供', '生成调拨/改派草稿待确认'],
        expectedImpact: '降低到货延误与断货影响', ownerRole: '物流调度', sla: '15 分钟', quantities: [{ qty: 1, unit: '单' }] })
      plans.push({ ...planBase, planId: `PLAN-${industry.id.toUpperCase()}-${plans.length + 1}`, kind: 'alternative',
        title: '隔离待审与替代供应', steps: ['温控/异常批次隔离待审', '从中心仓补发替代批次', '复核收货与质检回执'],
        expectedImpact: '保障合规但需额外补货成本', ownerRole: '仓库主管 / 质量负责人', sla: '30 分钟', quantities: [{ qty: 1, unit: '批' }] })
    } else {
      plans.push({ ...planBase, planId: `PLAN-${industry.id.toUpperCase()}-${plans.length + 1}`, kind: 'recommended',
        title: `节假日场地与动线优化：${risk.locationName}`, steps: [industry.venueTips[0], industry.venueTips[1] || '增开服务窗口', '高峰前后巡检与复盘'],
        expectedImpact: '提升峰值承载与动线效率', ownerRole: '店长', sla: '1 小时', quantities: [] })
      plans.push({ ...planBase, planId: `PLAN-${industry.id.toUpperCase()}-${plans.length + 1}`, kind: 'alternative',
        title: '错峰引导与预约分流', steps: ['发布分时预约与错峰优惠', '即时零售与到店分流', '高峰临时打包/提货点'],
        expectedImpact: '降低峰值压力但依赖用户配合', ownerRole: '运营 / 店长', sla: '2 小时', quantities: [] })
    }
  }

  const sceneProbability = computeSceneProbability({
    goods, people, venues, risks, logisticsTotal: shipments.length, logisticsAnomalies: logisticsAnomalies.length,
    userHistory: userOverrideKeys.length > 0, serviceLevel: effectiveServiceLevel,
  })
  const parameterSources = {
    standardKeys: [...PERSISTED_PARAM_KEYS].filter((key) => !userOverrideKeys.includes(key)),
    userOverrideKeys,
    realtimeKeys: ['staffIncrement', 'transferQty'],
    updatedAt: userParamState.updatedAt,
    userHistory: userOverrideKeys.length > 0,
  }
  const battlePlan = buildBattlePlan({
    industry, phase, scene: selectedScene, context, people, venues, goods, risks,
    logisticsTotal: shipments.length, logisticsAnomalies: logisticsAnomalies.length,
    sceneProbability, params: {
      safetyStockDays: effectiveSafetyStockDays, venueBufferPct: effectiveVenueBufferPct,
      leadTimeHours: effectiveLeadTimeHours, serviceLevel: effectiveServiceLevel,
      userOverrideKeys, updatedAt: userParamState.updatedAt,
    },
  })

  return {
    source: '权限内标准对象数据（开发阶段模拟数据 + 电子表格导入导出）',
    synthetic: true,
    asOf: new Date().toISOString(),
    date,
    industry: { id: industry.id, name: industry.name, desc: industry.desc, businessNeed: industry.businessNeed },
    context: {
      date: context.date,
      time: context.time,
      timezone: context.timezone,
      phase: context.phase,
      phases: context.phases,
      shiftWindows: context.shiftWindows,
      peakWindow: context.peakWindow,
    },
    shifts: SHIFT_WINDOWS.map((slot) => ({
      ...slot,
      recommendedStaffRatio: Math.round((0.85 + (slot.traffic - 1) * 0.5) * industry.staffFactor * phaseBoost * 100) / 100,
    })),
    marketing: {
      phase: phase.name,
      phaseId: phase.id,
      trafficLevel: phase.trafficLevel,
      themes: phase.marketingThemes,
      industryActions: industry.phaseStrategies[phase.id] || [],
    },
    people,
    venues,
    goods,
    logistics: {
      total: shipments.length,
      anomalies: logisticsAnomalies.length,
      shipments: shipments.map((row) => ({
        id: row.id, code: row.code, from: row.from_loc, to: row.to_loc, sku: row.sku, quantity: Number(row.quantity),
        progress: Number(row.progress), eta: row.eta, status: row.status, temperature: row.temperature,
      })),
      tips: industry.logisticsTips,
    },
    risks,
    plans,
    scene: selectedScene,
    sceneProbability,
    parameterSources,
    battlePlan,
    summary: {
      locations: locations.length,
      skus: skus.length,
      snapshots: snapshots.length,
      risks: risks.length,
      urgentRisks: risks.filter((risk) => risk.severity === 'urgent' || risk.severity === 'high').length,
      plans: plans.length,
      phase: phase.name,
      peakWindow: peakWindow.label,
    },
  }
}

function profileDefault(industry: IndustryPlanProfile): number {
  return industry.defaultMultiplier
}

function computeSceneProbability(input: {
  goods: PlanningOverview['goods']
  people: PlanningOverview['people']
  venues: PlanningOverview['venues']
  risks: PlanningRisk[]
  logisticsTotal: number
  logisticsAnomalies: number
  userHistory: boolean
  serviceLevel: number
}): PlanningSceneProbability {
  const goods = input.goods
  const skuWithSales = goods.filter((item) => !item.coldStart).length
  const dataScore = goods.length ? 55 + Math.round((skuWithSales / goods.length) * 45) : 60
  const stockoutCount = goods.filter((item) => item.status === '缺货风险').length
  const expiryCount = goods.filter((item) => item.status === '临期').length
  const stockScore = Math.max(20, Math.min(100, 100 - Math.round(goods.length ? (stockoutCount / goods.length) * 150 : 0) - Math.round(goods.length ? (expiryCount / goods.length) * 50 : 0)))
  const peopleBase = input.people.reduce((sum, item) => sum + item.baseStaff, 0)
  const peoplePeak = input.people.reduce((sum, item) => sum + item.peakRecommended, 0)
  const peopleScore = peoplePeak > 0 ? Math.max(25, Math.min(100, Math.round((peopleBase / peoplePeak) * 100))) : 55
  const maxOccupancy = input.venues.reduce((max, item) => Math.max(max, item.occupancyPct), 0)
  const venueScore = Math.max(25, Math.min(100, Math.round(100 - Math.max(0, maxOccupancy - 65) * 1.2)))
  const logisticsScore = input.logisticsTotal > 0
    ? Math.max(25, Math.min(100, Math.round(100 - (input.logisticsAnomalies / input.logisticsTotal) * 55)))
    : 72
  const paramScore = Math.max(40, Math.min(98, Math.round(70 + (input.userHistory ? 12 : 0) + (input.serviceLevel - 80) * 1.2)))
  const factors = [
    { key: 'data', label: '数据完整度', score: Math.round(dataScore), detail: `${skuWithSales}/${goods.length || 0} 条商品有近 7 天销售` },
    { key: 'stock', label: '库存保障', score: Math.round(stockScore), detail: `缺货风险 ${stockoutCount} 项 · 临期 ${expiryCount} 项` },
    { key: 'people', label: '人力准备', score: Math.round(peopleScore), detail: `基础 ${peopleBase} 人 / 峰值需求 ${peoplePeak} 人` },
    { key: 'venue', label: '场地承载', score: Math.round(venueScore), detail: `最高负载 ${maxOccupancy}%` },
    { key: 'logistics', label: '物流稳定', score: Math.round(logisticsScore), detail: `异常 ${input.logisticsAnomalies} / 运单 ${input.logisticsTotal} 单` },
    { key: 'params', label: '参数匹配', score: Math.round(paramScore), detail: `${input.userHistory ? '行业标准 + 用户历史参数' : '行业标准参数'} · 服务水平 ${input.serviceLevel}%` },
  ]
  const weights: Record<string, number> = { data: 0.12, stock: 0.28, people: 0.16, venue: 0.14, logistics: 0.14, params: 0.16 }
  const score = Math.round(factors.reduce((sum, item) => sum + item.score * (weights[item.key] || 0), 0))
  const level = levelOfScore(score)
  return { score, level, label: `${level}把握度`, factors }
}

function buildBattlePlan(input: {
  industry: IndustryPlanProfile
  phase: PlanningContext['phase']
  scene: ReturnType<typeof sceneMeta>
  context: PlanningContext
  people: PlanningOverview['people']
  venues: PlanningOverview['venues']
  goods: PlanningOverview['goods']
  risks: PlanningRisk[]
  logisticsTotal: number
  logisticsAnomalies: number
  sceneProbability: PlanningSceneProbability
  params: {
    safetyStockDays: number; venueBufferPct: number; leadTimeHours: number; serviceLevel: number
    userOverrideKeys: string[]; updatedAt?: string
  }
}): PlanningBattlePlan {
  const { industry, phase, scene, people, venues, goods, risks, context, params } = input
  const peopleBase = people.reduce((sum, item) => sum + item.baseStaff, 0)
  const peoplePeak = people.reduce((sum, item) => sum + item.peakRecommended, 0)
  const peopleGap = Math.max(0, peoplePeak - peopleBase)
  const maxOccupancy = venues.reduce((max, item) => Math.max(max, item.occupancyPct), 0)
  const overloadedVenues = venues.filter((item) => item.occupancyPct >= 75 && item.type === 'store').length
  const stockoutGoods = goods.filter((item) => item.status === '缺货风险')
  const expiryGoods = goods.filter((item) => item.status === '临期')
  const overstockGoods = goods.filter((item) => item.status === '积压')
  const goodsGap = goods.reduce((sum, item) => sum + Math.max(0, item.gap), 0)
  const topGapGoods = [...goods].filter((item) => item.gap > 0).sort((a, b) => b.gap - a.gap).slice(0, 2)
  const gapGoodsText = topGapGoods.map((item) => `${item.skuName} ${item.gap}${item.unit}（${item.locationName}）`).join('、') || '当前无明显缺口'
  const highRisks = risks.filter((risk) => risk.severity === 'urgent' || risk.severity === 'high').length
  const sceneName = scene?.name || '通用节假日'
  const sourceLabel = params.userOverrideKeys.length > 0 ? '行业标准 + 用户历史参数' : '行业标准参数'

  const pillars: PlanPillar[] = [
    {
      key: 'ren', title: '人 · 排班与人力保障',
      current: `基础编制 ${peopleBase} 人 / 峰值需求 ${peoplePeak} 人`,
      target: `峰值在岗 ≥ ${Math.max(peoplePeak, peopleBase)} 人`,
      gap: peopleGap > 0 ? `缺口 ${peopleGap} 人` : '人力充足',
      gapValue: peopleGap,
      allocation: [
        `高峰窗口增配 ${Math.max(peopleGap, 0)} 人（${industry.staffRoles.slice(0, 3).join(' / ')}）`,
        `峰值窗口 ${context.peakWindow.label}（${context.peakWindow.hours}）优先排班`,
        ...industry.staffRoles.slice(0, 2).map((role) => `${role}岗位高峰前置备勤`),
      ],
      steps: [
        '按节假日时段生成排班调整草案，锁定峰值窗口在岗人数',
        peopleGap > 0 ? `通过通岗/跨店支援补足 ${peopleGap} 人` : '保持基础编制并预留机动岗',
        '高峰前 1 小时完成点名、岗位分工与应急预案确认',
      ],
    },
    {
      key: 'chang', title: '场 · 承载与动线准备',
      current: `场地 ${venues.length} 个 · 最高负载 ${maxOccupancy}% · 高负载门店 ${overloadedVenues} 个`,
      target: '峰值负载控制在 85% 以内',
      gap: maxOccupancy > 85 ? `需扩容/分流 ${Math.max(0, maxOccupancy - 85)}%` : '承载满足',
      gapValue: Math.max(0, maxOccupancy - 85),
      allocation: industry.venueTips.slice(0, 3),
      steps: [
        '高峰前完成热区、堆头、补货通道与收银/取货动线检查',
        ...industry.venueTips.slice(0, 2),
        '设置高峰巡检与临时分流/扩容责任人',
      ],
    },
    {
      key: 'huo', title: '货 · 供需、调拨与准备',
      current: `预计缺口 ${goodsGap} 件 · 缺货风险 ${stockoutGoods.length} 项 · 临期 ${expiryGoods.length} 项`,
      target: `覆盖 ${phase.horizonDays} 天节假日需求（${sceneName} × ${phase.name}）`,
      gap: goodsGap > 0 ? `缺口 ${goodsGap} 件` : '库存基本覆盖',
      gapValue: goodsGap,
      allocation: [
        `缺口商品：${gapGoodsText}`,
        `安全库存 ${params.safetyStockDays} 天 · 提前期 ${params.leadTimeHours} 小时`,
        `临期/积压：临期 ${expiryGoods.length} 项、积压 ${overstockGoods.length} 项，按先到期先出/促销优先消化`,
      ],
      steps: [
        goodsGap > 0 ? `按缺口清单从本业态仓库/相邻门店调拨或补货 ${goodsGap} 件` : '按安全库存校准补货水位，暂缓非必要补货',
        '生成调拨/补货草稿，人工确认后执行并追踪到店',
        '到店后复核上架、效期与安全库存，临期品优先出库',
      ],
    },
  ]

  const makeTasks = (planId: string): PlanningTaskItem[] => {
    const tasks: PlanningTaskItem[] = [
      { id: `${planId}-T1`, title: '核对缺口与可供量，生成调拨/补货草稿', pillar: 'huo', ownerRole: '供应链计划 / 店长', sla: '30 分钟', priority: stockoutGoods.length ? 'P0' : 'P1', qtyParam: 'transferQty', qtyUnit: '件', detail: gapGoodsText },
      { id: `${planId}-T2`, title: '临期与积压批次先到期先出 / 促销消化', pillar: 'huo', ownerRole: '店长 / 仓库主管', sla: '1 小时', priority: expiryGoods.length ? 'P1' : 'P2', detail: `临期 ${expiryGoods.length} 项 · 积压 ${overstockGoods.length} 项` },
      { id: `${planId}-T3`, title: '生成节假日排班与跨店支援名单', pillar: 'ren', ownerRole: '城市经理', sla: '1 小时', priority: peopleGap > 0 ? 'P1' : 'P2', qtyParam: 'staffIncrement', qtyUnit: '人', detail: `基础 ${peopleBase} 人 → 峰值 ${peoplePeak} 人` },
      { id: `${planId}-T4`, title: '热区/堆头/动线与收银分流检查', pillar: 'chang', ownerRole: '店长', sla: '1 小时', priority: overloadedVenues > 0 ? 'P1' : 'P2', detail: industry.venueTips[0] },
      { id: `${planId}-T5`, title: input.logisticsAnomalies > 0 ? '隔离异常运单/温控批次并启动改派' : '锁定节假日运力与备用承运', pillar: 'risk', ownerRole: '物流调度', sla: '15 分钟', priority: input.logisticsAnomalies > 0 ? 'P0' : 'P2', detail: `异常 ${input.logisticsAnomalies} 单 / 在途 ${input.logisticsTotal} 单` },
      { id: `${planId}-T6`, title: `落地「${phase.name}」营销与陈列动作`, pillar: 'chang', ownerRole: '运营 / 店长', sla: '2 小时', priority: 'P2', detail: industry.phaseStrategies[phase.id].join('；') },
      { id: `${planId}-T7`, title: '高峰前人员/物料/设备点检与演练', pillar: 'ren', ownerRole: '店长', sla: '30 分钟', priority: highRisks > 0 ? 'P1' : 'P2', detail: context.peakWindow.label },
    ]
    return tasks
  }

  const makeEditable = (kind: 'steady' | 'cost' | 'experience'): PlanningEditableParam[] => {
    const baseStaff = Math.max(peopleGap, 0)
    const baseTransfer = Math.max(goodsGap, 0)
    const staff = kind === 'cost' ? Math.max(0, baseStaff - 2) : kind === 'experience' ? baseStaff + Math.max(2, Math.ceil(baseStaff * 0.3)) : baseStaff
    const safety = kind === 'cost' ? Math.max(1, params.safetyStockDays - 2) : kind === 'experience' ? Math.min(10, params.safetyStockDays + 1) : params.safetyStockDays
    const venueBuffer = kind === 'cost' ? Math.max(0, params.venueBufferPct - 5) : kind === 'experience' ? Math.min(50, params.venueBufferPct + 5) : params.venueBufferPct
    const lead = kind === 'cost' ? Math.min(72, params.leadTimeHours + 12) : kind === 'experience' ? Math.max(1, params.leadTimeHours - 6) : params.leadTimeHours
    const service = kind === 'cost' ? Math.max(80, params.serviceLevel - 3) : kind === 'experience' ? Math.min(99, params.serviceLevel + 2) : params.serviceLevel
    return [
      { key: 'safetyStockDays', label: '安全库存天数', value: safety, unit: '天', min: 1, max: 10, step: 1, confidenceImpact: 0.8, feasibilityImpact: 0.3, source: params.userOverrideKeys.includes('safetyStockDays') ? '用户历史' : '行业标准', description: '提高安全库存降低缺货风险，但占用更多资金与仓容' },
      { key: 'staffIncrement', label: '高峰增配人力', value: staff, unit: '人', min: 0, max: Math.max(10, baseStaff * 2 + 6), step: 1, confidenceImpact: 0.55, feasibilityImpact: 0.35, source: '实时数据', description: '按峰值排班缺口增配或跨店支援人力' },
      { key: 'transferQty', label: '调拨/补货数量', value: baseTransfer, unit: '件', min: 0, max: Math.max(20, baseTransfer * 2 + 50), step: 5, confidenceImpact: 0.12, feasibilityImpact: 0.1, source: '实时数据', description: '按实时缺口与仓库可供量生成调拨/补货数量' },
      { key: 'venueBufferPct', label: '场地缓冲比例', value: venueBuffer, unit: '%', min: 0, max: 50, step: 5, confidenceImpact: 0.4, feasibilityImpact: 0.5, source: params.userOverrideKeys.includes('venueBufferPct') ? '用户历史' : '行业标准', description: '高峰热区/堆头/等位区预留的承载缓冲' },
      { key: 'leadTimeHours', label: '补货提前期', value: lead, unit: '小时', min: 1, max: 72, step: 1, confidenceImpact: -0.12, feasibilityImpact: -0.16, source: params.userOverrideKeys.includes('leadTimeHours') ? '用户历史' : '行业标准', description: '提前期越短越依赖加急运力，履约压力更高' },
      { key: 'serviceLevel', label: '目标服务水平', value: service, unit: '%', min: 80, max: 99, step: 1, confidenceImpact: 0.35, feasibilityImpact: 0.25, source: params.userOverrideKeys.includes('serviceLevel') ? '用户历史' : '行业标准', description: '更高的服务水平目标需要更多备货与冗余' },
    ]
  }

  const makeRisks = (kind: 'steady' | 'cost' | 'experience'): PlanningPlanRisk[] => {
    const list: PlanningPlanRisk[] = []
    if (stockoutGoods.length) list.push({ level: 'high', label: '缺货风险', description: `${stockoutGoods.length} 个门店商品存在缺货风险，预计缺口约 ${goodsGap} 件` })
    if (expiryGoods.length) list.push({ level: 'mid', label: '临期损耗', description: `${expiryGoods.length} 个批次临期，需先到期先出/促销优先消化` })
    if (peopleGap > 0) list.push({ level: 'mid', label: '人力缺口', description: `峰值人力缺口 ${peopleGap} 人，依赖排班与跨店支援` })
    if (maxOccupancy > 85) list.push({ level: 'high', label: '场地超载', description: `最高场地负载 ${maxOccupancy}%，需分流/扩容` })
    if (input.logisticsAnomalies > 0) list.push({ level: 'high', label: '物流异常', description: `${input.logisticsAnomalies} 单在途运单异常（延误/温控），需优先处理` })
    if (kind === 'cost') list.push({ level: 'mid', label: '成本优先取舍', description: '降低安全库存/人力与缓冲后，缺货与排队风险上升，需密切监控' })
    if (kind === 'experience') list.push({ level: 'low', label: '成本上升', description: '提高备货、人力与缓冲将增加资金占用与人工成本' })
    if (!list.length) list.push({ level: 'low', label: '运行平稳', description: '当前未识别显著风险，按常规节假日值守执行' })
    return list
  }

  const planBaseConfidence = clampScore(input.sceneProbability.score + 4, 45, 95)
  const planBaseFeasibility = clampScore(80 - overloadedVenues * 4 - (peopleGap > 0 ? 4 : 0) - (input.logisticsAnomalies > 0 ? 6 : 0), 35, 96)
  const variants: Array<{ kind: 'steady' | 'cost' | 'experience'; title: string; confidence: number; feasibility: number; expectedImpact: string }> = [
    { kind: 'steady', title: `${industry.name} · ${sceneName}「${phase.name}」稳健保供作战计划`, confidence: planBaseConfidence, feasibility: planBaseFeasibility, expectedImpact: `预计将缺口 ${goodsGap} 件补至安全水位，人员/场地准备匹配峰值需求，风险整体可控` },
    { kind: 'cost', title: `${industry.name} · ${sceneName}「${phase.name}」成本优先作战计划`, confidence: clampScore(planBaseConfidence - 6, 40, 92), feasibility: clampScore(planBaseFeasibility + 6, 40, 97), expectedImpact: '以更低的库存与人力投入完成保障，节省成本但需要接受更高的缺货/排队风险' },
    { kind: 'experience', title: `${industry.name} · ${sceneName}「${phase.name}」体验优先作战计划`, confidence: clampScore(planBaseConfidence - 2, 40, 94), feasibility: clampScore(planBaseFeasibility - 6, 30, 92), expectedImpact: '通过更充足备货与人力冗余提升履约与体验，需承担更高成本' },
  ]

  const makePlan = (variant: typeof variants[number], index: number): PlanningPlan => {
    const planId = `BATTLE-${industry.id.toUpperCase()}-${index + 1}`
    const editableParams = makeEditable(variant.kind)
    const transfer = editableParams.find((item) => item.key === 'transferQty')?.value ?? 0
    const staff = editableParams.find((item) => item.key === 'staffIncrement')?.value ?? 0
    const feasibilityLabel = variant.feasibility >= 80 ? '高可行' : variant.feasibility >= 60 ? '中可行' : '低可行'
    const planPillars = pillars.map((pillar) => {
      if (pillar.key === 'ren') return { ...pillar, allocation: [`按方案增配 ${staff} 人（${industry.staffRoles.slice(0, 3).join(' / ')}）`, ...pillar.allocation.slice(1)] }
      if (pillar.key === 'huo') return { ...pillar, allocation: [`按方案调拨/补货 ${transfer} 件`, ...pillar.allocation.slice(1)] }
      return pillar
    })
    const quantities = transfer > 0
      ? [{ skuName: topGapGoods[0]?.skuName || '缺口品类合计', skuCode: topGapGoods[0]?.skuCode, qty: transfer, unit: topGapGoods[0]?.unit || '件', to: topGapGoods[0]?.locationName }]
      : []
    return {
      planId, riskId: 'BATTLE', forRisk: `${sceneName} · ${phase.name}`, kind: index === 0 ? 'recommended' : 'alternative',
      title: variant.title,
      steps: [
        ...industry.phaseStrategies[phase.id],
        `按方案执行：增配 ${staff} 人、调拨/补货 ${transfer} 件、安全库存 ${editableParams[0].value} 天`,
        '每一步生成任务清单，交由责任角色确认后执行并回收执',
      ],
      expectedImpact: variant.expectedImpact,
      ownerRole: '城市经理 / 供应链计划', sla: '30 分钟',
      quantities,
      basis: `${scene ? `节假日场景「${scene.name}」` : '通用节假日'} + ${industry.name}${sourceLabel} + 实时人场货态势（库存/销售/效期/运单/人员/场地）`,
      status: 'draft', synthetic: true,
      confidence: variant.confidence, baseConfidence: variant.confidence,
      feasibility: variant.feasibility, baseFeasibility: variant.feasibility, feasibilityLabel,
      risks: makeRisks(variant.kind), editableParams, pillars: planPillars, tasks: makeTasks(planId), planType: variant.kind,
    }
  }

  let plans = variants.map(makePlan)
  // 初始按置信度降序（显式冒泡排序），前两条为备选
  for (let i = 0; i < plans.length - 1; i += 1) {
    for (let j = 0; j < plans.length - 1 - i; j += 1) {
      if ((plans[j].confidence || 0) < (plans[j + 1].confidence || 0)) {
        const tmp = plans[j]; plans[j] = plans[j + 1]; plans[j + 1] = tmp
      }
    }
  }
  plans = plans.map((plan, index) => ({ ...plan, kind: index === 0 ? 'recommended' : 'alternative' }))
  const bestPlan = plans[0]
  return {
    plans, bestPlan, alternatives: plans.slice(1), pillars, tasks: bestPlan.tasks || [],
    parameterSources: {
      standardKeys: [...PERSISTED_PARAM_KEYS].filter((key) => !params.userOverrideKeys.includes(key)),
      userOverrideKeys: params.userOverrideKeys,
      realtimeKeys: ['staffIncrement', 'transferQty'],
      updatedAt: params.updatedAt,
      userHistory: params.userOverrideKeys.length > 0,
    },
  }
}

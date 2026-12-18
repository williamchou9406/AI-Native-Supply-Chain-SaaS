import { db } from '../../db'
import type { AuthUser } from '../../middleware/auth'
import { resolveScope, type ScopeInfo } from '../auth/scopeService'
import { listIssues } from '../domain/issueService'
import { listSolutions } from '../domain/issueService'
import { scoreSolutions } from '../agent/solutionScorer'
import { getFinanceSummary } from './financeAnalytics'

export type InsightKind = 'risk' | 'expiry' | 'stock' | 'logistics' | 'finance' | 'demand' | 'coverage'

export interface InsightCard {
  id: string
  kind: InsightKind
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

const order = { urgent: 0, high: 1, mid: 2, low: 3 }

function brief(value: unknown, max = 42) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function money(amount: number) {
  return `￥${Math.round(amount).toLocaleString('zh-CN')}`
}

function scopeFilter(scope: ScopeInfo, column = 's.location_id'): { sql: string; params: string[] } {
  if (scope.allLocations) return { sql: '', params: [] }
  if (!scope.locationIds.length) return { sql: ' AND 1=0', params: [] }
  return { sql: ` AND ${column} IN (${scope.locationIds.map(() => '?').join(',')})`, params: scope.locationIds }
}

function categoryFilter(scope: ScopeInfo, column = 'sk.category'): { sql: string; params: string[] } {
  if (scope.categories === null) return { sql: '', params: [] }
  if (!scope.categories.length) return { sql: ' AND 1=0', params: [] }
  return { sql: ` AND ${column} IN (${scope.categories.map(() => '?').join(',')})`, params: scope.categories }
}

export async function buildInsights(user: AuthUser, limit = 10): Promise<InsightCard[]> {
  const scope = await resolveScope(user)
  const cards: InsightCard[] = []
  const issueRows = (await listIssues(user.tenantId, 8, scope.locationIds, 'all')).filter((i) => i.status !== 'rejected')

  for (const issue of issueRows) {
    const scored = scoreSolutions(await listSolutions(issue.id, 2), Number(issue.confidence))
    const confidence = Number(issue.confidence || 0.7)
    cards.push({
      id: `risk:${issue.id}`,
      kind: 'risk',
      title: issue.title,
      signal: brief(issue.description || issue.root_cause || issue.title, 46),
      prediction: confidence >= 0.8 ? '预计 24 小时内扩大为缺货或客户投诉，建议优先处置。' : '预计 3 天内影响门店履约，建议先复核再决策。',
      suggestion: scored[0] ? `建议采用「${brief(scored[0].title, 18)}」，由有权者确认后执行。` : '建议先做只读分析，再确定处置方案。',
      confidence,
      priority: issue.level === 'urgent' ? 'urgent' : confidence >= 0.8 ? 'high' : 'mid',
      locationId: String(issue.location_id),
      locationName: scope.locationNames[scope.locationIds.indexOf(String(issue.location_id))] || '当前权限范围',
      prompt: `[insight:risk:${issue.id}] ${issue.title}`,
      synthetic: true,
    })
  }

  const snapshotFilter = scopeFilter(scope)
  const stockCategoryFilter = categoryFilter(scope)
  const lowStock = await db.query(`SELECT s.location_id,s.sku_id,s.available,sk.code AS sku,l.name AS location
    FROM snapshots s JOIN skus sk ON sk.id=s.sku_id JOIN locations l ON l.id=s.location_id
    WHERE l.tenant_id=? AND s.available<=12${snapshotFilter.sql}${stockCategoryFilter.sql} ORDER BY s.available ASC LIMIT 8`,
  [user.tenantId, ...snapshotFilter.params, ...stockCategoryFilter.params])
  for (const row of lowStock) {
    const available = Number(row.available || 0)
    cards.push({
      id: `stock:${String(row.location_id)}:${String(row.sku_id)}`,
      kind: 'stock',
      title: `${String(row.sku)} 库存偏低`,
      signal: `${String(row.location)} 可用 ${available} 件，低于动态安全水位。`,
      prediction: available <= 6 ? '按近 7 日销售速度，预计 2 天内断货。' : '预计 3–5 天内触发安全库存预警。',
      suggestion: '建议核对在途与相邻店库存，再决定是否申请调拨。',
      confidence: Math.min(0.95, 0.62 + (12 - available) * 0.03),
      priority: available <= 6 ? 'high' : 'mid',
      locationId: String(row.location_id),
      locationName: String(row.location),
      prompt: `[insight:stock:${String(row.sku_id)}] ${String(row.code || '')} 库存偏低`,
      synthetic: true,
    })
  }

  const expiryFilter = scopeFilter(scope)
  const expiryCategoryFilter = categoryFilter(scope)
  const expiry = await db.query(`SELECT b.code AS batch,b.expiry_at,s.location_id,s.available,sk.code AS sku,l.name AS location
    FROM snapshots s JOIN batches b ON b.id=s.batch_id JOIN skus sk ON sk.id=s.sku_id JOIN locations l ON l.id=s.location_id
    WHERE l.tenant_id=? AND b.expiry_at IS NOT NULL AND b.expiry_at<=?${expiryFilter.sql}${expiryCategoryFilter.sql} LIMIT 8`,
  [user.tenantId, new Date(Date.now() + 7 * 86400000).toISOString(), ...expiryFilter.params, ...expiryCategoryFilter.params])
  for (const row of expiry) {
    const days = Math.max(0, Math.ceil((new Date(String(row.expiry_at)).getTime() - Date.now()) / 86400000))
    cards.push({
      id: `expiry:${String(row.batch)}:${String(row.location_id)}`,
      kind: 'expiry',
      title: `${String(row.sku)} 临期批次 ${String(row.batch)}`,
      signal: `${String(row.location)} 剩余 ${Number(row.available || 0)} 件，距到期 ${days} 天。`,
      prediction: days <= 2 ? '预计到期前难以售罄，存在报废风险。' : '未来一周存在临期积压风险，建议提前处理。',
      suggestion: '建议生成促销 / 捆绑草稿，人工审核后执行。',
      confidence: 0.86,
      priority: days <= 2 ? 'urgent' : 'mid',
      locationId: String(row.location_id),
      locationName: String(row.location),
      prompt: `[insight:expiry:${String(row.batch)}] ${String(row.sku)} 临期处置`,
      synthetic: true,
    })
  }

  // 范围条件下推到 SQL 后再 LIMIT，避免范围外运单挤占名额导致可见运单被漏掉。
  const shipScopeSql = scope.allLocations
    ? ''
    : (scope.locationNames.length
      ? ` AND (to_loc IN (${scope.locationNames.map(() => '?').join(',')}) OR from_loc IN (${scope.locationNames.map(() => '?').join(',')}))`
      : ' AND 1=0')
  const shipments = await db.query(
    `SELECT * FROM shipments WHERE tenant_id=? AND progress<100${shipScopeSql} ORDER BY eta ASC LIMIT 10`,
    [user.tenantId, ...(scope.allLocations ? [] : [...scope.locationNames, ...scope.locationNames])],
  )
  for (const row of shipments) {
    const locationId = scope.locationIds.find((id) => scope.locationNames[scope.locationIds.indexOf(id)] === String(row.to_loc))
    cards.push({
      id: `logistics:${String(row.id)}`,
      kind: 'logistics',
      title: `运单 ${String(row.code)} 进度待跟进`,
      signal: `${String(row.from_loc)} → ${String(row.to_loc)}，进度 ${Number(row.progress || 0)}%，预计到达 ${String(row.eta).replace(/h$/i, ' 小时')}。`,
      prediction: Number(row.progress || 0) < 50 ? '存在延误风险，可能影响门店收货计划。' : '预计即将到店，建议提前准备签收复核。',
      suggestion: '建议核对物流轨迹并准备收货回单，异常节点交人工处理。',
      confidence: 0.72,
      priority: Number(row.progress || 0) < 50 ? 'mid' : 'low',
      locationId: locationId || '',
      locationName: String(row.to_loc),
      prompt: `[insight:logistics:${String(row.id)}] ${String(row.code)} 进度跟进`,
      synthetic: true,
    })
  }

  if (user.amountPermission) {
    const finance = await getFinanceSummary(user.tenantId, 'day', scope.locationIds, scope.categories)
    if (finance.current.amount > 0) {
      cards.push({
        id: 'finance:day',
        kind: 'finance',
        title: '当日销售波动预测',
        signal: `当日销售 ${money(finance.current.amount)}，环比 ${(finance.mom * 100).toFixed(1)}%。`,
        prediction: finance.mom < -0.05 ? '按当前趋势，明日销售可能继续下滑。' : '当前趋势稳定，建议保持现有备货节奏。',
        suggestion: '建议复核渠道口径与重点商品动销，再决定是否调整补货。',

        confidence: 0.68,
        priority: finance.mom < -0.05 ? 'high' : 'low',
        locationId: scope.locationIds[0] || '',
        locationName: scope.locationNames[0] || '当前权限范围',
        prompt: '[insight:finance:day] 复核当日销售波动',
        synthetic: true,
      })
    }
  }

  const currentFrom = new Date(Date.now() - 7 * 86400000).toISOString()
  const previousFrom = new Date(Date.now() - 14 * 86400000).toISOString()
  const salesFilter = scope.allLocations ? '' : (scope.locationIds.length ? ` AND f.location_id IN (${scope.locationIds.map(() => '?').join(',')})` : ' AND 1=0')
  const salesCategoryFilter = categoryFilter(scope)
  const trends = await db.query(`SELECT sk.code AS sku,l.name AS location,l.id AS location_id,
      SUM(CASE WHEN f.occurred_at>=? THEN f.amount ELSE 0 END) AS current_amount,
      SUM(CASE WHEN f.occurred_at<? THEN f.amount ELSE 0 END) AS previous_amount,
      SUM(CASE WHEN f.occurred_at>=? THEN f.quantity ELSE 0 END) AS current_qty,
      SUM(CASE WHEN f.occurred_at<? THEN f.quantity ELSE 0 END) AS previous_qty
    FROM sales_facts f JOIN skus sk ON sk.id=f.sku_id JOIN locations l ON l.id=f.location_id
    WHERE f.tenant_id=? AND f.occurred_at>=?${salesFilter}${salesCategoryFilter.sql}
    GROUP BY f.sku_id,f.location_id ORDER BY current_amount ASC LIMIT 8`,
  [currentFrom, currentFrom, currentFrom, currentFrom, user.tenantId, previousFrom, ...(scope.allLocations ? [] : scope.locationIds), ...salesCategoryFilter.params])
  for (const row of trends) {
    const current = Number(row.current_amount || 0)
    const previous = Number(row.previous_amount || 0)
    const rate = previous > 0 ? (current - previous) / previous : current > 0 ? 1 : 0
    cards.push({
      id: `demand:${String(row.location_id)}:${String(row.sku)}`,
      kind: 'demand',
      title: `${String(row.sku)} 动销趋势异常`,
      signal: user.amountPermission
        ? `${String(row.location)} 近 7 日 ${money(current)}，前 7 日 ${money(previous)}。`
        : `${String(row.location)} 近 7 日售出 ${Math.round(Number(row.current_qty || 0))} 件，前 7 日 ${Math.round(Number(row.previous_qty || 0))} 件。`,
      prediction: rate < -0.1 ? '按当前趋势，未来一周该商品动销可能持续走低。' : '销售走强，未来一周可能出现备货缺口。',
      suggestion: rate < -0.1 ? '建议复核陈列与促销，再决定是否调价。' : '建议核对在途库存并提前补货。',
      confidence: 0.64,
      priority: rate < -0.1 ? 'mid' : 'low',
      locationId: String(row.location_id),
      locationName: String(row.location),
      prompt: `[insight:demand:${String(row.sku)}] ${String(row.sku)} 动销趋势`,
      synthetic: true,
    })
  }

  const coverageFilter = scopeFilter(scope, 'l.id')
  const coverageCategorySql = scope.categories === null
    ? ''
    : scope.categories.length
      ? ` AND (s.id IS NULL OR sk.category IN (${scope.categories.map(() => '?').join(',')}))`
      : ' AND s.id IS NULL'
  const coverage = await db.query(`SELECT l.id AS location_id,l.name AS location,COUNT(s.id) AS skus,
      SUM(CASE WHEN s.available<=20 THEN 1 ELSE 0 END) AS low_count
    FROM locations l LEFT JOIN snapshots s ON s.location_id=l.id LEFT JOIN skus sk ON sk.id=s.sku_id
    WHERE l.tenant_id=?${coverageFilter.sql}${coverageCategorySql} GROUP BY l.id,l.name HAVING low_count>0 OR (skus>0 AND skus<5) LIMIT 8`,
  [user.tenantId, ...coverageFilter.params, ...(scope.categories || [])])
  for (const row of coverage) {
    cards.push({
      id: `coverage:${String(row.location_id)}`,
      kind: 'coverage',
      title: `${String(row.location)} 库存结构待优化`,
      signal: `在架 ${Number(row.skus || 0)} 个商品，其中 ${Number(row.low_count || 0)} 个低于安全库存。`,
      prediction: '结构失衡可能影响补货效率与门店履约，建议关注低库存商品。',
      suggestion: '建议先做只读复核，再生成调拨 / 补货草稿等待授权。',
      confidence: 0.58,
      priority: Number(row.low_count || 0) > 1 ? 'mid' : 'low',
      locationId: String(row.location_id),
      locationName: String(row.location),
      prompt: `[insight:coverage:${String(row.location_id)}] ${String(row.location)} 库存结构优化`,
      synthetic: true,
    })
  }

  return cards
    .sort((a, b) => order[a.priority] - order[b.priority] || b.confidence - a.confidence)
    .slice(0, limit)
}

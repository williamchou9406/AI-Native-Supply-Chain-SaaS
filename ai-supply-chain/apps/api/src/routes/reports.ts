import { Router } from 'express'
import { ok, fail } from '../http'
import { authMiddleware, requirePermission } from '../middleware/auth'
import { db } from '../db'
import { buildBriefing, buildFullScan, saveReport } from '../modules/analytics/reportService'
import { getFinanceSummary } from '../modules/analytics/financeAnalytics'
import { resolveScope, withinCategoryScope } from '../modules/auth/scopeService'

export const reportsRouter = Router()
reportsRouter.use(authMiddleware)

reportsRouter.get('/briefing', async (req, res) => {
  const report = await buildBriefing(req.user!)
  await saveReport(req.user!, 'briefing', report as unknown as Record<string, unknown>)
  ok(res, report)
})

reportsRouter.get('/full-scan', async (req, res) => {
  const report = await buildFullScan(req.user!)
  await saveReport(req.user!, 'fullScan', report as unknown as Record<string, unknown>)
  ok(res, report)
})

// 财务接口沿用 amountPermission 作为金额闸门；该权限由角色默认授予或细粒度权限码推导，
// 不再额外要求 finance.view（旧的默认权限码集合未分配该码，避免升级后管理员失去访问）。
reportsRouter.get('/finance', async (req, res) => {
  if (!req.user!.amountPermission) { fail(res, 403, '当前角色无金额权限'); return }
  const period = (req.query.period as 'day' | 'week' | 'month') || 'day'
  if (!['day', 'week', 'month'].includes(period)) { fail(res, 400, 'period 参数无效'); return }
  const scope = await resolveScope(req.user!)
  ok(res, await getFinanceSummary(req.user!.tenantId, period, scope.locationIds, scope.categories))
})

/** 临期批次列表：权限内（位置 + 品类范围）且到期日在窗口内的批次与可用库存。 */
reportsRouter.get('/expiry', requirePermission('goods.view'), async (req, res) => {
  const scope = await resolveScope(req.user!)
  const days = Math.min(90, Math.max(1, Number(req.query.days || 7) || 7))
  const now = Date.now()
  const until = new Date(now + days * 86_400_000).toISOString()
  const rows = await db.query<{
    batch_id: string; batch_code: string; expiry_at: string; sku_id: string; sku_code: string; sku_name: string; category: string; unit: string
    location_id: string; location_name: string; location_type: string; available: number
    bin_location: string | null; source: string; synthetic: number; business_date: string; captured_at: string
  }>(
    `SELECT b.id AS batch_id, b.code AS batch_code, b.expiry_at, sk.id AS sku_id, sk.code AS sku_code, sk.name AS sku_name,
            sk.category, sk.unit, l.id AS location_id, l.name AS location_name, l.type AS location_type,
            sn.available, sn.bin_location, sn.source, sn.synthetic, sn.business_date, sn.captured_at
     FROM batches b
     JOIN skus sk ON sk.id=b.sku_id
     JOIN snapshots sn ON sn.batch_id=b.id
     JOIN locations l ON l.id=sn.location_id
     WHERE l.tenant_id=? AND b.expiry_at IS NOT NULL AND b.expiry_at <= ?
       AND (${scope.allLocations ? '1=1' : (scope.locationIds.length ? `sn.location_id IN (${scope.locationIds.map(() => '?').join(',')})` : '1=0')})
       AND (${scope.categories === null ? '1=1' : (scope.categories.length ? `sk.category IN (${scope.categories.map(() => '?').join(',')})` : '1=0')})
     ORDER BY b.expiry_at ASC`,
    [
      req.user!.tenantId, until,
      ...(scope.allLocations ? [] : scope.locationIds),
      ...(scope.categories === null ? [] : scope.categories),
    ],
  )
  // 同一批次×场地只取最新业务日期快照的可用量，避免跨日快照累加。
  const latest = new Map<string, typeof rows[number]>()
  for (const row of rows) {
    const key = `${row.location_id}::${row.sku_id}::${row.batch_id}`
    const current = latest.get(key)
    const rowDate = row.business_date || String(row.captured_at || '').slice(0, 10)
    const currentDate = current ? (current.business_date || String(current.captured_at || '').slice(0, 10)) : ''
    if (!current || rowDate > currentDate
      || (rowDate === currentDate && String(row.captured_at || '') >= String(current.captured_at || ''))) {
      latest.set(key, row)
    }
  }
  const items = [...latest.values()]
    .filter((row) => (scope.allLocations || scope.locationIds.includes(String(row.location_id)))
      && withinCategoryScope(scope, row.category))
    .sort((a, b) => String(a.expiry_at).localeCompare(String(b.expiry_at)))
    .slice(0, 300)
    .map((row) => {
      const expiry = String(row.expiry_at)
      const daysLeft = Math.ceil((Date.parse(expiry) - now) / 86_400_000)
      return {
        batchCode: row.batch_code, expiryAt: expiry, daysLeft, expired: daysLeft <= 0,
        skuCode: row.sku_code, skuName: row.sku_name, category: row.category, unit: row.unit,
        locationId: row.location_id, locationName: row.location_name, locationType: row.location_type,
        available: Number(row.available), binLocation: row.bin_location || '',
        source: row.source, synthetic: Number(row.synthetic) === 1,
      }
    })
  ok(res, { days, generatedAt: new Date(now).toISOString(), items })
})

reportsRouter.get('/', async (req, res) => {
  const rows = await db.query('SELECT id,kind,title,created_at FROM agent_reports WHERE tenant_id=? AND user_id=? ORDER BY created_at DESC LIMIT 20',
    [req.user!.tenantId, req.user!.id])
  ok(res, rows)
})

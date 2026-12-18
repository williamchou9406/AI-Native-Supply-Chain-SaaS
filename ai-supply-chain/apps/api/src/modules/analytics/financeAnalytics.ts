import { db } from '../../db'

export interface FinanceSummary {
  period: string
  current: { quantity: number; amount: number }
  previous: { quantity: number; amount: number }
  lastYear: { quantity: number; amount: number }
  yoy: number
  mom: number
  synthetic: boolean
}

function change(current: number, previous: number) {
  // 无对比基数时不虚构 +100%，返回 0 表示无可用环比/同比。
  if (!previous) return 0
  return Number(((current - previous) / previous).toFixed(3))
}

export async function getFinanceSummary(
  tenantId: string, period: 'day' | 'week' | 'month' = 'day',
  allowedLocationIds?: string[], allowedCategories?: string[] | null,
): Promise<FinanceSummary> {
  const days = period === 'day' ? 1 : period === 'week' ? 7 : 30
  const now = Date.now()
  const dayMs = 86400000
  const currentFrom = now - days * dayMs
  const previousFrom = now - days * 2 * dayMs
  const lastYearFrom = now - 365 * dayMs - days * dayMs
  const lastYearTo = now - 365 * dayMs
  const scopeSql = allowedLocationIds
    ? (allowedLocationIds.length ? ` AND sf.location_id IN (${allowedLocationIds.map(() => '?').join(',')})` : ' AND 1=0')
    : ''
  // 品类范围下推到 SQL：null 表示不限品类；空数组表示无品类可看（1=0）。
  const categorySql = allowedCategories == null ? ''
    : (allowedCategories.length ? ` AND sk.category IN (${allowedCategories.map(() => '?').join(',')})` : ' AND 1=0')
  const rows = await db.query(
    `SELECT sf.occurred_at,sf.quantity,sf.amount FROM sales_facts sf
     JOIN skus sk ON sk.id=sf.sku_id AND sk.tenant_id=sf.tenant_id
     WHERE sf.tenant_id=? AND sf.occurred_at>=?${scopeSql}${categorySql}`,
    [tenantId, new Date(lastYearFrom).toISOString(), ...(allowedLocationIds || []), ...(allowedCategories || [])],
  )
  const current = { quantity: 0, amount: 0 }
  const previous = { quantity: 0, amount: 0 }
  const lastYear = { quantity: 0, amount: 0 }
  for (const row of rows) {
    const time = new Date(row.occurred_at as string).getTime()
    const target = time > now ? null
      : time >= currentFrom ? current
        : time >= previousFrom ? previous
          : time < lastYearTo ? lastYear : null
    if (!target) continue
    target.quantity += Number(row.quantity)
    target.amount += Number(row.amount)
  }
  return {
    period, current, previous, lastYear,
    yoy: change(current.amount, lastYear.amount),
    mom: change(current.amount, previous.amount),
    synthetic: true,
  }
}

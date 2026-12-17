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

export async function getFinanceSummary(tenantId: string, period: 'day' | 'week' | 'month' = 'day', allowedLocationIds?: string[]): Promise<FinanceSummary> {
  const days = period === 'day' ? 1 : period === 'week' ? 7 : 30
  const now = Date.now()
  const dayMs = 86400000
  const currentFrom = now - days * dayMs
  const previousFrom = now - days * 2 * dayMs
  const lastYearFrom = now - 365 * dayMs - days * dayMs
  const lastYearTo = now - 365 * dayMs
  const scopeSql = allowedLocationIds
    ? (allowedLocationIds.length ? ` AND location_id IN (${allowedLocationIds.map(() => '?').join(',')})` : ' AND 1=0')
    : ''
  const rows = await db.query(
    `SELECT occurred_at,quantity,amount FROM sales_facts WHERE tenant_id=? AND occurred_at>=?${scopeSql}`,
    [tenantId, new Date(lastYearFrom).toISOString(), ...(allowedLocationIds || [])],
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

import { db } from '../../db'

export interface CalculationResult {
  skuId: string
  locationId: string
  currentStock: number
  dailyConsumption: number
  hoursToStockout: number
  gap: number
  ruleVersion: string
}

/** 确定性计算：库存、售罄时间、缺口——数值来自规则，不来自大模型。 */
export function calculateStockout(snapshot: { quantity: number; available: number }, dailyRate: number): CalculationResult {
  const currentStock = Math.max(0, Number.isFinite(snapshot.available) ? snapshot.available : 0)
  const safeRate = Number.isFinite(dailyRate) && dailyRate > 0 ? dailyRate : 0
  const hoursToStockout = safeRate > 0 ? Math.round((currentStock / safeRate) * 24 * 10) / 10 : 999
  const gap = Math.max(0, Math.ceil(safeRate * 2 - currentStock))
  return {
    skuId: '', locationId: '', currentStock, dailyConsumption: safeRate,
    hoursToStockout, gap, ruleVersion: 'v2.3',
  }
}

/** 从数据库聚合每个 SKU×位置的近期销售速率（无历史时返回默认 L4 估算）。 */
export async function estimateDailyRate(skuId: string, locationId: string): Promise<number> {
  // 第一批数据无销售历史表，使用快照自身作为冷启动估算（规则基线）
  const rows = await db.query('SELECT quantity FROM snapshots WHERE sku_id=? AND location_id=? ORDER BY captured_at DESC LIMIT 2', [skuId, locationId])
  if (rows.length < 1) return 0
  const qty = Number(rows[0].quantity)
  // 冷启动假设：L4 大促日销 ≈ 当前库存 × 4（仅演示，规则基线）
  return qty > 0 ? qty * 4 : 0
}

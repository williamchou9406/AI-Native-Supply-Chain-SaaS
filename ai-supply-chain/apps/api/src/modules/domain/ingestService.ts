import { db } from '../../db'
import { audit } from '../audit/auditService'
import type { AuthUser } from '../../middleware/auth'

const fields: Record<string, string[]> = {
  sales_daily: ['date', 'store', 'sku', 'qty'],
  inventory_snapshot: ['capturedAt', 'location', 'sku', 'qty'],
}

export async function manualIngest(user: AuthUser, type: string, values: Record<string, unknown>) {
  if (!fields[type]) return { ok: false as const, code: 400, message: '未知的录入类型' }
  const errors: string[] = []
  for (const field of fields[type]) {
    if (values[field] === undefined || values[field] === null || String(values[field]).trim() === '') errors.push(`${field} 必填`)
  }
  const qty = Number(values.qty)
  if (values.qty !== undefined && (!Number.isFinite(qty) || qty < 0 || qty > 1000000)) errors.push('qty 必须为正数且不超过 1000000')
  const batchId = `IMP-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
  await db.execute(`INSERT INTO import_batches(id,tenant_id,batch_no,source_type,row_count,accepted,rejected,mapping_version,errors,imported_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), user.tenantId, batchId, 'manual_form', 1, errors.length ? 0 : 1,
    errors.length, 'v2.3', JSON.stringify(errors.map((e) => ({ row: 1, field: '表单', reason: e }))), new Date().toISOString()])
  if (!errors.length && type === 'inventory_snapshot') {
    await db.execute(`INSERT INTO snapshots(id,sku_id,location_id,quantity,available,locked,in_transit,source,captured_at,synthetic)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), String(values.sku), String(values.location), qty,
      qty, 0, 0, 'manual_form', new Date().toISOString(), 0])
  }
  await audit(user, 'ingest.manual', `${type}/${batchId}`)
  return { ok: true as const, batchId, accepted: errors.length ? 0 : 1, errors }
}

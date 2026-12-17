import { Router } from 'express'
import multer from 'multer'
import * as XLSX from 'xlsx'
import { db } from '../db'
import { ok, fail } from '../http'
import { authMiddleware, type AuthUser } from '../middleware/auth'
import { resolveScope, withinScope } from '../modules/auth/scopeService'

interface TargetResolver {
  (location: unknown, sku: unknown): { error?: string; locationId?: string; skuId?: string }
}

/** 一次性预加载场地/SKU/数据边界，避免逐行查库造成 N+1 与事件循环阻塞。 */
async function createTargetResolver(user: AuthUser): Promise<TargetResolver> {
  const [scope, locations, skus] = await Promise.all([
    resolveScope(user),
    db.query<{ id: string; name: string }>('SELECT id,name FROM locations WHERE tenant_id=?', [user.tenantId]),
    db.query<{ id: string; code: string }>('SELECT id,code FROM skus WHERE tenant_id=?', [user.tenantId]),
  ])
  const locMap = new Map<string, string>()
  locations.forEach((l) => { locMap.set(l.id, l.id); locMap.set(l.name, l.id) })
  const skuMap = new Map<string, string>()
  skus.forEach((s) => { skuMap.set(s.id, s.id); skuMap.set(s.code, s.id) })
  return (location: unknown, sku: unknown) => {
    const locId = locMap.get(String(location))
    if (!locId || !withinScope(scope, locId)) return { error: '录入地点不存在或超出数据权限范围' }
    const skuId = skuMap.get(String(sku))
    if (!skuId) return { error: 'SKU 不存在或不属于当前租户' }
    return { locationId: locId, skuId }
  }
}

function validQty(value: unknown) {
  const qty = Number(value)
  return Number.isFinite(qty) && qty >= 0 && qty <= 1_000_000
}
import { audit } from '../modules/audit/auditService'

interface ImportBatch {
  batchId: string; batchNo?: string; sourceType: 'manual_form' | 'excel'
  importedAt: string; rowCount: number; accepted: number; rejected: number
  mappingVersion: string; errors: { row: number; field: string; reason: string }[]
}

export const ingestRouter = Router()
ingestRouter.use(authMiddleware)

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })

const TYPE_FIELDS: Record<string, string[]> = {
  sales_daily: ['date', 'store', 'sku', 'qty'],
  inventory_snapshot: ['capturedAt', 'location', 'sku', 'qty'],
  shipping_receiving: ['shipNo', 'from', 'to', 'sku', 'qty'],
}

function validateRow(type: string, row: Record<string, unknown>): string[] {
  const errors: string[] = []
  for (const f of TYPE_FIELDS[type] || []) {
    const v = row[f]
    if (v === undefined || v === null || String(v).trim() === '') errors.push(`${f} 必填`)
    if (['qty'].includes(f) && v && Number.isNaN(Number(v))) errors.push(`${f} 必须为数字`)
  }
  return errors
}

async function resolveTarget(user: AuthUser, location: unknown, sku: unknown) {
  const resolver = await createTargetResolver(user)
  return resolver(location, sku)
}

async function saveBatch(tenantId: string, batch: ImportBatch, tx: Pick<typeof db, 'execute'> = db) {
  await tx.execute(`INSERT INTO import_batches(id,tenant_id,batch_no,source_type,row_count,accepted,rejected,mapping_version,errors,imported_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`, [batch.batchId, tenantId, batch.batchNo || batch.batchId, batch.sourceType, batch.rowCount,
    batch.accepted, batch.rejected, batch.mappingVersion, JSON.stringify(batch.errors), batch.importedAt])
}

ingestRouter.post('/manual', async (req, res) => {
  const { type, values } = req.body as { type: string; values: Record<string, unknown> }
  if (!TYPE_FIELDS[type]) { fail(res, 400, '未知的录入类型'); return }
  const errors = validateRow(type, values || {})
  if (type === 'inventory_snapshot' && !validQty(values?.qty)) errors.push('qty 必须为正数且不超过 1000000')
  let target: Awaited<ReturnType<typeof resolveTarget>> | null = null
  if (errors.length === 0 && type === 'inventory_snapshot') {
    target = await resolveTarget(req.user!, values.location, values.sku)
    if (target.error) errors.push(target.error)
  }
  const batchId = `IMP-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
  const batch: ImportBatch & { batchNo: string } = {
    batchId, batchNo: batchId, sourceType: 'manual_form', importedAt: new Date().toISOString(),
    rowCount: 1, accepted: errors.length === 0 ? 1 : 0, rejected: errors.length,
    mappingVersion: 'v2.3', errors: errors.map((e) => ({ row: 1, field: '表单', reason: e })),
  }
  await saveBatch(req.user!.tenantId, batch)

  if (errors.length === 0 && type === 'inventory_snapshot' && target && !target.error) {
    await db.execute(`INSERT INTO snapshots(id,sku_id,location_id,quantity,available,locked,in_transit,source,captured_at,synthetic)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), target.skuId, target.locationId, Number(values.qty),
      Number(values.qty), 0, 0, 'manual_form', new Date().toISOString(), 0])
  }
  await audit(req.user!, 'ingest.manual', `${type}/${batchId}`)
  ok(res, { batch, errors }, { synthetic: false })
})

ingestRouter.post('/excel', upload.single('file'), async (req, res) => {
  if (!req.file) { fail(res, 400, '请上传文件'); return }
  const type = (req.body.type as string) || 'inventory_snapshot'
  if (!TYPE_FIELDS[type]) { fail(res, 400, '未知的录入类型'); return }

  const workbook = XLSX.read(req.file.buffer, { type: 'buffer' })
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
  if (raw.length < 2) { fail(res, 400, '文件无数据行'); return }

  if (raw.length - 1 > 5000) { fail(res, 400, '单次导入不得超过 5000 行'); return }
  const headers = (raw[0] as unknown[]).map(String)
  const alias: Record<string, Record<string, string>> = {
    inventory_snapshot: { '门店': 'location', '位置': 'location', 'SKU编码': 'sku', 'sku': 'sku', '数量': 'qty', '在库数量': 'qty', '效期': 'expiry' },
    sales_daily: { '日期': 'date', '销售日期': 'date', '门店': 'store', 'SKU编码': 'sku', '销量': 'qty', '销售数量': 'qty' },
    shipping_receiving: { '单号': 'shipNo', '运单号': 'shipNo', '发货方': 'from', '收货方': 'to', 'SKU编码': 'sku', '数量': 'qty' },
  }
  const headerMap: Record<number, string> = {}
  headers.forEach((h, i) => {
    const k = alias[type]?.[h.trim()] || TYPE_FIELDS[type].find((f) => f.toLowerCase() === h.trim().toLowerCase())
    if (k) headerMap[i] = k
  })

  const resolveTarget = type === 'inventory_snapshot' ? await createTargetResolver(req.user!) : null
  const accepted: Record<string, unknown>[] = []
  const errors: { row: number; field: string; reason: string }[] = []
  for (const [idx, cells] of (raw.slice(1) as unknown[][]).entries()) {
    const row: Record<string, unknown> = {}
    cells.forEach((c, i) => { if (headerMap[i]) row[headerMap[i]] = c })
    const errs = validateRow(type, row)
    if (type === 'inventory_snapshot' && !validQty(row.qty)) errs.push('qty 必须为正数且不超过 1000000')
    if (errs.length === 0 && resolveTarget) {
      const target = resolveTarget(row.location, row.sku)
      if (target.error) errs.push(target.error)
      else Object.assign(row, { locationId: target.locationId, skuId: target.skuId })
    }
    if (errs.length === 0) accepted.push({ ...row, synthetic: false })
    else errs.forEach((e) => errors.push({ row: idx + 1, field: '行', reason: e }))
  }

  const batchId = `IMP-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
  const batch: ImportBatch & { batchNo: string } = {
    batchId, batchNo: batchId, sourceType: 'excel', importedAt: new Date().toISOString(),
    rowCount: raw.length - 1, accepted: accepted.length, rejected: errors.length,
    mappingVersion: 'v2.3', errors,
  }
  await db.transaction(async (tx) => {
    await saveBatch(req.user!.tenantId, batch, tx)
    if (type === 'inventory_snapshot') {
      for (const row of accepted) {
        await tx.execute(`INSERT INTO snapshots(id,sku_id,location_id,quantity,available,locked,in_transit,source,captured_at,synthetic)
          VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), String(row.skuId), String(row.locationId), Number(row.qty),
          Number(row.qty), 0, 0, 'excel', new Date().toISOString(), 0])
      }
    }
  })
  await audit(req.user!, 'ingest.excel', `${type}/${batchId}`)
  ok(res, { batch, accepted: accepted.length })
})

ingestRouter.get('/batches', async (req, res) => {
  const rows = await db.query('SELECT * FROM import_batches WHERE tenant_id=? ORDER BY imported_at DESC LIMIT 50', [req.user!.tenantId])
  ok(res, rows.map((r) => ({ batchId: r.id, sourceType: r.source_type, rowCount: r.row_count, accepted: r.accepted,
    rejected: r.rejected, mappingVersion: r.mapping_version, importedAt: r.imported_at, errors: JSON.parse(r.errors as string) })))
})

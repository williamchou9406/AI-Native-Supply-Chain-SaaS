import { Router } from 'express'
import multer from 'multer'
import * as XLSX from 'xlsx'
import { db } from '../db'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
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

async function saveBatch(tenantId: string, batch: ImportBatch) {
  await db.execute(`INSERT INTO import_batches(id,tenant_id,batch_no,source_type,row_count,accepted,rejected,mapping_version,errors,imported_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`, [batch.batchId, tenantId, batch.batchNo || batch.batchId, batch.sourceType, batch.rowCount,
    batch.accepted, batch.rejected, batch.mappingVersion, JSON.stringify(batch.errors), batch.importedAt])
}

ingestRouter.post('/manual', async (req, res) => {
  const { type, values } = req.body as { type: string; values: Record<string, unknown> }
  if (!TYPE_FIELDS[type]) { fail(res, 400, '未知的录入类型'); return }
  const errors = validateRow(type, values || {})
  const batchId = `IMP-${Date.now()}`
  const batch: ImportBatch & { batchNo: string } = {
    batchId, batchNo: batchId, sourceType: 'manual_form', importedAt: new Date().toISOString(),
    rowCount: 1, accepted: errors.length === 0 ? 1 : 0, rejected: errors.length,
    mappingVersion: 'v2.3', errors: errors.map((e) => ({ row: 1, field: '表单', reason: e })),
  }
  await saveBatch(req.user!.tenantId, batch)

  if (errors.length === 0 && type === 'inventory_snapshot') {
    await db.execute(`INSERT INTO snapshots(id,sku_id,location_id,quantity,available,locked,in_transit,source,captured_at,synthetic)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), String(values.sku), String(values.location), Number(values.qty),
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

  const accepted: Record<string, unknown>[] = []
  const errors: { row: number; field: string; reason: string }[] = []
  ;(raw.slice(1) as unknown[][]).forEach((cells, idx) => {
    const row: Record<string, unknown> = {}
    cells.forEach((c, i) => { if (headerMap[i]) row[headerMap[i]] = c })
    const errs = validateRow(type, row)
    if (errs.length === 0) accepted.push({ ...row, synthetic: false })
    else errs.forEach((e) => errors.push({ row: idx + 1, field: '行', reason: e }))
  })

  const batchId = `IMP-${Date.now()}`
  const batch: ImportBatch & { batchNo: string } = {
    batchId, batchNo: batchId, sourceType: 'excel', importedAt: new Date().toISOString(),
    rowCount: raw.length - 1, accepted: accepted.length, rejected: errors.length,
    mappingVersion: 'v2.3', errors,
  }
  await saveBatch(req.user!.tenantId, batch)

  if (type === 'inventory_snapshot') {
    for (const row of accepted) {
      await db.execute(`INSERT INTO snapshots(id,sku_id,location_id,quantity,available,locked,in_transit,source,captured_at,synthetic)
        VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), String(row.sku), String(row.location), Number(row.qty),
        Number(row.qty), 0, 0, 'excel', new Date().toISOString(), 0])
    }
  }
  await audit(req.user!, 'ingest.excel', `${type}/${batchId}`)
  ok(res, { batch, accepted: accepted.length })
})

ingestRouter.get('/batches', async (req, res) => {
  const rows = await db.query('SELECT * FROM import_batches WHERE tenant_id=? ORDER BY imported_at DESC LIMIT 50', [req.user!.tenantId])
  ok(res, rows.map((r) => ({ batchId: r.id, sourceType: r.source_type, rowCount: r.row_count, accepted: r.accepted,
    rejected: r.rejected, mappingVersion: r.mapping_version, importedAt: r.imported_at, errors: JSON.parse(r.errors as string) })))
})

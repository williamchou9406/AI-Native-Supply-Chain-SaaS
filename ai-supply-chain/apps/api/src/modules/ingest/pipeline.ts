import { createHash } from 'node:crypto'
import * as XLSX from 'xlsx'
import { db, type DbAdapter } from '../../db'
import type { AuthUser } from '../../middleware/auth'
import { resolveScope, withinCategoryScope, withinScope, type ScopeInfo } from '../auth/scopeService'
import { audit } from '../audit/auditService'
import {
  FORM_SCHEMAS, INGEST_MAPPING_VERSION, LOCATION_TYPE_TO_INTERNAL, normalizeFormType,
  rowsFromTemplate, todayISO, validateAgainstSku, validateRow, validateTemplateHeaders,
  type IngestFormType, type RowError,
} from './schemas'

export interface BatchReceipt {
  batchId: string
  batchNo: string
  sourceType: string
  templateType: string
  templateLabel: string
  importedAt: string
  rowCount: number
  accepted: number
  rejected: number
  mappingVersion: string
  operatorId: string
  operatorName: string
  fileName: string
  fileHash: string
  status: string
  notice: string
  errors: RowError[]
}

export interface IngestResult {
  ok: boolean
  batch: BatchReceipt | null
  duplicate?: boolean
  originalBatchId?: string
  message?: string
}

export interface IngestFile {
  name: string
  mime: string
  buffer: Buffer
  sha256: string
}

export interface IngestRowInput {
  values: Record<string, unknown>
  /** 回执中的行号：人工表单为 1，Excel 为工作表行号（表头为第 1 行）。 */
  sheetRow: number
}

interface LocationRow {
  id: string; tenant_id: string; name: string; type: string
  code: string | null; org_name: string; temp_zones: string; area: number | null; status: string
}
interface SkuRow {
  id: string; tenant_id: string; code: string; name: string; unit: string
  barcode: string | null; category: string; brand: string; purchase_unit: string; storage_unit: string
  sales_unit: string; conversion: string; shelf_life_days: number | null; temp_zone: string
  supplier_name: string; status: string
}
interface BatchRow { id: string; sku_id: string; code: string; expiry_at: string | null; produced_at: string | null; status: string }
interface SnapshotRow {
  id: string; sku_id: string; location_id: string; batch_id: string | null; quantity: number; available: number
  locked: number; source: string; captured_at: string; stock_status: string; bin_location: string; unit: string
  business_date: string; version: number
}
interface SalesFactRow {
  id: string; tenant_id: string; location_id: string; sku_id: string; occurred_at: string; quantity: number
  amount: number; synthetic: number; record_type: string; unit: string; version: number; business_date: string
}
interface InboundRow {
  id: string; tenant_id: string; doc_no: string; doc_type: string; supplier_or_source: string; sku_id: string
  order_qty: number; unit: string; ordered_at: string; expected_at: string; status: string; version?: number
}
interface ReceiptRow {
  id: string; tenant_id: string; receipt_no: string; related_doc_no: string; location_id: string; sku_id: string
  batch_code: string; expiry_at: string; expected_qty: number; received_qty: number; unit: string
  diff_type: string; received_at: string; receiver: string; status: string
}

interface PreparedRow {
  rowNo: number
  rawValues: Record<string, unknown>
  normalized: Record<string, unknown>
  errors: RowError[]
  write?: (tx: DbAdapter, batchId: string, nowIso: string) => Promise<void>
}

function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

function safeJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return (value as T) ?? fallback
  try { return JSON.parse(value) as T } catch { return fallback }
}

function mapBatchRow(row: Record<string, unknown>): BatchReceipt {
  const templateType = String(row.template_type || '')
  const schema = (FORM_SCHEMAS as Record<string, { label: string }>)[templateType]
  return {
    batchId: String(row.id),
    batchNo: String(row.batch_no || row.id),
    sourceType: String(row.source_type || ''),
    templateType,
    templateLabel: schema?.label || '',
    importedAt: String(row.imported_at || ''),
    rowCount: Number(row.row_count || 0),
    accepted: Number(row.accepted || 0),
    rejected: Number(row.rejected || 0),
    mappingVersion: String(row.mapping_version || ''),
    operatorId: String(row.operator_id || ''),
    operatorName: String(row.operator_name || ''),
    fileName: String(row.file_name || ''),
    fileHash: String(row.file_hash || ''),
    status: String(row.status || 'accepted'),
    notice: String(row.notice || ''),
    errors: safeJson<RowError[]>(row.errors, []),
  }
}

export async function getBatchReceipt(tenantId: string, batchId: string): Promise<BatchReceipt | null> {
  const rows = await db.query('SELECT * FROM import_batches WHERE id=? AND tenant_id=?', [batchId, tenantId])
  return rows.length ? mapBatchRow(rows[0]) : null
}

interface ScopeRefs { locations: Array<{ id: string; code: string | null; name: string; type: string }>; skus: Array<{ id: string; code: string; category: string }> }

async function loadScopeRefs(tenantId: string): Promise<ScopeRefs> {
  const [locations, skus] = await Promise.all([
    db.query<{ id: string; code: string | null; name: string; type: string }>('SELECT id,code,name,type FROM locations WHERE tenant_id=?', [tenantId]),
    db.query<{ id: string; code: string; category: string }>('SELECT id,code,category FROM skus WHERE tenant_id=?', [tenantId]),
  ])
  return { locations, skus }
}

/** 判断导入批次/行是否处于调用者的位置与品类数据边界内（非全量权限用户只能看到完全落在范围内的批次）。 */
function batchVisibleToScope(scope: ScopeInfo, type: string, normalizedRows: Array<Record<string, unknown>>, refs: ScopeRefs): boolean {
  if (scope.allLocations && !scope.categories) return true
  if (!normalizedRows.length) return false
  const locInScope = (loc: { id: string } | undefined) => !!loc && (scope.allLocations || scope.locationIds.includes(loc.id))
  const locByValue = (value: unknown) => {
    const text = String(value ?? '').trim()
    if (!text) return undefined
    return refs.locations.find((l) => l.id === text || (l.code || '') === text || l.name === text || (l.code || '').toLowerCase() === text.toLowerCase())
  }
  const skuByValue = (value: unknown) => {
    const text = String(value ?? '').trim()
    if (!text) return undefined
    return refs.skus.find((s) => s.id === text || s.code.toLowerCase() === text.toLowerCase())
  }
  return normalizedRows.every((row) => {
    switch (type) {
      case 'location': {
        if (scope.allLocations) return true
        return locInScope(locByValue(row.code) || locByValue(row.name))
      }
      case 'product': {
        const sku = skuByValue(row.skuCode)
        return withinCategoryScope(scope, String(sku?.category || row.category || ''))
      }
      case 'inventory':
      case 'receipt': {
        const loc = locByValue(row.locationId) || locByValue(row.locationCode)
        if (!locInScope(loc)) return false
        const sku = skuByValue(row.skuId) || skuByValue(row.skuCode)
        return withinCategoryScope(scope, String(sku?.category || ''))
      }
      case 'sales': {
        const loc = locByValue(row.locationId) || locByValue(row.storeCode)
        if (!locInScope(loc)) return false
        const sku = skuByValue(row.skuId) || skuByValue(row.skuCode)
        return withinCategoryScope(scope, String(sku?.category || ''))
      }
      case 'inbound': {
        const sku = skuByValue(row.skuId) || skuByValue(row.skuCode)
        return withinCategoryScope(scope, String(sku?.category || ''))
      }
      default:
        return false
    }
  })
}

export async function listBatchReceipts(user: AuthUser, limit = 50): Promise<BatchReceipt[]> {
  const [scope, refs, rows] = await Promise.all([
    resolveScope(user),
    loadScopeRefs(user.tenantId),
    db.query('SELECT * FROM import_batches WHERE tenant_id=? ORDER BY imported_at DESC LIMIT ?', [user.tenantId, limit]),
  ])
  if (scope.allLocations && !scope.categories) return rows.map(mapBatchRow)
  if (!rows.length) return []
  const batchIds = rows.map((row) => String(row.id))
  const importRows = await db.query<{ batch_id: string; normalized: string }>(
    `SELECT batch_id,normalized FROM import_rows WHERE tenant_id=? AND batch_id IN (${batchIds.map(() => '?').join(',')})`,
    [user.tenantId, ...batchIds],
  )
  const rowsByBatch = new Map<string, Array<Record<string, unknown>>>()
  for (const row of importRows) {
    const parsed = safeJson<Record<string, unknown>>(row.normalized, {})
    const list = rowsByBatch.get(String(row.batch_id)) || []
    list.push(parsed && typeof parsed === 'object' ? parsed : {})
    rowsByBatch.set(String(row.batch_id), list)
  }
  return rows
    .filter((row) => batchVisibleToScope(scope, String(row.template_type || ''), rowsByBatch.get(String(row.id)) || [], refs))
    .map(mapBatchRow)
}

export async function getBatchDetail(user: AuthUser, batchId: string) {
  const batch = await getBatchReceipt(user.tenantId, batchId)
  if (!batch) return null
  const [rows, files] = await Promise.all([
    db.query('SELECT id,row_no,raw_payload,normalized,status,errors,created_at FROM import_rows WHERE tenant_id=? AND batch_id=? ORDER BY row_no ASC', [user.tenantId, batchId]),
    db.query('SELECT id,file_name,mime,size,sha256,created_at FROM import_files WHERE tenant_id=? AND batch_id=? ORDER BY created_at DESC', [user.tenantId, batchId]),
  ])
  const normalizedRows = rows.map((r) => safeJson<Record<string, unknown>>(r.normalized, {}))
  const [scope, refs] = await Promise.all([resolveScope(user), loadScopeRefs(user.tenantId)])
  if (!batchVisibleToScope(scope, batch.templateType, normalizedRows, refs)) return null
  return {
    batch,
    rows: rows.map((r, index) => ({
      id: r.id, rowNo: Number(r.row_no), raw: safeJson<unknown>(r.raw_payload, {}),
      normalized: normalizedRows[index], status: String(r.status),
      errors: safeJson<RowError[]>(r.errors, []),
    })),
    files,
  }
}

function makeBatchId(): string {
  return `IMP-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
}

function generatedSkuCode(existing: Set<string>): string {
  for (let i = 0; i < 10; i += 1) {
    const code = `SKU${Date.now().toString(36).toUpperCase()}${crypto.randomUUID().slice(0, 4).toUpperCase()}`
    if (!existing.has(code.toLowerCase())) return code
  }
  return `SKU-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
}

function findLocation(locations: LocationRow[], value: unknown): LocationRow | undefined {
  const text = String(value ?? '').trim()
  if (!text) return undefined
  return locations.find((l) => l.id === text || (l.code || '').toLowerCase() === text.toLowerCase() || l.name === text)
}

function findSku(skus: SkuRow[], value: unknown): SkuRow | undefined {
  const text = String(value ?? '').trim()
  if (!text) return undefined
  return skus.find((s) => s.id === text || s.code.toLowerCase() === text.toLowerCase())
}

function canOverwrite(user: AuthUser): boolean {
  return ['系统管理员', '城市经理', '供应链计划', '店长', '仓库主管', '普通用户', '门店收货员', '仓库人员'].includes(user.role)
}

interface ExistingContext {
  locations: LocationRow[]
  skus: SkuRow[]
  batches: BatchRow[]
  snapshots: SnapshotRow[]
  salesFacts: SalesFactRow[]
  inboundOrders: InboundRow[]
  receipts: ReceiptRow[]
}

async function loadContext(tenantId: string): Promise<ExistingContext> {
  const [locations, skus, batches, snapshots, salesFacts, inboundOrders, receipts] = await Promise.all([
    db.query<LocationRow>('SELECT * FROM locations WHERE tenant_id=?', [tenantId]),
    db.query<SkuRow>('SELECT * FROM skus WHERE tenant_id=?', [tenantId]),
    db.query<BatchRow>('SELECT b.* FROM batches b JOIN skus s ON s.id=b.sku_id WHERE s.tenant_id=?', [tenantId]),
    db.query<SnapshotRow>(`SELECT sn.* FROM snapshots sn JOIN locations l ON l.id=sn.location_id WHERE l.tenant_id=?`, [tenantId]),
    db.query<SalesFactRow>('SELECT * FROM sales_facts WHERE tenant_id=?', [tenantId]),
    db.query<InboundRow>('SELECT * FROM inbound_orders WHERE tenant_id=?', [tenantId]),
    db.query<ReceiptRow>('SELECT * FROM receipt_records WHERE tenant_id=?', [tenantId]),
  ])
  return { locations, skus, batches, snapshots, salesFacts, inboundOrders, receipts }
}

function snapshotKey(locationId: string, skuId: string, batchCode: string, businessDate: string) {
  return `${locationId}::${skuId}::${batchCode}::${businessDate}`
}
function salesKey(locationId: string, skuId: string, recordType: string, businessDate: string) {
  return `${locationId}::${skuId}::${recordType}::${businessDate}`
}

interface PrepareState {
  ctx: ExistingContext
  scope: ScopeInfo
  user: AuthUser
  source: 'manual_form' | 'excel' | 'connector'
  synthetic: number
  overwrite: boolean
  today: string
  seenLocationCodes: Map<string, number>
  seenSkuCodes: Map<string, number>
  seenBarcodes: Map<string, number>
  seenSnapshotKeys: Map<string, number>
  seenSalesKeys: Map<string, number>
  seenDocNos: Map<string, number>
  seenReceiptNos: Map<string, number>
  newBatches: Map<string, string>
}

function prepareRow(type: IngestFormType, values: Record<string, unknown>, rowNo: number, state: PrepareState): PreparedRow {
  const { normalized, errors: rawErrors } = validateRow(type, values, { today: state.today })
  const errors: RowError[] = rawErrors.map((e) => ({ ...e, row: rowNo }))
  const err = (field: string, reason: string) => errors.push({ row: rowNo, field, reason })
  const { ctx, scope, user, source, overwrite, today } = state
  const syntheticFlag = state.synthetic
  const id = crypto.randomUUID()
  let write: PreparedRow['write']

  if (type === 'location') {
    const code = String(normalized.code)
    const internalType = LOCATION_TYPE_TO_INTERNAL[String(normalized.type)] || String(normalized.type)
    const existed = ctx.locations.find((l) => (l.code || '').toLowerCase() === code.toLowerCase())
    if (state.seenLocationCodes.has(code.toLowerCase())) {
      err('位置编码', `与第 ${state.seenLocationCodes.get(code.toLowerCase())} 行业务键重复`)
    } else {
      state.seenLocationCodes.set(code.toLowerCase(), rowNo)
      if (existed) {
        const nextTempZones = Array.isArray(normalized.tempZones) ? normalized.tempZones : []
        const existedTempZones = safeJson<string[]>(existed.temp_zones, [])
        const nextArea = normalized.area === undefined ? null : Number(normalized.area)
        const existedArea = existed.area === null || existed.area === undefined ? null : Number(existed.area)
        const typeMatches = existed.type === internalType || existed.type === String(normalized.type)
          || (existed.type === 'front' && internalType === 'store')
        const same = existed.name === String(normalized.name)
          && typeMatches
          && String(existed.org_name || '') === String(normalized.org)
          && String(existed.status || '启用') === String(normalized.status)
          && JSON.stringify([...existedTempZones].sort()) === JSON.stringify([...nextTempZones].sort())
          && existedArea === nextArea
        if (!same) {
          if (!overwrite || !canOverwrite(user)) {
            err('位置编码', '位置编码已存在且内容不一致，需显式选择覆盖并具备权限')
          } else {
            const nextType = existed.type === 'front' && internalType === 'store' ? 'front' : internalType
            write = async (tx) => {
              await tx.execute(
                'UPDATE locations SET name=?,type=?,org_name=?,temp_zones=?,area=?,status=? WHERE id=? AND tenant_id=?',
                [String(normalized.name), nextType, String(normalized.org), JSON.stringify(nextTempZones),
                  nextArea, String(normalized.status), existed.id, user.tenantId],
              )
            }
          }
        }
      } else {
        const tempZones = JSON.stringify(Array.isArray(normalized.tempZones) ? normalized.tempZones : [])
        write = async (tx) => {
          await tx.execute(
            `INSERT INTO locations(id,tenant_id,name,type,code,org_name,temp_zones,area,status) VALUES(?,?,?,?,?,?,?,?,?)`,
            [id, user.tenantId, String(normalized.name), internalType, code, String(normalized.org), tempZones,
              normalized.area === undefined ? null : Number(normalized.area), String(normalized.status)],
          )
        }
      }
    }
  }

  if (type === 'product') {
    const existingCodes = new Set(ctx.skus.map((s) => s.code.toLowerCase()))
    for (const key of state.seenSkuCodes.keys()) existingCodes.add(key)
    const code = normalized.skuCode ? String(normalized.skuCode) : generatedSkuCode(existingCodes)
    normalized.skuCode = code
    const codeKey = code.toLowerCase()
    const barcode = normalized.barcode ? String(normalized.barcode) : ''
    const existed = ctx.skus.find((s) => s.code.toLowerCase() === codeKey)
    if (!withinCategoryScope(scope, String(normalized.category || ''))) {
      err('品类', '商品品类超出当前数据权限范围')
    }
    if (existed && !withinCategoryScope(scope, existed.category)) {
      err('内部SKU', '商品品类超出当前数据权限范围')
    }
    if (state.seenSkuCodes.has(codeKey)) {
      err('内部SKU', `与第 ${state.seenSkuCodes.get(codeKey)} 行业务键重复`)
    } else {
      state.seenSkuCodes.set(codeKey, rowNo)
      if (barcode) {
        if (state.seenBarcodes.has(barcode)) err('条码', `与第 ${state.seenBarcodes.get(barcode)} 行条码重复`)
        else state.seenBarcodes.set(barcode, rowNo)
        const dupBarcode = ctx.skus.find((s) => s.barcode === barcode && s.code.toLowerCase() !== codeKey)
        if (dupBarcode) err('条码', `条码已存在于 SKU ${dupBarcode.code}`)
      }
      if (existed) {
        const same = existed.name === String(normalized.name)
          && (existed.barcode || '') === barcode
          && existed.category === String(normalized.category)
          && (existed.brand || '') === String(normalized.brand || '')
          && existed.purchase_unit === String(normalized.purchaseUnit)
          && existed.storage_unit === String(normalized.storageUnit)
          && existed.sales_unit === String(normalized.salesUnit)
          && existed.conversion === String(normalized.conversion)
          && (existed.shelf_life_days ?? null) === (normalized.shelfLifeDays ?? null)
          && existed.temp_zone === String(normalized.tempZone)
          && (existed.supplier_name || '') === String(normalized.supplier || '')
        if (!same) {
          if (!overwrite || !canOverwrite(user)) {
            err('内部SKU', '内部商品编码已存在且内容不一致，需显式选择覆盖并具备权限')
          } else {
            write = async (tx) => {
              await tx.execute(
                `UPDATE skus SET name=?,unit=?,barcode=?,category=?,brand=?,purchase_unit=?,storage_unit=?,sales_unit=?,conversion=?,shelf_life_days=?,temp_zone=?,supplier_name=? WHERE id=? AND tenant_id=?`,
                [String(normalized.name), String(normalized.salesUnit), barcode || null, String(normalized.category),
                  String(normalized.brand || ''), String(normalized.purchaseUnit), String(normalized.storageUnit),
                  String(normalized.salesUnit), String(normalized.conversion),
                  normalized.shelfLifeDays === undefined ? null : Number(normalized.shelfLifeDays),
                  String(normalized.tempZone), String(normalized.supplier || ''), existed.id, user.tenantId],
              )
            }
          }
        }
      } else {
        write = async (tx) => {
          await tx.execute(
            `INSERT INTO skus(id,tenant_id,code,name,unit,barcode,category,brand,purchase_unit,storage_unit,sales_unit,conversion,shelf_life_days,temp_zone,supplier_name,status)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [id, user.tenantId, code, String(normalized.name), String(normalized.salesUnit), barcode || null,
              String(normalized.category), String(normalized.brand || ''), String(normalized.purchaseUnit),
              String(normalized.storageUnit), String(normalized.salesUnit), String(normalized.conversion),
              normalized.shelfLifeDays === undefined ? null : Number(normalized.shelfLifeDays),
              String(normalized.tempZone), String(normalized.supplier || ''), '启用'],
          )
        }
      }
    }
  }

  if (type === 'inventory' || type === 'receipt') {
    const loc = findLocation(ctx.locations, normalized.locationCode)
    if (!loc) err('位置编码', '位置编码不存在，请先维护 F0 位置档案')
    else if (!withinScope(scope, loc.id)) err('位置编码', '位置超出当前数据权限范围')
    const sku = findSku(ctx.skus, normalized.skuCode)
    if (!sku) err('内部SKU', '内部SKU 不存在，请先维护 F1 商品主数据')
    if (sku) {
      if (!withinCategoryScope(scope, sku.category)) err('内部SKU', '商品品类超出当前数据权限范围')
      for (const e of validateAgainstSku(type, normalized, sku)) errors.push({ ...e, row: rowNo })
    }
    if (type === 'inventory' && loc && sku) {
      const snapshotDate = String(normalized.snapshotDate)
      const batchCode = normalized.batchCode ? String(normalized.batchCode) : ''
      const expiryAt = normalized.expiryAt ? String(normalized.expiryAt) : ''
      const producedAt = normalized.producedAt ? String(normalized.producedAt) : ''
      const qty = Number(normalized.qty)
      const stockStatus = String(normalized.stockStatus)
      const unit = normalized.unit ? String(normalized.unit) : (sku.sales_unit || sku.unit || '')
      const binLocation = normalized.binLocation ? String(normalized.binLocation) : ''
      const key = snapshotKey(loc.id, sku.id, batchCode, snapshotDate)
      normalized.locationId = loc.id
      normalized.skuId = sku.id
      if (state.seenSnapshotKeys.has(key)) {
        err('数量', `与第 ${state.seenSnapshotKeys.get(key)} 行业务键重复（快照日期+位置+SKU+批次）`)
      } else {
        state.seenSnapshotKeys.set(key, rowNo)
        let batchId: string | null = null
        if (batchCode) {
          const existingBatch = ctx.batches.find((b) => b.sku_id === sku.id && b.code.toLowerCase() === batchCode.toLowerCase())
          if (existingBatch) {
            if (expiryAt && existingBatch.expiry_at && String(existingBatch.expiry_at).slice(0, 10) !== expiryAt) {
              err('到期日', `与已有批次 ${batchCode} 的到期日不一致`)
            }
            batchId = existingBatch.id
          } else {
            const newKey = `${sku.id}::${batchCode.toLowerCase()}`
            batchId = state.newBatches.get(newKey) || crypto.randomUUID()
            if (!state.newBatches.has(newKey)) {
              state.newBatches.set(newKey, batchId)
              const newBatchId = batchId
              write = async (tx) => {
                await tx.execute(
                  `INSERT INTO batches(id,sku_id,code,expiry_at,produced_at,status) VALUES(?,?,?,?,?,?)`,
                  [newBatchId, sku.id, batchCode, expiryAt || null, producedAt || null, '启用'],
                )
              }
            }
          }
        }
        const existing = ctx.snapshots.find((s) => (s.business_date || String(s.captured_at || '').slice(0, 10)) === snapshotDate && s.location_id === loc.id
          && s.sku_id === sku.id && (s.batch_id || '') === (batchId || ''))
        const prevWrite = write
        if (existing) {
          const same = Number(existing.quantity) === qty && String(existing.stock_status || '可售') === stockStatus
            && String(existing.bin_location || '') === binLocation
            && (String(existing.unit || '') || String(sku.sales_unit || sku.unit || '')) === unit
          if (same) {
            write = prevWrite
          } else if (!overwrite || !canOverwrite(user)) {
            err('数量', '业务键重复（快照日期+位置+SKU+批次）且内容不同，需显式选择覆盖并具备权限')
          } else {
            write = async (tx, batchIdArg, nowIso) => {
              await tx.execute(
                `UPDATE snapshots SET quantity=?,available=?,locked=?,stock_status=?,bin_location=?,unit=?,source=?,captured_at=?,import_batch_id=?,synthetic=?,version=COALESCE(version,1)+1 WHERE id=?`,
                [qty, stockStatus === '可售' ? qty : 0, stockStatus === '锁定' ? qty : 0, stockStatus, binLocation, unit,
                  source, nowIso, batchIdArg, syntheticFlag, existing.id],
              )
            }
          }
        } else {
          const snapshotId = crypto.randomUUID()
          const batchIdValue = batchId
          const newBatchInsert = prevWrite
          write = async (tx, batchIdArg, nowIso) => {
            if (newBatchInsert) await newBatchInsert(tx, batchIdArg, nowIso)
            await tx.execute(
              `INSERT INTO snapshots(id,sku_id,location_id,batch_id,quantity,available,locked,in_transit,source,captured_at,synthetic,stock_status,bin_location,unit,import_batch_id,business_date,version)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
              [snapshotId, sku.id, loc.id, batchIdValue, qty, stockStatus === '可售' ? qty : 0,
                stockStatus === '锁定' ? qty : 0, 0, source, nowIso, syntheticFlag, stockStatus, binLocation, unit, batchIdArg, snapshotDate, 1],
            )
          }
        }
      }
    }
    if (type === 'receipt' && loc && sku) {
      const expectedQty = Number(normalized.expectedQty)
      const receivedQty = Number(normalized.receivedQty)
      const diffType = String(normalized.diffType || (expectedQty === receivedQty ? '无' : ''))
      const receiptNo = String(normalized.receiptNo)
      const relatedDocNo = normalized.relatedDocNo ? String(normalized.relatedDocNo) : ''
      const expiryAt = normalized.expiryAt ? String(normalized.expiryAt) : ''
      const batchCode = normalized.batchCode ? String(normalized.batchCode) : ''
      const unit = normalized.unit ? String(normalized.unit) : (sku.sales_unit || sku.unit || '')
      const hasDiff = expectedQty !== receivedQty || diffType !== '无'
      normalized.locationId = loc.id
      normalized.skuId = sku.id
      if (relatedDocNo && !ctx.inboundOrders.some((o) => o.doc_no === relatedDocNo)) {
        err('关联单据号', '关联单据号不存在，请先维护 F4 在途/采购单')
      }
      if (expiryAt && expiryAt <= today && normalized.status !== '异常待审') {
        err('到期日', '到期日已过期，仅可登记为异常待审')
      }
      if (state.seenReceiptNos.has(receiptNo)) {
        err('收货单号', `与第 ${state.seenReceiptNos.get(receiptNo)} 行业务键重复`)
      } else {
        state.seenReceiptNos.set(receiptNo, rowNo)
        const existing = ctx.receipts.find((r) => r.receipt_no === receiptNo)
        // 已由人工复核关单的历史差异收货单允许原样回导（标准导出可直接回导）；新建/改动仍走复核约束。
        if (hasDiff && String(normalized.status) === '已复核' && !(existing && existing.status === '已复核')) {
          err('状态', '存在收货差异时不能直接登记为已复核，需由有权限人员复核后关单')
        }
        if (existing) {
          const same = existing.location_id === loc.id && existing.sku_id === sku.id
            && (existing.related_doc_no || '') === relatedDocNo && existing.batch_code === batchCode
            && existing.expiry_at === expiryAt && Number(existing.expected_qty) === expectedQty
            && Number(existing.received_qty) === receivedQty && existing.diff_type === diffType
            && existing.received_at === String(normalized.receivedAt) && existing.receiver === String(normalized.receiver)
            && existing.status === String(normalized.status)
            && (String(existing.unit || '') || String(sku.sales_unit || sku.unit || '')) === unit
          if (same) {
            write = undefined
          } else if (!overwrite || !canOverwrite(user)) {
            err('收货单号', '收货单号已存在且内容不一致，需显式选择覆盖并具备权限')
          } else {
            write = async (tx, batchIdArg) => {
              await tx.execute(
                `UPDATE receipt_records SET related_doc_no=?,location_id=?,sku_id=?,batch_code=?,expiry_at=?,expected_qty=?,received_qty=?,unit=?,diff_type=?,received_at=?,receiver=?,status=?,source=?,import_batch_id=?,synthetic=? WHERE id=?`,
                [relatedDocNo, loc.id, sku.id, batchCode, expiryAt, expectedQty, receivedQty, unit, diffType,
                  String(normalized.receivedAt), String(normalized.receiver), String(normalized.status), source, batchIdArg, syntheticFlag, existing.id],
              )
            }
          }
        } else {
          const receiptId = id
          write = async (tx, batchIdArg, nowIso) => {
            await tx.execute(
              `INSERT INTO receipt_records(id,tenant_id,receipt_no,related_doc_no,location_id,sku_id,batch_code,expiry_at,expected_qty,received_qty,unit,diff_type,received_at,receiver,status,source,import_batch_id,synthetic,created_at)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
              [receiptId, user.tenantId, receiptNo, relatedDocNo, loc.id, sku.id, batchCode, expiryAt, expectedQty,
                receivedQty, unit, diffType, String(normalized.receivedAt), String(normalized.receiver),
                String(normalized.status), source, batchIdArg, syntheticFlag, nowIso],
            )
            if (hasDiff) {
              await tx.execute(
                `INSERT INTO receipt_exceptions(id,tenant_id,receipt_id,receipt_no,location_id,sku_id,diff_type,expected_qty,received_qty,status,created_at)
                 VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
                [crypto.randomUUID(), user.tenantId, receiptId, receiptNo, loc.id, sku.id, diffType, expectedQty,
                  receivedQty, '待复核', nowIso],
              )
            }
          }
        }
      }
    }
  }

  if (type === 'sales') {
    const loc = findLocation(ctx.locations, normalized.storeCode)
    if (!loc) err('门店编码', '门店编码不存在，请先维护 F0 位置档案')
    else {
      if (!withinScope(scope, loc.id)) err('门店编码', '门店超出当前数据权限范围')
      if (loc.type !== 'store' && loc.type !== '门店') err('门店编码', '门店编码必须为门店类型的位置')
    }
    const sku = findSku(ctx.skus, normalized.skuCode)
    if (!sku) err('内部SKU', '内部SKU 不存在，请先维护 F1 商品主数据')
    else if (!withinCategoryScope(scope, sku.category)) err('内部SKU', '商品品类超出当前数据权限范围')
    if (loc && sku) {
      const salesDate = String(normalized.salesDate)
      const recordType = String(normalized.recordType)
      const qty = Number(normalized.qty)
      const amount = normalized.amount === undefined ? 0 : Number(normalized.amount)
      const unit = normalized.unit ? String(normalized.unit) : (sku.sales_unit || sku.unit || '')
      const key = salesKey(loc.id, sku.id, recordType, salesDate)
      normalized.locationId = loc.id
      normalized.skuId = sku.id
      if (state.seenSalesKeys.has(key)) {
        err('销售数量', `与第 ${state.seenSalesKeys.get(key)} 行业务键重复（销售日期+门店+SKU+记录类型）`)
      } else {
        state.seenSalesKeys.set(key, rowNo)
        const existing = ctx.salesFacts.find((f) => (f.business_date || String(f.occurred_at || '').slice(0, 10)) === salesDate && f.location_id === loc.id
          && f.sku_id === sku.id && f.record_type === recordType)
        if (existing) {
          const same = Number(existing.quantity) === qty && Number(existing.amount) === amount
            && (String(existing.unit || '') || String(sku.sales_unit || sku.unit || '')) === unit
          if (same) {
            write = undefined
          } else if (!overwrite || !canOverwrite(user)) {
            err('销售数量', '业务键重复（销售日期+门店+SKU+记录类型）且内容不同，需显式选择覆盖并具备权限')
          } else {
            write = async (tx, batchIdArg) => {
              await tx.execute(
                `UPDATE sales_facts SET quantity=?,amount=?,unit=?,version=COALESCE(version,1)+1,import_batch_id=?,synthetic=? WHERE id=?`,
                [qty, amount, unit, batchIdArg, syntheticFlag, existing.id],
              )
            }
          }
        } else {
          const factId = crypto.randomUUID()
          write = async (tx, batchIdArg) => {
            await tx.execute(
              `INSERT INTO sales_facts(id,tenant_id,location_id,sku_id,occurred_at,quantity,amount,synthetic,record_type,unit,version,import_batch_id,business_date)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
              [factId, user.tenantId, loc.id, sku.id, `${salesDate}T00:00:00.000Z`, qty, amount, syntheticFlag,
                recordType, unit, 1, batchIdArg, salesDate],
            )
          }
        }
      }
    }
  }

  if (type === 'inbound') {
    const sku = findSku(ctx.skus, normalized.skuCode)
    if (!sku) err('内部SKU', '内部SKU 不存在，请先维护 F1 商品主数据')
    else if (!withinCategoryScope(scope, sku.category)) err('内部SKU', '商品品类超出当前数据权限范围')
    if (sku) {
      const docNo = String(normalized.docNo)
      const unit = normalized.unit ? String(normalized.unit) : (sku.sales_unit || sku.unit || '')
      normalized.skuId = sku.id
      if (state.seenDocNos.has(docNo)) {
        err('单据号', `与第 ${state.seenDocNos.get(docNo)} 行业务键重复`)
      } else {
        state.seenDocNos.set(docNo, rowNo)
        const existing = ctx.inboundOrders.find((o) => o.doc_no === docNo)
        if (existing) {
          const same = existing.doc_type === String(normalized.docType)
            && existing.supplier_or_source === String(normalized.supplierOrSource)
            && existing.sku_id === sku.id && Number(existing.order_qty) === Number(normalized.qty)
            && (String(existing.unit || '') || String(sku.sales_unit || sku.unit || '')) === unit
            && existing.ordered_at === String(normalized.orderedAt)
            && existing.expected_at === String(normalized.expectedAt) && existing.status === String(normalized.status)
          if (same) {
            write = undefined
          } else if (!overwrite || !canOverwrite(user)) {
            err('单据号', '单据号已存在且内容不一致，需显式选择覆盖并具备权限')
          } else {
            write = async (tx, batchIdArg, nowIso) => {
              await tx.execute(
                `UPDATE inbound_orders SET doc_type=?,supplier_or_source=?,sku_id=?,order_qty=?,unit=?,ordered_at=?,expected_at=?,status=?,source=?,import_batch_id=?,synthetic=?,updated_at=? WHERE id=?`,
                [String(normalized.docType), String(normalized.supplierOrSource), sku.id, Number(normalized.qty), unit,
                  String(normalized.orderedAt), String(normalized.expectedAt), String(normalized.status), source,
                  batchIdArg, syntheticFlag, nowIso, existing.id],
              )
            }
          }
        } else {
          const orderId = id
          write = async (tx, batchIdArg, nowIso) => {
            await tx.execute(
              `INSERT INTO inbound_orders(id,tenant_id,doc_no,doc_type,supplier_or_source,sku_id,order_qty,unit,ordered_at,expected_at,status,source,import_batch_id,synthetic,created_at,updated_at)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
              [orderId, user.tenantId, docNo, String(normalized.docType), String(normalized.supplierOrSource), sku.id,
                Number(normalized.qty), unit, String(normalized.orderedAt), String(normalized.expectedAt),
                String(normalized.status), source, batchIdArg, syntheticFlag, nowIso, nowIso],
            )
          }
        }
      }
    }
  }

  return { rowNo, rawValues: values, normalized, errors, write: errors.length ? undefined : write }
}

interface IngestRowsInput {
  user: AuthUser
  type: IngestFormType
  source: 'manual_form' | 'excel' | 'connector'
  rows: IngestRowInput[]
  file?: IngestFile
  overwrite?: boolean
  synthetic?: boolean
}

async function ingestRows(input: IngestRowsInput): Promise<IngestResult> {
  const { user, type, source, rows, file } = input
  const overwrite = !!input.overwrite
  const schema = FORM_SCHEMAS[type]

  // 同一文件（按内容哈希）重复上传且上次已成功：幂等提示并返回原批次号
  if (file && !overwrite) {
    const dup = await db.query<{ batch_id: string; id: string }>(
      `SELECT f.batch_id, b.id FROM import_files f JOIN import_batches b ON b.id=f.batch_id
       WHERE f.tenant_id=? AND f.sha256=? AND b.status='accepted' AND b.template_type=? ORDER BY b.imported_at ASC LIMIT 1`,
      [user.tenantId, file.sha256, type],
    )
    if (dup.length) {
      const original = await getBatchReceipt(user.tenantId, dup[0].batch_id)
      if (original) {
        return {
          ok: true,
          duplicate: true,
          originalBatchId: original.batchId,
          batch: { ...original, notice: `该文件已于 ${original.importedAt} 导入，原批次号 ${original.batchId}，本次未重复入库` },
          message: `该文件已导入，原批次号 ${original.batchId}`,
        }
      }
    }
  }

  const [scope, ctx] = await Promise.all([resolveScope(user), loadContext(user.tenantId)])
  const state: PrepareState = {
    ctx, scope, user, source, synthetic: input.synthetic ? 1 : 0, overwrite, today: todayISO(),
    seenLocationCodes: new Map(), seenSkuCodes: new Map(), seenBarcodes: new Map(),
    seenSnapshotKeys: new Map(), seenSalesKeys: new Map(), seenDocNos: new Map(),
    seenReceiptNos: new Map(), newBatches: new Map(),
  }

  const prepared = rows.map((row) => prepareRow(type, row.values, row.sheetRow, state))
  const allErrors = prepared.flatMap((p) => p.errors)
  const failed = allErrors.length > 0
  const accepted = failed ? 0 : prepared.length
  const rejected = failed ? prepared.length : 0
  const batchId = makeBatchId()
  const nowIso = new Date().toISOString()
  const notice = failed ? '存在校验错误，整批未入库，请修正后整批重传' : ''
  const status = failed ? 'rejected' : 'accepted'

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO import_batches(id,tenant_id,batch_no,source_type,row_count,accepted,rejected,mapping_version,errors,imported_at,
         template_type,operator_id,operator_name,file_name,file_hash,status,notice)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [batchId, user.tenantId, batchId, source, prepared.length, accepted, rejected, INGEST_MAPPING_VERSION,
        JSON.stringify(allErrors), nowIso, type, user.id, user.name, file?.name || '', file?.sha256 || '', status, notice],
    )
    for (const p of prepared) {
      const rowFailed = p.errors.length > 0
      await tx.execute(
        `INSERT INTO import_rows(id,tenant_id,batch_id,row_no,raw_payload,normalized,status,errors,created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), user.tenantId, batchId, p.rowNo, JSON.stringify(p.rawValues), JSON.stringify(p.normalized),
          rowFailed ? 'rejected' : (failed ? 'rolled_back' : 'accepted'), JSON.stringify(p.errors), nowIso],
      )
    }
    if (file) {
      await tx.execute(
        `INSERT INTO import_files(id,tenant_id,batch_id,file_name,mime,size,sha256,content_base64,created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), user.tenantId, batchId, file.name, file.mime, file.buffer.byteLength, file.sha256,
          file.buffer.toString('base64'), nowIso],
      )
    }
    if (!failed) {
      for (const p of prepared) {
        if (p.write) await p.write(tx, batchId, nowIso)
      }
    }
  })

  await audit(user, source === 'excel' ? 'ingest.excel' : source === 'connector' ? 'ingest.connector' : 'ingest.manual', `${type}/${batchId}`)
  if (failed && allErrors.length) {
    await audit(user, 'ingest.rejected', `${type}/${batchId}/${allErrors.length}`)
  }

  const receipt: BatchReceipt = {
    batchId, batchNo: batchId, sourceType: source, templateType: type, templateLabel: schema.label,
    importedAt: nowIso, rowCount: prepared.length, accepted, rejected, mappingVersion: INGEST_MAPPING_VERSION,
    operatorId: user.id, operatorName: user.name, fileName: file?.name || '', fileHash: file?.sha256 || '',
    status, notice, errors: allErrors,
  }
  return { ok: true, batch: receipt }
}

export async function ingestManual(
  user: AuthUser, rawType: unknown, values: Record<string, unknown>, options: { overwrite?: boolean } = {},
): Promise<IngestResult> {
  const type = normalizeFormType(rawType)
  if (!type) return { ok: false, batch: null, message: '未知的录入类型' }
  return ingestRows({ user, type, source: 'manual_form', rows: [{ values: values || {}, sheetRow: 1 }], overwrite: options.overwrite })
}

export interface ExcelIngestOptions { overwrite?: boolean; mime?: string }

export async function ingestExcel(
  user: AuthUser, rawType: unknown, buffer: Buffer, fileName: string, options: ExcelIngestOptions = {},
): Promise<IngestResult> {
  const type = normalizeFormType(rawType)
  if (!type) return { ok: false, batch: null, message: '未知的录入类型' }
  const schema = FORM_SCHEMAS[type]
  let workbook: XLSX.WorkBook
  try {
    workbook = XLSX.read(buffer, { type: 'buffer' })
  } catch {
    return { ok: false, batch: null, message: '无法解析文件格式，请上传 .xlsx / .xls / .csv 文件' }
  }
  const sheet = workbook.Sheets[schema.sheetName]
    || (workbook.SheetNames.length === 1 ? workbook.Sheets[workbook.SheetNames[0]] : undefined)
  if (!sheet) {
    return { ok: false, batch: null, message: `模板 Sheet 名应为「${schema.sheetName}」` }
  }
  const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
  if (!raw.length) return { ok: false, batch: null, message: '文件无表头行' }
  const headers = (raw[0] as unknown[]).map((h) => String(h ?? ''))
  const headerCheck = validateTemplateHeaders(type, headers)
  if (!headerCheck.ok) return { ok: false, batch: null, message: headerCheck.message }
  const fieldTypes = schema.fields.map((field) => field.type)
  const normalizeCell = (cell: unknown, index: number): unknown => {
    const fieldType = fieldTypes[index]
    if (typeof cell === 'number' && Number.isFinite(cell) && (fieldType === 'date' || fieldType === 'datetime')) {
      const parsed = XLSX.SSF.parse_date_code(cell)
      if (parsed && parsed.y) {
        const pad = (n: number) => String(n).padStart(2, '0')
        const date = `${parsed.y}-${pad(parsed.m)}-${pad(parsed.d)}`
        return fieldType === 'datetime' ? `${date} ${pad(parsed.H)}:${pad(parsed.M)}` : date
      }
    }
    if (cell instanceof Date && !Number.isNaN(cell.getTime()) && (fieldType === 'date' || fieldType === 'datetime')) {
      const pad = (n: number) => String(n).padStart(2, '0')
      const date = `${cell.getFullYear()}-${pad(cell.getMonth() + 1)}-${pad(cell.getDate())}`
      return fieldType === 'datetime' ? `${date} ${pad(cell.getHours())}:${pad(cell.getMinutes())}` : date
    }
    return cell
  }

  const dataRows = (raw.slice(1) as unknown[][])
    .map((cells) => cells.map((cell, index) => normalizeCell(cell, index)))
    .filter((cells) => cells.some((cell) => String(cell ?? '').trim() !== ''))
  if (!dataRows.length) return { ok: false, batch: null, message: '文件无数据行' }
  if (dataRows.length > schema.maxRows) {
    return { ok: false, batch: null, message: `单次导入不得超过 ${schema.maxRows} 行（当前 ${dataRows.length} 行）` }
  }
  const objects = rowsFromTemplate(type, dataRows)
  // 保留原始工作表行号：表头占第 1 行，数据从第 2 行开始；过滤空行后仍尽量对齐原始位置
  const rows: IngestRowInput[] = []
  let sheetRow = 1
  for (const cells of raw.slice(1) as unknown[][]) {
    sheetRow += 1
    if (!cells.some((cell) => String(cell ?? '').trim() !== '')) continue
    rows.push({ values: objects[rows.length], sheetRow })
  }
  return ingestRows({
    user, type, source: 'excel', rows,
    file: { name: fileName, mime: options.mime || '', buffer, sha256: sha256(buffer) },
    overwrite: options.overwrite,
  })
}

/** 连接器映射后的标准对象入库：与表单/Excel 同一管线，来源标记为 CONNECTOR。 */
export async function ingestConnectorRow(
  user: AuthUser, type: IngestFormType, values: Record<string, unknown>, options: { synthetic?: boolean; overwrite?: boolean } = {},
): Promise<IngestResult> {
  return ingestRows({
    user, type, source: 'connector', rows: [{ values, sheetRow: 1 }],
    synthetic: options.synthetic, overwrite: options.overwrite,
  })
}

interface ReceiptExceptionRow {
  id: string; tenant_id: string; receipt_id: string; receipt_no: string; location_id: string; sku_id: string
  diff_type: string; expected_qty: number; received_qty: number; status: string
  resolved_by: string; resolved_at: string; note: string; created_at: string
}

export async function listReceiptExceptions(user: AuthUser, status?: string) {
  const scope = await resolveScope(user)
  const params: unknown[] = [user.tenantId]
  let sql = `SELECT e.*, l.name AS location_name, s.code AS sku_code, s.name AS sku_name
             FROM receipt_exceptions e
             LEFT JOIN locations l ON l.id=e.location_id
             LEFT JOIN skus s ON s.id=e.sku_id
             WHERE e.tenant_id=?`
  if (status) { sql += ' AND e.status=?'; params.push(status) }
  // 位置范围下推到 SQL 后再截断，避免范围外记录挤占 200 条名额导致漏数据。
  if (!scope.allLocations) {
    sql += scope.locationIds.length
      ? ` AND e.location_id IN (${scope.locationIds.map(() => '?').join(',')})`
      : ' AND 1=0'
    params.push(...scope.locationIds)
  }
  sql += ' ORDER BY e.created_at DESC LIMIT 200'
  const rows = await db.query<ReceiptExceptionRow & { location_name?: string; sku_code?: string; sku_name?: string }>(sql, params)
  return rows
    .map((r) => ({
      id: r.id, receiptId: r.receipt_id, receiptNo: r.receipt_no, locationId: r.location_id,
      locationName: r.location_name || '', skuId: r.sku_id, skuCode: r.sku_code || '', skuName: r.sku_name || '',
      diffType: r.diff_type, expectedQty: Number(r.expected_qty), receivedQty: Number(r.received_qty),
      status: r.status, resolvedBy: r.resolved_by || '', resolvedAt: r.resolved_at || '', note: r.note || '',
      createdAt: r.created_at,
    }))
}

const EXCEPTION_REVIEW_ROLES = ['系统管理员', '城市经理', '仓库主管', '供应链计划']

export async function reviewReceiptException(
  user: AuthUser, exceptionId: string, decision: 'confirm' | 'reject', note = '',
): Promise<{ ok: true; status: string } | { ok: false; code: number; message: string }> {
  if (!EXCEPTION_REVIEW_ROLES.includes(user.role)) {
    return { ok: false, code: 403, message: '当前角色无权复核收货异常' }
  }
  const rows = await db.query<ReceiptExceptionRow>('SELECT * FROM receipt_exceptions WHERE id=? AND tenant_id=?', [exceptionId, user.tenantId])
  if (!rows.length) return { ok: false, code: 404, message: '收货异常不存在' }
  const exc = rows[0]
  const scope = await resolveScope(user)
  if (!withinScope(scope, exc.location_id)) return { ok: false, code: 403, message: '收货异常超出当前数据权限范围' }
  if (exc.status === '已复核') return { ok: false, code: 409, message: '该收货异常已复核' }
  const nextStatus = decision === 'confirm' ? '已复核' : '异常待审'
  const now = new Date().toISOString()
  await db.transaction(async (tx) => {
    await tx.execute(
      'UPDATE receipt_exceptions SET status=?,resolved_by=?,resolved_at=?,note=? WHERE id=? AND tenant_id=?',
      [nextStatus, user.name, now, note, exceptionId, user.tenantId],
    )
    await tx.execute(
      'UPDATE receipt_records SET status=?,reviewed_by=?,reviewed_at=?,review_note=? WHERE id=? AND tenant_id=?',
      [nextStatus, user.name, now, note, exc.receipt_id, user.tenantId],
    )
  })
  await audit(user, 'ingest.receipt_exception.review', `${exc.receipt_no}/${decision}`)
  return { ok: true, status: nextStatus }
}

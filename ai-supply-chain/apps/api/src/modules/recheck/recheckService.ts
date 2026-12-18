/**
 * 每日 01:00 全量复核：对比标准对象快照与上一次复核基线，生成新增/变更/遗漏差异。
 * 差异只进入人工确认队列（data_recheck_diffs），不自动覆盖任何标准对象。
 */
import { db } from '../../db'
import type { AuthUser } from '../../middleware/auth'
import { audit } from '../audit/auditService'
import { resolveScope, withinCategoryScope, type ScopeInfo } from '../auth/scopeService'

export interface RecheckRunResult {
  created: number
  added: number
  changed: number
  missing: number
  skippedPending: number
  baseline: boolean
  snapshotAt: string
}

function safeJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return (value as T) ?? fallback
  try { return JSON.parse(value) as T } catch { return fallback }
}

async function buildSnapshot(tenantId: string): Promise<Record<string, unknown>> {
  const [locations, skus, snapshots, salesFacts, inboundOrders, receipts] = await Promise.all([
    db.query('SELECT * FROM locations WHERE tenant_id=?', [tenantId]),
    db.query('SELECT * FROM skus WHERE tenant_id=?', [tenantId]),
    db.query(`SELECT sn.*, b.code AS batch_code FROM snapshots sn
              LEFT JOIN batches b ON b.id=sn.batch_id JOIN locations l ON l.id=sn.location_id WHERE l.tenant_id=?`, [tenantId]),
    db.query('SELECT * FROM sales_facts WHERE tenant_id=?', [tenantId]),
    db.query('SELECT * FROM inbound_orders WHERE tenant_id=?', [tenantId]),
    db.query('SELECT * FROM receipt_records WHERE tenant_id=?', [tenantId]),
  ])
  const locMap = new Map(locations.map((l) => [String(l.id), l]))
  const skuMap = new Map(skus.map((s) => [String(s.id), s]))
  const locKey = (l: Record<string, unknown> | undefined, fallback: unknown) =>
    l ? String(l.code || l.name || l.id) : String(fallback)
  const skuKey = (s: Record<string, unknown> | undefined, fallback: unknown) =>
    s ? String(s.code || s.id) : String(fallback)

  const objects: Record<string, unknown> = {}
  for (const l of locations) {
    objects[`location::${locKey(l, l.id)}`] = {
      name: l.name, type: l.type, code: l.code || '', org: l.org_name || '',
      tempZones: safeJson<string[]>(l.temp_zones, []), area: l.area ?? null, status: l.status || '启用',
    }
  }
  for (const s of skus) {
    objects[`product::${skuKey(s, s.id)}`] = {
      code: s.code, name: s.name, unit: s.unit, barcode: s.barcode || '', category: s.category || '',
      brand: s.brand || '', purchaseUnit: s.purchase_unit || '', storageUnit: s.storage_unit || '',
      salesUnit: s.sales_unit || '', conversion: s.conversion || '',
      shelfLifeDays: s.shelf_life_days ?? null, tempZone: s.temp_zone || '',
      supplier: s.supplier_name || '', status: s.status || '启用',
    }
  }
  for (const sn of snapshots) {
    const key = `${locKey(locMap.get(String(sn.location_id)), sn.location_id)}::${skuKey(skuMap.get(String(sn.sku_id)), sn.sku_id)}::${sn.batch_code || ''}::${sn.business_date || String(sn.captured_at).slice(0, 10)}`
    objects[`inventory::${key}`] = {
      quantity: Number(sn.quantity), available: Number(sn.available), locked: Number(sn.locked ?? 0),
      inTransit: Number(sn.in_transit ?? 0), stockStatus: sn.stock_status || '可售', bin: sn.bin_location || '',
      unit: sn.unit || '', source: sn.source, businessDate: sn.business_date || '', version: Number(sn.version || 1),
    }
  }
  for (const f of salesFacts) {
    const day = f.business_date || String(f.occurred_at).slice(0, 10)
    const key = `${locKey(locMap.get(String(f.location_id)), f.location_id)}::${skuKey(skuMap.get(String(f.sku_id)), f.sku_id)}::${f.record_type || '销售'}::${day}`
    objects[`sales::${key}`] = {
      quantity: Number(f.quantity), amount: Number(f.amount), unit: f.unit || '', version: Number(f.version || 1),
      synthetic: Number(f.synthetic ? 1 : 0),
    }
  }
  for (const o of inboundOrders) {
    objects[`inbound::${o.doc_no}`] = {
      docType: o.doc_type, supplierOrSource: o.supplier_or_source,
      skuCode: skuKey(skuMap.get(String(o.sku_id)), o.sku_id), qty: Number(o.order_qty), unit: o.unit || '',
      orderedAt: o.ordered_at, expectedAt: o.expected_at, status: o.status,
    }
  }
  for (const r of receipts) {
    objects[`receipt::${r.receipt_no}`] = {
      relatedDocNo: r.related_doc_no || '', locationCode: locKey(locMap.get(String(r.location_id)), r.location_id),
      skuCode: skuKey(skuMap.get(String(r.sku_id)), r.sku_id), batchCode: r.batch_code || '',
      expiryAt: r.expiry_at || '', expectedQty: Number(r.expected_qty), receivedQty: Number(r.received_qty),
      diffType: r.diff_type, status: r.status, receivedAt: r.received_at, receiver: r.receiver,
    }
  }
  return objects
}

export async function runFullRecheck(tenantId: string, jobRunId = 'manual'): Promise<RecheckRunResult> {
  const now = new Date().toISOString()
  const current = await buildSnapshot(tenantId)
  const prevRows = await db.query<{ snapshot_json: string }>(
    'SELECT snapshot_json FROM recheck_snapshots WHERE tenant_id=? ORDER BY created_at DESC, id DESC LIMIT 1', [tenantId],
  )
  if (!prevRows.length) {
    await db.execute('INSERT INTO recheck_snapshots(id,tenant_id,object_type,snapshot_json,created_at) VALUES(?,?,?,?,?)',
      [crypto.randomUUID(), tenantId, 'standard', JSON.stringify(current), now])
    return { created: 0, added: 0, changed: 0, missing: 0, skippedPending: 0, baseline: true, snapshotAt: now }
  }

  const previous = safeJson<Record<string, unknown>>(prevRows[0].snapshot_json, {})
  const pendingRows = await db.query<{ object_type: string; object_key: string; diff_type: string }>(
    "SELECT object_type, object_key, diff_type FROM data_recheck_diffs WHERE tenant_id=? AND status='pending'", [tenantId],
  )
  const pendingSet = new Set(pendingRows.map((r) => `${r.object_type}::${r.object_key}::${r.diff_type}`))

  interface Entry { objectType: string; objectKey: string; diffType: 'added' | 'changed' | 'missing'; before: unknown; after: unknown }
  const entries: Entry[] = []
  for (const [composite, after] of Object.entries(current)) {
    const [objectType, ...rest] = composite.split('::')
    const objectKey = rest.join('::')
    if (!(composite in previous)) entries.push({ objectType, objectKey, diffType: 'added', before: null, after })
    else if (JSON.stringify(previous[composite]) !== JSON.stringify(after)) {
      entries.push({ objectType, objectKey, diffType: 'changed', before: previous[composite], after })
    }
  }
  for (const [composite, before] of Object.entries(previous)) {
    if (!(composite in current)) {
      const [objectType, ...rest] = composite.split('::')
      entries.push({ objectType, objectKey: rest.join('::'), diffType: 'missing', before, after: null })
    }
  }

  let added = 0
  let changed = 0
  let missing = 0
  let skippedPending = 0
  await db.transaction(async (tx) => {
    for (const entry of entries) {
      if (pendingSet.has(`${entry.objectType}::${entry.objectKey}::${entry.diffType}`)) { skippedPending += 1; continue }
      await tx.execute(
        `INSERT INTO data_recheck_diffs(id,tenant_id,job_run_id,object_type,object_key,diff_type,before_json,after_json,status,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), tenantId, jobRunId, entry.objectType, entry.objectKey, entry.diffType,
          JSON.stringify(entry.before), JSON.stringify(entry.after), 'pending', now],
      )
      if (entry.diffType === 'added') added += 1
      else if (entry.diffType === 'changed') changed += 1
      else missing += 1
    }
    await tx.execute('INSERT INTO recheck_snapshots(id,tenant_id,object_type,snapshot_json,created_at) VALUES(?,?,?,?,?)',
      [crypto.randomUUID(), tenantId, 'standard', JSON.stringify(current), now])
  })
  return { created: added + changed + missing, added, changed, missing, skippedPending, baseline: false, snapshotAt: now }
}

interface DiffScopeRow { object_type: string; object_key: string; before_json: string; after_json: string }
interface ScopeLookup {
  locations: Array<{ id: string; code: string | null; name: string }>
  skus: Array<{ id: string; code: string; category: string }>
}

async function loadScopeLookup(tenantId: string): Promise<ScopeLookup> {
  const [locations, skus] = await Promise.all([
    db.query<{ id: string; code: string | null; name: string }>('SELECT id,code,name FROM locations WHERE tenant_id=?', [tenantId]),
    db.query<{ id: string; code: string; category: string }>('SELECT id,code,category FROM skus WHERE tenant_id=?', [tenantId]),
  ])
  return { locations, skus }
}

/** 复核差异的内容可能包含位置/品类敏感数据：先按调用者数据边界判定是否可见。 */
function diffVisibleToScope(scope: ScopeInfo, row: DiffScopeRow, lookup: ScopeLookup): boolean {
  if (scope.allLocations && !scope.categories) return true
  const findLoc = (value: unknown) => {
    const text = String(value ?? '').trim()
    if (!text) return undefined
    return lookup.locations.find((l) => l.id === text || (l.code || '') === text || l.name === text
      || (l.code || '').toLowerCase() === text.toLowerCase())
  }
  const findSku = (value: unknown) => {
    const text = String(value ?? '').trim()
    if (!text) return undefined
    return lookup.skus.find((s) => s.id === text || s.code.toLowerCase() === text.toLowerCase())
  }
  const locAllowed = (value: unknown) => {
    if (scope.allLocations) return true
    const loc = findLoc(value)
    return !!loc && scope.locationIds.includes(loc.id)
  }
  const categoryAllowed = (skuValue: unknown, payloadCategory?: unknown) => {
    if (!scope.categories) return true
    const sku = findSku(skuValue)
    return withinCategoryScope(scope, String(sku?.category || payloadCategory || ''))
  }
  const payload = safeJson<Record<string, unknown> | null>(row.after_json, null) || safeJson<Record<string, unknown> | null>(row.before_json, null) || {}
  const parts = String(row.object_key || '').split('::')
  switch (row.object_type) {
    case 'location':
      return locAllowed(parts[0])
    case 'product':
      return categoryAllowed(parts[0], payload.category)
    case 'inventory':
    case 'sales':
      return locAllowed(parts[0]) && categoryAllowed(parts[1])
    case 'receipt':
      return locAllowed(payload.locationCode) && categoryAllowed(payload.skuCode)
    case 'inbound':
      return categoryAllowed(payload.skuCode)
    default:
      return false
  }
}

export async function listRecheckDiffs(actor: AuthUser, status?: string, objectType?: string) {
  const clauses = ['tenant_id=?']
  const params: unknown[] = [actor.tenantId]
  if (status) { clauses.push('status=?'); params.push(status) }
  if (objectType) { clauses.push('object_type=?'); params.push(objectType) }
  // 先取回全部按时间倒序的候选，再按数据范围过滤，最后截断到 300；
  // 若在 SQL 层先 LIMIT，范围外记录会挤掉可见记录导致漏数据。
  const rows = await db.query(`SELECT * FROM data_recheck_diffs WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC`, params)
  const [scope, lookup] = await Promise.all([resolveScope(actor), loadScopeLookup(actor.tenantId)])
  return rows
    .filter((r) => diffVisibleToScope(scope, r as unknown as DiffScopeRow, lookup))
    .slice(0, 300)
    .map((r) => ({
      id: r.id, jobRunId: r.job_run_id, objectType: r.object_type, objectKey: r.object_key,
      diffType: r.diff_type, before: safeJson<unknown>(r.before_json, null), after: safeJson<unknown>(r.after_json, null),
      status: r.status, createdAt: r.created_at, resolvedBy: r.resolved_by || '', resolvedAt: r.resolved_at || '',
      note: r.note || '',
    }))
}

export async function resolveRecheckDiff(
  actor: AuthUser, diffId: string, decision: 'confirm' | 'reject', note = '',
) {
  const rows = await db.query<{ status: string; object_type: string; object_key: string; before_json: string; after_json: string }>(
    'SELECT status,object_type,object_key,before_json,after_json FROM data_recheck_diffs WHERE id=? AND tenant_id=?', [diffId, actor.tenantId],
  )
  if (!rows.length) return { ok: false as const, code: 404, message: '复核差异不存在' }
  const [scope, lookup] = await Promise.all([resolveScope(actor), loadScopeLookup(actor.tenantId)])
  if (!diffVisibleToScope(scope, rows[0], lookup)) {
    return { ok: false as const, code: 403, message: '复核差异超出当前数据权限范围' }
  }
  if (rows[0].status !== 'pending') return { ok: false as const, code: 409, message: '该差异已处理' }
  const status = decision === 'confirm' ? 'confirmed' : 'rejected'
  const now = new Date().toISOString()
  await db.execute(
    'UPDATE data_recheck_diffs SET status=?,resolved_by=?,resolved_at=?,note=? WHERE id=? AND tenant_id=? AND status=?',
    [status, actor.name, now, note.slice(0, 500), diffId, actor.tenantId, 'pending'],
  )
  await audit(actor, 'recheck.diff.resolve', `${diffId}/${decision}`)
  return { ok: true as const, status }
}

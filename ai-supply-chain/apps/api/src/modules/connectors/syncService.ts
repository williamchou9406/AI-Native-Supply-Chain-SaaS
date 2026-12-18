/**
 * 连接器同步服务：每分钟增量（游标 + 事件 ID 幂等）与每日 01:00 全量同步/复核。
 * 原始载荷先入 raw_records，再经映射层桥连为标准对象；校验失败进入 raw 记录错误，不静默丢弃。
 */
import { db } from '../../db'
import type { AuthUser } from '../../middleware/auth'
import { audit } from '../audit/auditService'
import { ingestConnectorRow } from '../ingest/pipeline'
import { normalizeFormType, type IngestFormType } from '../ingest/schemas'
import { runFullRecheck } from '../recheck/recheckService'
import { ensureDefaultMappings, mapRecord } from './mappingService'
import { getAdapter, type ConnectorRecord } from './profiles'

export interface SyncResult {
  ok: boolean
  code?: number
  message?: string
  connectorId: string
  mode: 'incremental' | 'full'
  fetched: number
  accepted: number
  rejected: number
  skipped: number
  cursor: string
}

function systemActor(connector: ConnectorRecord): AuthUser {
  return {
    id: `connector:${connector.id}`, tenantId: connector.tenant_id, name: `连接器·${connector.name}`,
    role: '系统管理员', scope: '全租户', amountPermission: true,
  }
}

async function processRawRecord(connector: ConnectorRecord, rawId: string): Promise<{ status: string; error: string; batchId: string }> {
  // 第三方系统是业务数据唯一来源：同一业务键的修正值允许更新标准对象，并由管线递增版本与记录批次。
  const rows = await db.query<{ id: string; object_type: string; payload: string; status: string }>(
    'SELECT id,object_type,payload,status FROM raw_records WHERE id=? AND tenant_id=?', [rawId, connector.tenant_id],
  )
  if (!rows.length) return { status: 'failed', error: '原始记录不存在', batchId: '' }
  const raw = rows[0]
  if (raw.status !== 'pending') return { status: raw.status, error: '', batchId: '' }
  const now = new Date().toISOString()
  try {
    const payload = JSON.parse(raw.payload) as Record<string, unknown>
    const mapped = await mapRecord(connector.tenant_id, connector.id, raw.object_type, payload)
    const type = normalizeFormType(raw.object_type) as IngestFormType | null
    if (!type) {
      await db.execute('UPDATE raw_records SET status=?,error=?,processed_at=? WHERE id=?', ['rejected', '未知标准对象类型', now, rawId])
      return { status: 'rejected', error: '未知标准对象类型', batchId: '' }
    }
    const result = await ingestConnectorRow(systemActor(connector), type, mapped, {
      synthetic: connector.environment === 'sandbox', overwrite: true,
    })
    if (result.ok && result.batch && result.batch.status === 'accepted') {
      await db.execute('UPDATE raw_records SET status=?,import_batch_id=?,error=?,processed_at=? WHERE id=?',
        ['processed', result.batch.batchId, '', now, rawId])
      return { status: 'processed', error: '', batchId: result.batch.batchId }
    }
    const error = (result.batch?.errors || []).map((e) => `${e.field}：${e.reason}`).join('；') || result.message || '标准对象校验失败'
    await db.execute('UPDATE raw_records SET status=?,import_batch_id=?,error=?,processed_at=? WHERE id=?',
      ['rejected', result.batch?.batchId || '', error.slice(0, 1000), now, rawId])
    return { status: 'rejected', error, batchId: result.batch?.batchId || '' }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await db.execute('UPDATE raw_records SET status=?,error=?,processed_at=? WHERE id=?', ['failed', message.slice(0, 1000), now, rawId])
    return { status: 'failed', error: message, batchId: '' }
  }
}

export async function runConnectorSync(
  connectorId: string, mode: 'incremental' | 'full',
  options: { actor?: { id: string; tenantId: string; name: string }; retryRejected?: boolean } = {},
): Promise<SyncResult> {
  const rows = await db.query<ConnectorRecord>('SELECT * FROM connectors WHERE id=?', [connectorId])
  if (!rows.length) {
    return { ok: false, code: 404, message: '连接器不存在', connectorId, mode, fetched: 0, accepted: 0, rejected: 0, skipped: 0, cursor: '' }
  }
  const connector = rows[0]
  if (Number(connector.enabled) === 0) {
    return { ok: false, code: 400, message: '连接器已停用', connectorId, mode, fetched: 0, accepted: 0, rejected: 0, skipped: 0, cursor: connector.cursor }
  }
  const runId = crypto.randomUUID()
  const startedAt = new Date().toISOString()
  let fetched = 0
  let accepted = 0
  let rejected = 0
  let skipped = 0
  let cursor = connector.cursor
  try {
    await ensureDefaultMappings(connector)
    const adapter = getAdapter(connector)
    const pulled = mode === 'full'
      ? await adapter.pullFull(connector)
      : await adapter.pullIncremental(connector, connector.cursor)
    cursor = pulled.nextCursor
    for (const event of pulled.records) {
      fetched += 1
      const objectType = normalizeFormType(event.objectType) || event.objectType
      const existing = await db.query<{ id: string; status: string; payload: string; object_type: string }>(
        'SELECT id,status,payload,object_type FROM raw_records WHERE tenant_id=? AND connector_id=? AND event_id=?',
        [connector.tenant_id, connector.id, event.eventId])
      const incomingPayload = JSON.stringify(event.payload || {})
      if (existing.length) {
        const row = existing[0]
        const payloadChanged = String(row.payload || '') !== incomingPayload || String(row.object_type || '') !== objectType
        if (payloadChanged) {
          // 同一事件编号但载荷变化：更新原始记录并重新处理，避免上游修正值被幂等跳过。
          await db.execute(
            "UPDATE raw_records SET payload=?,object_type=?,business_time=?,status='pending',error='',processed_at='' WHERE id=?",
            [incomingPayload, objectType, event.businessTime || '', row.id],
          )
          const reprocessed = await processRawRecord(connector, String(row.id))
          if (reprocessed.status === 'processed') accepted += 1
          else rejected += 1
          continue
        }
        if (!options.retryRejected || !['rejected', 'failed'].includes(String(row.status))) {
          skipped += 1
          continue
        }
        // 验收/重试场景：映射或配置修正后，允许重新处理历史上被拒绝/失败的同一事件。
        await db.execute("UPDATE raw_records SET status='pending',error='' WHERE id=?", [row.id])
        const retried = await processRawRecord(connector, String(row.id))
        if (retried.status === 'processed') accepted += 1
        else rejected += 1
        continue
      }
      const rawId = crypto.randomUUID()
      const receivedAt = new Date().toISOString()
      try {
        await db.execute(
          `INSERT INTO raw_records(id,tenant_id,connector_id,source_system,object_type,external_id,event_id,payload,business_time,received_at,environment,synthetic,status)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [rawId, connector.tenant_id, connector.id, connector.vendor, objectType, event.externalId || '', event.eventId,
            incomingPayload, event.businessTime || '', receivedAt, connector.environment,
            connector.environment === 'sandbox' ? 1 : 0, 'pending'],
        )
      } catch {
        skipped += 1
        continue
      }
      const processed = await processRawRecord(connector, rawId)
      if (processed.status === 'processed') accepted += 1
      else rejected += 1
    }
    const now = new Date().toISOString()
    await db.execute(
      `UPDATE connectors SET cursor=?, last_sync_at=?, last_full_sync_at=?, status=?, last_error=?, updated_at=? WHERE id=?`,
      [cursor, now, mode === 'full' ? now : connector.last_full_sync_at, 'connected', '', now, connector.id],
    )
    await db.execute(
      `INSERT INTO connector_sync_runs(id,tenant_id,connector_id,mode,status,fetched,accepted,rejected,skipped,error,started_at,finished_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      [runId, connector.tenant_id, connector.id, mode, 'done', fetched, accepted, rejected, skipped, '', startedAt, now],
    )
    if (options.actor) await audit(options.actor, 'connector.sync', `${connector.id}/${mode}/${accepted}`)
    return { ok: true, connectorId, mode, fetched, accepted, rejected, skipped, cursor }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const now = new Date().toISOString()
    await db.execute('UPDATE connectors SET status=?,last_error=?,updated_at=? WHERE id=?', ['error', message.slice(0, 1000), now, connector.id])
    await db.execute(
      `INSERT INTO connector_sync_runs(id,tenant_id,connector_id,mode,status,fetched,accepted,rejected,skipped,error,started_at,finished_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      [runId, connector.tenant_id, connector.id, mode, 'failed', fetched, accepted, rejected, skipped, message.slice(0, 1000), startedAt, now],
    )
    return { ok: false, code: 500, message, connectorId, mode, fetched, accepted, rejected, skipped, cursor }
  }
}

export async function runIncrementalSyncAll(): Promise<number> {
  const connectors = await db.query<{ id: string }>("SELECT id FROM connectors WHERE enabled=1")
  let processed = 0
  for (const connector of connectors) {
    const result = await runConnectorSync(String(connector.id), 'incremental')
    if (result.ok) processed += result.accepted
  }
  return processed
}

export async function runFullSyncAndRecheckAll(): Promise<number> {
  const tenants = await db.query<{ id: string }>('SELECT id FROM tenants')
  let processed = 0
  for (const tenant of tenants) {
    const tenantId = String(tenant.id)
    const connectors = await db.query<{ id: string }>('SELECT id FROM connectors WHERE tenant_id=? AND enabled=1', [tenantId])
    for (const connector of connectors) {
      const result = await runConnectorSync(String(connector.id), 'full')
      if (result.ok) processed += result.accepted
    }
    const recheck = await runFullRecheck(tenantId, 'fullRecheck')
    processed += recheck.created
  }
  return processed
}

export async function listConnectorSyncRuns(tenantId: string, connectorId?: string) {
  const rows = connectorId
    ? await db.query('SELECT * FROM connector_sync_runs WHERE tenant_id=? AND connector_id=? ORDER BY started_at DESC LIMIT 50', [tenantId, connectorId])
    : await db.query('SELECT * FROM connector_sync_runs WHERE tenant_id=? ORDER BY started_at DESC LIMIT 100', [tenantId])
  return rows.map((r) => ({
    id: r.id, connectorId: r.connector_id, mode: r.mode, status: r.status, fetched: Number(r.fetched),
    accepted: Number(r.accepted), rejected: Number(r.rejected), skipped: Number(r.skipped),
    error: r.error || '', startedAt: r.started_at, finishedAt: r.finished_at || '',
  }))
}

export async function listRawRecords(tenantId: string, connectorId: string, status?: string) {
  const params: unknown[] = [tenantId, connectorId]
  let sql = 'SELECT id,source_system,object_type,external_id,event_id,payload,business_time,received_at,environment,synthetic,status,error,import_batch_id,processed_at FROM raw_records WHERE tenant_id=? AND connector_id=?'
  if (status) { sql += ' AND status=?'; params.push(status) }
  sql += ' ORDER BY received_at DESC, id DESC LIMIT 200'
  const rows = await db.query(sql, params)
  return rows.map((r) => ({
    id: r.id, sourceSystem: r.source_system, objectType: r.object_type, externalId: r.external_id,
    eventId: r.event_id, payload: r.payload, businessTime: r.business_time, receivedAt: r.received_at,
    environment: r.environment, synthetic: Number(r.synthetic) === 1, status: r.status, error: r.error || '',
    importBatchId: r.import_batch_id || '', processedAt: r.processed_at || '',
  }))
}

import { Router } from 'express'
import { ok, fail } from '../http'
import { authMiddleware, requireRole } from '../middleware/auth'
import { db } from '../db'
import { audit } from '../modules/audit/auditService'
import { ensureDefaultMappings, listMappings, replaceMappings, saveMappingVersion, rollbackMappingVersion, upsertBinding, deleteBinding } from '../modules/connectors/mappingService'
import { listConnectorSyncRuns, listRawRecords, runConnectorSync } from '../modules/connectors/syncService'
import { getAdapter, type ConnectorRecord } from '../modules/connectors/profiles'
import { FORM_SCHEMAS, INGEST_FORM_TYPES, normalizeFormType } from '../modules/ingest/schemas'
import {
  buildAssistPlan, buildDocFromVendor, externalFieldsFromDoc,
  getConnectorDoc, parseApiDocument, saveConnectorDoc, type DraftMapping, type ExternalField, type ParsedApiDoc,
} from '../modules/connectors/assistService'
import { agentVerifyConnector, verifyConnector } from '../modules/connectors/verifyService'

export const connectorsRouter = Router()
connectorsRouter.use(authMiddleware, requireRole('系统管理员'))

const DOMAINS = ['erp', 'wms', 'oa', 'tms', 'pos', 'device', 'payment']
const PROTOCOLS = ['mcp', 'api', 'webhook', 'file', 'sdk']

function toConnectorView(row: ConnectorRecord & Record<string, unknown>) {
  return {
    id: row.id, name: row.name, domain: row.domain, vendor: row.vendor, protocol: row.protocol,
    direction: row.direction, environment: row.environment, status: row.status,
    config: (() => { try { return JSON.parse(row.config_json || '{}') as unknown } catch { return {} } })(),
    cursor: row.cursor, enabled: Number(row.enabled) !== 0,
    lastSyncAt: row.last_sync_at || '', lastFullSyncAt: row.last_full_sync_at || '', lastError: row.last_error || '',
    rawCount: Number(row.raw_count || 0), pendingCount: Number(row.pending_count || 0), rejectedCount: Number(row.rejected_count || 0),
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

async function loadConnector(tenantId: string, id: string): Promise<ConnectorRecord | null> {
  const rows = await db.query<ConnectorRecord>('SELECT * FROM connectors WHERE id=? AND tenant_id=?', [id, tenantId])
  return rows.length ? rows[0] : null
}

/** 本系统标准对象与字段元数据：供可视化低代码对接窗口左侧列使用。 */
connectorsRouter.get('/meta', async (_req, res) => {
  ok(res, {
    objectTypes: INGEST_FORM_TYPES.map((type) => ({
      type, label: FORM_SCHEMAS[type].label, sheetName: FORM_SCHEMAS[type].sheetName,
      fields: FORM_SCHEMAS[type].fields.map((field) => ({
        key: field.key, label: field.label, type: field.type, required: field.required,
        enumValues: field.enumValues || [],
      })),
    })),
    transforms: [
      { value: 'direct', label: '直接映射' }, { value: 'number', label: '转为数字' },
      { value: 'date', label: '日期格式化' }, { value: 'constant', label: '固定值' },
    ],
    protocols: [
      { value: 'mcp', label: '模型上下文协议（MCP）' }, { value: 'api', label: '标准接口（API）' },
      { value: 'sdk', label: '开发包（SDK）' }, { value: 'webhook', label: '回调通知' }, { value: 'file', label: '批量文件' },
    ],
  })
})

/** 解析粘贴/上传的第三方接口文档，转换为非技术用户可读的字段名称。 */
connectorsRouter.post('/assist/parse-doc', async (req, res) => {
  const body = (req.body || {}) as { text?: string; title?: string; sourceName?: string; objectType?: string }
  try {
    ok(res, parseApiDocument(body))
  } catch (error) {
    fail(res, 400, error instanceof Error ? error.message : '接口文档识别失败')
  }
})

connectorsRouter.get('/', async (req, res) => {
  const rows = await db.query<ConnectorRecord & Record<string, unknown>>(
    `SELECT c.*,
       (SELECT COUNT(*) FROM raw_records r WHERE r.connector_id=c.id) AS raw_count,
       (SELECT COUNT(*) FROM raw_records r WHERE r.connector_id=c.id AND r.status='pending') AS pending_count,
       (SELECT COUNT(*) FROM raw_records r WHERE r.connector_id=c.id AND r.status='rejected') AS rejected_count
     FROM connectors c WHERE c.tenant_id=? ORDER BY c.created_at DESC`, [req.user!.tenantId],
  )
  ok(res, rows.map(toConnectorView))
})

connectorsRouter.post('/', async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>
  const name = String(body.name || '').trim()
  const vendor = String(body.vendor || '').trim()
  const domain = String(body.domain || '').trim()
  const protocol = String(body.protocol || 'api').trim()
  const environment = String(body.environment || 'sandbox').trim()
  if (!name || name.length > 60) { fail(res, 400, '连接器名称必填且不超过 60 字'); return }
  if (!vendor || vendor.length > 60) { fail(res, 400, '厂商标识必填且不超过 60 字'); return }
  if (!DOMAINS.includes(domain)) { fail(res, 400, `领域允许值：${DOMAINS.join(' / ')}`); return }
  if (!PROTOCOLS.includes(protocol)) { fail(res, 400, `协议允许值：${PROTOCOLS.join(' / ')}`); return }
  if (!['sandbox', 'production'].includes(environment)) { fail(res, 400, '环境允许值：sandbox / production'); return }
  if (environment === 'production' && vendor.startsWith('mock')) { fail(res, 400, '模拟厂商只能用于沙箱环境'); return }
  const config = body.config && typeof body.config === 'object' ? body.config : {}
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    `INSERT INTO connectors(id,tenant_id,name,domain,vendor,protocol,direction,environment,status,config_json,credentials_ref,enabled,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, req.user!.tenantId, name, domain, vendor, protocol, 'read', environment, 'connected',
      JSON.stringify(config), String(body.credentialsRef || ''), 1, now, now],
  )
  const connector = await loadConnector(req.user!.tenantId, id)
  if (connector) await ensureDefaultMappings(connector)
  await audit(req.user!, 'connector.create', `${id}/${vendor}`)
  const rows = await db.query<ConnectorRecord>('SELECT * FROM connectors WHERE id=?', [id])
  ok(res, toConnectorView(rows[0] as ConnectorRecord & Record<string, unknown>))
})

connectorsRouter.patch('/:id', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const body = (req.body || {}) as Record<string, unknown>
  const name = body.name !== undefined ? String(body.name).trim().slice(0, 60) : connector.name
  const enabled = body.enabled !== undefined ? (body.enabled ? 1 : 0) : connector.enabled
  const status = body.status !== undefined ? String(body.status) : connector.status
  const config = body.config !== undefined && typeof body.config === 'object' ? JSON.stringify(body.config) : connector.config_json
  await db.execute('UPDATE connectors SET name=?,enabled=?,status=?,config_json=?,updated_at=? WHERE id=? AND tenant_id=?',
    [name || connector.name, enabled, status, config, new Date().toISOString(), connector.id, req.user!.tenantId])
  await audit(req.user!, 'connector.update', connector.id)
  const updated = await loadConnector(req.user!.tenantId, connector.id)
  ok(res, toConnectorView({ ...(updated as ConnectorRecord), raw_count: 0, pending_count: 0, rejected_count: 0 } as ConnectorRecord & Record<string, unknown>))
})

connectorsRouter.get('/:id/mappings', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  ok(res, await listMappings(req.user!.tenantId, connector.id))
})

connectorsRouter.put('/:id/mappings', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const body = (req.body || {}) as {
    objectType?: string
    fieldMappings?: { externalField?: string; internalField?: string; transform?: string; transformConfig?: Record<string, unknown>; sortOrder?: number }[]
    valueMappings?: { fieldName?: string; externalValue?: string; internalValue?: string }[]
  }
  const objectType = normalizeFormType(body.objectType)
  if (!objectType) { fail(res, 400, '未知的标准对象类型'); return }
  if (!Array.isArray(body.fieldMappings) || body.fieldMappings.length === 0) { fail(res, 400, '字段映射不能为空'); return }
  const fieldMappings = body.fieldMappings.map((f) => ({
    externalField: String(f.externalField || '').trim(), internalField: String(f.internalField || '').trim(),
    transform: (['direct', 'number', 'date', 'constant'].includes(String(f.transform)) ? String(f.transform) : 'direct') as 'direct' | 'number' | 'date' | 'constant',
    transformConfig: f.transformConfig || {}, sortOrder: f.sortOrder,
  }))
  if (fieldMappings.some((f) => !f.externalField || !f.internalField)) { fail(res, 400, '字段映射的 externalField / internalField 必填'); return }
  const valueMappings = (body.valueMappings || []).filter((v) => v.fieldName && v.externalValue !== undefined && v.internalValue !== undefined)
    .map((v) => ({ fieldName: String(v.fieldName), externalValue: String(v.externalValue), internalValue: String(v.internalValue) }))
  await replaceMappings(req.user!, connector.id, objectType, { fieldMappings, valueMappings })
  ok(res, await listMappings(req.user!.tenantId, connector.id))
})

connectorsRouter.post('/:id/mapping-versions', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const objectType = normalizeFormType(req.body?.objectType)
  if (!objectType) { fail(res, 400, '未知的标准对象类型'); return }
  ok(res, await saveMappingVersion(req.user!, connector.id, objectType, String(req.body?.note || '')))
})

connectorsRouter.post('/:id/mapping-versions/:versionId/rollback', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const result = await rollbackMappingVersion(req.user!, connector.id, req.params.versionId)
  if (!result) { fail(res, 404, '映射版本不存在'); return }
  ok(res, result)
})

connectorsRouter.post('/:id/bindings', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const body = (req.body || {}) as { entityType?: string; externalId?: string; internalId?: string }
  const entityType = String(body.entityType || '').trim()
  const externalId = String(body.externalId || '').trim()
  const internalId = String(body.internalId || '').trim()
  if (!['location', 'sku', 'inbound', 'supplier'].includes(entityType)) { fail(res, 400, 'entityType 允许值：location / sku / inbound / supplier'); return }
  if (!externalId || !internalId) { fail(res, 400, 'externalId 与 internalId 必填'); return }
  await upsertBinding(req.user!, connector.id, { entityType, externalId, internalId })
  ok(res, { entityType, externalId, internalId })
})

connectorsRouter.delete('/:id/bindings/:bindingId', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  await deleteBinding(req.user!.tenantId, connector.id, req.params.bindingId)
  await audit(req.user!, 'connector.binding.delete', `${connector.id}/${req.params.bindingId}`)
  ok(res, { deleted: true })
})

connectorsRouter.get('/:id/raw', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
  ok(res, await listRawRecords(req.user!.tenantId, connector.id, status))
})

connectorsRouter.post('/:id/sync', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const mode = req.body?.mode === 'full' ? 'full' : 'incremental'
  const result = await runConnectorSync(connector.id, mode, { actor: req.user! })
  if (!result.ok) { fail(res, result.code || 500, result.message || '同步失败'); return }
  ok(res, result)
})

connectorsRouter.get('/:id/sync-runs', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  ok(res, await listConnectorSyncRuns(req.user!.tenantId, connector.id))
})

connectorsRouter.get('/:id/adapter', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const adapter = getAdapter(connector)
  ok(res, { vendor: adapter.vendor, protocol: adapter.protocol, domain: connector.domain })
})

connectorsRouter.get('/:id/doc', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const saved = await getConnectorDoc(req.user!.tenantId, connector.id)
  if (saved) { ok(res, { saved: true, doc: saved }); return }
  const fallback = buildDocFromVendor(connector.vendor)
  ok(res, { saved: false, doc: fallback })
})

connectorsRouter.put('/:id/doc', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const body = (req.body || {}) as Partial<ParsedApiDoc> & { sourceName?: string }
  if (!Array.isArray(body.fields) || !body.fields.length) { fail(res, 400, '请先识别接口文档字段后再保存'); return }
  const fields: ExternalField[] = body.fields
    .filter((field) => field && typeof field.rawName === 'string' && field.rawName.trim())
    .map((field) => ({
      rawName: String(field.rawName).trim().slice(0, 80),
      label: String(field.label || field.rawName).trim().slice(0, 60),
      description: String(field.description || '').slice(0, 200),
      type: String(field.type || 'string').slice(0, 20),
      required: Boolean(field.required),
      example: String(field.example ?? '').slice(0, 80),
      objectType: normalizeFormType(field.objectType) || undefined,
    }))
  if (!fields.length) { fail(res, 400, '接口文档字段为空'); return }
  const doc: ParsedApiDoc = {
    title: String(body.title || '第三方接口文档').slice(0, 80),
    version: String(body.version || 'v1').slice(0, 20),
    endpoints: Array.isArray(body.endpoints) ? body.endpoints.map(String).slice(0, 30) : [],
    fields,
    suggestedObjectType: normalizeFormType(body.suggestedObjectType) || 'inventory',
    notes: Array.isArray(body.notes) ? body.notes.map(String).slice(0, 20) : [],
    redactedText: String(body.redactedText || '').slice(0, 20000),
  }
  ok(res, await saveConnectorDoc(req.user!.tenantId, connector.id, doc, String(body.sourceName || '')))
})

connectorsRouter.post('/:id/assist/plan', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  const body = (req.body || {}) as { objectType?: string; draftMappings?: DraftMapping[]; externalFields?: ExternalField[] }
  const objectType = normalizeFormType(body.objectType)
  if (!objectType) { fail(res, 400, '未知标准对象类型'); return }
  const saved = await getConnectorDoc(req.user!.tenantId, connector.id)
  const doc = saved || buildDocFromVendor(connector.vendor)
  const externalFields = Array.isArray(body.externalFields) && body.externalFields.length
    ? body.externalFields
    : externalFieldsFromDoc(doc, objectType)
  const plan = buildAssistPlan(connector, objectType, Array.isArray(body.draftMappings) ? body.draftMappings : [], externalFields)
  ok(res, { connectorId: connector.id, objectType, ...plan })
})

connectorsRouter.post('/:id/verify', async (req, res) => {
  const result = await verifyConnector(req.user!.tenantId, String(req.params.id))
  if (!result) { fail(res, 404, '连接器不存在'); return }
  ok(res, result)
})

connectorsRouter.post('/:id/verify/agent', async (req, res) => {
  const result = await agentVerifyConnector(req.user!, String(req.params.id))
  if (!result) { fail(res, 404, '连接器不存在'); return }
  ok(res, result)
})

connectorsRouter.delete('/:id', async (req, res) => {
  const connector = await loadConnector(req.user!.tenantId, req.params.id)
  if (!connector) { fail(res, 404, '连接器不存在'); return }
  await db.transaction(async (tx) => {
    for (const table of ['raw_records', 'field_mappings', 'value_mappings', 'external_id_bindings', 'mapping_versions', 'connector_sync_runs']) {
      await tx.execute(`DELETE FROM ${table} WHERE tenant_id=? AND connector_id=?`, [req.user!.tenantId, connector.id])
    }
    await tx.execute('DELETE FROM connector_docs WHERE connector_id=? AND tenant_id=?', [connector.id, req.user!.tenantId])
    await tx.execute('DELETE FROM connectors WHERE id=? AND tenant_id=?', [connector.id, req.user!.tenantId])
  })
  await audit(req.user!, 'connector.delete', connector.id)
  ok(res, { deleted: true })
})

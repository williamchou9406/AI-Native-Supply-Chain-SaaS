/**
 * 沙箱映射层：字段映射（重新定义）、值字典映射、内外 ID 绑定（链接）与映射版本。
 * 厂商字段只在 raw_records 与适配器边界出现；本层把外部载荷桥连为 F0–F5 标准字段。
 */
import { db } from '../../db'
import { audit } from '../audit/auditService'
import { VENDOR_PROFILES, type ConnectorRecord, type FieldTransform } from './profiles'

export interface FieldMappingInput {
  externalField: string
  internalField: string
  transform?: FieldTransform
  transformConfig?: Record<string, unknown>
  sortOrder?: number
}
export interface ValueMappingInput {
  fieldName: string
  externalValue: string
  internalValue: string
}
export interface BindingInput {
  entityType: string
  externalId: string
  internalId: string
}

function safeJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return (value as T) ?? fallback
  try { return JSON.parse(value) as T } catch { return fallback }
}

export function normalizeDateValue(value: unknown): unknown {
  if (value === undefined || value === null || String(value).trim() === '') return value
  const text = String(value).trim()
  const separated = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (separated) return `${separated[1]}-${separated[2].padStart(2, '0')}-${separated[3].padStart(2, '0')}`
  const compact = text.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`
  return text
}

function getPath(payload: Record<string, unknown>, path: string): unknown {
  if (path in payload) return payload[path]
  if (!path.includes('.')) return undefined
  let current: unknown = payload
  for (const part of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return current
}

export async function ensureDefaultMappings(connector: ConnectorRecord) {
  const profile = VENDOR_PROFILES[connector.vendor]
  if (!profile) return
  const existing = await db.query(
    'SELECT id FROM field_mappings WHERE tenant_id=? AND connector_id=? AND object_type=? LIMIT 1',
    [connector.tenant_id, connector.id, profile.objectType],
  )
  if (existing.length) return
  const now = new Date().toISOString()
  await db.transaction(async (tx) => {
    for (const [index, field] of profile.fields.entries()) {
      await tx.execute(
        `INSERT INTO field_mappings(id,tenant_id,connector_id,object_type,external_field,internal_field,transform,transform_config,sort_order,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), connector.tenant_id, connector.id, profile.objectType, field.externalField, field.internalField,
          field.transform || 'direct', '{}', index, now, now],
      )
    }
    for (const value of profile.values) {
      await tx.execute(
        `INSERT INTO value_mappings(id,tenant_id,connector_id,object_type,field_name,external_value,internal_value,created_at)
         VALUES(?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), connector.tenant_id, connector.id, profile.objectType, value.fieldName,
          value.externalValue, value.internalValue, now],
      )
    }
  })
}

export async function listMappings(tenantId: string, connectorId: string) {
  const [fieldMappings, valueMappings, bindings, versions] = await Promise.all([
    db.query('SELECT * FROM field_mappings WHERE tenant_id=? AND connector_id=? ORDER BY object_type,sort_order,created_at', [tenantId, connectorId]),
    db.query('SELECT * FROM value_mappings WHERE tenant_id=? AND connector_id=? ORDER BY object_type,field_name,external_value', [tenantId, connectorId]),
    db.query('SELECT * FROM external_id_bindings WHERE tenant_id=? AND connector_id=? ORDER BY entity_type,external_id', [tenantId, connectorId]),
    db.query('SELECT id,object_type,version,operator_name,note,created_at FROM mapping_versions WHERE tenant_id=? AND connector_id=? ORDER BY created_at DESC LIMIT 50', [tenantId, connectorId]),
  ])
  return {
    fieldMappings: fieldMappings.map((r) => ({
      id: r.id, objectType: r.object_type, externalField: r.external_field, internalField: r.internal_field,
      transform: r.transform, transformConfig: safeJson<Record<string, unknown>>(r.transform_config, {}),
      sortOrder: Number(r.sort_order || 0),
    })),
    valueMappings: valueMappings.map((r) => ({
      id: r.id, objectType: r.object_type, fieldName: r.field_name,
      externalValue: r.external_value, internalValue: r.internal_value,
    })),
    bindings: bindings.map((r) => ({
      id: r.id, entityType: r.entity_type, externalId: r.external_id, internalId: r.internal_id,
    })),
    versions: versions.map((r) => ({
      id: r.id, objectType: r.object_type, version: r.version, operatorName: r.operator_name,
      note: r.note, createdAt: r.created_at,
    })),
  }
}

function snapshotOf(fields: FieldMappingInput[], values: ValueMappingInput[]) {
  return JSON.stringify({ fieldMappings: fields, valueMappings: values })
}

export async function replaceMappings(
  actor: { id: string; tenantId: string; name: string }, connectorId: string, objectType: string,
  input: { fieldMappings: FieldMappingInput[]; valueMappings?: ValueMappingInput[] },
) {
  const now = new Date().toISOString()
  await db.transaction(async (tx) => {
    await tx.execute('DELETE FROM field_mappings WHERE tenant_id=? AND connector_id=? AND object_type=?', [actor.tenantId, connectorId, objectType])
    await tx.execute('DELETE FROM value_mappings WHERE tenant_id=? AND connector_id=? AND object_type=?', [actor.tenantId, connectorId, objectType])
    for (const [index, field] of input.fieldMappings.entries()) {
      await tx.execute(
        `INSERT INTO field_mappings(id,tenant_id,connector_id,object_type,external_field,internal_field,transform,transform_config,sort_order,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), actor.tenantId, connectorId, objectType, field.externalField, field.internalField,
          field.transform || 'direct', JSON.stringify(field.transformConfig || {}), field.sortOrder ?? index, now, now],
      )
    }
    for (const value of input.valueMappings || []) {
      await tx.execute(
        `INSERT INTO value_mappings(id,tenant_id,connector_id,object_type,field_name,external_value,internal_value,created_at)
         VALUES(?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), actor.tenantId, connectorId, objectType, value.fieldName, value.externalValue, value.internalValue, now],
      )
    }
  })
  await audit(actor, 'connector.mappings.update', `${connectorId}/${objectType}`)
}

export async function upsertBinding(
  actor: { id: string; tenantId: string; name: string }, connectorId: string, input: BindingInput,
) {
  const now = new Date().toISOString()
  await db.execute(
    `INSERT INTO external_id_bindings(id,tenant_id,connector_id,entity_type,external_id,internal_id,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?)
     ON CONFLICT(tenant_id,connector_id,entity_type,external_id) DO UPDATE SET internal_id=excluded.internal_id, updated_at=excluded.updated_at`,
    [crypto.randomUUID(), actor.tenantId, connectorId, input.entityType, input.externalId, input.internalId, now, now],
  )
  await audit(actor, 'connector.binding.upsert', `${connectorId}/${input.entityType}/${input.externalId}`)
}

export async function deleteBinding(tenantId: string, connectorId: string, bindingId: string) {
  await db.execute('DELETE FROM external_id_bindings WHERE id=? AND tenant_id=? AND connector_id=?', [bindingId, tenantId, connectorId])
}

export async function saveMappingVersion(
  actor: { id: string; tenantId: string; name: string }, connectorId: string, objectType: string, note = '',
) {
  const [fieldRows, valueRows, countRows] = await Promise.all([
    db.query('SELECT * FROM field_mappings WHERE tenant_id=? AND connector_id=? AND object_type=? ORDER BY sort_order,created_at', [actor.tenantId, connectorId, objectType]),
    db.query('SELECT * FROM value_mappings WHERE tenant_id=? AND connector_id=? AND object_type=? ORDER BY field_name,external_value', [actor.tenantId, connectorId, objectType]),
    db.query('SELECT id FROM mapping_versions WHERE tenant_id=? AND connector_id=? AND object_type=?', [actor.tenantId, connectorId, objectType]),
  ])
  const fields: FieldMappingInput[] = fieldRows.map((r) => ({
    externalField: String(r.external_field), internalField: String(r.internal_field),
    transform: String(r.transform) as FieldTransform,
    transformConfig: safeJson<Record<string, unknown>>(r.transform_config, {}),
    sortOrder: Number(r.sort_order || 0),
  }))
  const values: ValueMappingInput[] = valueRows.map((r) => ({
    fieldName: String(r.field_name), externalValue: String(r.external_value), internalValue: String(r.internal_value),
  }))
  const versionId = crypto.randomUUID()
  const version = `v${countRows.length + 1}`
  const now = new Date().toISOString()
  await db.execute(
    `INSERT INTO mapping_versions(id,tenant_id,connector_id,object_type,version,snapshot,operator_name,note,created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
    [versionId, actor.tenantId, connectorId, objectType, version, snapshotOf(fields, values), actor.name, note.slice(0, 200), now],
  )
  await audit(actor, 'connector.mapping_version.save', `${connectorId}/${objectType}/${version}`)
  return { id: versionId, version, createdAt: now }
}

export async function rollbackMappingVersion(
  actor: { id: string; tenantId: string; name: string }, connectorId: string, versionId: string,
) {
  const rows = await db.query('SELECT * FROM mapping_versions WHERE id=? AND tenant_id=? AND connector_id=?', [versionId, actor.tenantId, connectorId])
  if (!rows.length) return null
  const row = rows[0]
  const snapshot = safeJson<{ fieldMappings: FieldMappingInput[]; valueMappings: ValueMappingInput[] }>(row.snapshot, { fieldMappings: [], valueMappings: [] })
  await replaceMappings(actor, connectorId, String(row.object_type), snapshot)
  await audit(actor, 'connector.mapping_version.rollback', `${connectorId}/${row.object_type}/${row.version}`)
  return { objectType: String(row.object_type), version: String(row.version) }
}

/** 把外部原始载荷按字段映射 → 转换 → 值映射 → 内外 ID 绑定，桥连成标准字段对象。 */
export async function mapRecord(
  tenantId: string, connectorId: string, objectType: string, payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const [fieldRows, valueRows, bindingRows] = await Promise.all([
    db.query('SELECT * FROM field_mappings WHERE tenant_id=? AND connector_id=? AND object_type=? ORDER BY sort_order,created_at',
      [tenantId, connectorId, objectType]),
    db.query('SELECT * FROM value_mappings WHERE tenant_id=? AND connector_id=? AND object_type=?',
      [tenantId, connectorId, objectType]),
    db.query('SELECT * FROM external_id_bindings WHERE tenant_id=? AND connector_id=?', [tenantId, connectorId]),
  ])

  const mapped: Record<string, unknown> = {}
  if (!fieldRows.length) {
    Object.assign(mapped, payload)
  } else {
    for (const row of fieldRows) {
      const raw = getPath(payload, String(row.external_field))
      const transform = String(row.transform || 'direct') as FieldTransform
      let value: unknown = raw
      if (transform === 'constant') {
        value = safeJson<Record<string, unknown>>(row.transform_config, {}).value
      } else if (transform === 'number') {
        if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
          const num = Number(raw)
          value = Number.isFinite(num) ? num : raw
        }
      } else if (transform === 'date') {
        value = normalizeDateValue(raw)
      }
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        mapped[String(row.internal_field)] = value
      }
    }
  }

  for (const row of valueRows) {
    const field = String(row.field_name)
    if (mapped[field] === undefined) continue
    if (String(mapped[field]).trim() === String(row.external_value)) {
      mapped[field] = row.internal_value
    }
  }

  const bindingFor = (entityType: string, external: unknown) =>
    bindingRows.find((b) => String(b.entity_type) === entityType && String(b.external_id) === String(external).trim())
  for (const [field, entityType] of [['locationCode', 'location'], ['storeCode', 'location'], ['skuCode', 'sku']] as const) {
    if (mapped[field] === undefined) continue
    const binding = bindingFor(entityType, mapped[field])
    if (binding) mapped[field] = String(binding.internal_id)
  }
  return mapped
}

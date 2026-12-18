/**
 * 对接验收：把沙箱连接器同步与全量复核作为检验工具。
 * 失败时返回可读错误与修复指导；Agent 自动处理无需人工确定的步骤，
 * 但歧义映射、值字典与业务数据差异仍保留人工确认。
 */
import { createHash } from 'node:crypto'
import { db } from '../../db'
import { audit } from '../audit/auditService'
import type { AuthUser } from '../../middleware/auth'
import { FORM_SCHEMAS, normalizeFormType, type IngestFormType } from '../ingest/schemas'
import { runFullRecheck } from '../recheck/recheckService'
import { buildDocFromVendor, buildAssistPlan, externalFieldsFromDoc, getConnectorDoc, saveConnectorDoc, type AssistSuggestion, type ExternalField } from './assistService'
import { ensureDefaultMappings, listMappings, replaceMappings } from './mappingService'
import { DOMAIN_DEFAULT_OBJECT, VENDOR_PROFILES, configEvents, type AdapterEvent, type ConnectorRecord, type FieldTransform } from './profiles'
import { runConnectorSync } from './syncService'

export interface VerifyFixAction {
  type: 'open-mapping' | 'open-doc' | 'auto-sample' | 'resync' | 'open-recheck' | 'open-raw'
  label: string
  objectType?: string
  field?: string
  rawField?: string
}

export interface VerifyIssue {
  code: string
  severity: 'error' | 'warn'
  step: 'doc' | 'mapping' | 'sandbox' | 'recheck'
  title: string
  message: string
  field?: string
  recordId?: string
  guidance: string
  fixAction?: VerifyFixAction
}

export interface VerifyStep {
  key: 'doc' | 'mapping' | 'sandbox' | 'recheck'
  title: string
  status: 'pass' | 'warn' | 'fail'
  summary: string
  details: string[]
}

export interface VerifyResult {
  connectorId: string
  connectorName: string
  vendor: string
  domain: string
  protocol: string
  environment: string
  objectType: IngestFormType
  passed: boolean
  checkedAt: string
  steps: VerifyStep[]
  issues: VerifyIssue[]
}

interface ConnectorDocRecord {
  title: string
  sourceName: string
  fields: ExternalField[]
  objectType: IngestFormType
  saved: boolean
}

function parseConfig(value: string): Record<string, unknown> {
  try { const parsed = JSON.parse(value || '{}'); return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {} } catch { return {} }
}

function objectTypeFor(connector: ConnectorRecord, docType?: IngestFormType | null): IngestFormType {
  const profile = VENDOR_PROFILES[connector.vendor]
  if (profile) return profile.objectType
  if (docType) return docType
  const mapped = DOMAIN_DEFAULT_OBJECT[connector.domain as keyof typeof DOMAIN_DEFAULT_OBJECT]
  return (normalizeFormType(mapped) || 'inventory') as IngestFormType
}

async function loadDoc(tenantId: string, connector: ConnectorRecord): Promise<ConnectorDocRecord | null> {
  const saved = await getConnectorDoc(tenantId, connector.id)
  if (saved && saved.fields.length) {
    return {
      title: saved.title, sourceName: '已保存文档', fields: saved.fields,
      objectType: saved.suggestedObjectType, saved: true,
    }
  }
  const fallback = buildDocFromVendor(connector.vendor)
  if (fallback) {
    return {
      title: fallback.title, sourceName: '厂商适配档案', fields: fallback.fields,
      objectType: fallback.suggestedObjectType, saved: false,
    }
  }
  return null
}

interface SampleContext {
  storeCode: string
  anyLocationCode: string
  skuCode: string
  short: string
  today: string
  addDays: (days: number) => string
}

function dateOffset(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

async function loadSampleContext(tenantId: string, connector: ConnectorRecord): Promise<SampleContext> {
  const [storeRows, locRows, skuRows] = await Promise.all([
    db.query<{ code: string }>("SELECT code FROM locations WHERE tenant_id=? AND type='store' AND code IS NOT NULL AND code<>'' ORDER BY code LIMIT 1", [tenantId]),
    db.query<{ code: string }>("SELECT code FROM locations WHERE tenant_id=? AND code IS NOT NULL AND code<>'' ORDER BY code LIMIT 1", [tenantId]),
    db.query<{ code: string }>('SELECT code FROM skus WHERE tenant_id=? ORDER BY code LIMIT 1', [tenantId]),
  ])
  return {
    storeCode: String(storeRows[0]?.code || locRows[0]?.code || ''),
    anyLocationCode: String(locRows[0]?.code || ''),
    skuCode: String(skuRows[0]?.code || ''),
    short: connector.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'SBX',
    today: dateOffset(0),
    addDays: dateOffset,
  }
}

function sampleValue(internalField: string, objectType: IngestFormType, ctx: SampleContext): unknown {
  const fieldDef = FORM_SCHEMAS[objectType].fields.find((field) => field.key === internalField)
  const dateValue: Record<string, string> = {
    snapshotDate: ctx.today,
    salesDate: ctx.addDays(-45),
    orderedAt: ctx.addDays(-1),
    expectedAt: ctx.addDays(2),
    producedAt: ctx.addDays(-10),
    expiryAt: ctx.addDays(60),
    receivedAt: `${ctx.today} 09:30`,
  }
  if (dateValue[internalField]) return dateValue[internalField]
  const values: Record<string, unknown> = {
    code: `SBX-${ctx.short}`,
    locationCode: ctx.anyLocationCode,
    storeCode: ctx.storeCode || ctx.anyLocationCode,
    skuCode: objectType === 'product' ? `SBX-${ctx.short}` : ctx.skuCode,
    batchCode: `SBX-${ctx.short}-01`,
    qty: 12, expectedQty: 12, receivedQty: 12, amount: 120,
    unit: '件', stockStatus: '可售', binLocation: 'S-A-01',
    recordType: '销售', docType: '采购单', docNo: `SBX-${ctx.short}-DOC`, supplierOrSource: '沙箱供应商',
    receiptNo: `SBX-${ctx.short}-RCV`, relatedDocNo: '', diffType: '无', receiver: '沙箱收货员', status: objectType === 'receipt' ? '已复核' : objectType === 'inbound' ? '在途' : '启用',
    name: objectType === 'location' ? `沙箱场地-${ctx.short}` : objectType === 'product' ? `沙箱商品-${ctx.short}` : '沙箱样本',
    type: '门店', org: '沙箱组织', tempZones: ['常温'], area: 100,
    barcode: '', category: '其他', brand: '沙箱品牌', purchaseUnit: '箱', storageUnit: '件', salesUnit: '件',
    conversion: '1 箱=10 件', shelfLifeDays: 180, tempZone: '常温', supplier: '沙箱供应商',
  }
  if (fieldDef?.type === 'enum' && fieldDef.enumValues?.length) {
    const candidate = values[internalField]
    if (typeof candidate === 'string' && !fieldDef.enumValues.includes(candidate)) return fieldDef.enumValues[0]
  }
  return values[internalField] ?? ''
}

async function mappingRows(tenantId: string, connectorId: string, objectType: string) {
  return db.query<{ external_field: string; internal_field: string; transform: string }>(
    'SELECT external_field,internal_field,transform FROM field_mappings WHERE tenant_id=? AND connector_id=? AND object_type=? ORDER BY sort_order,created_at',
    [tenantId, connectorId, objectType],
  )
}

function mappingSignature(objectType: string, mappings: Array<{ external_field: string; internal_field: string; transform: string }>): string {
  const payload = JSON.stringify([
    objectType,
    mappings.map((row) => [row.external_field, row.internal_field, row.transform]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  ])
  return createHash('sha1').update(payload).digest('hex').slice(0, 8)
}

async function currentMappingSignature(tenantId: string, connectorId: string, objectType: string): Promise<string> {
  return mappingSignature(objectType, await mappingRows(tenantId, connectorId, objectType))
}

async function replaceSandboxEvents(tenantId: string, connector: ConnectorRecord, events: AdapterEvent[], signature: string): Promise<void> {
  // 旧映射生成的沙箱原始记录与事件 URL 不再有效，清理后以新的事件编号重新同步，避免旧 payload 被重放/跳过。
  await db.execute("DELETE FROM raw_records WHERE tenant_id=? AND connector_id=? AND event_id LIKE 'sandbox-%'", [tenantId, connector.id])
  const config = parseConfig(connector.config_json)
  config.events = events
  config.sandboxSignature = signature
  await db.execute("UPDATE connectors SET config_json=?,cursor='',updated_at=? WHERE id=? AND tenant_id=?",
    [JSON.stringify(config), new Date().toISOString(), connector.id, tenantId])
}

/** 根据当前映射为连接器生成一份可验证的沙箱样本事件。 */
export async function buildSandboxSampleEvents(tenantId: string, connector: ConnectorRecord, objectType: IngestFormType): Promise<AdapterEvent[]> {
  const mappings = await mappingRows(tenantId, connector.id, objectType)
  if (!mappings.length) return []
  const signature = mappingSignature(objectType, mappings)
  const ctx = await loadSampleContext(tenantId, connector)
  const payload: Record<string, unknown> = {}
  const seen = new Set<string>()
  for (const row of mappings) {
    const internal = String(row.internal_field)
    const external = String(row.external_field)
    if (!external || seen.has(external)) continue
    seen.add(external)
    const value = sampleValue(internal, objectType, ctx)
    if (value !== '' && value !== undefined && value !== null) payload[external] = value
  }
  if (!Object.keys(payload).length) return []
  const now = new Date().toISOString()
  return [
    {
      eventId: `sandbox-${connector.id.slice(0, 8)}-${objectType}-${signature}-1`,
      objectType,
      externalId: `sandbox-${ctx.short}`,
      payload,
      businessTime: now,
    },
    {
      eventId: `sandbox-${connector.id.slice(0, 8)}-${objectType}-${signature}-2`,
      objectType,
      externalId: `sandbox-${ctx.short}-2`,
      payload: { ...payload },
      businessTime: now,
    },
  ]
}

function guidanceForRawError(error: string): string {
  if (/允许值/.test(error)) return '请在「字段可视化对接」中补充值字典映射，把第三方的状态/单位等取值映射为本系统允许值，然后重新验收。'
  if (/必须为数字|必须为整数/.test(error)) return '请把该字段的转换方式改为「数字」，并确认第三方返回的是数值或数字字符串。'
  if (/日期|时间/.test(error)) return '请把该字段的转换方式改为「日期」，并确认第三方日期格式可被识别。'
  if (/必填字段缺失|效期品|批次|到期日/.test(error)) return '请检查字段映射是否遗漏必填项，或为效期商品补充批次号与到期日字段映射。'
  if (/不存在|位置|SKU|商品/.test(error)) return '请检查内外编号绑定：在映射设置中把第三方门店/商品编码绑定到本系统编码，或确认编码一致。'
  return '请检查字段映射、转换方式与内外编号绑定，修正后点击「重新验收」。'
}

function failureActionForRawError(error: string): VerifyFixAction {
  if (/允许值/.test(error)) return { type: 'open-mapping', label: '打开字段对接', field: 'valueMappings' }
  return { type: 'open-mapping', label: '打开字段对接' }
}

export async function verifyConnector(tenantId: string, connectorId: string): Promise<VerifyResult | null> {
  const rows = await db.query<ConnectorRecord>('SELECT * FROM connectors WHERE id=? AND tenant_id=?', [connectorId, tenantId])
  if (!rows.length) return null
  const connector = rows[0]
  const doc = await loadDoc(tenantId, connector)
  const objectType = objectTypeFor(connector, doc?.objectType)
  const schema = FORM_SCHEMAS[objectType]
  const issues: VerifyIssue[] = []
  const steps: VerifyStep[] = []

  // 1. 连接器与接口文档
  const docDetails: string[] = [
    `连接器：${connector.name}（${connector.protocol.toUpperCase()} · ${connector.environment === 'sandbox' ? '沙箱' : '生产'}）`,
  ]
  if (!doc) {
    issues.push({
      code: 'DOC_MISSING', severity: 'error', step: 'doc',
      title: '尚未识别接口文档',
      message: '当前对接系统还没有可用的接口文档字段，无法生成可读字段列表与对接建议。',
      guidance: '请粘贴或上传第三方接口文档，由 AI 助手转换为可读字段；已知厂商也可以粘贴任意接口说明后重新识别。',
      fixAction: { type: 'open-doc', label: '上传 / 识别接口文档' },
    })
    docDetails.push('未找到接口文档')
  } else {
    docDetails.push(`文档：${doc.title}（来源：${doc.sourceName}，${doc.fields.length} 个字段）`)
  }
  steps.push({
    key: 'doc', title: '接口文档与系统信息',
    status: issues.some((issue) => issue.step === 'doc') ? 'fail' : 'pass',
    summary: doc ? '接口文档已识别，字段已转换为可读中文名称' : '缺少接口文档',
    details: docDetails,
  })

  // 2. 字段映射完整性
  const mappings = await mappingRows(tenantId, connector.id, objectType)
  const mappedInternals = new Set(mappings.map((row) => String(row.internal_field)))
  const missingRequired = schema.fields.filter((field) => field.required && !mappedInternals.has(field.key))
  for (const field of missingRequired) {
    issues.push({
      code: 'MAPPING_REQUIRED_MISSING', severity: 'error', step: 'mapping',
      title: `必填字段「${field.label}」尚未对接`,
      message: `本系统「${field.label}」为必填项，第三方接口字段还没有连接到它。`,
      field: field.label,
      guidance: `请在「字段可视化对接」中把右侧对应的第三方字段拖到左侧「${field.label}」，或点击「AI 助手」自动给出对齐建议。`,
      fixAction: { type: 'open-mapping', label: '打开字段对接', objectType, field: field.key },
    })
  }
  for (const row of mappings) {
    const fieldDef = schema.fields.find((field) => field.key === row.internal_field)
    if (fieldDef?.type === 'date' && row.transform !== 'date') {
      issues.push({
        code: 'TRANSFORM_DATE_SUGGESTED', severity: 'warn', step: 'mapping',
        title: `「${fieldDef.label}」建议使用日期转换`,
        message: `当前转换方式为「${row.transform}」，第三方日期格式可能需要统一为 YYYY-MM-DD。`,
        field: fieldDef.label,
        guidance: '在可视化对接中点击该连线，把转换方式改为「日期」。',
        fixAction: { type: 'open-mapping', label: '调整转换方式', objectType, field: fieldDef.key },
      })
    }
  }
  const mappingErrors = issues.filter((issue) => issue.step === 'mapping' && issue.severity === 'error')
  const mappingWarns = issues.filter((issue) => issue.step === 'mapping' && issue.severity === 'warn')
  steps.push({
    key: 'mapping', title: '字段映射完整性',
    status: mappingErrors.length ? 'fail' : mappingWarns.length ? 'warn' : 'pass',
    summary: mappingErrors.length
      ? `缺少 ${mappingErrors.length} 个必填字段映射`
      : mappingWarns.length ? `必填字段已全部对接，有 ${mappingWarns.length} 项转换建议` : '必填字段已全部对接',
    details: [
      `已对接字段 ${mappedInternals.size} 个`,
      ...(missingRequired.length ? [`待补全：${missingRequired.map((field) => field.label).join('、')}`] : []),
    ],
  })

  // 3. 沙箱样本与同步
  let events = configEvents(connector)
  const config = parseConfig(connector.config_json)
  const signature = mappingSignature(objectType, mappings)
  const managedSamples = events.length > 0 && (events.some((event) => event.eventId.startsWith('sandbox-')) || typeof config.sandboxSignature === 'string')
  if (managedSamples && config.sandboxSignature !== signature) {
    const rebuilt = await buildSandboxSampleEvents(tenantId, connector, objectType)
    await replaceSandboxEvents(tenantId, connector, rebuilt, signature)
    events = rebuilt
  }
  const sandboxDetails: string[] = []
  let sandboxFailed = false
  if (!events.length) {
    sandboxFailed = true
    issues.push({
      code: 'SANDBOX_NO_EVENTS', severity: 'error', step: 'sandbox',
      title: '缺少沙箱样本数据',
      message: '连接器还没有可拉取的沙箱事件，无法验证字段映射与入库结果。',
      guidance: '点击「Agent 自动验收」会自动补齐沙箱样本并执行同步；也可以补全映射后自动生成样本。',
      fixAction: { type: 'auto-sample', label: '由 Agent 自动补齐样本' },
    })
    sandboxDetails.push('沙箱样本：0 条')
  } else {
    sandboxDetails.push(`沙箱样本：${events.length} 条`)
    const sync = await runConnectorSync(connector.id, 'full', { retryRejected: true })
    sandboxDetails.push(`同步结果：拉取 ${sync.fetched}，入库 ${sync.accepted}，拒绝 ${sync.rejected}，幂等跳过 ${sync.skipped}`)
    if (!sync.ok) {
      sandboxFailed = true
      issues.push({
        code: 'SANDBOX_SYNC_FAILED', severity: 'error', step: 'sandbox',
        title: '沙箱同步失败',
        message: sync.message || '同步服务返回失败',
        guidance: '请检查连接器状态与配置后重新验收。',
        fixAction: { type: 'resync', label: '重新同步' },
      })
    } else if (sync.rejected > 0) {
      sandboxFailed = true
      const rawRows = await db.query<{ event_id: string; error: string }>(
        "SELECT event_id,error FROM raw_records WHERE tenant_id=? AND connector_id=? AND status='rejected' ORDER BY received_at DESC LIMIT 20",
        [tenantId, connector.id],
      )
      const seenError = new Set<string>()
      for (const raw of rawRows) {
        const key = `${raw.event_id}:${raw.error}`
        if (seenError.has(`err:${raw.error}`)) continue
        seenError.add(`err:${raw.error}`)
        seenError.add(key)
        issues.push({
          code: 'RAW_RECORD_REJECTED', severity: 'error', step: 'sandbox',
          title: `沙箱数据校验未通过（${raw.event_id}）`,
          message: raw.error || '标准对象校验失败',
          recordId: raw.event_id,
          guidance: guidanceForRawError(String(raw.error || '')),
          fixAction: failureActionForRawError(String(raw.error || '')),
        })
      }
      if (!rawRows.length) {
        issues.push({
          code: 'RAW_RECORD_REJECTED', severity: 'error', step: 'sandbox',
          title: '沙箱数据校验未通过',
          message: '同步返回拒绝记录，但未找到具体错误详情。',
          guidance: '请重新验收或打开原始记录查看详情。',
          fixAction: { type: 'open-raw', label: '查看原始记录' },
        })
      }
    }
  }
  steps.push({
    key: 'sandbox', title: '沙箱样本与同步',
    status: sandboxFailed ? 'fail' : 'pass',
    summary: sandboxFailed ? '沙箱同步未通过' : '沙箱样本已成功同步并写入标准对象',
    details: sandboxDetails,
  })

  // 4. 全量复核（仅建立基线与发现差异，不自动覆盖业务数据）
  const recheckDetails: string[] = []
  let recheckWarn = false
  try {
    const recheck = await runFullRecheck(tenantId, 'connector-verify')
    recheckDetails.push(recheck.baseline
      ? '已建立全量复核基线'
      : `复核完成：新增 ${recheck.added}，变更 ${recheck.changed}，遗漏 ${recheck.missing}`)
    const pending = await db.query<{ c: number }>("SELECT COUNT(*) AS c FROM data_recheck_diffs WHERE tenant_id=? AND status='pending'", [tenantId])
    const pendingCount = Number(pending[0]?.c || 0)
    recheckDetails.push(`待人工确认差异：${pendingCount} 条`)
    if (pendingCount > 0) {
      recheckWarn = true
      issues.push({
        code: 'RECHECK_PENDING', severity: 'warn', step: 'recheck',
        title: `有 ${pendingCount} 条复核差异待人工确认`,
        message: '全量复核发现标准对象与基线存在差异，按规则只进入人工确认队列，不会自动覆盖。',
        guidance: '请在下方「每日全量复核」列表中逐条确认或驳回；Agent 不会替你做业务数据决策。',
        fixAction: { type: 'open-recheck', label: '查看待确认差异' },
      })
    }
  } catch (error) {
    recheckDetails.push('全量复核执行失败')
    issues.push({
      code: 'RECHECK_FAILED', severity: 'error', step: 'recheck',
      title: '全量复核失败',
      message: error instanceof Error ? error.message : '全量复核执行失败',
      guidance: '请稍后重试；若持续失败请查看服务日志。',
      fixAction: { type: 'open-recheck', label: '重新运行全量复核' },
    })
  }
  const recheckError = issues.some((issue) => issue.step === 'recheck' && issue.severity === 'error')
  steps.push({
    key: 'recheck', title: '全量复核',
    status: recheckError ? 'fail' : recheckWarn ? 'warn' : 'pass',
    summary: recheckError ? '全量复核失败' : recheckWarn ? '复核完成，存在待人工确认差异' : '复核完成，未发现待确认差异',
    details: recheckDetails,
  })

  const passed = !issues.some((issue) => issue.severity === 'error')
  const checkedAt = new Date().toISOString()
  // 沙箱步骤可能刚刚重建并写入了样本事件与签名，必须读取最新配置，避免用旧快照覆盖。
  const latestRows = await db.query<ConnectorRecord>('SELECT * FROM connectors WHERE id=? AND tenant_id=?', [connector.id, tenantId])
  const nextConfig = parseConfig(latestRows[0]?.config_json || connector.config_json)
  nextConfig.verification = { passed, checkedAt }
  await db.execute('UPDATE connectors SET config_json=?,updated_at=? WHERE id=? AND tenant_id=?',
    [JSON.stringify(nextConfig), checkedAt, connector.id, tenantId])
  return {
    connectorId: connector.id, connectorName: connector.name, vendor: connector.vendor,
    domain: connector.domain, protocol: connector.protocol, environment: connector.environment,
    objectType, passed, checkedAt, steps, issues,
  }
}

export interface AgentVerifyResult {
  result: VerifyResult
  autoDone: string[]
  needsHuman: VerifyIssue[]
  suggestions: AssistSuggestion[]
}

/** Agent 自动验收：只做无需人确认的技术动作，不覆盖用户映射、不自动处理业务复核差异。 */
export async function agentVerifyConnector(actor: AuthUser, connectorId: string): Promise<AgentVerifyResult | null> {
  const rows = await db.query<ConnectorRecord>('SELECT * FROM connectors WHERE id=? AND tenant_id=?', [connectorId, actor.tenantId])
  if (!rows.length) return null
  let connector = rows[0]
  const autoDone: string[] = []
  const systemActor = { id: `agent:${actor.id}`, tenantId: actor.tenantId, name: '对接验收 Agent' }

  // 1. 文档：已知厂商自动根据适配档案生成字段说明
  let doc = await getConnectorDoc(actor.tenantId, connector.id)
  if (!doc) {
    const fallback = buildDocFromVendor(connector.vendor)
    if (fallback) {
      doc = await saveConnectorDoc(actor.tenantId, connector.id, fallback, '厂商适配档案（Agent 自动识别）')
      autoDone.push(`已根据厂商适配档案识别「${fallback.title}」的 ${fallback.fields.length} 个字段并转换为中文`)
    }
  }
  const objectType = objectTypeFor(connector, doc?.suggestedObjectType || null)

  // 2. 映射：已知厂商缺失时补默认映射；按 AI 建议只自动应用高置信度且未冲突的缺失映射
  interface FieldMappingView { externalField: string; internalField: string; transform: FieldTransform; transformConfig: Record<string, unknown>; sortOrder: number; objectType: string }
  interface ValueMappingView { fieldName: string; externalValue: string; internalValue: string; objectType: string }
  const readMappings = async () => {
    const result = await listMappings(actor.tenantId, connector.id)
    return {
      fieldMappings: result.fieldMappings as unknown as FieldMappingView[],
      valueMappings: result.valueMappings as unknown as ValueMappingView[],
    }
  }
  let mappingList = await readMappings()
  let currentFieldRows = mappingList.fieldMappings.filter((row) => row.objectType === objectType)
  if (!currentFieldRows.length && VENDOR_PROFILES[connector.vendor]) {
    await ensureDefaultMappings(connector)
    mappingList = await readMappings()
    currentFieldRows = mappingList.fieldMappings.filter((row) => row.objectType === objectType)
    autoDone.push(`已按厂商适配档案加载 ${currentFieldRows.length} 个默认字段映射`)
  }
  const externalFields = externalFieldsFromDoc(doc, objectType)
  const plan = buildAssistPlan(connector, objectType, currentFieldRows.map((row) => ({
    externalField: row.externalField, internalField: row.internalField, transform: row.transform,
  })), externalFields)
  const autoSuggestions = plan.suggestions.filter((suggestion) =>
    suggestion.confidence >= 0.85
    && !currentFieldRows.some((row) => row.internalField === suggestion.internalField || row.externalField === suggestion.externalField))
  if (autoSuggestions.length) {
    const merged = [
      ...currentFieldRows.map((row) => ({
        externalField: String(row.externalField), internalField: String(row.internalField), transform: row.transform,
        transformConfig: row.transformConfig, sortOrder: row.sortOrder,
      })),
      ...autoSuggestions.map((suggestion, index) => ({
        externalField: suggestion.externalField, internalField: suggestion.internalField,
        transform: suggestion.transform, transformConfig: {}, sortOrder: currentFieldRows.length + index,
      })),
    ]
    await replaceMappings(systemActor, connector.id, objectType, {
      fieldMappings: merged,
      valueMappings: mappingList.valueMappings.filter((row) => row.objectType === objectType).map((row) => ({
        fieldName: String(row.fieldName), externalValue: String(row.externalValue), internalValue: String(row.internalValue),
      })),
    })
    for (const suggestion of autoSuggestions) {
      autoDone.push(`已自动对齐字段「${suggestion.externalLabel}」→「${suggestion.internalLabel}」（置信度 ${(suggestion.confidence * 100).toFixed(0)}%）`)
    }
    mappingList = await readMappings()
    currentFieldRows = mappingList.fieldMappings.filter((row) => row.objectType === objectType)
  }
  const remainingSuggestions = plan.suggestions.filter((suggestion) =>
    !currentFieldRows.some((row) => row.internalField === suggestion.internalField || row.externalField === suggestion.externalField))

  // 3. 沙箱样本：缺失时自动生成
  if (!configEvents(connector).length) {
    const samples = await buildSandboxSampleEvents(actor.tenantId, connector, objectType)
    if (samples.length) {
      const signature = await currentMappingSignature(actor.tenantId, connector.id, objectType)
      await replaceSandboxEvents(actor.tenantId, connector, samples, signature)
      autoDone.push(`已自动生成 ${samples.length} 条沙箱样本事件`)
      const refreshed = await db.query<ConnectorRecord>('SELECT * FROM connectors WHERE id=? AND tenant_id=?', [connectorId, actor.tenantId])
      if (refreshed.length) connector = refreshed[0]
    }
  }

  const result = await verifyConnector(actor.tenantId, connectorId)
  if (!result) return null
  const syncStep = result.steps.find((step) => step.key === 'sandbox')
  if (syncStep && syncStep.status === 'pass' && !autoDone.some((item) => item.includes('沙箱同步'))) {
    autoDone.push('已执行沙箱同步并验证标准对象入库')
  }
  const needsHuman = result.issues
  await audit(actor, 'connector.verify.agent', `${connectorId}/${result.passed ? 'passed' : 'failed'}/${autoDone.length}`)
  return { result, autoDone, needsHuman, suggestions: remainingSuggestions }
}

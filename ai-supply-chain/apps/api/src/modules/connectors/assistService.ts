/**
 * 低代码对接助手：读取第三方接口文档并把厂商字段翻译为用户可读的中文；
 * 基于用户当前草稿映射生成字段对齐建议，绝不覆盖用户已确认的映射。
 */
import { db } from '../../db'
import { FORM_SCHEMAS, normalizeFormType, type IngestFormType } from '../ingest/schemas'
import { VENDOR_PROFILES, type ConnectorRecord, type FieldTransform } from './profiles'

export interface ExternalField {
  rawName: string
  label: string
  description: string
  type: string
  required: boolean
  example: string
  objectType?: string
}

export interface ParsedApiDoc {
  title: string
  version: string
  endpoints: string[]
  fields: ExternalField[]
  suggestedObjectType: IngestFormType
  notes: string[]
  redactedText: string
}

export interface DraftMapping {
  externalField: string
  internalField: string
  transform?: string
}

export interface AssistSuggestion {
  internalField: string
  internalLabel: string
  externalField: string
  externalLabel: string
  transform: FieldTransform
  confidence: number
  reason: string
}

function safeJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return (value as T) ?? fallback
  try { return JSON.parse(value) as T } catch { return fallback }
}

const RAW_LABELS: Record<string, string> = {
  snapshotdate: '快照日期', snapdate: '快照日期', snapdatekey: '快照日期', inventorydate: '快照日期', checkdate: '盘点日期',
  bizdate: '业务日期', businessdate: '业务日期', date: '日期',
  locationcode: '位置编码', loccode: '位置编码', location: '位置', loc: '位置', storecode: '门店编码', storeid: '门店编码',
  store: '门店', storename: '门店名称', warehousecode: '仓库编码', warehouse: '仓库', warehouseid: '仓库编码',
  locationname: '位置名称', sitename: '场地名称',
  skucode: '内部商品编码', skuid: '内部商品编码', itemno: '内部商品编码', itemcode: '内部商品编码', itemid: '内部商品编码',
  productcode: '内部商品编码', productid: '内部商品编码', goodscode: '内部商品编码', sku: '内部商品编码',
  productname: '商品名称', itemname: '商品名称', skuname: '商品名称', goodsname: '商品名称',
  batchno: '批次号', batchnum: '批次号', batchcode: '批次号', lot: '批次号', lotno: '批次号', lotnum: '批次号', batch: '批次号',
  producedat: '生产日期', mfgdate: '生产日期', mfg: '生产日期', produceddate: '生产日期', productiondate: '生产日期',
  expirydate: '到期日', expirydat: '到期日', expdate: '到期日', expiry: '到期日', exp: '到期日', expirationdate: '到期日', expiringdate: '到期日',
  qty: '数量', quantity: '数量', qtyonhand: '数量', onhand: '数量', onhandqty: '数量', stockqty: '数量', instockqty: '数量', count: '数量',
  soldqty: '销售数量', saleqty: '销售数量', salesqty: '销售数量', orderqty: '订购数量', orderedqty: '订购数量', expectedqty: '应收数量', receivedqty: '实收数量',
  unit: '单位', uom: '单位', measure: '单位', unitname: '单位',
  amount: '销售金额', soldamount: '销售金额', salesamount: '销售金额', totalamount: '金额', price: '单价',
  stockstatus: '库存状态', state: '状态', status: '状态', statuscode: '状态', stockstate: '库存状态',
  bin: '库位', binlocation: '库位', locationbin: '库位', shelf: '库位', shelfcode: '库位', slot: '库位',
  recordtype: '记录类型', doctype: '单据类型', dockind: '记录类型', orderkind: '单据类型', type: '类型', kind: '类型',
  docno: '单据号', docnumber: '单据号', waybillno: '运单号', waybill: '运单号', orderno: '单据号',
  supplier: '供应商', supplierorsource: '供应商或来源仓', fromparty: '供应商或来源仓', vendor: '供应商', sourcewarehouse: '来源仓',
  orderedat: '下单日期', orderdate: '下单日期', expectedat: '预计到货日', etadate: '预计到货日', eta: '预计到货日', arrivaldate: '预计到货日',
  receivedat: '收货时间', receiveddate: '收货时间', receivetime: '收货时间', receiver: '收货人',
  receiptno: '收货单号', relateddocno: '关联单据号', difftype: '差异类型',
  name: '名称', code: '编码', org: '所属组织', organization: '所属组织', tempzones: '温区能力', tempzone: '温区', area: '面积或库容',
  barcode: '条码', category: '品类', brand: '品牌', purchaseunit: '采购单位', storageunit: '仓储单位', salesunit: '销售单位',
  conversion: '包装换算', shelflifedays: '保质期天', shelflife: '保质期天', temperature: '温度', devicecode: '设备编码',
}

const TOKEN_LABELS: Record<string, string> = {
  id: '编号', code: '编码', no: '编号', num: '编号', number: '编号', key: '键',
  loc: '位置', location: '位置', store: '门店', shop: '门店', warehouse: '仓库', site: '场地', bin: '库位', shelf: '货架',
  sku: '商品', item: '商品', product: '商品', goods: '商品', material: '物料',
  snap: '快照', snapshot: '快照', inventory: '库存', stock: '库存', qty: '数量', quantity: '数量', count: '数量', onhand: '在手',
  amount: '金额', price: '单价', total: '合计', money: '金额', unit: '单位', uom: '单位', measure: '单位',
  batch: '批次', lot: '批次', exp: '到期', expiry: '到期', expire: '到期', expiration: '到期', mfg: '生产', produced: '生产', productdate: '生产',
  date: '日期', day: '日', time: '时间', biz: '业务', business: '业务', sale: '销售', sales: '销售', sold: '销售', order: '订单',
  status: '状态', state: '状态', type: '类型', kind: '类型', record: '记录', doc: '单据', receipt: '收货', receive: '收货', received: '实收',
  expected: '应收', plan: '计划', eta: '预计到货', arrival: '到货', ordered: '下单', supplier: '供应商', vendor: '供应商',
  locationcode: '位置编码', name: '名称', brand: '品牌', category: '品类', temp: '温区', temperature: '温度', zone: '温区',
  created: '创建', updated: '更新', remark: '备注', note: '备注', phone: '电话', contact: '联系人', address: '地址',
  device: '设备', sensor: '传感器', camera: '摄像头', payment: '支付', pay: '支付', invoice: '发票', channel: '渠道', remarktext: '备注',
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9一-龥]/g, '')
}

export function translateFieldLabel(rawName: string): string {
  const text = String(rawName || '').trim()
  if (!text) return '未命名字段'
  if (/[一-龥]/.test(text)) return text
  const normalized = normalizeKey(text)
  if (RAW_LABELS[normalized]) return RAW_LABELS[normalized]
  const words = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  const parts: string[] = []
  for (const word of words) {
    const mapped = TOKEN_LABELS[word] || TOKEN_LABELS[word.replace(/s$/, '')]
    if (mapped && !parts.includes(mapped)) parts.push(mapped)
  }
  if (parts.length) return parts.join('')
  return `业务扩展字段（${text}）`
}

const SENSITIVE_KEY = /^(?:authorization|api[_-]?key|access[_-]?key|secret|token|password|passwd|app[_-]?secret|client[_-]?secret)$/i

function redactJsonValue(value: unknown, parentSensitive = false): unknown {
  if (typeof value === 'string') return parentSensitive ? '***' : value
  if (Array.isArray(value)) return value.map((item) => redactJsonValue(item))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY.test(key)) {
      // 字符串密钥直接替换；对象/数组（如 OpenAPI 的 token schema）保留结构并继续向下脱敏
      out[key] = typeof item === 'object' && item !== null ? redactJsonValue(item) : '***'
    } else {
      out[key] = redactJsonValue(item)
    }
  }
  return out
}

/** 脱敏接口文档中的密钥、令牌与密码，再保存/展示。 */
export function redactSecrets(text: string): string {
  const input = String(text || '')
  // JSON 文档先解析再按字段脱敏，避免误伤对象结构或漏掉带引号的键
  try {
    const parsed = JSON.parse(input)
    return JSON.stringify(redactJsonValue(parsed), null, 2)
  } catch { /* 非 JSON 文本走文本规则 */ }
  let output = input
  // 带引号的键值（JSON 片段 / 配置示例）
  output = output.replace(
    /((["'])(?:authorization|api[_-]?key|access[_-]?key|secret|token|password|passwd|app[_-]?secret|client[_-]?secret)\2\s*[:=]\s*)(["'])(?:(?:bearer|basic)\s+)?[^"']*\3/gi,
    '$1$3***$3',
  )
  // Authorization: Bearer xxx / Authorization=xxx
  output = output.replace(
    /(\bauthorization\s*[:=]\s*)(?:(?:bearer|basic)\s+)?(?!\s*[[{])["']?[^"'\s,;}]+["']?/gi,
    '$1***',
  )
  // 其余文本键值（跳过对象/数组起始符，避免把 {"type":"string"} 改坏）
  output = output.replace(
    /(\b(?:api[_-]?key|access[_-]?key|secret|token|password|passwd|app[_-]?secret|client[_-]?secret)\s*[:=]\s*)(?![\s]*[[{])(?:(?:bearer|basic)\s+)?["']?[^"'\s,;}]+["']?/gi,
    '$1***',
  )
  return output
}

function detectObjectType(names: string[]): IngestFormType {
  const joined = names.join(' ').toLowerCase()
  const scores: Array<[IngestFormType, RegExp[]]> = [
    ['receipt', [/receiptno/, /receipt_no/, /receivedqty/, /received_qty/, /expiry/, /diff/]],
    ['sales', [/salesdate/, /biz_date/, /sold_/, /soldamount/, /recordtype/, /doc_kind/, /sale_/]],
    ['inbound', [/waybill/, /procurement/, /expected_at/, /eta_date/, /ordered_at/, /docno/, /doc_no/, /in_transit/]],
    ['product', [/skucode/, /sku_code/, /barcode/, /shelf_life/, /purchase_unit/, /category/, /brand/]],
    ['location', [/temp_zones/, /tempzones/, /area/, /org_name/, /location_type/, /store_type/]],
    ['inventory', [/snap_date/, /snapshot/, /onhand/, /on_hand/, /qty_on_hand/, /bin/, /lot_no/, /batch_no/, /stock_status/, /state/]],
  ]
  let best: IngestFormType = 'inventory'
  let bestScore = 0
  for (const [type, patterns] of scores) {
    const score = patterns.reduce((sum, pattern) => sum + (pattern.test(joined) ? 1 : 0), 0)
    if (score > bestScore) { bestScore = score; best = type }
  }
  return best
}

function normalizeType(raw: unknown): string {
  const value = String(raw ?? '').toLowerCase()
  if (/integer|int\b|long/.test(value)) return 'integer'
  if (/number|double|float|decimal|numeric/.test(value)) return 'number'
  if (/date-time|datetime|timestamp/.test(value)) return 'datetime'
  if (/date/.test(value)) return 'date'
  if (/bool/.test(value)) return 'boolean'
  if (/array|list|\[\]/.test(value)) return 'array'
  if (/object|struct|map/.test(value)) return 'object'
  return value ? 'string' : 'string'
}

function inferExample(rawName: string, type: string): string {
  const normalized = normalizeKey(rawName)
  if (type === 'date' || normalized.includes('date') || normalized.includes('at')) return '2026-01-01'
  if (normalized === 'unit' || normalized === 'uom') return '件'
  if (normalized.includes('status') || normalized === 'state') return '可售'
  if (normalized.includes('amount') || normalized.includes('price')) return '128.00'
  if (normalized.includes('qty') || normalized === 'quantity' || normalized === 'onhand') return '12'
  if (normalized.includes('code') || normalized.includes('id') || normalized.includes('no')) return 'DEMO-001'
  if (normalized.includes('name')) return '示例名称'
  return ''
}

function parseJsonDoc(text: string): Omit<ParsedApiDoc, 'redactedText'> | null {
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { return null }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const root = parsed as Record<string, unknown>
  const info = (root.info && typeof root.info === 'object' ? root.info : {}) as Record<string, unknown>
  const endpoints: string[] = []
  const fields: ExternalField[] = []
  const seen = new Set<string>()
  const addField = (rawName: string, schema: Record<string, unknown>, required: boolean) => {
    if (!rawName || seen.has(rawName)) return
    seen.add(rawName)
    const type = normalizeType(schema.type || schema.format)
    const description = String(schema.description || schema.title || '').trim()
    const example = String(schema.example ?? schema.default ?? (Array.isArray(schema.enum) ? schema.enum[0] : '') ?? '').trim()
    fields.push({
      rawName,
      label: translateFieldLabel(rawName),
      description: description || `来自接口文档的${translateFieldLabel(rawName)}字段`,
      type, required,
      example: example || inferExample(rawName, type),
    })
  }
  const collectSchema = (schema: Record<string, unknown>) => {
    const props = schema.properties
    if (!props || typeof props !== 'object') return
    const required = new Set(Array.isArray(schema.required) ? schema.required.map(String) : [])
    for (const [key, value] of Object.entries(props as Record<string, unknown>)) {
      const fieldSchema = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
      addField(key, fieldSchema, required.has(key))
    }
  }
  if (root.paths && typeof root.paths === 'object') {
    for (const [pathKey, pathValue] of Object.entries(root.paths as Record<string, unknown>)) {
      if (!pathValue || typeof pathValue !== 'object') continue
      for (const method of Object.keys(pathValue as Record<string, unknown>)) {
        if (['get', 'post', 'put', 'patch', 'delete'].includes(method.toLowerCase())) endpoints.push(`${method.toUpperCase()} ${pathKey}`)
      }
    }
  }
  const components = root.components && typeof root.components === 'object' ? root.components as Record<string, unknown> : null
  const schemas = (components?.schemas && typeof components.schemas === 'object'
    ? components.schemas
    : root.definitions && typeof root.definitions === 'object' ? root.definitions : null) as Record<string, unknown> | null
  if (schemas) {
    for (const schema of Object.values(schemas)) {
      if (schema && typeof schema === 'object') collectSchema(schema as Record<string, unknown>)
    }
  }
  if (!fields.length && Array.isArray(root.fields)) {
    for (const item of root.fields) {
      if (typeof item === 'string') addField(item, {}, false)
      else if (item && typeof item === 'object') {
        const row = item as Record<string, unknown>
        const rawName = String(row.name ?? row.field ?? row.key ?? row.rawName ?? '')
        if (rawName) addField(rawName, row, Boolean(row.required))
      }
    }
  }
  if (!fields.length) {
    for (const [key, value] of Object.entries(root)) {
      if (['openapi', 'swagger', 'info', 'paths', 'components', 'definitions', 'servers', 'tags'].includes(key)) continue
      if (value && typeof value === 'object' && !Array.isArray(value)) addField(key, { type: 'object' }, false)
      else addField(key, { type: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string', example: value }, false)
    }
  }
  if (!fields.length) return null
  const names = fields.map((field) => field.rawName)
  return {
    title: String(info.title || root.title || '第三方接口文档'),
    version: String(info.version || root.version || 'v1'),
    endpoints,
    fields,
    suggestedObjectType: detectObjectType(names),
    notes: ['已识别接口文档字段并转换为可读中文名称'],
  }
}

function parseTextDoc(text: string): Omit<ParsedApiDoc, 'redactedText'> {
  const fields: ExternalField[] = []
  const endpoints: string[] = []
  const seen = new Set<string>()
  const lines = text.split(/\r?\n/)
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    const endpointMatch = line.match(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[A-Za-z0-9_\-./{}:]+)/i)
    if (endpointMatch) {
      endpoints.push(`${endpointMatch[1].toUpperCase()} ${endpointMatch[2]}`)
      continue
    }
    if (/^#|^\/\/|^\{|^\}|^\[/.test(line)) continue
    const candidate = line.replace(/^[-*|]\s*/, '').replace(/^\|\s*/, '').replace(/\|\s*$/, '')
    const cells = candidate.split('|').map((cell) => cell.trim()).filter(Boolean)
    let rawName = ''
    let rest = ''
    if (cells.length >= 2 && /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(cells[0])) {
      rawName = cells[0]
      rest = cells.slice(1).join(' | ')
    } else {
      const match = line.match(/^[-*]?\s*([A-Za-z_][A-Za-z0-9_.-]*)\s*[:：]?\s*(.*)$/)
      if (!match) continue
      rawName = match[1]
      rest = match[2] || ''
    }
    if (seen.has(rawName) || !/^[A-Za-z_]/.test(rawName)) continue
    seen.add(rawName)
    const typeMatch = rest.match(/\b(string|number|integer|int|float|double|date|datetime|boolean|bool|array|object|enum)\b/i)
    const type = normalizeType(typeMatch?.[1] || '')
    const required = /必填|必须|required|\bmandatory\b/i.test(rest)
    let example = ''
    const exampleMatch = rest.match(/(?:示例|样例|example)\s*[:：=]\s*([^\s,，|;；]+)/i)
    if (exampleMatch) example = exampleMatch[1]
    let description = rest
      .replace(/(?:示例|样例|example)\s*[:：=]\s*[^\s,，|;；]+/gi, '')
      .replace(/\b(string|number|integer|int|float|double|date|datetime|boolean|bool|array|object|enum)\b/gi, '')
      .replace(/必填|必须|required|mandatory|选填|optional|可空/gi, '')
      .replace(/^[\s|:：\-–—]+|[\s|:：\-–—]+$/g, '')
      .trim()
    if (!description) description = `接口原始字段：${rawName}`
    // 如果文档直接提供了中文字段名，优先使用
    const chineseMatch = description.match(/[一-龥][一-龥A-Za-z0-9（）()/·\s]{0,24}/)
    const label = chineseMatch && chineseMatch[0].trim().length <= 20 ? chineseMatch[0].trim() : translateFieldLabel(rawName)
    fields.push({
      rawName, label: label || translateFieldLabel(rawName), description, type, required,
      example: example || inferExample(rawName, type),
    })
  }
  const names = fields.map((field) => field.rawName)
  return {
    title: '第三方接口文档',
    version: 'v1',
    endpoints,
    fields,
    suggestedObjectType: detectObjectType(names),
    notes: ['已识别接口文档字段并转换为可读中文名称'],
  }
}

/** 解析粘贴/上传的接口文档。 */
export function parseApiDocument(input: { text?: string; title?: string; sourceName?: string; objectType?: string }): ParsedApiDoc {
  const rawText = String(input.text || '')
  if (!rawText.trim()) throw new Error('请粘贴接口文档内容或上传文档文件')
  const redactedText = redactSecrets(rawText)
  const jsonParsed = parseJsonDoc(redactedText)
  const parsed = jsonParsed || parseTextDoc(redactedText)
  if (input.title && input.title.trim()) parsed.title = input.title.trim().slice(0, 80)
  const hint = normalizeFormType(input.objectType)
  if (hint) parsed.suggestedObjectType = hint
  if (!parsed.fields.length) throw new Error('未能从文档中识别字段，请提供接口字段说明或 OpenAPI/Swagger 文档')
  return { ...parsed, redactedText }
}

export function buildDocFromVendor(vendor: string): ParsedApiDoc | null {
  const profile = VENDOR_PROFILES[vendor]
  if (!profile) return null
  const fields: ExternalField[] = profile.fields.map((field) => {
    const internalDef = FORM_SCHEMAS[profile.objectType].fields.find((item) => item.key === field.internalField)
    const type = internalDef?.type === 'number' || internalDef?.type === 'integer' ? 'number'
      : internalDef?.type === 'date' ? 'date' : internalDef?.type === 'datetime' ? 'datetime' : 'string'
    const label = translateFieldLabel(field.externalField)
    return {
      rawName: field.externalField,
      label,
      description: `对应本系统「${internalDef?.label || internalDef?.key || field.internalField}」`,
      type,
      required: Boolean(internalDef?.required),
      example: inferExample(field.externalField, type),
      objectType: profile.objectType,
    }
  })
  return {
    title: `${profile.label} 接口文档`,
    version: 'v1',
    endpoints: [],
    fields,
    suggestedObjectType: profile.objectType,
    notes: ['已根据厂商适配档案自动识别接口字段并转换为可读中文名称'],
    redactedText: JSON.stringify({ vendor: profile.vendor, label: profile.label, objectType: profile.objectType, fields: fields.map((f) => f.rawName) }),
  }
}

export async function saveConnectorDoc(tenantId: string, connectorId: string, doc: ParsedApiDoc, sourceName = ''): Promise<ParsedApiDoc> {
  const now = new Date().toISOString()
  const existing = await db.query('SELECT connector_id FROM connector_docs WHERE connector_id=? AND tenant_id=?', [connectorId, tenantId])
  if (existing.length) {
    await db.execute(
      'UPDATE connector_docs SET title=?,source_name=?,raw_text=?,parsed_json=?,updated_at=? WHERE connector_id=? AND tenant_id=?',
      [doc.title, sourceName.slice(0, 120), doc.redactedText, JSON.stringify(doc), now, connectorId, tenantId],
    )
  } else {
    await db.execute(
      'INSERT INTO connector_docs(connector_id,tenant_id,title,source_name,raw_text,parsed_json,updated_at) VALUES(?,?,?,?,?,?,?)',
      [connectorId, tenantId, doc.title, sourceName.slice(0, 120), doc.redactedText, JSON.stringify(doc), now],
    )
  }
  return doc
}

export async function getConnectorDoc(tenantId: string, connectorId: string): Promise<ParsedApiDoc | null> {
  const rows = await db.query<{ parsed_json: string }>('SELECT parsed_json FROM connector_docs WHERE connector_id=? AND tenant_id=?', [connectorId, tenantId])
  if (!rows.length) return null
  const parsed = safeJson<ParsedApiDoc | null>(rows[0].parsed_json, null)
  return parsed && Array.isArray(parsed.fields) ? parsed : null
}

export async function deleteConnectorDoc(tenantId: string, connectorId: string): Promise<void> {
  await db.execute('DELETE FROM connector_docs WHERE connector_id=? AND tenant_id=?', [connectorId, tenantId])
}

const INTERNAL_ALIASES: Record<string, string[]> = {
  snapshotDate: ['snapdate', 'snapshotdate', 'inventorydate', 'date', 'bizdate', 'checkdate', '业务日期', '快照日期'],
  salesDate: ['salesdate', 'bizdate', 'solddate', 'saledate', 'date', '业务日期', '销售日期'],
  orderedAt: ['orderedat', 'orderdate', 'createddate', '下单日期'],
  expectedAt: ['expectedat', 'etadate', 'expecteddate', 'arrivaldate', 'eta', '预计到货日', '预计到货日期'],
  receivedAt: ['receivedat', 'receiveddate', 'receivetime', '收货时间'],
  producedAt: ['producedat', 'mfgdate', 'produceddate', 'productiondate', 'mfg', '生产日期'],
  expiryAt: ['expirydate', 'expirydat', 'expdate', 'expiry', 'exp', 'expirationdate', '到期日'],
  locationCode: ['locationcode', 'loccode', 'location', 'loc', 'warehousecode', 'warehouse', 'storecode', 'storeid', 'locationname', '位置编码', '门店编码'],
  storeCode: ['storecode', 'storeid', 'store', 'storecode', 'shopcode', 'locationcode', '门店编码'],
  skuCode: ['skucode', 'skuid', 'itemno', 'itemcode', 'itemid', 'productcode', 'productid', 'goodscode', 'sku', '内部商品编码', '商品编码'],
  batchCode: ['batchno', 'batchnum', 'batchcode', 'lot', 'lotno', 'lotnum', 'batch', '批次号'],
  qty: ['qty', 'quantity', 'qtyonhand', 'onhand', 'onhandqty', 'stockqty', 'soldqty', 'saleqty', 'salesqty', 'sold_qty', '数量', '销售数量'],
  amount: ['amount', 'soldamount', 'salesamount', 'totalamount', '销售金额', '金额'],
  unit: ['unit', 'uom', 'measure', 'unitname', '单位'],
  stockStatus: ['stockstatus', 'state', 'status', 'statuscode', 'stockstate', '库存状态', '状态'],
  status: ['status', 'state', 'statuscode', '装态', '状态'],
  recordType: ['recordtype', 'doctype', 'dockind', 'orderkind', 'record_type', '记录类型'],
  docType: ['doctype', 'orderkind', 'type', 'doc_type', '单据类型'],
  binLocation: ['bin', 'binlocation', 'locationbin', 'shelf', 'shelfcode', 'slot', '库位'],
  docNo: ['docno', 'docnumber', 'waybillno', 'waybill', 'orderno', 'doc_no', '单据号', '运单号'],
  supplierOrSource: ['supplier', 'supplierorsource', 'fromparty', 'vendor', 'sourcewarehouse', '供应商或来源仓'],
  receiptNo: ['receiptno', 'receipt_no', '收货单号'],
  relatedDocNo: ['relateddocno', 'related_doc_no', '关联单据号'],
  expectedQty: ['expectedqty', 'expected_qty', '应收数量'],
  receivedQty: ['receivedqty', 'received_qty', '实收数量'],
  diffType: ['difftype', 'diff_type', '差异类型'],
  receiver: ['receiver', '收货人'],
  name: ['name', 'productname', 'itemname', 'skuname', '名称', '商品名称'],
  type: ['type', 'kind', 'locationtype', '位置类型'],
  org: ['org', 'orgname', 'organization', '所属组织'],
  tempZones: ['tempzones', 'temp_zones', '温区能力'],
  tempZone: ['tempzone', 'temp_zone', '温区'],
  area: ['area', 'capacity', '面积或库容'],
  barcode: ['barcode', 'bar_code', '条码'],
  category: ['category', '品类'],
  brand: ['brand', '品牌'],
  purchaseUnit: ['purchaseunit', 'purchase_unit', '采购单位'],
  storageUnit: ['storageunit', 'storage_unit', '仓储单位'],
  salesUnit: ['salesunit', 'sales_unit', '销售单位'],
  conversion: ['conversion', '包装换算'],
  shelfLifeDays: ['shelflifedays', 'shelf_life_days', 'shelflife', '保质期天'],
  supplier: ['supplier', 'vendorname', '供应商'],
}

function similarity(internalField: string, internalLabel: string, external: ExternalField): { score: number; reason: string } {
  const rawNormalized = normalizeKey(external.rawName)
  const aliases = INTERNAL_ALIASES[internalField] || []
  if (aliases.some((alias) => normalizeKey(alias) === rawNormalized)) {
    return { score: 0.96, reason: `接口字段「${external.rawName}」与「${internalLabel}」语义一致` }
  }
  if (external.label === internalLabel) {
    return { score: 0.92, reason: `中文名称一致：「${external.label}」→「${internalLabel}」` }
  }
  const internalLabelCore = internalLabel.replace(/（.*?）/g, '')
  const externalLabelCore = external.label.replace(/（.*?）/g, '')
  if (internalLabelCore.length >= 2 && externalLabelCore.includes(internalLabelCore)) {
    return { score: 0.84, reason: `字段含义包含「${internalLabelCore}」` }
  }
  const internalText = `${internalField} ${internalLabel}`.toLowerCase()
  const externalText = `${external.rawName} ${external.label}`.toLowerCase()
  const internalTokens = internalText.split(/[^a-z0-9一-龥]+/).filter((token) => token.length >= 2)
  const externalTokens = new Set(externalText.split(/[^a-z0-9一-龥]+/).filter((token) => token.length >= 2))
  const shared = internalTokens.filter((token) => externalTokens.has(token))
  if (shared.length) {
    return { score: Math.min(0.8, 0.45 + shared.length * 0.15), reason: `字段词根相近：${shared.join('、')}` }
  }
  return { score: 0, reason: '' }
}

/** 基于用户当前草稿映射生成 AI 对齐建议：只补未映射字段，绝不覆盖用户已有连线。 */
export function buildAssistPlan(
  _connector: Pick<ConnectorRecord, 'vendor' | 'domain'>,
  objectType: IngestFormType,
  draftMappings: DraftMapping[],
  externalFields: ExternalField[],
): { suggestions: AssistSuggestion[]; unmatchedInternal: string[]; unmatchedExternal: string[] } {
  const schema = FORM_SCHEMAS[objectType]
  const draft = draftMappings.filter((m) => m.externalField && m.internalField)
  const usedInternal = new Set(draft.map((m) => m.internalField))
  const usedExternal = new Set(draft.map((m) => m.externalField))
  const availableExternal = externalFields.filter((f) => f.rawName && !usedExternal.has(f.rawName))
  const candidates: AssistSuggestion[] = []
  for (const field of schema.fields) {
    if (usedInternal.has(field.key)) continue
    let best: { external: ExternalField; score: number; reason: string } | null = null
    for (const external of availableExternal) {
      if (usedExternal.has(external.rawName)) continue
      const scored = similarity(field.key, field.label, external)
      if (!scored.score) continue
      let score = scored.score
      const typeHint = external.type
      if (['date', 'datetime'].includes(field.type) && ['date', 'datetime', 'string'].includes(typeHint)) score += 0.02
      if (['number', 'integer'].includes(field.type) && ['number', 'integer'].includes(typeHint)) score += 0.02
      if (!best || score > best.score) best = { external, score, reason: scored.reason }
    }
    if (best && best.score >= 0.55) {
      const transform: FieldTransform = field.type === 'date' ? 'date'
        : ['number', 'integer'].includes(field.type) ? 'number' : 'direct'
      usedInternal.add(field.key)
      usedExternal.add(best.external.rawName)
      candidates.push({
        internalField: field.key, internalLabel: field.label,
        externalField: best.external.rawName, externalLabel: best.external.label,
        transform, confidence: Math.min(0.99, Math.round(best.score * 100) / 100), reason: best.reason,
      })
    }
  }
  const unmatchedInternal = schema.fields.filter((f) => !usedInternal.has(f.key)).map((f) => f.key)
  const unmatchedExternal = externalFields.filter((f) => !usedExternal.has(f.rawName)).map((f) => f.rawName)
  return {
    suggestions: candidates.sort((a, b) => b.confidence - a.confidence),
    unmatchedInternal,
    unmatchedExternal,
  }
}

export function externalFieldsFromDoc(doc: ParsedApiDoc | null, objectType: IngestFormType): ExternalField[] {
  if (!doc) return []
  const scoped = doc.fields.filter((field) => !field.objectType || field.objectType === objectType)
  return scoped.length ? scoped : doc.fields
}

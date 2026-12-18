/**
 * 第一批数据入口（PRD V2.0 第 14 章）的标准字段定义、字典与校验规则。
 * 表单（manual）与 Excel 模板（T0–T5）共用同一套定义，后端校验与前端表单均以此为口径。
 */

export type IngestFormType = 'location' | 'product' | 'inventory' | 'sales' | 'inbound' | 'receipt'

export const INGEST_FORM_TYPES: IngestFormType[] = ['location', 'product', 'inventory', 'sales', 'inbound', 'receipt']

/** 兼容旧版录入类型名，统一映射到 F0–F5 标准类型。 */
export const LEGACY_FORM_TYPE_ALIASES: Record<string, IngestFormType> = {
  inventory_snapshot: 'inventory',
  sales_daily: 'sales',
  shipping_receiving: 'inbound',
  location_profile: 'location',
  product_master: 'product',
}

export function normalizeFormType(value: unknown): IngestFormType | null {
  const raw = String(value ?? '').trim()
  if ((INGEST_FORM_TYPES as string[]).includes(raw)) return raw as IngestFormType
  return LEGACY_FORM_TYPE_ALIASES[raw] ?? null
}

export const INGEST_MAPPING_VERSION = 'ingest-v2.4'

export const UNITS = ['箱', '瓶', '件', '袋', '盒', '包', '个', '提', '罐', '桶', 'kg', '千克', '克', 'g', '升', 'L', '斤', '组', '份', '支', '台', '套', '卷', '张', '副', '把', '档', '托盘', '批']

export const CATEGORIES = [
  '饮料/包装水', '常温乳品', '冷藏乳品', '冷冻食品', '烘焙/短保', '生鲜蔬果', '肉类水产',
  '粮油调味', '休闲零食', '日化用品', '医药健康', '其他',
  '招牌菜', '冷链食材', '时段套餐', '节日套餐', '季节性OTC', '慢病用药', '冷链药品', '酒水饮料', '礼盒', '民生商品',
  '热门车型',
  '试驾车辆',
  '快修备件',
  '大件洗护',
  '洗涤耗材',
  '包装袋',
  '爆款服饰',
  '尺码补货',
  '搭配套装',
  '礼盒套装',
  '爆品小样',
  '会员礼遇',
  '爆款机型',
  '配件',
  '以旧换新',
  '刚需复购品',
  '寄养洗护',
  '节日礼盒',
  '热销款',
  '安装配件',
  '安装档期',
]

export const TEMP_ZONES = ['常温', '冷藏', '冷冻']
export const LOCATION_TYPES = ['门店', '仓库']
export const LOCATION_STATUSES = ['启用', '停用']
export const STOCK_STATUSES = ['可售', '锁定', '临期隔离', '过期隔离']
export const SALES_RECORD_TYPES = ['销售', '退货']
export const INBOUND_DOC_TYPES = ['采购单', '调拨单']
export const INBOUND_STATUSES = ['在途', '部分到货', '已到货', '取消']
export const DIFF_TYPES = ['短收', '多收', '错货', '破损', '无']
export const RECEIPT_STATUSES = ['待复核', '已复核', '异常待审']

/** 展示类型 ↔ 内部位置类型（与既有 scopeService/seed 的 store/warehouse/front 保持一致）。 */
export const LOCATION_TYPE_TO_INTERNAL: Record<string, string> = {
  门店: 'store', 仓库: 'warehouse', 前置仓: 'front',
  store: 'store', warehouse: 'warehouse', front: 'front',
}
export const LOCATION_TYPE_LABELS: Record<string, string> = {
  store: '门店', warehouse: '仓库', front: '前置仓',
}

export type FieldType = 'text' | 'number' | 'integer' | 'date' | 'datetime' | 'enum' | 'multienum'

export interface FieldDef {
  key: string
  label: string
  type: FieldType
  required: boolean
  unit?: string
  enumValues?: string[]
  maxLength?: number
  min?: number
  max?: number
  /** 额外可接受的字段别名（旧版字段名 / 口语化列名）。 */
  aliases?: string[]
}

export interface FormSchema {
  type: IngestFormType
  label: string
  sheetName: string
  maxRows: number
  headers: string[]
  fields: FieldDef[]
}

export interface RowError {
  row: number
  field: string
  reason: string
}

export interface ValidationContext {
  /** 业务日期（YYYY-MM-DD），默认取服务器本机当天。 */
  today?: string
}

export function todayISO(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function fields(type: IngestFormType): FieldDef[] {
  return FORM_SCHEMAS[type].fields
}

export const FORM_SCHEMAS: Record<IngestFormType, FormSchema> = {
  location: {
    type: 'location', label: '位置档案', sheetName: 'location', maxRows: 500,
    headers: ['位置编码', '位置名称', '位置类型', '所属组织', '温区能力', '面积或库容', '状态'],
    fields: [
      { key: 'code', label: '位置编码', type: 'text', required: true, maxLength: 20 },
      { key: 'name', label: '位置名称', type: 'text', required: true, maxLength: 60 },
      { key: 'type', label: '位置类型', type: 'enum', required: true, enumValues: LOCATION_TYPES },
      { key: 'org', label: '所属组织', type: 'text', required: true, maxLength: 60 },
      { key: 'tempZones', label: '温区能力', type: 'multienum', required: false, enumValues: TEMP_ZONES },
      { key: 'area', label: '面积或库容', type: 'number', required: false, min: 0 },
      { key: 'status', label: '状态', type: 'enum', required: true, enumValues: LOCATION_STATUSES },
    ],
  },
  product: {
    type: 'product', label: '商品主数据', sheetName: 'product', maxRows: 5000,
    headers: ['内部商品编码', '商品名称', '条码', '品类', '品牌', '采购单位', '仓储单位', '销售单位', '包装换算', '保质期天', '温区', '供应商'],
    fields: [
      { key: 'skuCode', label: '内部商品编码', type: 'text', required: false, maxLength: 32, aliases: ['内部SKU编码', 'SKU编码'] },
      { key: 'name', label: '商品名称', type: 'text', required: true, maxLength: 120 },
      { key: 'barcode', label: '条码', type: 'text', required: false, maxLength: 13 },
      { key: 'category', label: '品类', type: 'enum', required: true, enumValues: CATEGORIES },
      { key: 'brand', label: '品牌', type: 'text', required: false, maxLength: 60 },
      { key: 'purchaseUnit', label: '采购单位', type: 'enum', required: true, enumValues: UNITS },
      { key: 'storageUnit', label: '仓储单位', type: 'enum', required: true, enumValues: UNITS },
      { key: 'salesUnit', label: '销售单位', type: 'enum', required: true, enumValues: UNITS },
      { key: 'conversion', label: '包装换算', type: 'text', required: true, maxLength: 60 },
      { key: 'shelfLifeDays', label: '保质期天', type: 'integer', required: false, min: 0, max: 36500 },
      { key: 'tempZone', label: '温区', type: 'enum', required: true, enumValues: TEMP_ZONES },
      { key: 'supplier', label: '供应商', type: 'text', required: false, maxLength: 60 },
    ],
  },
  inventory: {
    type: 'inventory', label: '库存快照', sheetName: 'inventory', maxRows: 5000,
    headers: ['快照日期', '位置编码', '内部商品编码', '批次号', '生产日期', '到期日', '数量', '单位', '库存状态', '库位'],
    fields: [
      { key: 'snapshotDate', label: '快照日期', type: 'date', required: true, aliases: ['capturedAt', '日期'] },
      { key: 'locationCode', label: '位置编码', type: 'text', required: true, maxLength: 60, aliases: ['location', '位置', '门店', '门店编码', '位置名称'] },
      { key: 'skuCode', label: '内部商品编码', type: 'text', required: true, maxLength: 32, aliases: ['sku', 'SKU编码', 'SKU 编码'] },
      { key: 'batchCode', label: '批次号', type: 'text', required: false, maxLength: 40, aliases: ['batch', '批次'] },
      { key: 'producedAt', label: '生产日期', type: 'date', required: false },
      { key: 'expiryAt', label: '到期日', type: 'date', required: false, aliases: ['expiry', '效期'] },
      { key: 'qty', label: '数量', type: 'number', required: true, min: 0, max: 1_000_000 },
      { key: 'unit', label: '单位', type: 'enum', required: false, enumValues: UNITS },
      { key: 'stockStatus', label: '库存状态', type: 'enum', required: true, enumValues: STOCK_STATUSES },
      { key: 'binLocation', label: '库位', type: 'text', required: false, maxLength: 24 },
    ],
  },
  sales: {
    type: 'sales', label: '销售日报', sheetName: 'sales', maxRows: 5000,
    headers: ['销售日期', '门店编码', '内部商品编码', '销售数量', '单位', '销售金额', '记录类型'],
    fields: [
      { key: 'salesDate', label: '销售日期', type: 'date', required: true, aliases: ['date', '日期'] },
      { key: 'storeCode', label: '门店编码', type: 'text', required: true, maxLength: 60, aliases: ['store', '门店', '门店编码'] },
      { key: 'skuCode', label: '内部商品编码', type: 'text', required: true, maxLength: 32, aliases: ['sku', 'SKU编码', 'SKU 编码'] },
      { key: 'qty', label: '销售数量', type: 'number', required: true, min: -1_000_000, max: 1_000_000, aliases: ['销量', '数量'] },
      { key: 'unit', label: '单位', type: 'enum', required: false, enumValues: UNITS },
      { key: 'amount', label: '销售金额', type: 'number', required: false, min: 0, max: 1_000_000_000, aliases: ['金额'] },
      { key: 'recordType', label: '记录类型', type: 'enum', required: true, enumValues: SALES_RECORD_TYPES },
    ],
  },
  inbound: {
    type: 'inbound', label: '在途与采购单', sheetName: 'inbound', maxRows: 5000,
    headers: ['单据号', '单据类型', '供应商或来源仓', '内部商品编码', '订购数量', '单位', '下单日期', '预计到货日', '状态'],
    fields: [
      { key: 'docNo', label: '单据号', type: 'text', required: true, maxLength: 40, aliases: ['单号', 'shipNo', '运单号'] },
      { key: 'docType', label: '单据类型', type: 'enum', required: true, enumValues: INBOUND_DOC_TYPES },
      { key: 'supplierOrSource', label: '供应商或来源仓', type: 'text', required: true, maxLength: 60, aliases: ['供应商/来源仓', '供应商', '来源仓', 'from'] },
      { key: 'skuCode', label: '内部商品编码', type: 'text', required: true, maxLength: 32, aliases: ['sku', 'SKU编码'] },
      { key: 'qty', label: '订购数量', type: 'number', required: true, min: 0, max: 1_000_000, aliases: ['数量', 'qty'] },
      { key: 'unit', label: '单位', type: 'enum', required: false, enumValues: UNITS },
      { key: 'orderedAt', label: '下单日期', type: 'date', required: true, aliases: ['下单'] },
      { key: 'expectedAt', label: '预计到货日', type: 'date', required: true, aliases: ['预计到货'] },
      { key: 'status', label: '状态', type: 'enum', required: true, enumValues: INBOUND_STATUSES },
    ],
  },
  receipt: {
    type: 'receipt', label: '收货记录', sheetName: 'receipt', maxRows: 5000,
    headers: ['收货单号', '关联单据号', '位置编码', '内部商品编码', '批次号', '到期日', '应收数量', '实收数量', '单位', '差异类型', '收货时间', '收货人', '状态'],
    fields: [
      { key: 'receiptNo', label: '收货单号', type: 'text', required: true, maxLength: 40 },
      { key: 'relatedDocNo', label: '关联单据号', type: 'text', required: false, maxLength: 40, aliases: ['关联'] },
      { key: 'locationCode', label: '位置编码', type: 'text', required: true, maxLength: 60, aliases: ['location', '位置'] },
      { key: 'skuCode', label: '内部商品编码', type: 'text', required: true, maxLength: 32, aliases: ['sku', 'SKU编码'] },
      { key: 'batchCode', label: '批次号', type: 'text', required: false, maxLength: 40, aliases: ['batch', '批次'] },
      { key: 'expiryAt', label: '到期日', type: 'date', required: false, aliases: ['expiry', '效期'] },
      { key: 'expectedQty', label: '应收数量', type: 'number', required: true, min: 0, max: 1_000_000, aliases: ['应收'] },
      { key: 'receivedQty', label: '实收数量', type: 'number', required: true, min: 0, max: 1_000_000, aliases: ['实收'] },
      { key: 'unit', label: '单位', type: 'enum', required: false, enumValues: UNITS },
      { key: 'diffType', label: '差异类型', type: 'enum', required: false, enumValues: DIFF_TYPES, aliases: ['差异'] },
      { key: 'receivedAt', label: '收货时间', type: 'datetime', required: true, aliases: ['收货'] },
      { key: 'receiver', label: '收货人', type: 'text', required: true, maxLength: 30 },
      { key: 'status', label: '状态', type: 'enum', required: true, enumValues: RECEIPT_STATUSES },
    ],
  },
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '')
}

function buildAliasLookup(type: IngestFormType): Map<string, string> {
  const map = new Map<string, string>()
  for (const field of fields(type)) {
    const names = [field.key, field.label, ...(field.aliases || [])]
    for (const name of names) map.set(normalizeKey(name), field.key)
  }
  return map
}

const aliasLookups: Record<IngestFormType, Map<string, string>> = {
  location: buildAliasLookup('location'),
  product: buildAliasLookup('product'),
  inventory: buildAliasLookup('inventory'),
  sales: buildAliasLookup('sales'),
  inbound: buildAliasLookup('inbound'),
  receipt: buildAliasLookup('receipt'),
}

/** 将任意字段名（key/中文标签/别名）映射到标准字段 key；未知字段返回 null。 */
export function mapFieldKey(type: IngestFormType, rawKey: string): string | null {
  return aliasLookups[type].get(normalizeKey(rawKey)) ?? null
}

/** 把人工表单传入的对象（可能是任意别名）规整成标准 key → 原始值。未知字段忽略。 */
export function normalizeManualValues(type: IngestFormType, values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [rawKey, value] of Object.entries(values || {})) {
    const key = mapFieldKey(type, rawKey)
    if (key && out[key] === undefined) out[key] = value
  }
  return out
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?/

function blank(value: unknown): boolean {
  return value === undefined || value === null || String(value).trim() === ''
}

function parseDate(value: unknown): string | null {
  const text = String(value).trim()
  if (!DATE_RE.test(text)) return null
  const time = Date.parse(`${text}T00:00:00Z`)
  if (Number.isNaN(time)) return null
  // 拒绝 2026-02-31 这类被 Date 自动进位的非法日期
  if (new Date(time).toISOString().slice(0, 10) !== text) return null
  return text
}

function parseDateTime(value: unknown): string | null {
  const text = String(value).trim()
  if (!DATETIME_RE.test(text)) return null
  const normalized = text.replace(' ', 'T')
  if (Number.isNaN(Date.parse(normalized))) return null
  return text
}

function splitMulti(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean)
  return String(value).split(/[,，、/|]/).map((v) => v.trim()).filter(Boolean)
}

export interface ValidatedRow {
  normalized: Record<string, unknown>
  errors: RowError[]
}

/**
 * 校验并规整单行数据（纯函数，不访问数据库，便于单元测试与前端复用）。
 * 主数据引用、权限范围、唯一键与效期品条件校验在 pipeline 中完成。
 */
export function validateRow(type: IngestFormType, rawValues: Record<string, unknown>, ctx: ValidationContext = {}): ValidatedRow {
  const today = ctx.today || todayISO()
  const row = normalizeManualValues(type, rawValues)
  const errors: RowError[] = []
  const push = (field: FieldDef, reason: string) => errors.push({ row: 1, field: field.label, reason })
  const normalized: Record<string, unknown> = {}

  for (const field of fields(type)) {
    const value = row[field.key]
    if (blank(value)) {
      if (field.required) push(field, '必填字段缺失')
      continue
    }
    switch (field.type) {
      case 'text': {
        const text = String(value).trim()
        if (field.maxLength && text.length > field.maxLength) { push(field, `长度不得超过 ${field.maxLength}`); break }
        normalized[field.key] = text
        break
      }
      case 'number':
      case 'integer': {
        const text = typeof value === 'number' ? String(value) : String(value).trim()
        const num = Number(text)
        if (!Number.isFinite(num) || text === '') { push(field, '必须为数字'); break }
        if (field.type === 'integer' && !Number.isInteger(num)) { push(field, '必须为整数'); break }
        if (field.min !== undefined && num < field.min) { push(field, `不得小于 ${field.min}`); break }
        if (field.max !== undefined && num > field.max) { push(field, `不得大于 ${field.max}`); break }
        normalized[field.key] = num
        break
      }
      case 'date': {
        const parsed = parseDate(value)
        if (!parsed) { push(field, '日期格式应为 YYYY-MM-DD 且为有效日期'); break }
        normalized[field.key] = parsed
        break
      }
      case 'datetime': {
        const parsed = parseDateTime(value)
        if (!parsed) { push(field, '时间格式应为 YYYY-MM-DD HH:mm 或 ISO 时间'); break }
        normalized[field.key] = parsed
        break
      }
      case 'enum': {
        const text = String(value).trim()
        if (!field.enumValues?.includes(text)) { push(field, `允许值：${field.enumValues?.join(' / ')}`); break }
        normalized[field.key] = text
        break
      }
      case 'multienum': {
        const list = splitMulti(value)
        const invalid = list.filter((v) => !field.enumValues?.includes(v))
        if (invalid.length) { push(field, `允许值：${field.enumValues?.join(' / ')}`); break }
        normalized[field.key] = [...new Set(list)]
        break
      }
    }
  }

  const fieldByKey = (key: string) => fields(type).find((f) => f.key === key) as FieldDef
  const err = (key: string, reason: string) => errors.push({ row: 1, field: fieldByKey(key).label, reason })
  const has = (key: string) => errors.some((e) => e.field === fieldByKey(key).label)

  if (type === 'location') {
    const code = normalized.code as string | undefined
    if (code && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(code)) err('code', '位置编码仅支持字母、数字、下划线、短横线，长度不超过 20')
  }

  if (type === 'product') {
    const skuCode = normalized.skuCode as string | undefined
    if (skuCode && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(skuCode)) err('skuCode', '内部SKU 仅支持字母、数字、下划线、短横线，长度不超过 32')
    const barcode = normalized.barcode as string | undefined
    if (barcode && !(/^\d{8}$/.test(barcode) || /^\d{13}$/.test(barcode))) err('barcode', '条码应为 8 位或 13 位数字')
    const conversion = normalized.conversion as string | undefined
    if (conversion) {
      const match = conversion.match(/^1\s*[^\s=]+\s*=\s*(\d+(?:\.\d+)?)\s*[^\s=]+$/)
      if (match) {
        if (Number(match[1]) <= 0) err('conversion', '包装换算必须为正数')
      } else if (/^\d+(?:\.\d+)?$/.test(conversion)) {
        if (Number(conversion) <= 0) err('conversion', '包装换算必须为正数')
      } else {
        err('conversion', '包装换算格式应为「1 箱=24 瓶」或正数')
      }
    }
    const tempZone = normalized.tempZone as string | undefined
    const category = (normalized.category as string) || ''
    if (normalized.shelfLifeDays === undefined && tempZone && ['冷藏', '冷冻'].includes(tempZone)) {
      err('shelfLifeDays', '冷藏/冷冻效期品必须填写保质期天')
    }
    if (normalized.shelfLifeDays === undefined && /乳品|生鲜|短保|肉类|水产|烘焙|冷冻|冷藏/.test(category)) {
      err('shelfLifeDays', '该品类为效期品，必须填写保质期天')
    }
  }

  if (type === 'inventory') {
    const snapDate = normalized.snapshotDate as string | undefined
    if (snapDate && snapDate > today) err('snapshotDate', '快照日期不得晚于当前日期')
    const producedAt = normalized.producedAt as string | undefined
    const expiryAt = normalized.expiryAt as string | undefined
    if (producedAt && expiryAt && expiryAt <= producedAt) err('expiryAt', '到期日必须晚于生产日期')
    if (expiryAt && normalized.stockStatus === '可售' && expiryAt <= today) err('expiryAt', '到期日已过期，仅可录入为过期隔离')
  }

  if (type === 'sales') {
    const salesDate = normalized.salesDate as string | undefined
    if (salesDate && salesDate > today) err('salesDate', '销售日期不得晚于当前日期')
    const qty = normalized.qty as number | undefined
    const recordType = normalized.recordType as string | undefined
    if (qty !== undefined && recordType === '销售' && qty < 0) err('qty', '销售记录数量不得为负')
    if (qty !== undefined && recordType === '退货' && qty > 0) err('qty', '退货记录数量应为负数或 0')
  }

  if (type === 'inbound') {
    const qty = normalized.qty as number | undefined
    if (qty !== undefined && qty <= 0 && !has('qty')) err('qty', '订购数量必须大于 0')
    const orderedAt = normalized.orderedAt as string | undefined
    const expectedAt = normalized.expectedAt as string | undefined
    if (orderedAt && expectedAt && expectedAt < orderedAt) err('expectedAt', '预计到货日不得早于下单日期')
  }

  if (type === 'receipt') {
    const expected = normalized.expectedQty as number | undefined
    const received = normalized.receivedQty as number | undefined
    const expiryAt = normalized.expiryAt as string | undefined
    if (expiryAt && expiryAt <= today && normalized.status !== '异常待审') err('expiryAt', '到期日已过期，仅可登记为异常待审')
    if (expected !== undefined && received !== undefined) {
      const mismatch = expected !== received
      const diffType = normalized.diffType as string | undefined
      if (mismatch && (!diffType || diffType === '无')) {
        err('diffType', '应收与实收不一致时必须选择差异类型（短收/多收/错货/破损）')
      } else if (mismatch && diffType === '短收' && received > expected) {
        err('diffType', '差异类型「短收」要求实收数量小于应收数量')
      } else if (mismatch && diffType === '多收' && received < expected) {
        err('diffType', '差异类型「多收」要求实收数量大于应收数量')
      } else if (!mismatch && !blank(row.diffType) && diffType !== '无') {
        err('diffType', '应收与实收一致时差异类型应为「无」')
      } else if (!mismatch && blank(row.diffType)) {
        normalized.diffType = '无'
      }
    }
  }

  return { normalized, errors }
}

/** 效期品判定：SKU 有保质期或冷藏/冷冻温区。 */
export function isPerishableSku(sku: { shelf_life_days?: number | null; temp_zone?: string | null }): boolean {
  return (sku.shelf_life_days !== null && sku.shelf_life_days !== undefined)
    || (!!sku.temp_zone && ['冷藏', '冷冻'].includes(String(sku.temp_zone)))
}

/** 依赖已解析 SKU 的条件校验（F2 批次/到期日、F5 批次/到期日）。 */
export function validateAgainstSku(
  type: IngestFormType,
  normalized: Record<string, unknown>,
  sku: { shelf_life_days?: number | null; temp_zone?: string | null },
): RowError[] {
  const errors: RowError[] = []
  if (!isPerishableSku(sku)) return errors
  if (type === 'inventory' || type === 'receipt') {
    if (blank(normalized.batchCode)) errors.push({ row: 1, field: '批次号', reason: '效期品批次号必填' })
    if (blank(normalized.expiryAt)) errors.push({ row: 1, field: '到期日', reason: '效期品到期日必填' })
  }
  return errors
}

/** Excel 表头必须与模板列顺序完全一致。 */
export function validateTemplateHeaders(type: IngestFormType, headers: string[]): { ok: boolean; message?: string } {
  const expected = FORM_SCHEMAS[type].headers
  const actual = headers.map((h) => String(h ?? '').trim())
  if (actual.length !== expected.length || actual.some((h, i) => h !== expected[i])) {
    return {
      ok: false,
      message: `表头不匹配：${FORM_SCHEMAS[type].label} 模板列顺序应为「${expected.join(' / ')}」`,
    }
  }
  return { ok: true }
}

/** 把模板表头行 + 数据行数组转成标准 key 对象数组（列顺序固定）。 */
export function rowsFromTemplate(type: IngestFormType, dataRows: unknown[][]): Record<string, unknown>[] {
  const defs = fields(type)
  return dataRows.map((cells) => {
    const obj: Record<string, unknown> = {}
    cells.forEach((cell, index) => {
      const field = defs[index]
      if (field) obj[field.key] = cell
    })
    return obj
  })
}

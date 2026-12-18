/**
 * 第一批数据录入字段定义（对齐 PRD V2.0 第十四章 F0–F5 / T0–T5）。
 * 与后端 apps/api/src/modules/ingest/schemas.ts 保持同一口径；枚举与字段改动需两侧同步。
 */

export type RecordType = 'location' | 'product' | 'inventory' | 'sales' | 'inbound' | 'receipt'

export const RECORD_TYPES: RecordType[] = ['location', 'product', 'inventory', 'sales', 'inbound', 'receipt']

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

export type FieldType = 'text' | 'number' | 'integer' | 'date' | 'datetime' | 'enum' | 'multienum'

export interface FieldDef {
  key: string
  label: string
  type: FieldType
  required: boolean
  unit?: string
  enumValues?: string[]
  min?: number
  max?: number
  maxLength?: number
  aliases?: string[]
  placeholder?: string
}

export interface RowError {
  row: number
  field: string
  reason: string
}

export interface ValidatedResult {
  accepted: Record<string, unknown>[]
  errors: RowError[]
}

export const schemas: Record<RecordType, FieldDef[]> = {
  location: [
    { key: 'code', label: '位置编码', type: 'text', required: true, maxLength: 20, placeholder: '例如：门店编码' },
    { key: 'name', label: '位置名称', type: 'text', required: true, maxLength: 60 },
    { key: 'type', label: '位置类型', type: 'enum', required: true, enumValues: LOCATION_TYPES },
    { key: 'org', label: '所属组织', type: 'text', required: true, maxLength: 60 },
    { key: 'tempZones', label: '温区能力', type: 'multienum', required: false, enumValues: TEMP_ZONES, placeholder: '如 常温,冷藏' },
    { key: 'area', label: '面积或库容', type: 'number', required: false, min: 0 },
    { key: 'status', label: '状态', type: 'enum', required: true, enumValues: LOCATION_STATUSES },
  ],
  product: [
    { key: 'skuCode', label: '内部商品编码', type: 'text', required: false, maxLength: 32, placeholder: '留空由系统生成' },
    { key: 'name', label: '商品名称', type: 'text', required: true, maxLength: 120 },
    { key: 'barcode', label: '条码', type: 'text', required: false, maxLength: 13 },
    { key: 'category', label: '品类', type: 'enum', required: true, enumValues: CATEGORIES },
    { key: 'brand', label: '品牌', type: 'text', required: false, maxLength: 60 },
    { key: 'purchaseUnit', label: '采购单位', type: 'enum', required: true, enumValues: UNITS },
    { key: 'storageUnit', label: '仓储单位', type: 'enum', required: true, enumValues: UNITS },
    { key: 'salesUnit', label: '销售单位', type: 'enum', required: true, enumValues: UNITS },
    { key: 'conversion', label: '包装换算', type: 'text', required: true, maxLength: 60, placeholder: '如 1 箱=24 瓶' },
    { key: 'shelfLifeDays', label: '保质期天', type: 'integer', required: false, min: 0 },
    { key: 'tempZone', label: '温区', type: 'enum', required: true, enumValues: TEMP_ZONES },
    { key: 'supplier', label: '供应商', type: 'text', required: false, maxLength: 60 },
  ],
  inventory: [
    { key: 'snapshotDate', label: '快照日期', type: 'date', required: true, aliases: ['capturedAt', '日期'] },
    { key: 'locationCode', label: '位置编码', type: 'text', required: true, maxLength: 60, aliases: ['location', '位置', '门店'], placeholder: '位置编码或名称' },
    { key: 'skuCode', label: '内部商品编码', type: 'text', required: true, maxLength: 32, aliases: ['sku', 'SKU编码'] },
    { key: 'batchCode', label: '批次号', type: 'text', required: false, maxLength: 40, aliases: ['batch', '批次'] },
    { key: 'producedAt', label: '生产日期', type: 'date', required: false },
    { key: 'expiryAt', label: '到期日', type: 'date', required: false, aliases: ['expiry', '效期'] },
    { key: 'qty', label: '数量', type: 'number', required: true, min: 0, max: 1_000_000 },
    { key: 'unit', label: '单位', type: 'enum', required: false, enumValues: UNITS },
    { key: 'stockStatus', label: '库存状态', type: 'enum', required: true, enumValues: STOCK_STATUSES },
    { key: 'binLocation', label: '库位', type: 'text', required: false, maxLength: 24 },
  ],
  sales: [
    { key: 'salesDate', label: '销售日期', type: 'date', required: true, aliases: ['date', '日期'] },
    { key: 'storeCode', label: '门店编码', type: 'text', required: true, maxLength: 60, aliases: ['store', '门店'] },
    { key: 'skuCode', label: '内部商品编码', type: 'text', required: true, maxLength: 32, aliases: ['sku', 'SKU编码'] },
    { key: 'qty', label: '销售数量', type: 'number', required: true, min: -1_000_000, max: 1_000_000, aliases: ['销量', '数量'] },
    { key: 'unit', label: '单位', type: 'enum', required: false, enumValues: UNITS },
    { key: 'amount', label: '销售金额', type: 'number', required: false, min: 0, max: 1_000_000_000, aliases: ['金额'] },
    { key: 'recordType', label: '记录类型', type: 'enum', required: true, enumValues: SALES_RECORD_TYPES },
  ],
  inbound: [
    { key: 'docNo', label: '单据号', type: 'text', required: true, maxLength: 40, aliases: ['单号', 'shipNo'] },
    { key: 'docType', label: '单据类型', type: 'enum', required: true, enumValues: INBOUND_DOC_TYPES },
    { key: 'supplierOrSource', label: '供应商或来源仓', type: 'text', required: true, maxLength: 60, aliases: ['供应商/来源仓', '供应商', '来源仓'] },
    { key: 'skuCode', label: '内部商品编码', type: 'text', required: true, maxLength: 32, aliases: ['sku', 'SKU编码'] },
    { key: 'qty', label: '订购数量', type: 'number', required: true, min: 0, max: 1_000_000, aliases: ['数量'] },
    { key: 'unit', label: '单位', type: 'enum', required: false, enumValues: UNITS },
    { key: 'orderedAt', label: '下单日期', type: 'date', required: true, aliases: ['下单'] },
    { key: 'expectedAt', label: '预计到货日', type: 'date', required: true, aliases: ['预计到货'] },
    { key: 'status', label: '状态', type: 'enum', required: true, enumValues: INBOUND_STATUSES },
  ],
  receipt: [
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
    { key: 'receivedAt', label: '收货时间', type: 'datetime', required: true, aliases: ['收货'], placeholder: '如 2026-12-20 09:30' },
    { key: 'receiver', label: '收货人', type: 'text', required: true, maxLength: 30 },
    { key: 'status', label: '状态', type: 'enum', required: true, enumValues: RECEIPT_STATUSES },
  ],
}

export const typeLabels: Record<RecordType, string> = {
  location: '位置档案',
  product: '商品主数据',
  inventory: '库存快照',
  sales: '销售日报',
  inbound: '在途与采购单',
  receipt: '收货记录',
}

export const formMeta: Record<RecordType, { label: string; sheetName: string; maxRows: number; headers: string[]; templateIndex: string }> = {
  location: { label: typeLabels.location, sheetName: 'location', maxRows: 500, templateIndex: 'T0', headers: ['位置编码', '位置名称', '位置类型', '所属组织', '温区能力', '面积或库容', '状态'] },
  product: { label: typeLabels.product, sheetName: 'product', maxRows: 5000, templateIndex: 'T1', headers: ['内部商品编码', '商品名称', '条码', '品类', '品牌', '采购单位', '仓储单位', '销售单位', '包装换算', '保质期天', '温区', '供应商'] },
  inventory: { label: typeLabels.inventory, sheetName: 'inventory', maxRows: 5000, templateIndex: 'T2', headers: ['快照日期', '位置编码', '内部商品编码', '批次号', '生产日期', '到期日', '数量', '单位', '库存状态', '库位'] },
  sales: { label: typeLabels.sales, sheetName: 'sales', maxRows: 5000, templateIndex: 'T3', headers: ['销售日期', '门店编码', '内部商品编码', '销售数量', '单位', '销售金额', '记录类型'] },
  inbound: { label: typeLabels.inbound, sheetName: 'inbound', maxRows: 5000, templateIndex: 'T4', headers: ['单据号', '单据类型', '供应商或来源仓', '内部商品编码', '订购数量', '单位', '下单日期', '预计到货日', '状态'] },
  receipt: { label: typeLabels.receipt, sheetName: 'receipt', maxRows: 5000, templateIndex: 'T5', headers: ['收货单号', '关联单据号', '位置编码', '内部商品编码', '批次号', '到期日', '应收数量', '实收数量', '单位', '差异类型', '收货时间', '收货人', '状态'] },
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '')
}

function aliasMap(type: RecordType): Map<string, string> {
  const map = new Map<string, string>()
  for (const field of schemas[type]) {
    for (const name of [field.key, field.label, ...(field.aliases || [])]) map.set(normalizeKey(name), field.key)
  }
  return map
}

/** 中文列名/别名到字段 key 的映射（本地校验路径使用）。 */
export function mapHeaders(type: RecordType, headers: string[]): Record<number, string> {
  const aliases = aliasMap(type)
  const mapping: Record<number, string> = {}
  headers.forEach((h, i) => {
    const key = aliases.get(normalizeKey(String(h)))
    if (key) mapping[i] = key
  })
  return mapping
}

export function validateRows(type: RecordType, rows: Record<string, unknown>[]): ValidatedResult {
  const fields = schemas[type]
  const accepted: Record<string, unknown>[] = []
  const errors: RowError[] = []

  rows.forEach((row, index) => {
    const rowNo = index + 1
    let valid = true
    const normalized: Record<string, unknown> = {}
    const push = (field: FieldDef, reason: string) => {
      errors.push({ row: rowNo, field: field.label, reason })
      valid = false
    }
    for (const f of fields) {
      const raw = row[f.key]
      const blank = raw === undefined || raw === null || String(raw).trim() === ''
      if (blank) {
        if (f.required) push(f, '必填字段缺失')
        continue
      }
      const text = String(raw).trim()
      if (f.type === 'text') {
        if (f.maxLength && text.length > f.maxLength) { push(f, `长度不得超过 ${f.maxLength}`); continue }
        normalized[f.key] = text
      } else if (f.type === 'number' || f.type === 'integer') {
        const num = typeof raw === 'number' ? raw : Number(text)
        if (!Number.isFinite(num)) { push(f, '必须为数字'); continue }
        if (f.type === 'integer' && !Number.isInteger(num)) { push(f, '必须为整数'); continue }
        if (f.min !== undefined && num < f.min) { push(f, `不得小于 ${f.min}`); continue }
        if (f.max !== undefined && num > f.max) { push(f, `不得大于 ${f.max}`); continue }
        normalized[f.key] = num
      } else if (f.type === 'date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))
          || new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) !== text) {
          push(f, '日期格式应为 YYYY-MM-DD 且为有效日期'); continue
        }
        normalized[f.key] = text
      } else if (f.type === 'datetime') {
        if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?/.test(text) || Number.isNaN(Date.parse(text.replace(' ', 'T')))) {
          push(f, '时间格式应为 YYYY-MM-DD HH:mm 或 ISO 时间'); continue
        }
        normalized[f.key] = text
      } else if (f.type === 'enum') {
        if (!f.enumValues?.includes(text)) { push(f, `允许值：${f.enumValues?.join(' / ')}`); continue }
        normalized[f.key] = text
      } else if (f.type === 'multienum') {
        const list = text.split(/[,，、/|]/).map((v) => v.trim()).filter(Boolean)
        if (list.some((v) => !f.enumValues?.includes(v))) { push(f, `允许值：${f.enumValues?.join(' / ')}`); continue }
        normalized[f.key] = [...new Set(list)]
      }
    }
    if (type === 'sales' && valid) {
      const qty = normalized.qty as number
      if (normalized.recordType === '销售' && qty < 0) push({ key: 'qty', label: '销售数量', type: 'number', required: true }, '销售记录数量不得为负')
      if (normalized.recordType === '退货' && qty > 0) push({ key: 'qty', label: '销售数量', type: 'number', required: true }, '退货记录数量应为负数或 0')
    }
    if (type === 'receipt' && valid) {
      const expected = normalized.expectedQty as number
      const received = normalized.receivedQty as number
      const diff = normalized.diffType as string | undefined
      if (expected !== received && (!diff || diff === '无')) {
        push({ key: 'diffType', label: '差异类型', type: 'enum', required: false }, '应收与实收不一致时必须选择差异类型（短收/多收/错货/破损）')
      } else if (expected === received && !diff) {
        normalized.diffType = '无'
      }
    }
    if (valid) accepted.push({ ...normalized, source: 'manual_form', synthetic: false })
  })

  return { accepted, errors }
}

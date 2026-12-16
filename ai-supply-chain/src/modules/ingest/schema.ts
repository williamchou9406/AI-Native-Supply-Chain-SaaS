/**
 * 第一批数据录入字段定义（对齐 PRD 第十四章）
 * 三种录入类型：销售日报 / 库存快照 / 在途与收货
 */

export type RecordType = 'sales_daily' | 'inventory_snapshot' | 'shipping_receiving'

export interface FieldDef {
  key: string
  label: string
  type: 'text' | 'number' | 'date' | 'enum'
  required: boolean
  unit?: string
  enumValues?: string[]
  min?: number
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
  sales_daily: [
    { key: 'date', label: '销售日期', type: 'date', required: true },
    { key: 'store', label: '门店', type: 'text', required: true },
    { key: 'sku', label: 'SKU 编码', type: 'text', required: true },
    { key: 'qty', label: '销售数量', type: 'number', required: true, unit: '件', min: 0 },
    { key: 'amount', label: '销售金额', type: 'number', required: false, unit: '元', min: 0 },
  ],
  inventory_snapshot: [
    { key: 'capturedAt', label: '快照时间', type: 'date', required: true },
    { key: 'location', label: '位置（门店/仓/库位）', type: 'text', required: true },
    { key: 'sku', label: 'SKU 编码', type: 'text', required: true },
    { key: 'batch', label: '批次号', type: 'text', required: false },
    { key: 'qty', label: '在库数量', type: 'number', required: true, unit: '件', min: 0 },
    { key: 'expiry', label: '效期', type: 'date', required: false },
  ],
  shipping_receiving: [
    { key: 'shipNo', label: '运单/单号', type: 'text', required: true },
    { key: 'from', label: '发货方', type: 'text', required: true },
    { key: 'to', label: '收货方', type: 'text', required: true },
    { key: 'sku', label: 'SKU 编码', type: 'text', required: true },
    { key: 'qty', label: '数量', type: 'number', required: true, unit: '件', min: 0 },
    { key: 'eta', label: '预计到货', type: 'date', required: false },
    { key: 'status', label: '状态', type: 'enum', required: false, enumValues: ['在途', '已签收', '异常'] },
  ],
}

/** 中文列名到字段 key 的映射（容错：去空格、支持别名） */
const aliasMap: Record<string, Record<string, string>> = {
  sales_daily: { '销售日期': 'date', '日期': 'date', '门店': 'store', 'sku': 'sku', 'SKU编码': 'sku', '销售数量': 'qty', '销量': 'qty', '销售金额': 'amount' },
  inventory_snapshot: { '快照时间': 'capturedAt', '时间': 'capturedAt', '位置': 'location', '门店': 'location', '仓库': 'location', 'sku': 'sku', 'SKU编码': 'sku', '批次': 'batch', '批次号': 'batch', '在库数量': 'qty', '数量': 'qty', '效期': 'expiry' },
  shipping_receiving: { '运单号': 'shipNo', '单号': 'shipNo', '发货方': 'from', '收货方': 'to', 'sku': 'sku', 'SKU编码': 'sku', '数量': 'qty', '预计到货': 'eta', '状态': 'status' },
}

export function mapHeaders(type: RecordType, headers: string[]): Record<number, string> {
  const aliases = aliasMap[type]
  const mapping: Record<number, string> = {}
  headers.forEach((h, i) => {
    const clean = h.trim()
    const key = aliases[clean] || schemas[type].find((f) => f.key.toLowerCase() === clean.toLowerCase())?.key
    if (key) mapping[i] = key
  })
  return mapping
}

export function validateRows(type: RecordType, rows: Record<string, unknown>[]): ValidatedResult {
  const fields = schemas[type]
  const accepted: Record<string, unknown>[] = []
  const errors: RowError[] = []

  rows.forEach((row, index) => {
    let valid = true
    fields.forEach((f) => {
      const v = row[f.key]
      if (f.required && (v === undefined || v === null || String(v).trim() === '')) {
        errors.push({ row: index + 1, field: f.label, reason: '必填字段缺失' })
        valid = false
      }
      if (f.type === 'number' && v !== undefined && v !== '' && v !== null) {
        const n = Number(v)
        if (Number.isNaN(n)) {
          errors.push({ row: index + 1, field: f.label, reason: '必须为数字' })
          valid = false
        } else if (f.min !== undefined && n < f.min) {
          errors.push({ row: index + 1, field: f.label, reason: `不得小于 ${f.min}` })
          valid = false
        }
      }
      if (f.type === 'enum' && v && !f.enumValues?.includes(String(v))) {
        errors.push({ row: index + 1, field: f.label, reason: `允许值：${f.enumValues?.join(' / ')}` })
        valid = false
      }
    })
    if (valid) accepted.push({ ...row, synthetic: true })
  })

  return { accepted, errors }
}

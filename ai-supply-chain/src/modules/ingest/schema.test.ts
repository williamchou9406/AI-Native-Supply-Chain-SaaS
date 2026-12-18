import { describe, it, expect } from 'vitest'
import { schemas, mapHeaders, validateRows, formMeta, type RecordType } from './schema'

const TYPES: RecordType[] = ['location', 'product', 'inventory', 'sales', 'inbound', 'receipt']

describe('数据录入字段映射与校验（F0–F5）', () => {
  it('六种录入类型均定义了字段与固定模板表头', () => {
    for (const type of TYPES) {
      expect(schemas[type].length).toBeGreaterThan(0)
      expect(formMeta[type].headers.length).toBe(schemas[type].length)
    }
  })

  it('旧版中文别名可映射到标准字段 key', () => {
    const map = mapHeaders('inventory', ['门店', 'SKU编码', '数量', '效期'])
    expect(map[0]).toBe('locationCode')
    expect(map[1]).toBe('skuCode')
    expect(map[2]).toBe('qty')
    expect(map[3]).toBe('expiryAt')
  })

  it('F2 缺少必填字段会被拒绝', () => {
    const result = validateRows('inventory', [{ skuCode: 'SKU-1' }])
    expect(result.accepted.length).toBe(0)
    expect(result.errors.some((e) => e.field === '位置编码')).toBe(true)
    expect(result.errors.some((e) => e.field === '数量')).toBe(true)
    expect(result.errors.some((e) => e.field === '库存状态')).toBe(true)
  })

  it('F2 合法记录被接受且不伪造 synthetic 事实', () => {
    const result = validateRows('inventory', [{
      snapshotDate: '2026-12-15', locationCode: '杭州龙翔桥店', skuCode: 'SKU-88213', qty: 46, stockStatus: '可售',
    }])
    expect(result.accepted.length).toBe(1)
    expect(result.accepted[0].synthetic).toBe(false)
    expect(result.errors.length).toBe(0)
  })

  it('数量非数字会被拒绝', () => {
    const result = validateRows('sales', [{
      salesDate: '2026-12-15', storeCode: 'ST-1', skuCode: 'SKU-1', qty: 'abc', recordType: '销售',
    }])
    expect(result.accepted.length).toBe(0)
    expect(result.errors.some((e) => e.reason === '必须为数字')).toBe(true)
  })

  it('枚举字段非法值会被拒绝', () => {
    const result = validateRows('inbound', [{
      docNo: 'PO-1', docType: '采购单', supplierOrSource: '仓', skuCode: 'SKU-1', qty: 10,
      orderedAt: '2026-12-15', expectedAt: '2026-12-20', status: '未知状态',
    }])
    expect(result.accepted.length).toBe(0)
    expect(result.errors.some((e) => e.field === '状态')).toBe(true)
  })

  it('F5 应收与实收不一致时必须选择差异类型', () => {
    const result = validateRows('receipt', [{
      receiptNo: 'RCV-1', locationCode: 'ST-1', skuCode: 'SKU-1', expectedQty: 10, receivedQty: 8,
      receivedAt: '2026-12-20 09:30', receiver: '店员A', status: '待复核',
    }])
    expect(result.accepted.length).toBe(0)
    expect(result.errors.some((e) => e.field === '差异类型')).toBe(true)
  })
})

import { describe, it, expect } from 'vitest'
import { schemas, mapHeaders, validateRows } from './schema'

describe('数据录入字段映射与校验', () => {
  it('三种录入类型均定义了字段', () => {
    expect(schemas.sales_daily.length).toBeGreaterThan(0)
    expect(schemas.inventory_snapshot.length).toBeGreaterThan(0)
    expect(schemas.shipping_receiving.length).toBeGreaterThan(0)
  })

  it('中文表头别名可映射到字段 key', () => {
    const map = mapHeaders('inventory_snapshot', ['门店', 'SKU编码', '数量', '效期'])
    expect(map[0]).toBe('location')
    expect(map[1]).toBe('sku')
    expect(map[2]).toBe('qty')
    expect(map[3]).toBe('expiry')
  })

  it('必填字段缺失会被隔离', () => {
    const result = validateRows('inventory_snapshot', [{ sku: 'SKU-1' }])
    expect(result.accepted.length).toBe(0)
    expect(result.errors.some((e) => e.field === '位置（门店/仓/库位）')).toBe(true)
    expect(result.errors.some((e) => e.field === '在库数量')).toBe(true)
  })

  it('合法记录被接受并标记 synthetic', () => {
    const result = validateRows('inventory_snapshot', [{
      capturedAt: '2026-12-15', location: '杭州龙翔桥店', sku: 'SKU-88213', qty: 46,
    }])
    expect(result.accepted.length).toBe(1)
    expect(result.accepted[0].synthetic).toBe(true)
    expect(result.errors.length).toBe(0)
  })

  it('数量非数字会被拒绝', () => {
    const result = validateRows('sales_daily', [{
      date: '2026-12-15', store: 'A店', sku: 'SKU-1', qty: 'abc',
    }])
    expect(result.accepted.length).toBe(0)
    expect(result.errors.some((e) => e.reason === '必须为数字')).toBe(true)
  })

  it('枚举字段非法值会被拒绝', () => {
    const result = validateRows('shipping_receiving', [{
      shipNo: 'TR-1', from: '仓', to: '店', sku: 'SKU-1', qty: 10, status: '未知状态',
    }])
    expect(result.accepted.length).toBe(0)
    expect(result.errors.some((e) => e.field === '状态')).toBe(true)
  })
})

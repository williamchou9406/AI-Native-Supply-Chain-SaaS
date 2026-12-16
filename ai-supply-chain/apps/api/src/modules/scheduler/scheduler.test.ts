import { describe, expect, it } from 'vitest'
import { matches } from './scheduler'

describe('五段 cron 匹配', () => {
  it('匹配固定时间', () => {
    expect(matches('30 1 * * *', new Date(2026, 0, 2, 1, 30))).toBe(true)
    expect(matches('30 1 * * *', new Date(2026, 0, 2, 1, 31))).toBe(false)
  })

  it('支持步长、范围与星期', () => {
    expect(matches('*/15 9-17 * * 1-5', new Date(2026, 0, 6, 9, 15))).toBe(true)
    expect(matches('*/15 9-17 * * 1-5', new Date(2026, 0, 6, 18, 15))).toBe(false)
  })

  it('支持每月首日', () => {
    expect(matches('0 0 1 * *', new Date(2026, 0, 1, 0, 0))).toBe(true)
    expect(matches('0 0 1 * *', new Date(2026, 0, 2, 0, 0))).toBe(false)
  })

  it('拒绝缺字段的表达式', () => {
    expect(matches('30 1', new Date(2026, 0, 2, 1, 30))).toBe(false)
  })
})

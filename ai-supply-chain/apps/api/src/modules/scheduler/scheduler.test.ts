import { describe, expect, it, beforeAll } from 'vitest'
import { db } from '../../db'
import { acquireLock, matches, releaseLock } from './scheduler'

beforeAll(async () => { await db.init() })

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

  it('日与星期同时受限时按或关系匹配', () => {
    expect(matches('0 0 1 * 1', new Date(2026, 0, 1, 0, 0))).toBe(true)
    expect(matches('0 0 1 * 1', new Date(2026, 0, 5, 0, 0))).toBe(true)
    expect(matches('0 0 1 * 1', new Date(2026, 0, 2, 0, 0))).toBe(false)
  })

  it('拒绝缺字段的表达式', () => {
    expect(matches('30 1', new Date(2026, 0, 2, 1, 30))).toBe(false)
  })
})

describe('定时任务租约', () => {
  it('互斥并在释放后可重新获取', async () => {
    const ownerA = crypto.randomUUID()
    const ownerB = crypto.randomUUID()
    expect(await acquireLock('test_lock', ownerA)).toBe(true)
    expect(await acquireLock('test_lock', ownerB)).toBe(false)
    await releaseLock('test_lock', ownerA)
    expect(await acquireLock('test_lock', ownerB)).toBe(true)
    await releaseLock('test_lock', ownerB)
  })
})

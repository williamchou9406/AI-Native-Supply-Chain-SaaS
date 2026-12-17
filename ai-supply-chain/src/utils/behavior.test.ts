import { describe, expect, it } from 'vitest'
import { latencyBucket, latencyLabel, reminderText } from './behavior'

describe('用户行为分档与提醒', () => {
  it('按响应时间分档', () => {
    expect(latencyBucket(30_000)).toBe('immediate')
    expect(latencyBucket(5 * 60_000)).toBe('minutes')
    expect(latencyBucket(30 * 60_000)).toBe('later')
    expect(latencyLabel('later')).toContain('较久')
  })

  it('提醒文案随次数变化且包含事项名称', () => {
    const first = reminderText('warm', '春节预案', 0)
    const later = reminderText('warm', '春节预案', 5)
    expect(first).toContain('春节预案')
    expect(later).toContain('春节预案')
    expect(first).not.toBe(later)
  })
})

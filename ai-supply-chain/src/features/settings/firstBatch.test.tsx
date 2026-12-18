// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { normalizeSummary } from './firstBatchSummary'

describe('首批全量数据概况防御性解析', () => {
  it('缺失 counts 或响应不是对象时返回 null，不抛异常', () => {
    expect(normalizeSummary(null)).toBeNull()
    expect(normalizeSummary('oops')).toBeNull()
    expect(normalizeSummary([])).toBeNull()
    expect(normalizeSummary({ generatedAt: '2026-01-01' })).toBeNull()
    expect(normalizeSummary({ counts: [] })).toBeNull()
  })

  it('counts 缺失或非法数字按 0 归零，保证渲染不出现 NaN', () => {
    const summary = normalizeSummary({ counts: { locations: '12', snapshots: 'abc', skus: null } })
    expect(summary).not.toBeNull()
    expect(summary!.counts.locations).toBe(12)
    expect(summary!.counts.snapshots).toBe(0)
    expect(summary!.counts.skus).toBe(0)
    expect(summary!.counts.connectors).toBe(0)
    expect(summary!.source).toBe('系统自动生成')
  })
})

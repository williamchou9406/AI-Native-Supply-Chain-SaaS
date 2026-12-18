import { describe, it, expect } from 'vitest'
import { assistReducer, initialAssistState } from './assistState'
import type { AssistSuggestion } from '../../api/connectors'

const suggestion = (internalField: string, externalField: string, confidence = 0.9): AssistSuggestion => ({
  internalField, internalLabel: internalField, externalField, externalLabel: externalField,
  transform: 'direct', confidence, reason: 'test',
})

describe('AI 对齐状态机（人的操作优先）', () => {
  it('开始规划时跳过已被用户占用/冲突的字段，逐条对齐并自动完成', () => {
    let state = initialAssistState([{ externalField: 'loc_code', internalField: 'locationCode', transform: 'direct' }])
    state = assistReducer(state, {
      type: 'start',
      suggestions: [
        suggestion('locationCode', 'loc_code'),
        suggestion('snapshotDate', 'snap_date'),
        suggestion('skuCode', 'item_no'),
      ],
    })
    expect(state.phase).toBe('planning')
    expect(state.queue.map((item) => item.internalField)).toEqual(['snapshotDate', 'skuCode'])
    state = assistReducer(state, { type: 'tick' })
    expect(state.phase).toBe('planning')
    expect(state.draft.map((item) => item.internalField)).toEqual(['locationCode', 'snapshotDate'])
    state = assistReducer(state, { type: 'tick' })
    expect(state.phase).toBe('idle')
    expect(state.draft.map((item) => item.internalField)).toEqual(['locationCode', 'snapshotDate', 'skuCode'])
    expect(state.applied).toHaveLength(2)
  })

  it('中途打断：planning → paused → 停止移动后 awaiting_user；继续时基于最新草稿重新规划', () => {
    let state = initialAssistState()
    state = assistReducer(state, { type: 'start', suggestions: [suggestion('snapshotDate', 'snap_date'), suggestion('skuCode', 'item_no')] })
    state = assistReducer(state, { type: 'tick' })
    expect(state.draft).toHaveLength(1)
    state = assistReducer(state, { type: 'interrupt' })
    expect(state.phase).toBe('paused')
    expect(state.queue).toHaveLength(1)
    state = assistReducer(state, { type: 'tick' })
    expect(state.phase).toBe('paused')
    expect(state.draft).toHaveLength(1)
    state = assistReducer(state, { type: 'settled' })
    expect(state.phase).toBe('awaiting_user')

    // 用户已把 qty_on_hand 手动接到库存状态，打断期间再次改动草稿
    state = assistReducer(state, {
      type: 'edit',
      mapping: { externalField: 'qty_on_hand', internalField: 'stockStatus', transform: 'direct' },
    })
    expect(state.phase).toBe('awaiting_user')
    expect(state.draft.some((item) => item.internalField === 'stockStatus')).toBe(true)

    // 回复继续：后端根据最新草稿只返回未冲突建议
    state = assistReducer(state, {
      type: 'resume',
      suggestions: [suggestion('stockStatus', 'qty_on_hand'), suggestion('skuCode', 'item_no')],
    })
    expect(state.phase).toBe('planning')
    expect(state.queue.map((item) => item.internalField)).toEqual(['skuCode'])
    state = assistReducer(state, { type: 'tick' })
    expect(state.phase).toBe('idle')
    expect(state.draft.some((item) => item.internalField === 'stockStatus' && item.externalField === 'qty_on_hand')).toBe(true)
    expect(state.draft.some((item) => item.internalField === 'skuCode')).toBe(true)
  })

  it('回复不继续：立即停止并保留用户当前草稿，不自动增删', () => {
    let state = initialAssistState([{ externalField: 'loc_code', internalField: 'locationCode', transform: 'direct' }])
    state = assistReducer(state, { type: 'start', suggestions: [suggestion('snapshotDate', 'snap_date'), suggestion('skuCode', 'item_no')] })
    state = assistReducer(state, { type: 'tick' })
    state = assistReducer(state, { type: 'interrupt' })
    state = assistReducer(state, { type: 'settled' })
    expect(state.phase).toBe('awaiting_user')
    const beforeStop = state.draft.map((item) => ({ ...item }))
    state = assistReducer(state, { type: 'stop' })
    expect(state.phase).toBe('idle')
    expect(state.queue).toHaveLength(0)
    expect(state.draft).toEqual(beforeStop)
  })

  it('用户在对齐过程中编辑字段会立即暂停，且手动连线会替换同一字段的旧连接', () => {
    let state = initialAssistState()
    state = assistReducer(state, { type: 'start', suggestions: [suggestion('snapshotDate', 'snap_date')] })
    state = assistReducer(state, { type: 'tick' })
    state = assistReducer(state, { type: 'interrupt' })
    state = assistReducer(state, { type: 'resume', suggestions: [suggestion('skuCode', 'item_no')] })
    expect(state.phase).toBe('planning')
    state = assistReducer(state, { type: 'edit', mapping: { externalField: 'item_no', internalField: 'skuCode', transform: 'direct' } })
    expect(state.phase).toBe('paused')
    state = assistReducer(state, { type: 'edit', mapping: { externalField: 'other_sku', internalField: 'skuCode', transform: 'direct' } })
    expect(state.draft.filter((item) => item.internalField === 'skuCode')).toEqual([
      { externalField: 'other_sku', internalField: 'skuCode', transform: 'direct' },
    ])
  })
})

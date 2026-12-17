import { describe, expect, it } from 'vitest'
import { routeIntent } from '../mockIntentRouter'
import { scoreSolutions } from '../solutionScorer'
import { parsePlanRevision, parseSnapshotCheck, parseTaskCard } from '../agentOrchestrator'

describe('Agent 模拟路由与方案评分', () => {
  it('识别晨报、效期、节日与财务意图', () => {
    expect(routeIntent('早上好，给我晨报')).toBe('briefing')
    expect(routeIntent('临期批次有哪些')).toBe('expiry')
    expect(routeIntent('元旦备战方案')).toBe('festival')
    expect(routeIntent('本月销售额同比')).toBe('finance')
  })

  it('按建议值降序排列方案', () => {
    const scored = scoreSolutions([
      { id: 'a', kind: 'alternative', title: '备选', description: '备选方案', eta: '2h', quantities: '[]' },
      { id: 'b', kind: 'recommended', title: '推荐', description: '推荐方案', eta: '1h', quantities: '[]' },
    ])
    expect(scored[0].id).toBe('b')
    expect(scored[0].score).toBeGreaterThan(scored[1].score)
  })

  it('解析任务卡执行指令，并忽略普通对话', () => {
    expect(parseTaskCard('[task-card:issue:issue-1] 门店缺货预警')).toEqual({
      kind: 'issue', ref: 'issue-1', title: '门店缺货预警',
    })
    expect(parseTaskCard('[task-card:inspection] 执行人场货全盘巡检')).toEqual({
      kind: 'inspection', ref: '', title: '执行人场货全盘巡检',
    })
    expect(parseTaskCard('帮我分析风险')).toBeNull()
  })

  it('解析数字人发起的方案临时调整命令', () => {
    expect(parsePlanRevision('[plan-revise:plan-1] 把库存快照改成 35 件，执行地点改成湖滨店')).toEqual({
      planId: 'plan-1', text: '把库存快照改成 35 件，执行地点改成湖滨店',
    })
    expect(parsePlanRevision('今日晨报')).toBeNull()
  })

  it('解析态势卡信息核对命令', () => {
    expect(parseSnapshotCheck('[snapshot-check] 卡片=人员保障；信息=授权者；当前值=4 人')).toContain('当前值=4 人')
    expect(parseSnapshotCheck('今日晨报')).toBeNull()
  })
})

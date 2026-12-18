import { describe, expect, it } from 'vitest'
import type { PlanningPlan } from '../../api/planning'
import { bubbleSortPlans, evaluateAndSortPlans, evaluatePlan, feasibilityLabelOf } from './planMath'

function makePlan(planId: string, confidence: number, feasibility: number): PlanningPlan {
  return {
    planId, riskId: 'r', forRisk: 'test', kind: 'alternative', title: planId,
    confidence, baseConfidence: confidence, feasibility, baseFeasibility: feasibility,
    feasibilityLabel: feasibilityLabelOf(feasibility),
    editableParams: [{
      key: 'safetyStockDays', label: '安全库存天数', value: 4, unit: '天', min: 1, max: 12, step: 1,
      source: '行业标准', description: 'desc', confidenceImpact: 2, feasibilityImpact: -1,
    }],
    risks: [], tasks: [], basis: '', ownerRole: '', sla: '', expectedImpact: '',
  } as unknown as PlanningPlan
}

describe('作战计划评估与冒泡排序', () => {
  it('编辑关键参数后实时重算置信度与可行度，并附加动态风险', () => {
    const plan = makePlan('a', 70, 75)
    const evaluated = evaluatePlan(plan, { safetyStockDays: 2 })
    expect(evaluated.confidence).toBe(66)
    expect(evaluated.feasibility).toBe(77)
    expect(evaluated.risks.some((risk) => risk.label === '低安全库存风险')).toBe(true)
    expect(evaluated.feasibilityLabel).toBe('中可行')
  })

  it('置信度被限制在 5–99 区间', () => {
    const plan = makePlan('a', 98, 5)
    const evaluated = evaluatePlan(plan, { safetyStockDays: 99 })
    expect(evaluated.confidence).toBe(99)
    expect(evaluated.feasibility).toBe(5)
  })

  it('冒泡排序按置信度从高到低稳定排序', () => {
    const sorted = bubbleSortPlans([
      { id: 'a', confidence: 70 }, { id: 'b', confidence: 90 }, { id: 'c', confidence: 80 }, { id: 'd', confidence: 80 },
    ])
    expect(sorted.map((item) => item.id)).toEqual(['b', 'c', 'd', 'a'])
  })

  it('修改方案参数后最高置信度方案自动成为最佳方案', () => {
    const plans = [makePlan('steady', 80, 70), makePlan('cost', 74, 82)]
    const before = evaluateAndSortPlans(plans, {})
    expect(before[0].planId).toBe('steady')
    const after = evaluateAndSortPlans(plans, { cost: { safetyStockDays: 9 } })
    expect(after[0].planId).toBe('cost')
    expect(after[0].confidence).toBe(84)
  })
})

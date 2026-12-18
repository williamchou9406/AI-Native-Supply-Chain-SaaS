import type { PlanningEditableParam, PlanningPlan, PlanningPlanRisk } from '../../api/planning'

export interface EvaluatedPlan extends PlanningPlan {
  confidence: number
  feasibility: number
  feasibilityLabel: string
  risks: PlanningPlanRisk[]
  paramValues: Record<string, number>
}

function clamp(value: number, min = 5, max = 99): number {
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function feasibilityLabelOf(score: number): string {
  return score >= 80 ? '高可行' : score >= 60 ? '中可行' : '低可行'
}

/** 根据可编辑参数实时重算置信度/可行度/风险。 */
export function evaluatePlan(plan: PlanningPlan, values: Record<string, number>): EvaluatedPlan {
  const params = plan.editableParams || []
  let confidence = plan.baseConfidence ?? plan.confidence ?? 70
  let feasibility = plan.baseFeasibility ?? plan.feasibility ?? 70
  for (const param of params) {
    const value = values[param.key] ?? param.value
    const steps = (value - param.value) / (param.step || 1)
    confidence += steps * param.confidenceImpact
    feasibility += steps * param.feasibilityImpact
  }
  confidence = clamp(confidence)
  feasibility = clamp(feasibility)
  const risks: PlanningPlanRisk[] = [...(plan.risks || [])]
  const has = (label: string) => risks.some((risk) => risk.label === label)
  const valueOf = (key: string) => values[key] ?? params.find((item) => item.key === key)?.value
  const safety = valueOf('safetyStockDays')
  const lead = valueOf('leadTimeHours')
  const service = valueOf('serviceLevel')
  if (safety !== undefined && safety <= 2 && !has('低安全库存风险')) {
    risks.push({ level: 'high', label: '低安全库存风险', description: `安全库存仅 ${safety} 天，需求波动时缺货风险上升` })
  }
  if (lead !== undefined && lead >= 36 && !has('补货时效风险')) {
    risks.push({ level: 'mid', label: '补货时效风险', description: `提前期 ${lead} 小时，节假日高峰前可能来不及到货` })
  }
  if (service !== undefined && service < 86 && !has('服务水平风险')) {
    risks.push({ level: 'mid', label: '服务水平风险', description: `目标服务水平 ${service}%，缺货/排队容忍度偏低` })
  }
  return { ...plan, confidence, feasibility, feasibilityLabel: feasibilityLabelOf(feasibility), risks, paramValues: values }
}

/** 显式冒泡排序：按置信度从高到低（稳定排序），最高置信度方案排第一。 */
export function bubbleSortPlans<T extends { confidence: number }>(plans: T[]): T[] {
  const next = [...plans]
  for (let i = 0; i < next.length - 1; i += 1) {
    for (let j = 0; j < next.length - 1 - i; j += 1) {
      if (next[j].confidence < next[j + 1].confidence) {
        const temp = next[j]
        next[j] = next[j + 1]
        next[j + 1] = temp
      }
    }
  }
  return next
}

export function defaultParamValues(params: PlanningEditableParam[] | undefined): Record<string, number> {
  return Object.fromEntries((params || []).map((param) => [param.key, param.value]))
}

export function evaluateAndSortPlans(plans: PlanningPlan[], valuesByPlan: Record<string, Record<string, number>>): EvaluatedPlan[] {
  const evaluated = plans.map((plan) => evaluatePlan(plan, valuesByPlan[plan.planId] ?? defaultParamValues(plan.editableParams)))
  return bubbleSortPlans(evaluated)
}

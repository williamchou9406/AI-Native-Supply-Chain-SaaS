import type { ApiEnvelope } from '../contracts'

/** 为 mock 数据包装统一的契约信封（第一阶段无真实 API，返回本地 fixture）。 */
export function mockEnvelope<T>(data: T): ApiEnvelope<T> {
  return {
    code: 0,
    message: 'ok',
    data,
    meta: {
      source: 'mock-fixture',
      occurredAt: new Date().toISOString(),
      synthetic: true,
      ruleVersion: 'v2.3',
    },
  }
}

export { issues, chatAnswers, guideSteps } from './issues'
export { venueData, batchRows } from './venue'
export { goodsSides, goodsFlow } from './goods'
export { chain, shipData, shipList, reconRows } from './logistics'
export { sceneInfo, plans, permissionRows } from './playbook'

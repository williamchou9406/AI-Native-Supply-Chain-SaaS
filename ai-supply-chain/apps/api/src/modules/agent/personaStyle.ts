import type { AgentTurnResponse } from './agentTypes'
import { getAvatar } from '../avatar/avatarService'

type Persona = 'professional' | 'warm' | 'playful' | 'witty'

const leads: Record<Persona, (name: string) => string> = {
  professional: (name) => `${name}：`,
  warm: (name) => `${name}跟你说：`,
  playful: (name) => `${name}来报：`,
  witty: (name) => `${name}：`,
}

const nextLabels: Record<Persona, string> = {
  professional: '下一步：',
  warm: '接下来：',
  playful: '接着：',
  witty: '接着：',
}

export async function styleAgentTurn(
  tenantId: string, userId: string, result: AgentTurnResponse,
): Promise<AgentTurnResponse> {
  const config = await getAvatar(tenantId, userId)
  const persona = (config?.persona || 'playful') as Persona
  const name = config?.name || '数字人'
  const lead = leads[persona](name)
  const body = result.answer.startsWith(name) ? result.answer : `${lead}${result.answer}`
  return {
    ...result,
    answer: body.replace(/下一步：/g, nextLabels[persona]),
  }
}

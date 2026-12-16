import type { AuthUser } from '../../middleware/auth'
import type { BriefingTaskCard } from '../analytics/reportService'

export type HumanState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'executing' | 'error'
export type RiskLevel = 'read' | 'draft' | 'write' | 'manual'

export interface AgentContext extends AuthUser { sessionId?: string }

export interface ToolCallView {
  id: string
  name: string
  risk: RiskLevel
  argsSummary: string
  status: 'done' | 'pending' | 'failed' | 'manual_required'
  result?: string
}

export interface PlanItemView {
  id: string
  title: string
  action: string
  risk: RiskLevel
  status: 'pending' | 'running' | 'done' | 'failed' | 'manual_required'
  progress: number
  result?: string
  screen?: string
  navLabel?: string
}

export interface PlanView {
  planId: string
  scenario: string
  status: 'draft' | 'authorized' | 'executing' | 'done' | 'failed'
  items: PlanItemView[]
}

export interface PendingConfirmation {
  id: string
  title: string
  message: string
  argsSummary: string
  planId?: string
}

export interface AgentTurnResponse {
  sessionId: string
  answer: string
  toolCalls: ToolCallView[]
  plans: PlanView[]
  pendingConfirmation?: PendingConfirmation
  uiActions: string[]
  humanState: HumanState
  source: string
  ruleVersion: string
  assumptions: string[]
  reasoning?: string[]
  taskCards?: BriefingTaskCard[]
  synthetic: boolean
}

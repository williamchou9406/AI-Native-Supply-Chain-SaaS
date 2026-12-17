import { createHash } from 'node:crypto'
import { config } from '../../config'
import { db } from '../../db'

export type ConfirmationStage = 'plan' | 'execute' | 'revision'

export type ChecklistFieldType = 'fixed' | 'select' | 'number' | 'text'

export interface ConfirmationChecklistItem {
  id: string
  title: string
  currentValue: string
  suggestedValue: string
  accepted: boolean
  edited?: boolean
  editedFrom?: string
  fieldType?: ChecklistFieldType
  options?: string[]
  unit?: string
  /** 指向所属 plan item 的 id；用于把用户编辑值写回方案。缺省时退化为按自身 id 匹配。 */
  planItemId?: string
}

export interface ConfirmationPayload {
  title: string
  message: string
  argsSummary: string
  action: 'confirm_issue' | 'advance_task' | 'authorize_plan' | 'manual_ingest' | 'hierarchy_equal_confirm'
  stage?: ConfirmationStage
  data: Record<string, unknown>
  checklist?: ConfirmationChecklistItem[]
}

type ConfirmationUser = { tenantId: string; id: string }

function inferChecklist(data: Record<string, unknown>): ConfirmationChecklistItem[] | undefined {
  const plan = data.plan as { items?: {
    id: string; title: string; currentValue?: string; suggestion?: string; risk?: string
    fieldType?: ChecklistFieldType; options?: string[]; unit?: string
  }[] } | undefined
  if (!plan?.items?.length) return undefined
  const items = plan.items
    .filter((item) => item.currentValue || item.suggestion || item.risk === 'manual')
    .map((item) => ({
      id: item.id, title: item.title, currentValue: item.currentValue || '',
      suggestedValue: item.suggestion || '', accepted: true,
      fieldType: item.fieldType, options: item.options, unit: item.unit,
    }))
  return items.length ? items : undefined
}

function normalizePayload(input: ConfirmationPayload): ConfirmationPayload {
  return { ...input, stage: input.stage || 'plan', checklist: input.checklist || inferChecklist(input.data) }
}

function digest(payload: ConfirmationPayload) {
  return createHash('sha256').update(JSON.stringify({
    title: payload.title, message: payload.message,
    argsSummary: payload.argsSummary, action: payload.action, stage: payload.stage || 'plan',
    data: payload.data, checklist: payload.checklist,
  })).digest('hex').slice(0, 16)
}

export async function createConfirmation(user: ConfirmationUser, input: ConfirmationPayload) {
  const id = crypto.randomUUID()
  const now = Date.now()
  const expiresAt = new Date(now + config.agentConfirmationTtlMinutes * 60 * 1000).toISOString()
  const payload = normalizePayload(input)
  await db.execute(`INSERT INTO agent_confirmations(id,tenant_id,user_id,tool_name,args_digest,payload,status,expires_at,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`, [id, user.tenantId, user.id, payload.action, digest(payload),
    JSON.stringify(payload), 'pending', expiresAt, new Date(now).toISOString()])
  const nestedPlan = payload.data.plan as { planId?: string } | undefined
  return {
    id, title: payload.title, message: payload.message, argsSummary: payload.argsSummary,
    checklist: payload.checklist, stage: payload.stage,
    planId: typeof payload.data.planId === 'string' ? payload.data.planId : nestedPlan?.planId,
  }
}

/** 只读取并校验令牌，不消耗；用于执行前复核权限与参数。 */
export async function peekConfirmation(user: ConfirmationUser, id: string): Promise<ConfirmationPayload | null> {
  const rows = await db.query('SELECT * FROM agent_confirmations WHERE id=? AND tenant_id=? AND user_id=? AND status=?',
    [id, user.tenantId, user.id, 'pending'])
  const row = rows[0]
  if (!row) return null
  if (new Date(row.expires_at as string).getTime() < Date.now()) {
    await db.execute('UPDATE agent_confirmations SET status=? WHERE id=? AND status=?', ['expired', id, 'pending'])
    return null
  }
  const payload = JSON.parse(row.payload as string) as ConfirmationPayload
  if (digest(payload) !== row.args_digest) return null
  return payload
}

/** 条件更新保证同一令牌只能被成功消费一次；消费路径同样校验过期，防止 peek 后跨过 TTL。 */
export async function consumeConfirmation(user: ConfirmationUser, id: string, payload: ConfirmationPayload): Promise<ConfirmationPayload | null> {
  const now = new Date().toISOString()
  const updated = await db.query(`UPDATE agent_confirmations SET status='consumed'
    WHERE id=? AND tenant_id=? AND user_id=? AND status=? AND expires_at>? RETURNING id`,
  [id, user.tenantId, user.id, 'pending', now])
  return updated.length ? payload : null
}

/** 执行写操作失败后回滚令牌为待确认，避免用户必须重走完整对话。 */
export async function releaseConfirmation(user: ConfirmationUser, id: string): Promise<void> {
  await db.execute(`UPDATE agent_confirmations SET status='pending'
    WHERE id=? AND tenant_id=? AND user_id=? AND status='consumed'`,
  [id, user.tenantId, user.id])
}

import { createHash } from 'node:crypto'
import { config } from '../../config'
import { db } from '../../db'

export interface ConfirmationPayload {
  title: string
  message: string
  argsSummary: string
  action: 'confirm_issue' | 'advance_task' | 'authorize_plan' | 'manual_ingest'
  data: Record<string, unknown>
}

type ConfirmationUser = { tenantId: string; id: string }

function digest(payload: ConfirmationPayload) {
  return createHash('sha256').update(JSON.stringify({
    title: payload.title, message: payload.message,
    argsSummary: payload.argsSummary, action: payload.action, data: payload.data,
  })).digest('hex').slice(0, 16)
}

export async function createConfirmation(user: ConfirmationUser, payload: ConfirmationPayload) {
  const id = crypto.randomUUID()
  const now = Date.now()
  const expiresAt = new Date(now + config.agentConfirmationTtlMinutes * 60 * 1000).toISOString()
  await db.execute(`INSERT INTO agent_confirmations(id,tenant_id,user_id,tool_name,args_digest,payload,status,expires_at,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`, [id, user.tenantId, user.id, payload.action, digest(payload),
    JSON.stringify(payload), 'pending', expiresAt, new Date(now).toISOString()])
  return { id, title: payload.title, message: payload.message, argsSummary: payload.argsSummary }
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

/** 条件更新保证同一令牌只能被成功消费一次。 */
export async function consumeConfirmation(user: ConfirmationUser, id: string, payload: ConfirmationPayload): Promise<ConfirmationPayload | null> {
  const updated = await db.query(`UPDATE agent_confirmations SET status='consumed'
    WHERE id=? AND tenant_id=? AND user_id=? AND status=? RETURNING id`,
  [id, user.tenantId, user.id, 'pending'])
  return updated.length ? payload : null
}

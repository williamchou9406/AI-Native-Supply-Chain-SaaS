import { db } from '../../db'
import type { AuthUser } from '../../middleware/auth'

const SENSITIVE = /token|password|phone|idcard|地址|手机号/i

function sanitize(payload: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(payload).filter(([key]) => !SENSITIVE.test(key)))
}

export async function recordEvent(user: AuthUser, eventType: string, targetId?: string, payload: Record<string, unknown> = {}) {
  await db.execute(`INSERT INTO agent_events(id,tenant_id,user_id,event_type,target_id,summary,payload,occurred_at)
    VALUES(?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), user.tenantId, user.id, eventType, targetId || null,
    eventType, JSON.stringify(sanitize(payload)), new Date().toISOString()])
}

export async function listEvents(user: AuthUser, limit = 20) {
  return db.query('SELECT * FROM agent_events WHERE tenant_id=? AND user_id=? ORDER BY occurred_at DESC LIMIT ?',
    [user.tenantId, user.id, limit])
}

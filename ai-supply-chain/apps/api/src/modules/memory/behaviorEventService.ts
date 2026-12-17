import { db } from '../../db'
import type { AuthUser } from '../../middleware/auth'

const SENSITIVE = /token|password|phone|idcard|地址|手机号/i

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeValue)
  if (value && typeof value === 'object') return sanitize(value as Record<string, unknown>)
  return value
}

function sanitize(payload: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(payload)
      .filter(([key]) => !SENSITIVE.test(key))
      .map(([key, value]) => [key, sanitizeValue(value)]),
  )
}

export async function recordEvent(user: AuthUser, eventType: string, targetId?: string, payload: Record<string, unknown> = {}) {
  const summary = typeof payload.summary === 'string' && payload.summary.trim()
    ? payload.summary.slice(0, 200)
    : eventType
  // 行为事件为fire-and-forget遥测：写失败不得成为未处理拒绝而终止进程，也不得阻断业务。
  try {
    await db.execute(`INSERT INTO agent_events(id,tenant_id,user_id,event_type,target_id,summary,payload,occurred_at)
      VALUES(?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), user.tenantId, user.id, eventType, targetId || null,
      summary, JSON.stringify(sanitize(payload)), new Date().toISOString()])
  } catch (error) {
    console.error('记录行为事件失败：', error instanceof Error ? error.message : error)
  }
}

export async function listEvents(user: AuthUser, limit = 20) {
  return db.query('SELECT * FROM agent_events WHERE tenant_id=? AND user_id=? ORDER BY occurred_at DESC LIMIT ?',
    [user.tenantId, user.id, limit])
}

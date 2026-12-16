import { db } from '../../db'

interface Session { context: Record<string, unknown>; updatedAt: number }
const sessions = new Map<string, Session>()
const TTL = 6 * 60 * 60 * 1000

function key(tenantId: string, userId: string, id: string) {
  return `${tenantId}:${userId}:${id}`
}

export async function getSession(tenantId: string, userId: string, id: string): Promise<Record<string, unknown>> {
  const sessionKey = key(tenantId, userId, id)
  const cached = sessions.get(sessionKey)
  if (cached && Date.now() - cached.updatedAt <= TTL) {
    cached.updatedAt = Date.now()
    return cached.context
  }

  const rows = await db.query<{ context: string; updated_at: string }>(
    'SELECT context,updated_at FROM agent_sessions WHERE id=? AND tenant_id=? AND user_id=?', [id, tenantId, userId],
  )
  if (rows.length) {
    const updatedAt = new Date(rows[0].updated_at).getTime()
    if (Number.isFinite(updatedAt) && Date.now() - updatedAt <= TTL) {
      let context: Record<string, unknown> = {}
      try { context = JSON.parse(rows[0].context) as Record<string, unknown> } catch { context = {} }
      sessions.set(sessionKey, { context, updatedAt: Date.now() })
      return context
    }
  }

  const fresh = { context: {}, updatedAt: Date.now() }
  sessions.set(sessionKey, fresh)
  await db.execute('UPDATE agent_sessions SET context=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?',
    ['{}', new Date().toISOString(), id, tenantId, userId])
  return fresh.context
}

export async function saveSession(tenantId: string, userId: string, id: string, context: Record<string, unknown>) {
  sessions.set(key(tenantId, userId, id), { context, updatedAt: Date.now() })
  await db.execute('UPDATE agent_sessions SET context=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?',
    [JSON.stringify(context), new Date().toISOString(), id, tenantId, userId])
  if (sessions.size > 500) {
    const oldest = [...sessions.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0]
    if (oldest) sessions.delete(oldest[0])
  }
}

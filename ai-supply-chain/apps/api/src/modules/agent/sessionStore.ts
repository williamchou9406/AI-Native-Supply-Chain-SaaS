interface Session { context: Record<string, unknown>; updatedAt: number }

const sessions = new Map<string, Session>()
const TTL = 6 * 60 * 60 * 1000

function key(tenantId: string, userId: string, id: string) {
  return `${tenantId}:${userId}:${id}`
}

export function getSession(tenantId: string, userId: string, id: string): Record<string, unknown> {
  const sessionKey = key(tenantId, userId, id)
  const found = sessions.get(sessionKey)
  if (!found || Date.now() - found.updatedAt > TTL) {
    const fresh = { context: {}, updatedAt: Date.now() }
    sessions.set(sessionKey, fresh)
    return fresh.context
  }
  found.updatedAt = Date.now()
  return found.context
}

export function saveSession(tenantId: string, userId: string, id: string, context: Record<string, unknown>) {
  sessions.set(key(tenantId, userId, id), { context, updatedAt: Date.now() })
  if (sessions.size > 500) {
    const oldest = [...sessions.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0]
    if (oldest) sessions.delete(oldest[0])
  }
}

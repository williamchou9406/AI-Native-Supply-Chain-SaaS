import { db } from '../../db'

interface EventRow { user_id: string; tenant_id: string; event_type: string; summary: string; occurred_at: string }

export async function extractMemories() {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const rows = await db.query<EventRow>('SELECT * FROM agent_events WHERE occurred_at>=? LIMIT 500', [since])
  const groups = new Map<string, EventRow[]>()
  for (const row of rows) {
    const key = `${row.tenant_id}|${row.user_id}|${row.event_type}`
    groups.set(key, [...(groups.get(key) || []), row])
  }
  let processed = 0
  for (const [key, events] of groups) {
    const [tenantId, userId, eventType] = key.split('|')
    const repeated = events.length >= 3
    const kind = repeated ? 'routine' : 'preference'
    const details = events.map((event) => event.summary)
      .filter((summary) => summary && summary !== eventType)
      .slice(0, 3)
    const content = details.length
      ? `${eventType}：${details.join('；')}（${events.length} 次）`
      : `${eventType} 行为出现 ${events.length} 次`
    const existing = await db.query('SELECT id,hit_count FROM agent_memories WHERE tenant_id=? AND user_id=? AND content=?',
      [tenantId, userId, content])
    if (existing.length) {
      await db.execute('UPDATE agent_memories SET hit_count=?,confidence=?,occurred_at=? WHERE id=?',
        [Number(existing[0].hit_count) + events.length, repeated ? 0.85 : 0.6, new Date().toISOString(), existing[0].id])
    } else {
      await db.execute(`INSERT INTO agent_memories(id,tenant_id,user_id,kind,content,status,hit_count,confidence,source_event_ids,occurred_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), tenantId, userId, kind, content, repeated ? 'active' : 'candidate',
        events.length, repeated ? 0.85 : 0.6, JSON.stringify(events.map((e) => e.occurred_at)), new Date().toISOString()])
    }
    processed++
  }
  return processed
}

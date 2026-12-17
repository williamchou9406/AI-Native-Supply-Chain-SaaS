import { db } from '../../db'

export async function promoteMemories() {
  const now = Date.now()
  const candidates = await db.query('SELECT id,hit_count,occurred_at FROM agent_memories WHERE status=?', ['candidate'])
  let promoted = 0
  for (const row of candidates) {
    const occurred = new Date(row.occurred_at as string).getTime()
    if (!Number.isFinite(occurred)) continue // 时间戳异常时保守跳过，不误归档
    const recent = now - occurred < 14 * 86400000
    if (recent && Number(row.hit_count) >= 3) {
      await db.execute('UPDATE agent_memories SET status=?,confidence=? WHERE id=?', ['active', 0.8, row.id])
      promoted++
    } else if (!recent) {
      await db.execute('UPDATE agent_memories SET status=? WHERE id=?', ['archived', row.id])
    }
  }
  return promoted
}

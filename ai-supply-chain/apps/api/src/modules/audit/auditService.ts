import { db } from '../../db'

export async function audit(actor: { id: string; tenantId: string; name: string }, action: string, target: string) {
  await db.execute(
    'INSERT INTO audit_records(id,tenant_id,actor_id,actor,action,target,occurred_at) VALUES(?,?,?,?,?,?,?)',
    [crypto.randomUUID(), actor.tenantId, actor.id, actor.name, action, target, new Date().toISOString()],
  )
}

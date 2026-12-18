import { db } from '../../db'

export async function audit(actor: { id: string; tenantId: string; name: string }, action: string, target: string) {
  try {
    await db.execute(
      'INSERT INTO audit_records(id,tenant_id,actor_id,actor,action,target,occurred_at) VALUES(?,?,?,?,?,?,?)',
      [crypto.randomUUID(), actor.tenantId, actor.id, actor.name, action, target, new Date().toISOString()],
    )
  } catch (error) {
    // 审计为旁路记录：失败不得使已提交的业务操作返回错误。
    console.error('审计记录写入失败', action, error)
  }
}

/** 审计留存 90 天：清理早于保留窗口的记录（由每日维护任务调用）。 */
export async function cleanupAuditRecords(retentionDays = 90) {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString()
  await db.execute('DELETE FROM audit_records WHERE occurred_at < ?', [cutoff])
}

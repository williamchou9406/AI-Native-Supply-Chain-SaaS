import { db } from '../../db'

/**
 * 按租户 + 类别只初始化一次。预设项被删除后不会在后续读取时重新出现，
 * 从而支持「全部角色/权限/大区均可删除」。
 */
export type SeedKind = 'roles' | 'points' | 'regions' | 'points-extended' | 'points-finance' | 'roles-prd'

export async function seedOnce(tenantId: string, kind: SeedKind, seed: () => Promise<void>): Promise<void> {
  const rows = await db.query<{ tenant_id: string }>(
    'SELECT tenant_id FROM org_seed_state WHERE tenant_id=? AND kind=?', [tenantId, kind],
  )
  if (rows.length) return
  await seed()
  await db.execute(
    'INSERT OR IGNORE INTO org_seed_state(tenant_id,kind,created_at) VALUES(?,?,?)',
    [tenantId, kind, new Date().toISOString()],
  )
}

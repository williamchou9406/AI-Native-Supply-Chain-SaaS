import { db } from '../../db'
import { audit } from '../audit/auditService'
import type { AuthUser } from '../../middleware/auth'
import type { OaProvider, OrgNode, OrgMapping } from './permissionTypes'
import { isKnownProvider } from './oaAdapter'

interface SnapshotRow {
  id: string; tenant_id: string; provider: string; kind: string; external_id: string
  external_name: string; parent_external_id: string | null; synced_at: string; raw: string
}
interface MappingRow {
  id: string; tenant_id: string; provider: string; external_role: string
  internal_role: string; scope: string; created_at: string
}

function toNode(row: SnapshotRow): OrgNode {
  return {
    id: row.id, tenantId: row.tenant_id, provider: row.provider as OaProvider,
    kind: row.kind as OrgNode['kind'], externalId: row.external_id, externalName: row.external_name,
    parentExternalId: row.parent_external_id || undefined, syncedAt: row.synced_at,
  }
}

function toMapping(row: MappingRow): OrgMapping {
  return {
    id: row.id, tenantId: row.tenant_id, provider: row.provider as OaProvider,
    externalRole: row.external_role, internalRole: row.internal_role, scope: row.scope, createdAt: row.created_at,
  }
}

/** 演示级外部组织数据：真实环境由 provider 适配器拉取，此处生成稳定的模拟组织树。 */
function demoNodes(provider: OaProvider): Array<{ kind: OrgNode['kind']; externalId: string; externalName: string; parentExternalId?: string }> {
  const prefix = `${provider}-`
  return [
    { kind: 'department', externalId: `${prefix}root`, externalName: '总部' },
    { kind: 'department', externalId: `${prefix}store`, externalName: '零售门店', parentExternalId: `${prefix}root` },
    { kind: 'department', externalId: `${prefix}ops`, externalName: '供应链运营', parentExternalId: `${prefix}root` },
    { kind: 'role', externalId: `${prefix}role-manager`, externalName: '门店店长', parentExternalId: `${prefix}store` },
    { kind: 'role', externalId: `${prefix}role-planner`, externalName: '计划专员', parentExternalId: `${prefix}ops` },
    { kind: 'member', externalId: `${prefix}u1`, externalName: '李伟', parentExternalId: `${prefix}role-manager` },
    { kind: 'member', externalId: `${prefix}u2`, externalName: '王芳', parentExternalId: `${prefix}role-planner` },
  ]
}

/** 手动同步：拉取 provider 组织快照，事务内替换并更新连接器同步时间。 */
export async function syncOrganization(actor: AuthUser, provider: OaProvider): Promise<{ nodes: OrgNode[]; syncedAt: string }> {
  if (!isKnownProvider(provider)) throw new Error('未知 OA 来源')
  const tenantId = actor.tenantId
  const syncedAt = new Date().toISOString()
  const nodes = demoNodes(provider)
  await db.transaction(async (tx) => {
    await tx.execute('DELETE FROM org_snapshots WHERE tenant_id=? AND provider=?', [tenantId, provider])
    for (const node of nodes) {
      await tx.execute(
        `INSERT INTO org_snapshots(id,tenant_id,provider,kind,external_id,external_name,parent_external_id,synced_at,raw)
         VALUES(?,?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), tenantId, provider, node.kind, node.externalId, node.externalName,
          node.parentExternalId || null, syncedAt, '{}'],
      )
    }
    await tx.execute('UPDATE oa_connectors SET last_sync_at=?,status=?,error=NULL WHERE tenant_id=? AND provider=?',
      [syncedAt, 'connected', tenantId, provider])
  })
  await audit(actor, 'org.sync', `${provider}/${nodes.length}`)
  return { nodes: await listOrgNodes(tenantId, provider), syncedAt }
}

export async function listOrgNodes(tenantId: string, provider?: OaProvider): Promise<OrgNode[]> {
  const rows = provider
    ? await db.query<SnapshotRow>('SELECT * FROM org_snapshots WHERE tenant_id=? AND provider=? ORDER BY kind,external_name', [tenantId, provider])
    : await db.query<SnapshotRow>('SELECT * FROM org_snapshots WHERE tenant_id=? ORDER BY provider,kind,external_name', [tenantId])
  return rows.map(toNode)
}

export async function listOrgMappings(tenantId: string): Promise<OrgMapping[]> {
  const rows = await db.query<MappingRow>('SELECT * FROM org_mappings WHERE tenant_id=? ORDER BY provider,external_role', [tenantId])
  return rows.map(toMapping)
}

/** 保存外部角色 → 本系统角色 / 数据范围映射，参与 resolveScope 判定。 */
export async function setOrgMapping(
  actor: AuthUser, provider: OaProvider, externalRole: string, internalRole: string, scope: string,
): Promise<OrgMapping> {
  if (!isKnownProvider(provider)) throw new Error('未知 OA 来源')
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    `INSERT INTO org_mappings(id,tenant_id,provider,external_role,internal_role,scope,created_at) VALUES(?,?,?,?,?,?,?)
     ON CONFLICT(tenant_id,provider,external_role) DO UPDATE SET internal_role=excluded.internal_role,scope=excluded.scope`,
    [id, actor.tenantId, provider, externalRole, internalRole, scope, now],
  )
  await audit(actor, 'org.mapping.set', `${provider}/${externalRole}->${internalRole}`)
  return { id, tenantId: actor.tenantId, provider, externalRole, internalRole, scope, createdAt: now }
}

/** 外部角色映射后的数据范围补充：返回匹配当前用户角色的 scope 文本。 */
export async function mappedScopeFor(tenantId: string, role: string): Promise<string[]> {
  const rows = await db.query<{ scope: string }>(
    "SELECT scope FROM org_mappings WHERE tenant_id=? AND internal_role=? AND scope<>''", [tenantId, role],
  )
  return rows.map((row) => row.scope)
}

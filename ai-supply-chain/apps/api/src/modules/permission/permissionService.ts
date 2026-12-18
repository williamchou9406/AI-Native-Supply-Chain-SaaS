import { db } from '../../db'
import { audit } from '../audit/auditService'
import type { AuthUser } from '../../middleware/auth'
import {
  DEFAULT_PERMISSION_POINTS, EXTENDED_PERMISSION_POINTS, FINANCE_PERMISSION_POINTS, ROLE_DEFAULT_GRANTS, DATA_SCOPE_RANK,
  type PermissionPoint, type RolePermission, type ScenarioGrant, type EffectivePermission,
  type DataScope, type ScopeDimension,
} from './permissionTypes'
import { seedOnce } from './seedState'

interface PointRow {
  id: string; tenant_id: string; code: string; module: string; name: string; action: string
  data_scope: string; sensitive: number; description: string; created_at: string
  is_preset: number; sort_order: number; hidden: number; scope_dimensions?: string; field_scope?: string
}
interface GrantRow {
  id: string; tenant_id: string; name: string; scene: string; industry: string
  permission_codes: string; role: string; effective_from: string; effective_to: string
  auto_revoke: number; enabled: number; created_by: string; created_at: string
}

function toPoint(row: PointRow): PermissionPoint {
  return {
    id: row.id, tenantId: row.tenant_id, code: row.code, module: row.module,
    name: row.name || row.description || row.code,
    action: row.action as PermissionPoint['action'], dataScope: row.data_scope as DataScope,
    sensitive: Number(row.sensitive) === 1, description: row.description,
    scopeDimensions: safeJson(row.scope_dimensions || '[]') as ScopeDimension[], fieldScope: safeJson(row.field_scope || '[]'),
    isPreset: Number(row.is_preset) === 1, sortOrder: Number(row.sort_order) || 0,
    hidden: Number(row.hidden) === 1, createdAt: row.created_at,
  }
}

function toGrant(row: GrantRow): ScenarioGrant {
  return {
    id: row.id, tenantId: row.tenant_id, name: row.name, scene: row.scene, industry: row.industry,
    permissionCodes: safeJson(row.permission_codes), role: row.role,
    effectiveFrom: row.effective_from, effectiveTo: row.effective_to,
    autoRevoke: Number(row.auto_revoke) === 1, enabled: Number(row.enabled) === 1,
    createdBy: row.created_by, createdAt: row.created_at,
  }
}

function safeJson(value: string): string[] {
  try {
    const parsed = JSON.parse(value || '[]')
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch { return [] }
}

/** 首次访问写入默认权限点；预设可被删除，删除后不再自动恢复。 */
export async function ensurePermissionPoints(tenantId: string): Promise<PermissionPoint[]> {
  await seedOnce(tenantId, 'points', async () => {
    const now = new Date().toISOString()
    for (const [index, point] of DEFAULT_PERMISSION_POINTS.entries()) {
      await db.execute(
        `INSERT OR IGNORE INTO permission_points(id,tenant_id,code,module,name,action,data_scope,sensitive,scope_dimensions,field_scope,description,is_preset,sort_order,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), tenantId, point.code, point.module, point.name, point.action, point.dataScope,
          point.sensitive ? 1 : 0, JSON.stringify(point.scopeDimensions), JSON.stringify(point.fieldScope),
          point.description, point.preset ? 1 : 0, index, now],
      )
    }
  })
  await seedOnce(tenantId, 'points-extended', async () => {
    const now = new Date().toISOString()
    for (const [index, point] of EXTENDED_PERMISSION_POINTS.entries()) {
      await db.execute(
        `INSERT OR IGNORE INTO permission_points(id,tenant_id,code,module,name,action,data_scope,sensitive,scope_dimensions,field_scope,description,is_preset,sort_order,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), tenantId, point.code, point.module, point.name, point.action, point.dataScope,
          point.sensitive ? 1 : 0, JSON.stringify(point.scopeDimensions), JSON.stringify(point.fieldScope),
          point.description, point.preset ? 1 : 0, 100 + index, now],
      )
    }
  })
  await seedOnce(tenantId, 'points-finance', async () => {
    const now = new Date().toISOString()
    for (const [index, point] of FINANCE_PERMISSION_POINTS.entries()) {
      await db.execute(
        `INSERT OR IGNORE INTO permission_points(id,tenant_id,code,module,name,action,data_scope,sensitive,scope_dimensions,field_scope,description,is_preset,sort_order,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), tenantId, point.code, point.module, point.name, point.action, point.dataScope,
          point.sensitive ? 1 : 0, JSON.stringify(point.scopeDimensions), JSON.stringify(point.fieldScope),
          point.description, point.preset ? 1 : 0, 200 + index, now],
      )
    }
  })
  await seedOnce(tenantId, 'roles-prd', async () => {
    const existing = await db.query<{ role: string }>('SELECT role FROM role_permissions WHERE tenant_id=?', [tenantId])
    const seeded = new Set(existing.map((r) => r.role))
    const now = new Date().toISOString()
    for (const [role, grant] of Object.entries(ROLE_DEFAULT_GRANTS)) {
      if (seeded.has(role)) continue
      for (const code of grant.codes) {
        await db.execute(
          `INSERT OR IGNORE INTO role_permissions(id,tenant_id,role,permission_code,data_scope,scope_names,scope_dimensions,field_scope,created_at)
           VALUES(?,?,?,?,?,?,?,?,?)`,
          [crypto.randomUUID(), tenantId, role, code, grant.dataScope, '[]',
            JSON.stringify(grant.scopeDimensions), JSON.stringify(grant.fieldScope), now],
        )
      }
    }
  })
  return listPermissionPoints(tenantId)
}

export async function listPermissionPoints(tenantId: string): Promise<PermissionPoint[]> {
  const rows = await db.query<PointRow>(
    'SELECT * FROM permission_points WHERE tenant_id=? ORDER BY module,code', [tenantId],
  )
  return rows.map(toPoint)
}

export async function listRolePermissions(tenantId: string): Promise<RolePermission[]> {
  const rows = await db.query<{ role: string; permission_code: string; data_scope: string; scope_names: string; scope_dimensions?: string; field_scope?: string; category_scope?: string }>(
    'SELECT role,permission_code,data_scope,scope_names,scope_dimensions,field_scope,category_scope FROM role_permissions WHERE tenant_id=?', [tenantId],
  )
  return rows.map((row) => ({
    role: row.role, permissionCode: row.permission_code, dataScope: row.data_scope as DataScope,
    scopeNames: safeJson(row.scope_names),
    scopeDimensions: safeJson(row.scope_dimensions || '[]') as ScopeDimension[], fieldScope: safeJson(row.field_scope || '[]'),
    categoryScope: safeJson(row.category_scope || '[]'),
  }))
}

/** 批量设置某角色的权限点（覆盖式），并递增用户 token_version 使旧凭证失效。 */
export async function setRolePermissions(
  actor: AuthUser, role: string, codes: string[], dataScope: DataScope, scopeNames: string[] = [],
  scopeDimensions: ScopeDimension[] = [], fieldScope: string[] = [], categoryScope: string[] = [],
): Promise<RolePermission[]> {
  const tenantId = actor.tenantId
  const points = await listPermissionPoints(tenantId)
  const valid = new Set(points.map((p) => p.code))
  const accepted = [...new Set(codes)].filter((code) => valid.has(code))
  // 指标管理/导出/审批权限决定金额权限：移除后必须同步撤销该角色用户的金额标志。
  const amountGranted = accepted.some((code) => ['metric.manage', 'metric.export', 'metric.approve', 'finance.view', 'finance.manage', 'finance.export', 'finance.approve'].includes(code))
  await db.transaction(async (tx) => {
    await tx.execute('DELETE FROM role_permissions WHERE tenant_id=? AND role=?', [tenantId, role])
    const now = new Date().toISOString()
    for (const code of accepted) {
      await tx.execute(
        `INSERT INTO role_permissions(id,tenant_id,role,permission_code,data_scope,scope_names,scope_dimensions,field_scope,category_scope,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), tenantId, role, code, dataScope, JSON.stringify(scopeNames),
          JSON.stringify(scopeDimensions), JSON.stringify(fieldScope), JSON.stringify(categoryScope), now],
      )
    }
    await tx.execute(
      'UPDATE users SET amount_permission=?, token_version=token_version+1 WHERE tenant_id=? AND role=?',
      [amountGranted ? 1 : 0, tenantId, role],
    )
  })
  await audit(actor, 'role.permissions.set', `${role}/${accepted.length}`)
  return listRolePermissions(tenantId)
}

export async function listScenarioGrants(tenantId: string): Promise<ScenarioGrant[]> {
  const rows = await db.query<GrantRow>(
    'SELECT * FROM scenario_grants WHERE tenant_id=? ORDER BY effective_from DESC', [tenantId],
  )
  return rows.map(toGrant)
}

/** 场景临时授权：保存模板。effectFrom/To 为 ISO 时间。 */
export async function createScenarioGrant(
  actor: AuthUser, input: {
    name: string; scene: string; industry: string; permissionCodes: string[]; role: string
    effectiveFrom: string; effectiveTo: string; autoRevoke: boolean
  },
): Promise<ScenarioGrant> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  // 白名单校验：只接受当前租户已定义的权限码，并统一时间为规范 ISO（字典序比较才正确）
  const validCodes = new Set((await listPermissionPoints(actor.tenantId)).map((p) => p.code))
  const accepted = [...new Set(input.permissionCodes)].filter((c) => validCodes.has(c))
  const normalize = (v: string) => { const t = new Date(v); return Number.isNaN(t.getTime()) ? now : t.toISOString() }
  const effectiveFrom = normalize(input.effectiveFrom)
  const effectiveTo = normalize(input.effectiveTo)
  await db.execute(
    `INSERT INTO scenario_grants(id,tenant_id,name,scene,industry,permission_codes,role,effective_from,effective_to,auto_revoke,enabled,created_by,created_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, actor.tenantId, input.name, input.scene, input.industry, JSON.stringify(accepted),
      input.role, effectiveFrom, effectiveTo, input.autoRevoke ? 1 : 0, 1, actor.id, now],
  )
  await audit(actor, 'scenario.grant.create', `${input.scene}×${input.industry}`)
  return {
    id, tenantId: actor.tenantId, name: input.name, scene: input.scene, industry: input.industry,
    permissionCodes: accepted, role: input.role, effectiveFrom,
    effectiveTo, autoRevoke: input.autoRevoke, enabled: true, createdBy: actor.id, createdAt: now,
  }
}

export async function setScenarioGrantEnabled(actor: AuthUser, id: string, enabled: boolean): Promise<void> {
  await db.execute('UPDATE scenario_grants SET enabled=? WHERE id=? AND tenant_id=?', [enabled ? 1 : 0, id, actor.tenantId])
  await audit(actor, 'scenario.grant.toggle', `${id}/${enabled}`)
}

/** 聚合当前生效的场景授权权限码。供 resolveScope 调用。 */
export async function activeScenarioCodes(tenantId: string, scene?: string, industry?: string): Promise<string[]> {
  const now = new Date().toISOString()
  const rows = await db.query<{ permission_codes: string; scene: string; industry: string }>(
    `SELECT permission_codes,scene,industry FROM scenario_grants
     WHERE tenant_id=? AND enabled=1 AND effective_from<=? AND effective_to>=?`,
    [tenantId, now, now],
  )
  const codes = new Set<string>()
  for (const row of rows) {
    // 指定场景/业态时只取匹配项（空 scene/industry 视为通配）；否则取全部生效授权。
    const sceneMatch = !scene || !row.scene || row.scene === scene || row.scene === '*'
    const industryMatch = !industry || !row.industry || row.industry === industry || row.industry === '*'
    if (!sceneMatch || !industryMatch) continue
    for (const code of safeJson(row.permission_codes)) codes.add(code)
  }
  return [...codes]
}

/** 有效权限聚合入口：角色绑定 + 场景临时授权。 */
export async function effectivePermissions(
  tenantId: string, role: string, scene?: string, industry?: string,
): Promise<EffectivePermission> {
  const [roleRows, scenarioCodes] = await Promise.all([
    db.query<{ permission_code: string; data_scope: string }>(
      'SELECT permission_code,data_scope FROM role_permissions WHERE tenant_id=? AND role=?', [tenantId, role],
    ),
    activeScenarioCodes(tenantId, scene, industry),
  ])
  const defined = new Set((await listPermissionPoints(tenantId)).map((p) => p.code))
  const codes = new Set([...roleRows.map((r) => r.permission_code), ...scenarioCodes].filter((c) => defined.has(c)))
  let dataScope: DataScope = 'own'
  for (const row of roleRows) {
    if (DATA_SCOPE_RANK[row.data_scope as DataScope] > DATA_SCOPE_RANK[dataScope]) dataScope = row.data_scope as DataScope
  }
  const amountPermission = ['metric.view', 'metric.manage', 'metric.export', 'metric.approve', 'finance.view', 'finance.manage', 'finance.export', 'finance.approve'].some((c) => codes.has(c))
  return { codes: [...codes], dataScope, locationIds: [], allLocations: dataScope === 'all', amountPermission }
}


import { db } from '../../db'
import { audit } from '../audit/auditService'
import { recordEvent } from '../memory/behaviorEventService'
import type { AuthUser } from '../../middleware/auth'
import {
  PRESET_ROLES,
  type PermissionPoint, type RoleConfig, type PermissionAction, type DataScope, type ScopeDimension,
} from './permissionTypes'
import { listPermissionPoints } from './permissionService'
import { seedOnce } from './seedState'

interface PointRow {
  id: string; tenant_id: string; code: string; module: string; name: string; action: string
  data_scope: string; sensitive: number; description: string; created_at: string
  is_preset: number; sort_order: number; hidden: number
}
interface RoleConfigRow {
  id: string; tenant_id: string; role: string; is_preset: number; sort_order: number
  hidden: number; description: string; created_at: string; updated_at: string
}

function toRoleConfig(row: RoleConfigRow): RoleConfig {
  return {
    id: row.id, tenantId: row.tenant_id, role: row.role, isPreset: Number(row.is_preset) === 1,
    order: Number(row.sort_order) || 0, hidden: Number(row.hidden) === 1,
    description: row.description, createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

/** 首次访问写入轻量预设角色；预设可被删除，删除后不再自动恢复。 */
export async function listRoleConfigs(tenantId: string): Promise<RoleConfig[]> {
  await seedOnce(tenantId, 'roles', async () => {
    const now = new Date().toISOString()
    for (const [index, role] of PRESET_ROLES.entries()) {
      await db.execute(
        `INSERT OR IGNORE INTO org_role_configs(id,tenant_id,role,is_preset,sort_order,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?)`,
        [crypto.randomUUID(), tenantId, role, 1, index, now, now],
      )
    }
  })
  const rows = await db.query<RoleConfigRow>(
    'SELECT * FROM org_role_configs WHERE tenant_id=? ORDER BY sort_order,created_at', [tenantId],
  )
  return rows.map(toRoleConfig)
}

/** 新增或改名角色配置；预设角色可改名展示描述但不可删除。 */
export async function saveRoleConfig(
  actor: AuthUser, input: { id?: string; role: string; description?: string; hidden?: boolean; order?: number },
): Promise<RoleConfig> {
  const now = new Date().toISOString()
  const existing = input.id
    ? (await db.query<RoleConfigRow>('SELECT * FROM org_role_configs WHERE id=? AND tenant_id=?', [input.id, actor.tenantId]))[0]
    : undefined
  if (existing) {
    await db.execute(
      'UPDATE org_role_configs SET role=?,description=?,hidden=?,sort_order=?,updated_at=? WHERE id=? AND tenant_id=?',
      [input.role, input.description ?? existing.description, input.hidden ? 1 : 0,
        input.order ?? existing.sort_order, now, existing.id, actor.tenantId],
    )
    await audit(actor, 'role.config.update', input.role)
    void recordEvent(actor, 'role.config.change', existing.id, { summary: `调整角色「${input.role}」配置` })
    const row = (await db.query<RoleConfigRow>('SELECT * FROM org_role_configs WHERE id=?', [existing.id]))[0]
    return toRoleConfig(row)
  }
  const id = crypto.randomUUID()
  await db.execute(
    `INSERT INTO org_role_configs(id,tenant_id,role,is_preset,sort_order,hidden,description,created_at,updated_at)
     VALUES(?,?,?,0,?,?,?,?,?)`,
    [id, actor.tenantId, input.role, input.order ?? 999, input.hidden ? 1 : 0, input.description ?? '', now, now],
  )
  await audit(actor, 'role.config.create', input.role)
  void recordEvent(actor, 'role.config.change', id, { summary: `新增角色「${input.role}」` })
  return (await listRoleConfigs(actor.tenantId)).find((r) => r.id === id)!
}

/** 删除角色配置；所有角色（含预设）均可删除。 */
export async function deleteRoleConfig(actor: AuthUser, id: string): Promise<void> {
  const row = (await db.query<RoleConfigRow>('SELECT * FROM org_role_configs WHERE id=? AND tenant_id=?', [id, actor.tenantId]))[0]
  if (!row) { throw new Error('角色不存在') }
  await db.execute('DELETE FROM org_role_configs WHERE id=? AND tenant_id=?', [id, actor.tenantId])
  await audit(actor, 'role.config.delete', row.role)
  void recordEvent(actor, 'role.config.change', id, { summary: `删除角色「${row.role}」` })
}

/** 批量更新角色排序与隐藏状态。 */
export async function reorderRoleConfigs(
  actor: AuthUser, items: Array<{ id: string; order: number; hidden: boolean }>,
): Promise<RoleConfig[]> {
  await db.transaction(async (tx) => {
    const now = new Date().toISOString()
    for (const item of items) {
      await tx.execute('UPDATE org_role_configs SET sort_order=?,hidden=?,updated_at=? WHERE id=? AND tenant_id=?',
        [item.order, item.hidden ? 1 : 0, now, item.id, actor.tenantId])
    }
  })
  await audit(actor, 'role.config.reorder', `${items.length}`)
  void recordEvent(actor, 'role.config.change', 'reorder', { summary: `调整角色排序/隐藏共 ${items.length} 项` })
  return listRoleConfigs(actor.tenantId)
}

/** 新增自定义权限点；code 与租户内冲突时拒绝。 */
export async function savePermissionPoint(
  actor: AuthUser, input: { id?: string; code: string; module: string; name: string; action: PermissionAction; dataScope: DataScope; sensitive?: boolean; description?: string; scopeDimensions?: ScopeDimension[]; fieldScope?: string[] },
): Promise<PermissionPoint> {
  const now = new Date().toISOString()
  const existing = input.id
    ? (await db.query<PointRow>('SELECT * FROM permission_points WHERE id=? AND tenant_id=?', [input.id, actor.tenantId]))[0]
    : undefined
  if (existing) {
    await db.execute(
      `UPDATE permission_points SET module=?,name=?,action=?,data_scope=?,sensitive=?,scope_dimensions=?,field_scope=?,description=? WHERE id=? AND tenant_id=?`,
      [input.module, input.name, input.action, input.dataScope, input.sensitive ? 1 : 0,
        JSON.stringify(input.scopeDimensions ?? []), JSON.stringify(input.fieldScope ?? []),
        input.description ?? '', existing.id, actor.tenantId],
    )
    await audit(actor, 'permission.point.update', input.code)
    void recordEvent(actor, 'permission.config', existing.id, { summary: `调整权限「${input.name}」配置` })
    return (await listPermissionPoints(actor.tenantId)).find((p) => p.id === existing.id)!
  }
  const dup = await db.query<{ id: string }>('SELECT id FROM permission_points WHERE tenant_id=? AND code=?', [actor.tenantId, input.code])
  if (dup.length) { throw new Error('权限标识已存在') }
  const id = crypto.randomUUID()
  const maxOrder = (await db.query<{ m: number }>('SELECT COALESCE(MAX(sort_order),0) AS m FROM permission_points WHERE tenant_id=?', [actor.tenantId]))[0]?.m || 0
  await db.execute(
    `INSERT INTO permission_points(id,tenant_id,code,module,name,action,data_scope,sensitive,scope_dimensions,field_scope,description,is_preset,sort_order,created_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,0,?,?)`,
    [id, actor.tenantId, input.code, input.module, input.name, input.action, input.dataScope,
      input.sensitive ? 1 : 0, JSON.stringify(input.scopeDimensions ?? []), JSON.stringify(input.fieldScope ?? []),
      input.description ?? '', maxOrder + 1, now],
  )
  await audit(actor, 'permission.point.create', input.code)
  void recordEvent(actor, 'permission.config', id, { summary: `新增权限「${input.name}」` })
  return (await listPermissionPoints(actor.tenantId)).find((p) => p.id === id)!
}

/** 删除权限点；所有权限（含预设）均可删除。 */
export async function deletePermissionPoint(actor: AuthUser, id: string): Promise<void> {
  const row = (await db.query<PointRow>('SELECT * FROM permission_points WHERE id=? AND tenant_id=?', [id, actor.tenantId]))[0]
  if (!row) { throw new Error('权限点不存在') }
  const stripCode = (json: string) => {
    try { const arr = JSON.parse(json || '[]') as string[]; return JSON.stringify(arr.filter((c) => c !== row.code)) }
    catch { return '[]' }
  }
  await db.transaction(async (tx) => {
    await tx.execute('DELETE FROM role_permissions WHERE tenant_id=? AND permission_code=?', [actor.tenantId, row.code])
    // 场景授权与节点赋权以 JSON 存码，删除权限点时必须同步剔除，避免已删权限仍生效
    const grants = await tx.query<{ id: string; permission_codes: string }>(
      'SELECT id,permission_codes FROM scenario_grants WHERE tenant_id=? AND permission_codes LIKE ?', [actor.tenantId, `%${row.code}%`])
    for (const g of grants) await tx.execute('UPDATE scenario_grants SET permission_codes=? WHERE id=?', [stripCode(g.permission_codes), g.id])
    const assignees = await tx.query<{ id: string; permission_codes: string }>(
      'SELECT id,permission_codes FROM node_assignees WHERE tenant_id=? AND permission_codes LIKE ?', [actor.tenantId, `%${row.code}%`])
    for (const a of assignees) await tx.execute('UPDATE node_assignees SET permission_codes=? WHERE id=?', [stripCode(a.permission_codes), a.id])
    await tx.execute('DELETE FROM permission_points WHERE id=? AND tenant_id=?', [id, actor.tenantId])
  })
  await audit(actor, 'permission.point.delete', row.code)
  void recordEvent(actor, 'permission.config', id, { summary: `删除权限「${row.name}」` })
}

/** 批量更新权限点排序与隐藏状态。 */
export async function reorderPermissionPoints(
  actor: AuthUser, items: Array<{ id: string; order: number; hidden: boolean }>,
): Promise<PermissionPoint[]> {
  await db.transaction(async (tx) => {
    for (const item of items) {
      await tx.execute('UPDATE permission_points SET sort_order=?,hidden=? WHERE id=? AND tenant_id=?',
        [item.order, item.hidden ? 1 : 0, item.id, actor.tenantId])
    }
  })
  await audit(actor, 'permission.point.reorder', `${items.length}`)
  void recordEvent(actor, 'permission.config', 'reorder', { summary: `调整权限点排序/隐藏共 ${items.length} 项` })
  return listPermissionPoints(actor.tenantId)
}

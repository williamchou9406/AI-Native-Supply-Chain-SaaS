import { db, type DbAdapter } from '../../db'
import { bootstrapOrgTree } from './orgBootstrapService'
import { audit } from '../audit/auditService'
import { recordEvent } from '../memory/behaviorEventService'
import type { AuthUser } from '../../middleware/auth'
import { createConfirmation, consumeConfirmation, peekConfirmation } from '../agent/confirmationService'
import {
  DATA_SCOPE_RANK, ROLE_DEFAULT_GRANTS,
  type DataScope, type OrgNodeKind, type OrgNodeSource, type OrgTreeNode, type ScopeDimension,
  type NodeAssignee, type HierarchyCheck,
} from './permissionTypes'

interface NodeRow {
  id: string; tenant_id: string; parent_id: string | null; kind: string; name: string
  sort_order: number; hidden: number; source: string; external_id: string; location_id: string
  created_at: string; updated_at: string
}
interface AssigneeRow {
  id: string; tenant_id: string; node_id: string; user_id: string; is_primary: number
  role: string; data_scope: string; scope_names: string; permission_codes: string
  created_at: string; updated_at: string; user_name?: string
  scope_dimensions?: string; field_scope?: string
}

const CONFIRM_ACTION = 'hierarchy_equal_confirm' as const

function toNode(row: NodeRow): OrgTreeNode {
  return {
    id: row.id, tenantId: row.tenant_id, parentId: row.parent_id,
    kind: row.kind as OrgNodeKind, name: row.name, order: Number(row.sort_order) || 0,
    hidden: Number(row.hidden) === 1, source: row.source as OrgNodeSource,
    externalId: row.external_id || '', locationId: row.location_id || '',
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

function toAssignee(row: AssigneeRow): NodeAssignee {
  return {
    id: row.id, tenantId: row.tenant_id, nodeId: row.node_id, userId: row.user_id,
    userName: row.user_name || row.user_id, primary: Number(row.is_primary) === 1,
    role: row.role, dataScope: row.data_scope as DataScope,
    scopeNames: parseArray(row.scope_names), permissionCodes: parseArray(row.permission_codes),
    scopeDimensions: parseArray(row.scope_dimensions || '[]') as ScopeDimension[], fieldScope: parseArray(row.field_scope || '[]'),
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

function parseArray(value: string): string[] {
  try { const parsed = JSON.parse(value || '[]'); return Array.isArray(parsed) ? parsed.map(String) : [] }
  catch { return [] }
}

function assertEditable(row: NodeRow) {
  if (row.source === 'oa') throw new Error('OA 同步来源的组织节点请在第三方系统修改，本系统仅支持赋权')
}

/** 加载整棵组织树与全部负责人（两次查询，避免逐层递归）。空树时按现有场地/账号初始化一棵轻量示例树。 */
export async function listOrgTree(actor: AuthUser): Promise<{ nodes: OrgTreeNode[]; assignees: NodeAssignee[]; locations: Array<{ id: string; name: string; type: string }> }> {
  const tenantId = actor.tenantId
  const locations = await db.query<{ id: string; name: string; type: string }>(
    'SELECT id,name,type FROM locations WHERE tenant_id=? ORDER BY type,name', [tenantId],
  )
  let nodeRows = await db.query<NodeRow>('SELECT * FROM org_nodes WHERE tenant_id=? ORDER BY sort_order,created_at', [tenantId])
  if (!nodeRows.length) await bootstrapOrgTree(actor, locations)
  nodeRows = await db.query<NodeRow>('SELECT * FROM org_nodes WHERE tenant_id=? ORDER BY sort_order,created_at', [tenantId])
  const assigneeRows = await db.query<AssigneeRow>(
    `SELECT a.*, u.name AS user_name FROM node_assignees a
     LEFT JOIN users u ON u.id=a.user_id AND u.tenant_id=a.tenant_id
     WHERE a.tenant_id=?`, [tenantId],
  )
  return { nodes: nodeRows.map(toNode), assignees: assigneeRows.map(toAssignee), locations }
}

export async function saveOrgNode(actor: AuthUser, input: {
  id?: string; parentId?: string | null; kind: OrgNodeKind; name: string
  order?: number; hidden?: boolean; locationId?: string; source?: OrgNodeSource; externalId?: string
}): Promise<OrgTreeNode> {
  const now = new Date().toISOString()
  if (input.id) {
    const existing = (await db.query<NodeRow>('SELECT * FROM org_nodes WHERE id=? AND tenant_id=?', [input.id, actor.tenantId]))[0]
    if (!existing) throw new Error('组织节点不存在')
    assertEditable(existing)
    if (input.parentId === input.id) throw new Error('节点不能挂到自身之下')
    await db.execute(
      `UPDATE org_nodes SET parent_id=?,kind=?,name=?,sort_order=?,hidden=?,location_id=?,updated_at=? WHERE id=? AND tenant_id=?`,
      [input.parentId ?? null, input.kind, input.name, input.order ?? existing.sort_order,
        input.hidden ? 1 : 0, input.locationId ?? existing.location_id, now, input.id, actor.tenantId],
    )
    await audit(actor, 'org.node.update', input.name)
    void recordEvent(actor, 'org.node.move', input.id, { summary: `调整组织节点「${input.name}」`, kind: input.kind })
    return toNode((await db.query<NodeRow>('SELECT * FROM org_nodes WHERE id=?', [input.id]))[0])
  }
  const id = crypto.randomUUID()
  await db.execute(
    `INSERT INTO org_nodes(id,tenant_id,parent_id,kind,name,sort_order,hidden,source,external_id,location_id,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, actor.tenantId, input.parentId ?? null, input.kind, input.name, input.order ?? 0,
      input.hidden ? 1 : 0, input.source ?? 'standard', input.externalId ?? '', input.locationId ?? '', now, now],
  )
  await audit(actor, 'org.node.create', input.name)
  void recordEvent(actor, 'org.node.create', id, { summary: `新增组织节点「${input.name}」`, kind: input.kind })
  return toNode((await db.query<NodeRow>('SELECT * FROM org_nodes WHERE id=?', [id]))[0])
}

export async function deleteOrgNode(actor: AuthUser, id: string): Promise<void> {
  const rows = await db.query<NodeRow>('SELECT * FROM org_nodes WHERE tenant_id=?', [actor.tenantId])
  const target = rows.find((r) => r.id === id)
  if (!target) throw new Error('组织节点不存在')
  assertEditable(target)
  // 根/决策层是组织锚点，删除会连带清空全公司赋权，禁止删除
  if (target.kind === 'decision' || !target.parent_id) throw new Error('不可删除根/决策层节点')
  const removed = new Set<string>([id])
  let changed = true
  while (changed) {
    changed = false
    for (const row of rows) {
      if (row.parent_id && removed.has(row.parent_id) && !removed.has(row.id)) { removed.add(row.id); changed = true }
    }
  }
  const ids = [...removed]
  await db.transaction(async (tx) => {
    for (const nodeId of ids) {
      await tx.execute('DELETE FROM node_assignees WHERE tenant_id=? AND node_id=?', [actor.tenantId, nodeId])
      await tx.execute('DELETE FROM org_nodes WHERE tenant_id=? AND id=?', [actor.tenantId, nodeId])
    }
  })
  await audit(actor, 'org.node.delete', target.name)
  void recordEvent(actor, 'org.node.delete', id, { summary: `删除组织节点「${target.name}」及其子节点` })
}

/** 找到节点向上最近的一主负责人作为"上级权限"比较基准。 */
async function findSuperior(tenantId: string, nodeId: string, store: DbAdapter = db): Promise<{ userId: string; name: string; dataScope: DataScope; permissionCodes: string[]; scopeDimensions: ScopeDimension[]; fieldScope: string[] } | null> {
  const nodes = await store.query<{ id: string; parent_id: string | null }>('SELECT id,parent_id FROM org_nodes WHERE tenant_id=?', [tenantId])
  const byId = new Map(nodes.map((n) => [n.id, n]))
  let cursor = byId.get(nodeId)?.parent_id ?? null
  const visited = new Set<string>()
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor)
    const rows = await store.query<AssigneeRow>(
      `SELECT a.*,u.name AS user_name FROM node_assignees a
       LEFT JOIN users u ON u.id=a.user_id AND u.tenant_id=a.tenant_id
       WHERE a.tenant_id=? AND a.node_id=? AND a.is_primary=1`, [tenantId, cursor],
    )
    if (rows[0]) {
      const r = rows[0]
      return { userId: r.user_id, name: r.user_name || r.user_id, dataScope: r.data_scope as DataScope,
        permissionCodes: parseArray(r.permission_codes),
        scopeDimensions: parseArray(r.scope_dimensions || '[]') as ScopeDimension[], fieldScope: parseArray(r.field_scope || '[]') }
    }
    cursor = byId.get(cursor)?.parent_id ?? null
  }
  return null
}

export function compareHierarchy(
  proposedScope: DataScope, proposedCodes: string[],
  superior: { dataScope: DataScope; permissionCodes: string[]; userId?: string; name?: string; scopeDimensions?: ScopeDimension[]; fieldScope?: string[] } | null,
  proposedFields: { scopeDimensions?: ScopeDimension[]; fieldScope?: string[] } = {},
): HierarchyCheck {
  if (!superior) return { allowed: true, needsConfirm: false }
  const superiorRank = DATA_SCOPE_RANK[superior.dataScope] ?? 0
  const rank = DATA_SCOPE_RANK[proposedScope] ?? 0
  const superiorSet = new Set(superior.permissionCodes)
  const proposedSet = new Set(proposedCodes)
  const codesSubset = [...proposedSet].every((code) => superiorSet.has(code))
  // 敏感字段与数据维度同样不得超出上级，防止静默下放敏感授权
  const superiorDims = new Set(superior.scopeDimensions || [])
  const proposedDims = proposedFields.scopeDimensions || []
  const dimsSubset = proposedDims.every((d) => superiorDims.has(d))
  const superiorFields = new Set(superior.fieldScope || [])
  const proposedFieldList = proposedFields.fieldScope || []
  const fieldsSubset = proposedFieldList.every((f) => superiorFields.has(f))
  if (rank > superiorRank || !codesSubset || !dimsSubset || !fieldsSubset) {
    return { allowed: false, needsConfirm: false, reason: '下级数据范围、权限点、数据维度或敏感字段不得超出上级', superiorUserId: superior.userId, superiorName: superior.name }
  }
  const strictlySmaller = rank < superiorRank || proposedSet.size < superiorSet.size
  if (!strictlySmaller) {
    return { allowed: false, needsConfirm: true, reason: '下级权限等于上级，需上级管理者授权确认', superiorUserId: superior.userId, superiorName: superior.name }
  }
  return { allowed: true, needsConfirm: false, superiorUserId: superior.userId, superiorName: superior.name }
}

export async function checkHierarchy(tenantId: string, nodeId: string, dataScope: DataScope, permissionCodes: string[],
  proposedFields: { scopeDimensions?: ScopeDimension[]; fieldScope?: string[] } = {}, store: DbAdapter = db): Promise<HierarchyCheck> {
  return compareHierarchy(dataScope, permissionCodes, await findSuperior(tenantId, nodeId, store), proposedFields)
}

async function writeAssignee(store: DbAdapter, tenantId: string, nodeId: string, item: {
  userId: string; primary: boolean; role: string; dataScope: DataScope; scopeNames: string[]; permissionCodes: string[]
  scopeDimensions?: ScopeDimension[]; fieldScope?: string[]
}) {
  const now = new Date().toISOString()
  if (item.primary) {
    await store.execute('UPDATE node_assignees SET is_primary=0,updated_at=? WHERE tenant_id=? AND node_id=?', [now, tenantId, nodeId])
  }
  const existing = (await store.query<{ id: string }>('SELECT id FROM node_assignees WHERE tenant_id=? AND node_id=? AND user_id=?', [tenantId, nodeId, item.userId]))[0]
  if (existing) {
    await store.execute(
      `UPDATE node_assignees SET is_primary=?,role=?,data_scope=?,scope_names=?,scope_dimensions=?,field_scope=?,permission_codes=?,updated_at=? WHERE id=? AND tenant_id=?`,
      [item.primary ? 1 : 0, item.role, item.dataScope, JSON.stringify(item.scopeNames),
        JSON.stringify(item.scopeDimensions ?? []), JSON.stringify(item.fieldScope ?? []),
        JSON.stringify(item.permissionCodes), now, existing.id, tenantId],
    )
  } else {
    await store.execute(
      `INSERT INTO node_assignees(id,tenant_id,node_id,user_id,is_primary,role,data_scope,scope_names,scope_dimensions,field_scope,permission_codes,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [crypto.randomUUID(), tenantId, nodeId, item.userId, item.primary ? 1 : 0, item.role, item.dataScope,
        JSON.stringify(item.scopeNames), JSON.stringify(item.scopeDimensions ?? []),
        JSON.stringify(item.fieldScope ?? []), JSON.stringify(item.permissionCodes), now, now],
    )
  }
  await store.execute('UPDATE users SET token_version=token_version+1 WHERE id=? AND tenant_id=?', [item.userId, tenantId])
}

/**
 * 操作者权限上限校验（fail-closed 纵深防御）：非系统管理员不得赋予超出自身角色默认权限的任何授权，
 * 防止「自建根节点 + 无上级即放行」的提权链。系统管理员可授予其角色默认范围内的权限。
 */
function assertWithinActorAuthority(actor: AuthUser, node: NodeRow, item: {
  userId: string; dataScope: DataScope; permissionCodes: string[]
  scopeDimensions?: ScopeDimension[]; fieldScope?: string[]
}) {
  if (actor.role === '系统管理员') return
  // 无上级节点（根/决策层）的赋权只能由系统管理员执行，避免自造根节点自我提权。
  if (!node.parent_id) throw new Error('根/决策层节点赋权仅系统管理员可执行')
  const grant = ROLE_DEFAULT_GRANTS[actor.role]
  if (!grant) throw new Error('当前角色无权执行赋权操作')
  const actorRank = DATA_SCOPE_RANK[grant.dataScope] ?? 0
  if ((DATA_SCOPE_RANK[item.dataScope] ?? 0) > actorRank) throw new Error('数据范围不得超出操作者自身权限')
  const allowedCodes = new Set(grant.codes)
  const extraCodes = item.permissionCodes.filter((code) => !allowedCodes.has(code))
  if (extraCodes.length) throw new Error(`权限点不得超出操作者自身权限：${extraCodes.join('、')}`)
  const allowedDims = new Set(grant.scopeDimensions)
  const extraDims = (item.scopeDimensions || []).filter((d) => !allowedDims.has(d))
  if (extraDims.length) throw new Error('数据维度不得超出操作者自身权限')
  const allowedFields = new Set(grant.fieldScope)
  const extraFields = (item.fieldScope || []).filter((f) => !allowedFields.has(f))
  if (extraFields.length) throw new Error('敏感字段不得超出操作者自身权限')
}

/** 批量赋权：整批先做层级校验，全部通过才在单事务写入；等于上级的项生成确认令牌交 superior 消费。 */
export async function assignNodeAssignees(actor: AuthUser, nodeId: string, items: Array<{
  userId: string; primary: boolean; role: string; dataScope: DataScope; scopeNames: string[]; permissionCodes: string[]
  scopeDimensions?: ScopeDimension[]; fieldScope?: string[]
}>): Promise<{ applied: number; needsConfirm: Array<{ userId: string; token: string; superiorName: string }> }> {
  const node = (await db.query<NodeRow>('SELECT * FROM org_nodes WHERE id=? AND tenant_id=?', [nodeId, actor.tenantId]))[0]
  if (!node) throw new Error('组织节点不存在')
  for (const item of items) assertWithinActorAuthority(actor, node, item)
  const checks = await Promise.all(items.map((item) => checkHierarchy(actor.tenantId, nodeId, item.dataScope, item.permissionCodes,
    { scopeDimensions: item.scopeDimensions, fieldScope: item.fieldScope })))
  const denied = checks.findIndex((c) => !c.allowed && !c.needsConfirm)
  if (denied >= 0) throw new Error(checks[denied].reason || '层级权限校验未通过')

  const needsConfirm: Array<{ userId: string; token: string; superiorName: string }> = []
  for (const [index, check] of checks.entries()) {
    if (!check.needsConfirm) continue
    const item = items[index]
    const superior = await findSuperior(actor.tenantId, nodeId)
    const snapshot = { nodeId, userId: item.userId, primary: item.primary, role: item.role, dataScope: item.dataScope,
      scopeNames: item.scopeNames, permissionCodes: item.permissionCodes,
      scopeDimensions: item.scopeDimensions ?? [], fieldScope: item.fieldScope ?? [],
      superiorUserId: superior?.userId }
    const confirmation = await createConfirmation({ tenantId: actor.tenantId, id: superior?.userId || actor.id }, {
      title: '上级权限确认',
      message: `${actor.name} 尝试将「${item.userId}」的权限设置为与上级相同，请确认是否授权`,
      argsSummary: `${item.role} · ${item.dataScope} · ${item.permissionCodes.length}项权限`,
      action: CONFIRM_ACTION,
      data: snapshot,
    })
    needsConfirm.push({ userId: item.userId, token: confirmation.id, superiorName: superior?.name || '上级管理者' })
  }

  const applicable = items.filter((_, index) => !checks[index].needsConfirm)
  await db.transaction(async (tx) => {
    for (const item of applicable) await writeAssignee(tx, actor.tenantId, nodeId, item)
  })
  await audit(actor, 'org.assignee.batch', `${nodeId}/${applicable.length}`)
  void recordEvent(actor, 'org.assignee.set', nodeId, { summary: `拖拽赋权 ${applicable.length} 人`, count: applicable.length, primary: items.filter((i) => i.primary).length })
  return { applied: applicable.length, needsConfirm }
}

/** 上级管理者消费确认令牌：执行前重新校验实时层级，防止旧令牌在层级变更后越权。 */
export async function confirmEqualAssignment(actor: AuthUser, token: string): Promise<{ applied: number }> {
  const payload = await peekConfirmation(actor, token)
  if (!payload || payload.action !== CONFIRM_ACTION) throw new Error('确认令牌无效或已过期')
  const data = payload.data as {
    nodeId: string; userId: string; primary?: boolean; role: string; dataScope: DataScope; scopeNames: string[]; permissionCodes: string[]
    scopeDimensions?: ScopeDimension[]; fieldScope?: string[]; superiorUserId?: string
  }
  const live = await checkHierarchy(actor.tenantId, data.nodeId, data.dataScope, data.permissionCodes,
    { scopeDimensions: data.scopeDimensions, fieldScope: data.fieldScope })
  if (!live.needsConfirm || live.superiorUserId !== actor.id) throw new Error('层级关系已变化，请让下级重新发起申请')
  const consumed = await consumeConfirmation(actor, token, payload)
  if (!consumed) throw new Error('确认令牌已被使用')
  await db.transaction(async (tx) => {
    await writeAssignee(tx, actor.tenantId, data.nodeId, { userId: data.userId, primary: Boolean(data.primary), role: data.role,
      dataScope: data.dataScope, scopeNames: data.scopeNames, permissionCodes: data.permissionCodes,
      scopeDimensions: data.scopeDimensions, fieldScope: data.fieldScope })
  })
  await audit(actor, 'org.assignee.confirm', `${data.nodeId}/${data.userId}`)
  void recordEvent(actor, 'hierarchy.confirm', data.nodeId, { summary: `上级确认同级权限授权：${data.userId}` })
  return { applied: 1 }
}

export async function removeAssignee(actor: AuthUser, id: string): Promise<void> {
  const row = (await db.query<AssigneeRow>('SELECT * FROM node_assignees WHERE id=? AND tenant_id=?', [id, actor.tenantId]))[0]
  if (!row) throw new Error('负责人不存在')
  await db.execute('DELETE FROM node_assignees WHERE id=? AND tenant_id=?', [id, actor.tenantId])
  await audit(actor, 'org.assignee.remove', row.user_id)
  void recordEvent(actor, 'org.assignee.remove', row.node_id, { summary: `移除节点负责人：${row.user_id}` })
}

/** 点击组织中的人员时，汇总其所有角色、权限、管辖范围与所属节点。 */
export async function getUserOrgDetail(tenantId: string, userId: string): Promise<{
  userId: string; userName: string;   nodes: Array<{ nodeId: string; nodeName: string; primary: boolean; role: string; dataScope: DataScope; scopeNames: string[]; permissionCodes: string[]; scopeDimensions: ScopeDimension[]; fieldScope: string[] }>
}> {
  const rows = await db.query<AssigneeRow & { node_name: string; user_name: string }>(
    `SELECT a.*, n.name AS node_name, u.name AS user_name FROM node_assignees a
     LEFT JOIN org_nodes n ON n.id=a.node_id AND n.tenant_id=a.tenant_id
     LEFT JOIN users u ON u.id=a.user_id AND u.tenant_id=a.tenant_id
     WHERE a.tenant_id=? AND a.user_id=?`, [tenantId, userId],
  )
  // 即使该人员尚未被赋权，也必须返回真实姓名而非 userId（hash）
  const userRow = (await db.query<{ name: string }>('SELECT name FROM users WHERE id=? AND tenant_id=?', [userId, tenantId]))[0]
  return {
    userId, userName: rows[0]?.user_name || userRow?.name || userId,
    nodes: rows.map((r) => ({ nodeId: r.node_id, nodeName: r.node_name || r.node_id,
      primary: Number(r.is_primary) === 1, role: r.role, dataScope: r.data_scope as DataScope,
      scopeNames: parseArray(r.scope_names), permissionCodes: parseArray(r.permission_codes),
      scopeDimensions: parseArray(r.scope_dimensions || '[]') as ScopeDimension[], fieldScope: parseArray(r.field_scope || '[]') })),
  }
}


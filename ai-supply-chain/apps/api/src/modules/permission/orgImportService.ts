import { db, type DbAdapter } from '../../db'
import { audit } from '../audit/auditService'
import { recordEvent } from '../memory/behaviorEventService'
import type { AuthUser } from '../../middleware/auth'
import { ROLE_DEFAULT_GRANTS, type DataScope, type OrgNodeKind, type PermissionPoint, type ScopeDimension } from './permissionTypes'
import { listPermissionPoints } from './permissionService'
import { checkHierarchy } from './orgHierarchyService'

export interface OrgImportRow {
  上级节点: string
  节点名称: string
  节点类型: string
  用户账号: string
  姓名?: string
  角色: string
  主副: string
  数据范围: string
  可见场地: string
  权限点?: string
}

export interface ImportResult {
  accepted: number
  rejected: number
  errors: Array<{ row: number; reason: string }>
  applied?: boolean
}

export interface OrgImportPreviewRow {
  row: number
  parentName: string
  nodeName: string
  nodeType: string
  userAccount: string
  userName: string
  role: string
  primary: boolean
  dataScope: string
  scopeNames: string[]
  permissionCodes: string[]
  permissionNames: string[]
  isNewNode: boolean
  isNewAssignment: boolean
}

export interface OrgImportPreview {
  totalRows: number
  validRows: number
  newNodes: string[]
  linkedUsers: number
  errors: Array<{ row: number; reason: string }>
  rows: OrgImportPreviewRow[]
}

/** 导入模板 / 导出清单统一列顺序（与 OrgImportRow 字段一一对应）。 */
export const ORG_IMPORT_HEADERS = [
  '上级节点', '节点名称', '节点类型', '用户账号', '角色', '主副', '数据范围', '可见场地', '权限点',
] as const

const KIND_LABELS: Record<string, OrgNodeKind> = {
  决策层: 'decision', 部门: 'department', 大区: 'region', 区域: 'region',
  城市: 'city', 门店: 'store', 仓库: 'store',
  decision: 'decision', department: 'department', region: 'region', city: 'city', store: 'store',
}
const KIND_BACK: Record<string, string> = { decision: '决策层', department: '部门', region: '大区', city: '城市', store: '门店' }
const SCOPE_LABELS: Record<string, DataScope> = {
  本岗: 'own', 本店: 'store', 门店: 'store', 本市: 'city', 城市: 'city', 全部: 'all', 全租户: 'all',
  own: 'own', store: 'store', city: 'city', all: 'all',
}
const SCOPE_BACK: Record<DataScope, string> = { own: '本岗', store: '本店', city: '本市', all: '全部' }
const PRIMARY_VALUES = ['主', '副', 'primary', 'deputy', '是', '否']
const SPECIAL_ROLES = ['供应链计划', '仓库主管']

function normalizeScope(value: string): DataScope | null { return SCOPE_LABELS[value?.trim()] || null }
function normalizeKind(value: string): OrgNodeKind | null { return KIND_LABELS[value?.trim()] || null }
function splitList(value: string): string[] { return String(value || '').split(/[,，|、;；\s]+/).map((s) => s.trim()).filter(Boolean) }

/** 权限点既支持中文名称，也支持权限标识（code），忽略大小写。 */
export function resolvePermissionTokens(tokens: string[], points: PermissionPoint[]): { codes: string[]; unknown: string[] } {
  const byCode = new Map(points.map((p) => [p.code.toLowerCase(), p.code]))
  const byName = new Map(points.map((p) => [p.name.trim().toLowerCase(), p.code]))
  const codes: string[] = []
  const unknown: string[] = []
  for (const token of tokens) {
    const key = token.trim().toLowerCase()
    if (!key) continue
    const code = byCode.get(key) || byName.get(key)
    if (!code) { if (!unknown.includes(token)) unknown.push(token); continue }
    if (!codes.includes(code)) codes.push(code)
  }
  return { codes, unknown }
}

export function resolvePermissionList(value: string, points: PermissionPoint[]): { codes: string[]; unknown: string[] } {
  return resolvePermissionTokens(splitList(value), points)
}

/** 校验组织/人员 Excel 行（纯字段级，不访问数据库）。保持向后兼容。 */
export function validateOrgRows(rows: OrgImportRow[]): { accepted: OrgImportRow[]; errors: ImportResult['errors'] } {
  const accepted: OrgImportRow[] = []
  const errors: ImportResult['errors'] = []
  rows.forEach((row, index) => {
    const reasons: string[] = []
    if (!row.节点名称?.trim()) reasons.push('节点名称不能为空')
    if (!normalizeKind(row.节点类型 || '门店')) reasons.push('节点类型无效')
    if (!normalizeScope(row.数据范围 || 'store')) reasons.push('数据范围无效')
    if (row.主副 && !PRIMARY_VALUES.includes(row.主副.trim())) reasons.push('主副标记无效')
    if (reasons.length) errors.push({ row: index + 1, reason: reasons.join('；') })
    else accepted.push(row)
  })
  return { accepted, errors }
}

interface ParsedOrgRow {
  row: number
  parentName: string
  nodeName: string
  kind: OrgNodeKind
  userAccount: string
  userId?: string
  userName: string
  role: string
  primary: boolean
  dataScope: DataScope
  scopeNames: string[]
  permissionCodes: string[]
}

async function analyzeOrgRows(actor: AuthUser, rows: OrgImportRow[]) {
  const [points, userRows, nodes, roleConfigs] = await Promise.all([
    listPermissionPoints(actor.tenantId),
    db.query<{ id: string; username: string; name: string }>('SELECT id,username,name FROM users WHERE tenant_id=?', [actor.tenantId]),
    db.query<{ id: string; name: string }>('SELECT id,name FROM org_nodes WHERE tenant_id=?', [actor.tenantId]),
    db.query<{ role: string }>('SELECT role FROM org_role_configs WHERE tenant_id=?', [actor.tenantId]),
  ])
  const userByAccount = new Map(userRows.map((u) => [u.username, u]))
  const existingNodeNames = new Set(nodes.map((n) => n.name.trim()))
  const knownRoles = new Set<string>([...roleConfigs.map((r) => r.role), ...SPECIAL_ROLES])
  const sheetNodeNames = new Set(rows.map((r) => String(r.节点名称 || '').trim()).filter(Boolean))
  const seenAssignments = new Set<string>()
  const nameByCode = new Map(points.map((p) => [p.code, p.name]))
  const parsed: ParsedOrgRow[] = []
  const errors: ImportResult['errors'] = []

  rows.forEach((row, index) => {
    const rowNo = index + 1
    const reasons: string[] = []
    const nodeName = String(row.节点名称 || '').trim()
    const parentName = String(row.上级节点 || '').trim()
    const rawKind = String(row.节点类型 || '').trim()
    const kind = normalizeKind(rawKind || '门店')
    const rawScope = String(row.数据范围 || '').trim()
    const dataScope = normalizeScope(rawScope || 'store')
    const role = String(row.角色 || '').trim() || '店长'
    const primaryRaw = String(row.主副 || '').trim()
    const userAccount = String(row.用户账号 || '').trim()
    const primary = primaryRaw ? !['副', 'deputy', '否'].includes(primaryRaw.toLowerCase()) : false

    if (!nodeName) reasons.push('节点名称不能为空')
    if (!kind) reasons.push(`节点类型无效（可选：${Object.keys(KIND_LABELS).slice(0, 6).join('/')}）`)
    if (!dataScope) reasons.push('数据范围无效（可选：本岗/本店/本市/全部）')
    if (primaryRaw && !PRIMARY_VALUES.includes(primaryRaw.toLowerCase())) reasons.push('主副标记无效（主/副）')
    if (!knownRoles.has(role)) reasons.push(`角色不存在：${role}`)
    if (parentName && !existingNodeNames.has(parentName) && !sheetNodeNames.has(parentName)) {
      reasons.push(`上级节点不存在：${parentName}`)
    }
    const user = userAccount ? userByAccount.get(userAccount) : undefined
    if (userAccount && !user) reasons.push(`用户账号不存在：${userAccount}`)
    if (userAccount && nodeName) {
      const pairKey = `${nodeName}\u0000${userAccount}`
      if (seenAssignments.has(pairKey)) reasons.push(`同一节点下人员重复：${nodeName} / ${userAccount}`)
    }

    let permissions: string[] = []
    if (userAccount) {
      const resolved = resolvePermissionList(String(row.权限点 || ''), points)
      if (resolved.unknown.length) reasons.push(`未知权限点：${resolved.unknown.join('、')}`)
      permissions = resolved.codes
      // 权限点留空时套用角色默认授权，避免导入后账号变成“零权限”。
      if (!permissions.length && !resolved.unknown.length) {
        permissions = ROLE_DEFAULT_GRANTS[role]?.codes || []
        if (!permissions.length) reasons.push('权限点不能为空（该角色没有默认权限，请填写权限名称或标识）')
      }
    }
    if (reasons.length) {
      errors.push({ row: rowNo, reason: [...new Set(reasons)].join('；') })
      return
    }
    if (userAccount && nodeName) seenAssignments.add(`${nodeName}\u0000${userAccount}`)
    parsed.push({
      row: rowNo, parentName, nodeName, kind: kind!, userAccount, userId: user?.id,
      userName: user?.name || '', role, primary, dataScope: dataScope!,
      scopeNames: splitList(String(row.可见场地 || '')),
      permissionCodes: permissions,
    })
  })

  return { parsed, errors, points, nameByCode, existingNodeNames, userByAccount, nodes }
}

/** 预览导入：只校验与汇总，不写库。 */
export async function previewOrgWorkbook(actor: AuthUser, rows: OrgImportRow[]): Promise<OrgImportPreview> {
  const { parsed, errors, existingNodeNames, nameByCode } = await analyzeOrgRows(actor, rows)
  const newNodes = [...new Set(parsed.map((r) => r.nodeName).filter((name) => !existingNodeNames.has(name)))]
  const previewRows: OrgImportPreviewRow[] = parsed.map((r) => ({
    row: r.row, parentName: r.parentName, nodeName: r.nodeName, nodeType: KIND_BACK[r.kind] || r.kind,
    userAccount: r.userAccount, userName: r.userName, role: r.role, primary: r.primary,
    dataScope: SCOPE_BACK[r.dataScope] || r.dataScope, scopeNames: r.scopeNames,
    permissionCodes: r.permissionCodes, permissionNames: r.permissionCodes.map((code) => nameByCode.get(code) || code),
    isNewNode: !existingNodeNames.has(r.nodeName), isNewAssignment: Boolean(r.userId),
  }))
  return {
    totalRows: rows.length,
    validRows: parsed.length,
    newNodes,
    linkedUsers: parsed.filter((r) => r.userId).length,
    errors,
    rows: previewRows.slice(0, 100),
  }
}

/** 导入组织树与人员清单：全部行校验通过后在单事务写入，任一错误则不写任何行。 */
export async function importOrgWorkbook(actor: AuthUser, rows: OrgImportRow[]): Promise<ImportResult> {
  const { parsed, errors } = await analyzeOrgRows(actor, rows)
  if (errors.length) {
    return { accepted: 0, rejected: errors.length, errors, applied: false }
  }
  if (!parsed.length) return { accepted: 0, rejected: 0, errors: [], applied: true }

  const now = new Date().toISOString()
  const createdTemp = new Map<string, string>()
  const touchedUserIds = new Set<string>()
  let createdNodes = 0
  let linkedUsers = 0
  let acceptedRows = 0

  const findByName = async (store: DbAdapter, name: string): Promise<string | undefined> => {
    const trimmed = name.trim()
    const hit = (await store.query<{ id: string }>('SELECT id FROM org_nodes WHERE tenant_id=? AND name=? LIMIT 1', [actor.tenantId, trimmed]))[0]
    return hit?.id || createdTemp.get(trimmed)
  }

  await db.transaction(async (tx: DbAdapter) => {
    for (const row of parsed) {
      let nodeId = await findByName(tx, row.nodeName)
      if (!nodeId) {
        nodeId = crypto.randomUUID()
        const parentId = row.parentName ? await findByName(tx, row.parentName) || null : null
        const maxRow = (await tx.query<{ m: number }>('SELECT COALESCE(MAX(sort_order),-1) AS m FROM org_nodes WHERE tenant_id=?', [actor.tenantId]))[0]
        await tx.execute(
          `INSERT INTO org_nodes(id,tenant_id,parent_id,kind,name,sort_order,source,external_id,location_id,created_at,updated_at)
           VALUES(?,?,?,?,?,?,'standard','import','',?,?)`,
          [nodeId, actor.tenantId, parentId, row.kind, row.nodeName, (maxRow?.m ?? -1) + 1, now, now],
        )
        createdNodes += 1
        createdTemp.set(row.nodeName, nodeId)
      }
      acceptedRows += 1
      if (!row.userId) continue
      const existingAssignee = (await tx.query<{ id: string; scope_dimensions?: string; field_scope?: string }>(
        'SELECT id,scope_dimensions,field_scope FROM node_assignees WHERE tenant_id=? AND node_id=? AND user_id=?', [actor.tenantId, nodeId, row.userId]))[0]
      // 组织清单模板不包含「数据维度/敏感字段」列：已有负责人原样保留，新增负责人不带高级维度，
      // 避免导入时静默放大授权；同时让层级校验基于实际将写入的值。
      const proposedDims: ScopeDimension[] = parseArr(existingAssignee?.scope_dimensions || '[]') as ScopeDimension[]
      const proposedFields: string[] = parseArr(existingAssignee?.field_scope || '[]')
      // 层级约束：导入与拖拽赋权使用同一校验，拟授予的数据维度与敏感字段同样不得超出上级。
      const hierarchy = await checkHierarchy(actor.tenantId, nodeId, row.dataScope, row.permissionCodes, {
        scopeDimensions: proposedDims, fieldScope: proposedFields,
      }, tx)
      if (!hierarchy.allowed) {
        throw new Error(`第 ${row.row} 行：${hierarchy.reason || '权限超出上级，整批未导入'}`)
      }
      const dims = JSON.stringify(proposedDims)
      const fields = JSON.stringify(proposedFields)
      if (existingAssignee) {
        await tx.execute(`UPDATE node_assignees SET is_primary=?,role=?,data_scope=?,scope_names=?,permission_codes=?,
          scope_dimensions=?,field_scope=?,updated_at=? WHERE id=?`,
          [row.primary ? 1 : 0, row.role, row.dataScope, JSON.stringify(row.scopeNames), JSON.stringify(row.permissionCodes),
            dims, fields, now, existingAssignee.id])
      } else {
        await tx.execute(
          `INSERT INTO node_assignees(id,tenant_id,node_id,user_id,is_primary,role,data_scope,scope_names,permission_codes,
           scope_dimensions,field_scope,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [crypto.randomUUID(), actor.tenantId, nodeId, row.userId, row.primary ? 1 : 0, row.role, row.dataScope,
            JSON.stringify(row.scopeNames), JSON.stringify(row.permissionCodes), dims, fields, now, now],
        )
      }
      touchedUserIds.add(row.userId)
      linkedUsers += 1
    }
    // 赋权变更后递增凭证版本，使旧 token 失效（与拖拽赋权行为一致）
    for (const uid of touchedUserIds) {
      await tx.execute('UPDATE users SET token_version=token_version+1 WHERE id=? AND tenant_id=?', [uid, actor.tenantId])
    }
  })
  await audit(actor, 'org.import', `${rows.length}/${linkedUsers}`)
  void recordEvent(actor, 'org.import', 'root', { summary: '批量导入组织与人员清单', nodes: createdNodes, users: linkedUsers })
  return { accepted: acceptedRows, rejected: 0, errors: [], applied: true }
}

/** 导出组织树与负责人为可导入的行结构（权限点导出中文名称，便于人工核对）。 */
export async function exportOrgWorkbook(tenantId: string): Promise<OrgImportRow[]> {
  const [nodes, assignees, points] = await Promise.all([
    db.query<OrgTreeNodeRow>('SELECT * FROM org_nodes WHERE tenant_id=? ORDER BY sort_order,created_at', [tenantId]),
    db.query<AssigneeRow>(`SELECT a.*,u.username AS username,u.name AS user_name FROM node_assignees a
      LEFT JOIN users u ON u.id=a.user_id AND u.tenant_id=a.tenant_id WHERE a.tenant_id=?`, [tenantId]),
    listPermissionPoints(tenantId),
  ])
  const nameByCode = new Map(points.map((p) => [p.code, p.name]))
  const nodeById = new Map(nodes.map((n) => [n.id, n]))
  const rows: OrgImportRow[] = []
  for (const node of nodes) {
    const parent = node.parent_id ? nodeById.get(node.parent_id)?.name || '' : ''
    const owners = assignees.filter((a) => a.node_id === node.id)
    if (!owners.length) {
      rows.push({
        上级节点: parent, 节点名称: node.name, 节点类型: KIND_BACK[node.kind] || node.kind,
        用户账号: '', 姓名: '', 角色: '', 主副: '', 数据范围: '', 可见场地: '', 权限点: '',
      })
      continue
    }
    for (const owner of owners) {
      rows.push({
        上级节点: parent, 节点名称: node.name, 节点类型: KIND_BACK[node.kind] || node.kind,
        用户账号: owner.username || owner.user_id, 姓名: owner.user_name || '',
        角色: owner.role, 主副: Number(owner.is_primary) === 1 ? '主' : '副',
        数据范围: SCOPE_BACK[owner.data_scope as DataScope] || owner.data_scope,
        可见场地: parseArr(owner.scope_names).join('，'),
        权限点: parseArr(owner.permission_codes).map((code) => nameByCode.get(code) || code).join('，'),
      })
    }
  }
  return rows
}

interface OrgTreeNodeRow { id: string; parent_id: string | null; kind: string; name: string; sort_order: number }
interface AssigneeRow {
  node_id: string; user_id: string; username: string | null; user_name: string | null; is_primary: number
  role: string; data_scope: string; scope_names: string; permission_codes: string
}
function parseArr(value: string): string[] {
  try { const p = JSON.parse(value || '[]'); return Array.isArray(p) ? p.map(String) : [] } catch { return [] }
}

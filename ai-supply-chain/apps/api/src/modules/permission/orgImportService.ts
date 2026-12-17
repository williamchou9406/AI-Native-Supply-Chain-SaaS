import { db, type DbAdapter } from '../../db'
import { audit } from '../audit/auditService'
import { recordEvent } from '../memory/behaviorEventService'
import type { AuthUser } from '../../middleware/auth'
import { type DataScope, type OrgNodeKind, type ScopeDimension } from './permissionTypes'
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
}

const KIND_LABELS: Record<string, OrgNodeKind> = {
  决策层: 'decision', 部门: 'department', 大区: 'region', 区域: 'region',
  城市: 'city', 门店: 'store', 仓库: 'store',
  decision: 'decision', department: 'department', region: 'region', city: 'city', store: 'store',
}
const SCOPE_LABELS: Record<string, DataScope> = {
  本岗: 'own', 本店: 'store', 门店: 'store', 本市: 'city', 城市: 'city', 全部: 'all', 全租户: 'all',
  own: 'own', store: 'store', city: 'city', all: 'all',
}

function normalizeScope(value: string): DataScope | null { return SCOPE_LABELS[value?.trim()] || null }
function normalizeKind(value: string): OrgNodeKind | null { return KIND_LABELS[value?.trim()] || null }
function splitList(value: string): string[] { return String(value || '').split(/[,，|、]/).map((s) => s.trim()).filter(Boolean) }

/** 校验组织/人员 Excel 行；返回接受行与错误明细，不写库。 */
export function validateOrgRows(rows: OrgImportRow[]): { accepted: OrgImportRow[]; errors: ImportResult['errors'] } {
  const accepted: OrgImportRow[] = []
  const errors: ImportResult['errors'] = []
  rows.forEach((row, index) => {
    const reasons: string[] = []
    if (!row.节点名称?.trim()) reasons.push('节点名称不能为空')
    if (!normalizeKind(row.节点类型 || '门店')) reasons.push('节点类型无效')
    if (!normalizeScope(row.数据范围 || 'store')) reasons.push('数据范围无效')
    if (row.主副 && !['主', '副', 'primary', 'deputy', '是', '否'].includes(row.主副.trim())) reasons.push('主副标记无效')
    if (reasons.length) errors.push({ row: index + 1, reason: reasons.join('；') })
    else accepted.push(row)
  })
  return { accepted, errors }
}

/** 导入组织树与人员清单：按上级名称 linking，整批在单事务写入，失败全部回滚。 */
export async function importOrgWorkbook(actor: AuthUser, rows: OrgImportRow[]): Promise<ImportResult> {
  const { accepted, errors } = validateOrgRows(rows)
  const now = new Date().toISOString()
  const validCodes = new Set((await listPermissionPoints(actor.tenantId)).map((p) => p.code))
  const userRows = await db.query<{ id: string; username: string }>('SELECT id,username FROM users WHERE tenant_id=?', [actor.tenantId])
  const userByAccount = new Map(userRows.map((u) => [u.username, u.id]))
  let createdNodes = 0
  let linkedUsers = 0
  const touchedUserIds = new Set<string>()
  const createdTemp = new Map<string, string>()

  const findByName = async (store: DbAdapter, name: string): Promise<string | undefined> => {
    const hit = (await store.query<{ id: string }>('SELECT id FROM org_nodes WHERE tenant_id=? AND name=? LIMIT 1', [actor.tenantId, name.trim()]))[0]
    return hit?.id || createdTemp.get(name.trim())
  }

  await db.transaction(async (tx: DbAdapter) => {
    for (const [index, row] of accepted.entries()) {
      const kind = normalizeKind(row.节点类型)!
      const dataScope = normalizeScope(row.数据范围)!
      let nodeId = await findByName(tx, row.节点名称)
      if (!nodeId) {
        nodeId = crypto.randomUUID()
        const parentId = row.上级节点?.trim() ? await findByName(tx, row.上级节点) || null : null
        await tx.execute(
          `INSERT INTO org_nodes(id,tenant_id,parent_id,kind,name,sort_order,source,external_id,location_id,created_at,updated_at)
           VALUES(?,?,?,?,?,?,'standard','import',?,?,?)`,
          [nodeId, actor.tenantId, parentId, kind, row.节点名称.trim(), index, '', now, now],
        )
        createdNodes += 1
        createdTemp.set(row.节点名称.trim(), nodeId)
      }
      if (!row.用户账号?.trim()) continue
      const uid = userByAccount.get(row.用户账号.trim())
      if (!uid) { errors.push({ row: index + 1, reason: `账号不存在：${row.用户账号}` }); continue }
      const primary = /主|primary|是|1/i.test(row.主副 || '主')
      const codes = splitList(row['权限点'] || '').filter((c) => validCodes.has(c))
      const scopeNames = splitList(row.可见场地)
      // 层级约束：导入与拖拽赋权使用同一校验，禁止越级赋全权。
      const hierarchy = await checkHierarchy(actor.tenantId, nodeId, dataScope, codes)
      if (!hierarchy.allowed) {
        errors.push({ row: index + 1, reason: hierarchy.reason || '权限超出上级' })
        continue
      }
      const existingAssignee = (await tx.query<{ id: string }>(
        'SELECT id FROM node_assignees WHERE tenant_id=? AND node_id=? AND user_id=?', [actor.tenantId, nodeId, uid]))[0]
      const emptyDims = JSON.stringify([] as ScopeDimension[])
      const emptyFields = JSON.stringify([])
      if (existingAssignee) {
        await tx.execute(`UPDATE node_assignees SET is_primary=?,role=?,data_scope=?,scope_names=?,permission_codes=?,
          scope_dimensions=?,field_scope=?,updated_at=? WHERE id=?`,
          [primary ? 1 : 0, row.角色 || '店长', dataScope, JSON.stringify(scopeNames), JSON.stringify(codes),
            emptyDims, emptyFields, now, existingAssignee.id])
      } else {
        await tx.execute(
          `INSERT INTO node_assignees(id,tenant_id,node_id,user_id,is_primary,role,data_scope,scope_names,permission_codes,
           scope_dimensions,field_scope,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [crypto.randomUUID(), actor.tenantId, nodeId, uid, primary ? 1 : 0, row.角色 || '店长', dataScope,
            JSON.stringify(scopeNames), JSON.stringify(codes), emptyDims, emptyFields, now, now],
        )
      }
      touchedUserIds.add(uid)
      linkedUsers += 1
    }
    // 赋权变更后递增凭证版本，使旧 token 失效（与拖拽赋权行为一致）
    for (const uid of touchedUserIds) {
      await tx.execute('UPDATE users SET token_version=token_version+1 WHERE id=? AND tenant_id=?', [uid, actor.tenantId])
    }
  })
  await audit(actor, 'org.import', `${rows.length}/${linkedUsers}`)
  void recordEvent(actor, 'org.import', 'root', { summary: '批量导入组织与人员清单', nodes: createdNodes, users: linkedUsers })
  // 统计以实际写入数为准：账号不存在的行只计入 errors
  return { accepted: linkedUsers, rejected: errors.length, errors }
}

/** 导出组织树与负责人为可导入的行结构。 */
export async function exportOrgWorkbook(tenantId: string): Promise<OrgImportRow[]> {
  const [nodes, assignees] = await Promise.all([
    db.query<OrgTreeNodeRow>('SELECT * FROM org_nodes WHERE tenant_id=? ORDER BY sort_order,created_at', [tenantId]),
    db.query<AssigneeRow>(`SELECT a.*,u.username AS username FROM node_assignees a
      LEFT JOIN users u ON u.id=a.user_id AND u.tenant_id=a.tenant_id WHERE a.tenant_id=?`, [tenantId]),
  ])
  const label: Record<string, string> = { decision: '决策层', department: '部门', region: '大区', city: '城市', store: '门店' }
  const scopeLabel: Record<string, string> = { own: '本岗', store: '本店', city: '本市', all: '全部' }
  const nodeById = new Map(nodes.map((n) => [n.id, n]))
  const rows: OrgImportRow[] = []
  for (const node of nodes) {
    const parent = node.parent_id ? nodeById.get(node.parent_id)?.name || '' : ''
    const owners = assignees.filter((a) => a.node_id === node.id)
    if (!owners.length) {
      rows.push({ 上级节点: parent, 节点名称: node.name, 节点类型: label[node.kind] || node.kind,
        用户账号: '', 角色: '', 主副: '', 数据范围: '', 可见场地: '' })
      continue
    }
    for (const owner of owners) {
      rows.push({ 上级节点: parent, 节点名称: node.name, 节点类型: label[node.kind] || node.kind,
        用户账号: owner.username || owner.user_id, 角色: owner.role, 主副: Number(owner.is_primary) === 1 ? '主' : '副',
        数据范围: scopeLabel[owner.data_scope] || owner.data_scope,
        可见场地: parseArr(owner.scope_names).join('，'), 权限点: parseArr(owner.permission_codes).join('，') })
    }
  }
  return rows
}

interface OrgTreeNodeRow { id: string; parent_id: string | null; kind: string; name: string; sort_order: number }
interface AssigneeRow {
  node_id: string; user_id: string; username: string | null; is_primary: number
  role: string; data_scope: string; scope_names: string; permission_codes: string
}
function parseArr(value: string): string[] {
  try { const p = JSON.parse(value || '[]'); return Array.isArray(p) ? p.map(String) : [] } catch { return [] }
}

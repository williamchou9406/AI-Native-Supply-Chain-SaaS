import { audit } from '../audit/auditService'
import type { AuthUser } from '../../middleware/auth'
import {
  PRESET_ROLES, SENSITIVE_FIELDS, SCOPE_DIMENSION_LABEL, SCOPE_DIMENSION_KEYS,
} from './permissionTypes'
import type { DataScope, PermissionPoint, ScopeDimension } from './permissionTypes'
import { listPermissionPoints, listRolePermissions, setRolePermissions } from './permissionService'
import { listRoleConfigs } from './orgConfigService'
import { resolvePermissionList } from './orgImportService'

export interface PermissionImportRow {
  角色: string
  数据范围?: string
  可见场地?: string
  品类范围?: string
  数据维度?: string
  敏感字段?: string
  权限点?: string
}

export interface PermissionMatrixPreviewRow {
  row: number
  role: string
  valid: boolean
  dataScope: DataScope
  dataScopeLabel: string
  scopeNames: string[]
  categoryScope: string[]
  scopeDimensions: ScopeDimension[]
  fieldScope: string[]
  codes: string[]
  permissionNames: string[]
  unknownPermissions: string[]
  currentCount: number
  nextCount: number
  changed: boolean
  errors: string[]
}
export interface PermissionMatrixPreview {
  totalRows: number
  validRows: number
  errors: Array<{ row: number; reason: string }>
  rows: PermissionMatrixPreviewRow[]
}
export interface PermissionMatrixImportResult {
  applied: boolean
  appliedRoles: number
  errors: Array<{ row: number; reason: string }>
  rows: PermissionMatrixPreviewRow[]
}

export const PERMISSION_IMPORT_HEADERS = ['角色', '数据范围', '可见场地', '品类范围', '数据维度', '敏感字段', '权限点'] as const
const SCOPE_LABELS: Record<string, DataScope> = {
  本岗: 'own', 本店: 'store', 门店: 'store', 本市: 'city', 城市: 'city', 全部: 'all', 全租户: 'all',
  own: 'own', store: 'store', city: 'city', all: 'all',
}
const SCOPE_BACK: Record<DataScope, string> = { own: '本岗', store: '本店', city: '本市', all: '全部' }
const DIM_BACK = SCOPE_DIMENSION_LABEL
const FIELD_BY_KEY = new Map<string, string>(SENSITIVE_FIELDS.map((f) => [f.key as string, f.label]))
const EXTRA_ROLES = ['供应链计划', '仓库主管']

function splitList(value: string): string[] {
  return String(value || '').split(/[,，|、;；\s]+/).map((s) => s.trim()).filter(Boolean)
}
function normalizeScope(value: string | undefined): DataScope | null {
  if (value === undefined || value === '') return 'store'
  return SCOPE_LABELS[value.trim()] || null
}
function resolveDims(value: string): { dims: ScopeDimension[]; unknown: string[] } {
  const labelMap = new Map<string, ScopeDimension>(SCOPE_DIMENSION_KEYS.map((key) => [SCOPE_DIMENSION_LABEL[key], key]))
  const keySet = new Set<string>(SCOPE_DIMENSION_KEYS)
  const dims: ScopeDimension[] = []
  const unknown: string[] = []
  for (const token of splitList(value)) {
    const lower = token.toLowerCase()
    const dim = labelMap.get(token) || (keySet.has(lower) ? lower as ScopeDimension : undefined)
    if (!dim) { if (!unknown.includes(token)) unknown.push(token); continue }
    if (!dims.includes(dim)) dims.push(dim)
  }
  return { dims, unknown }
}
function resolveFields(value: string): { fields: string[]; unknown: string[] } {
  const labelMap = new Map<string, string>(SENSITIVE_FIELDS.map((f) => [f.label, f.key]))
  const keySet = new Set<string>(SENSITIVE_FIELDS.map((f) => f.key))
  const fields: string[] = []
  const unknown: string[] = []
  for (const token of splitList(value)) {
    const key = labelMap.get(token) || (keySet.has(token) ? token : undefined)
    if (!key) { if (!unknown.includes(token)) unknown.push(token); continue }
    if (!fields.includes(key)) fields.push(key)
  }
  return { fields, unknown }
}

/** 将当前角色权限组装为矩阵行（只读，用于导出/模板）。 */
export async function buildRolePermissionRows(tenantId: string): Promise<Array<Record<string, string>>> {
  const [points, rolePerms, roleConfigs] = await Promise.all([
    listPermissionPoints(tenantId), listRolePermissions(tenantId), listRoleConfigs(tenantId),
  ])
  const nameByCode = new Map(points.map((p) => [p.code, p.name]))
  const orderedRoles = [...roleConfigs.map((r) => r.role)]
  for (const rp of rolePerms) if (!orderedRoles.includes(rp.role)) orderedRoles.push(rp.role)
  const rows: Array<Record<string, string>> = []
  for (const role of orderedRoles) {
    const bound = rolePerms.filter((rp) => rp.role === role)
    const first = bound[0]
    const codes = [...new Set(bound.map((b) => b.permissionCode))]
    const scopeNames = [...new Set(bound.flatMap((b) => b.scopeNames || []))]
    const categoryScope = [...new Set(bound.flatMap((b) => b.categoryScope || []))]
    const dims = [...new Set(bound.flatMap((b) => b.scopeDimensions || []))] as ScopeDimension[]
    const fields = [...new Set(bound.flatMap((b) => b.fieldScope || []))]
    rows.push({
      角色: role,
      数据范围: SCOPE_BACK[(first?.dataScope as DataScope) || 'store'] || 'store',
      可见场地: scopeNames.join('，'),
      品类范围: categoryScope.join('，'),
      数据维度: dims.map((d) => DIM_BACK[d] || d).join('，'),
      敏感字段: fields.map((f) => FIELD_BY_KEY.get(f) || f).join('，'),
      权限点: codes.map((code) => nameByCode.get(code) || code).join('，'),
    })
  }
  return rows
}

async function analyzePermissionRows(actor: AuthUser, rows: PermissionImportRow[]) {
  const [points, rolePerms, roleConfigs] = await Promise.all([
    listPermissionPoints(actor.tenantId), listRolePermissions(actor.tenantId), listRoleConfigs(actor.tenantId),
  ])
  const knownRoles = new Set<string>([...roleConfigs.map((r) => r.role), ...PRESET_ROLES, ...EXTRA_ROLES])
  const nameByCode = new Map(points.map((p) => [p.code, p.name]))
  const seenRoles = new Set<string>()
  const previewRows: PermissionMatrixPreviewRow[] = []
  const errors: Array<{ row: number; reason: string }> = []

  rows.forEach((row, index) => {
    const rowNo = index + 1
    const role = String(row.角色 || '').trim()
    const reasons: string[] = []
    if (!role) reasons.push('角色不能为空')
    else if (!knownRoles.has(role)) reasons.push(`角色不存在：${role}（可使用下方角色清单中的名称）`)
    else if (seenRoles.has(role)) reasons.push(`同一角色重复出现：${role}`)
    const existing = rolePerms.filter((rp) => rp.role === role)
    const currentCodes = [...new Set(existing.map((e) => e.permissionCode))]

    const scope = normalizeScope(row.数据范围)
    if (!scope) reasons.push('数据范围无效（可选：本岗/本店/本市/全部）')
    const isBlank = (value: string | undefined) => value === undefined || String(value).trim() === ''
    const existingScopeNames = [...new Set(existing.flatMap((e) => e.scopeNames || []))]
    const scopeNames = isBlank(row.可见场地) ? existingScopeNames : splitList(String(row.可见场地 || ''))
    const existingCategoryScope = [...new Set(existing.flatMap((e) => e.categoryScope || []))]
    const categoryScope = isBlank(row.品类范围) ? existingCategoryScope : splitList(String(row.品类范围 || ''))

    let dims: ScopeDimension[]
    if (isBlank(row.数据维度)) dims = [...new Set(existing.flatMap((e) => e.scopeDimensions || []))]
    else {
      const resolved = resolveDims(String(row.数据维度 || ''))
      dims = resolved.dims
      if (resolved.unknown.length) reasons.push(`未知数据维度：${resolved.unknown.join('、')}`)
    }
    let fields: string[]
    if (isBlank(row.敏感字段)) fields = [...new Set(existing.flatMap((e) => e.fieldScope || []))]
    else {
      const resolved = resolveFields(String(row.敏感字段 || ''))
      fields = resolved.fields
      if (resolved.unknown.length) reasons.push(`未知敏感字段：${resolved.unknown.join('、')}`)
    }
    const perm = resolvePermissionList(String(row.权限点 || ''), points)
    if (perm.unknown.length) reasons.push(`未知权限点：${perm.unknown.join('、')}`)

    const valid = reasons.length === 0
    const nextCodes = [...new Set(perm.codes)].sort()
    const prevCodes = [...currentCodes].sort()
    const changed = valid && (
      JSON.stringify(nextCodes) !== JSON.stringify(prevCodes)
      || (scope || 'store') !== ((existing[0]?.dataScope as DataScope) || 'store')
      || JSON.stringify(scopeNames) !== JSON.stringify(existingScopeNames)
      || JSON.stringify(categoryScope) !== JSON.stringify(existingCategoryScope)
      || JSON.stringify([...dims].sort()) !== JSON.stringify([...new Set(existing.flatMap((e) => e.scopeDimensions || []))].sort())
      || JSON.stringify([...fields].sort()) !== JSON.stringify([...new Set(existing.flatMap((e) => e.fieldScope || []))].sort())
    )
    if (valid) seenRoles.add(role)
    const previewRow: PermissionMatrixPreviewRow = {
      row: rowNo, role, valid, dataScope: (scope || 'store') as DataScope,
      dataScopeLabel: SCOPE_BACK[(scope || 'store') as DataScope],
      scopeNames, categoryScope, scopeDimensions: dims, fieldScope: fields,
      codes: perm.codes, permissionNames: perm.codes.map((code) => nameByCode.get(code) || code),
      unknownPermissions: perm.unknown, currentCount: currentCodes.length, nextCount: perm.codes.length,
      changed, errors: reasons,
    }
    previewRows.push(previewRow)
    if (reasons.length) errors.push({ row: rowNo, reason: reasons.join('；') })
  })
  return { previewRows, errors }
}

export async function previewPermissionMatrix(actor: AuthUser, rows: PermissionImportRow[]): Promise<PermissionMatrixPreview> {
  const { previewRows, errors } = await analyzePermissionRows(actor, rows)
  return { totalRows: rows.length, validRows: previewRows.length - errors.length, errors, rows: previewRows }
}

export async function applyPermissionMatrix(actor: AuthUser, rows: PermissionImportRow[]): Promise<PermissionMatrixImportResult> {
  const { previewRows, errors } = await analyzePermissionRows(actor, rows)
  if (errors.length) return { applied: false, appliedRoles: 0, errors, rows: previewRows }
  let appliedRoles = 0
  for (const row of previewRows) {
    await setRolePermissions(actor, row.role, row.codes, row.dataScope, row.scopeNames,
      row.scopeDimensions, row.fieldScope, row.categoryScope)
    appliedRoles += 1
  }
  await audit(actor, 'role.permissions.import', `${appliedRoles}`)
  return { applied: true, appliedRoles, errors: [], rows: previewRows }
}

export function permissionGuideRows(points: PermissionPoint[], roles: string[]): Array<Record<string, string>> {
  const rows: Array<Record<string, string>> = [
    { 项目: '填写说明', 内容: '第一张表「角色权限矩阵」每行一个角色；修改后上传即可预览差异，确认后覆盖生效。' },
    { 项目: '可选角色', 内容: roles.join('、') || '系统管理员、店长等' },
    { 项目: '数据范围', 内容: '本岗 / 本店 / 本市 / 全部（也支持 own/store/city/all）' },
    { 项目: '可见场地', 内容: '多个场地用逗号分隔；留空表示不限具体场地' },
    { 项目: '品类范围', 内容: '多个品类用逗号分隔；留空表示不限品类' },
    { 项目: '数据维度', 内容: SCOPE_DIMENSION_KEYS.map((k) => SCOPE_DIMENSION_LABEL[k]).join(' / ') },
    { 项目: '敏感字段', 内容: SENSITIVE_FIELDS.map((f) => f.label).join(' / ') },
    { 项目: '权限点', 内容: '填写权限名称或权限标识（编码），多个用逗号分隔；留空表示清空该角色权限' },
  ]
  for (const point of points) {
    rows.push({
      项目: `权限点 · ${point.name}`,
      内容: `${point.code} · 模块「${point.module}」· 动作 ${point.action}${point.sensitive ? ' · 敏感' : ''}${point.description ? ` · ${point.description}` : ''}`,
    })
  }
  return rows
}

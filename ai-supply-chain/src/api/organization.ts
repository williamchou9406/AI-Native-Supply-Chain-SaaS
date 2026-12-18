import { useCallback, useEffect, useRef, useState } from 'react'
import { api, uploadForm } from './client'

export type OrgNodeKind = 'decision' | 'department' | 'region' | 'city' | 'store'
export interface OrgTreeNode {
  id: string; parentId: string | null; kind: OrgNodeKind; name: string
  order: number; hidden: boolean; source: 'standard' | 'oa'; externalId: string; locationId: string
}
export type ScopeDimension = 'region' | 'city' | 'store' | 'warehouse' | 'category'
export interface NodeAssignee {
  id: string; nodeId: string; userId: string; userName: string; primary: boolean
  role: string; dataScope: DataScope; scopeNames: string[]; permissionCodes: string[]
  scopeDimensions?: ScopeDimension[]; fieldScope?: string[]
}
export interface RegionGroup {
  id: string; name: string; description: string; order: number; hidden: boolean; cities: string[]
}
export interface RoleConfig {
  id: string; role: string; isPreset: boolean; order: number; hidden: boolean; description: string
}
export interface HierarchyCheck {
  allowed: boolean; reason?: string; needsConfirm: boolean; superiorUserId?: string; superiorName?: string
}
export interface OrgTreeResponse {
  nodes: OrgTreeNode[]; assignees: NodeAssignee[]; locations: Array<{ id: string; name: string; type: string }>
}
export interface PersonOrgDetail {
  userId: string; userName: string
  nodes: Array<{ nodeId: string; nodeName: string; primary: boolean; role: string; dataScope: DataScope; scopeNames: string[]; permissionCodes: string[]; scopeDimensions?: ScopeDimension[]; fieldScope?: string[] }>
}
export interface OrgImportResult { accepted: number; rejected: number; errors: Array<{ row: number; reason: string }>; applied?: boolean }
export interface OrgImportPreviewRow {
  row: number; parentName: string; nodeName: string; nodeType: string; userAccount: string; userName: string
  role: string; primary: boolean; dataScope: string; scopeNames: string[]; permissionCodes: string[]
  permissionNames: string[]; isNewNode: boolean; isNewAssignment: boolean
}
export interface OrgImportPreview {
  totalRows: number; validRows: number; newNodes: string[]; linkedUsers: number
  errors: Array<{ row: number; reason: string }>; rows: OrgImportPreviewRow[]
}
export interface PermissionImportRow {
  角色?: string; 数据范围?: string; 可见场地?: string; 品类范围?: string; 数据维度?: string; 敏感字段?: string; 权限点?: string
}
export interface PermissionMatrixPreviewRow {
  row: number; role: string; valid: boolean; dataScope: DataScope; dataScopeLabel: string
  scopeNames: string[]; categoryScope: string[]; scopeDimensions: ScopeDimension[]; fieldScope: string[]
  codes: string[]; permissionNames: string[]; unknownPermissions: string[]
  currentCount: number; nextCount: number; changed: boolean; errors: string[]
}
export interface PermissionMatrixPreview {
  totalRows: number; validRows: number; errors: Array<{ row: number; reason: string }>; rows: PermissionMatrixPreviewRow[]
}
export interface PermissionMatrixImportResult {
  applied: boolean; appliedRoles: number; errors: Array<{ row: number; reason: string }>; rows: PermissionMatrixPreviewRow[]
}

export type OaProvider = 'feishu' | 'dingtalk' | 'wecom' | 'oss'
export type ConnectorStatus = 'disconnected' | 'authorizing' | 'connected' | 'expired'
export type PermissionAction = 'read' | 'write' | 'approve' | 'export'
export type DataScope = 'own' | 'store' | 'city' | 'all'

export interface PermissionPoint {
  id: string; code: string; module: string; name: string; action: PermissionAction
  dataScope: DataScope; sensitive: boolean; description: string
  scopeDimensions?: ScopeDimension[]; fieldScope?: string[]
  isPreset?: boolean; sortOrder?: number; hidden?: boolean
}
export interface RolePermission {
  role: string; permissionCode: string; dataScope: DataScope; scopeNames?: string[]
  scopeDimensions?: ScopeDimension[]; fieldScope?: string[]; categoryScope?: string[]
}
export interface ScenarioGrant {
  id: string; name: string; scene: string; industry: string; permissionCodes: string[]
  role: string; effectiveFrom: string; effectiveTo: string; autoRevoke: boolean
  enabled: boolean; createdBy: string; createdAt: string
}
export interface OaConnector {
  id: string; provider: OaProvider; status: ConnectorStatus; credentialsRef: string
  callbackPath: string; lastSyncAt?: string; error?: string; updatedAt: string
}
export interface Orgguide {
  provider: OaProvider; label: string; authUrl: string; credentials: string[]
  callback: string; steps: string[]; note: string
}
export interface OrgNode {
  id: string; provider: OaProvider; kind: 'department' | 'role' | 'member'
  externalId: string; externalName: string; parentExternalId?: string; syncedAt: string
}
export interface OrgMapping {
  id: string; provider: OaProvider; externalRole: string; internalRole: string
  scope: string; createdAt: string
}

export interface OrganizationOverview {
  connectors: OaConnector[]
  permissionPoints: PermissionPoint[]
  rolePermissions: RolePermission[]
  roleConfigs?: RoleConfig[]
  scenarioGrants: ScenarioGrant[]
  activeGrantCount: number
  orgNodes: OrgNode[]
  orgMappings: OrgMapping[]
  locations: Array<{ id: string; name: string; type: string }>
  guides: Record<OaProvider, Orgguide>
  grantCount: number
  permissionMeta?: {
    modules: readonly string[]
    actions: Record<PermissionAction, string>
    scopeDimensions: Record<ScopeDimension, string>
    sensitiveFields: Array<{ key: string; label: string }>
  }
}

export function getOrganizationOverview() { return api<OrganizationOverview>('/api/org/overview') }

export function startConnectorAuthorization(provider: OaProvider) {
  return api<{ provider: OaProvider; status: ConnectorStatus; authorizeUrl: string; steps: string[]; credentials: string[]; callback: string; note: string }>(
    '/api/org/connectors/authorize', { method: 'POST', body: { provider } },
  )
}
export function callbackConnector(provider: OaProvider, simulateError = false) {
  return api<{ provider: OaProvider; status: ConnectorStatus; connected: boolean }>(
    '/api/org/connectors/callback', { method: 'POST', body: { provider, simulateError } },
  )
}
export function resetConnector(provider: OaProvider) {
  return api<{ provider: OaProvider; status: ConnectorStatus }>(
    '/api/org/connectors/reset', { method: 'POST', body: { provider } },
  )
}
export function syncOrg(provider: OaProvider) {
  return api<{ nodes: OrgNode[]; syncedAt: string }>('/api/org/org/sync', { method: 'POST', body: { provider } })
}
export function saveOrgMapping(input: { provider: OaProvider; externalRole: string; internalRole: string; scope: string }) {
  return api<OrgMapping>('/api/org/org/mappings', { method: 'POST', body: input })
}
export function saveRolePermissions(input: { role: string; codes: string[]; dataScope: DataScope; scopeNames?: string[]; scopeDimensions?: ScopeDimension[]; fieldScope?: string[]; categoryScope?: string[] }) {
  return api<RolePermission[]>('/api/org/permissions/role', { method: 'PUT', body: input })
}
export function createScenarioGrant(input: {
  name: string; scene: string; industry: string; permissionCodes: string[]
  role: string; effectiveFrom: string; effectiveTo: string; autoRevoke: boolean
}) {
  return api<ScenarioGrant>('/api/org/permissions/scenario', { method: 'POST', body: input })
}
export function toggleScenarioGrant(id: string, enabled: boolean) {
  return api<{ id: string; enabled: boolean }>(`/api/org/permissions/scenario/${id}/enabled`, {
    method: 'PATCH', body: { enabled },
  })
}

export function getOrgTree() { return api<OrgTreeResponse>('/api/org/tree') }
export function saveOrgNode(input: {
  id?: string; parentId?: string | null; kind: OrgNodeKind; name: string; order?: number; hidden?: boolean; locationId?: string
}) { return api<OrgTreeNode>('/api/org/tree/node', { method: 'POST', body: input }) }
export function deleteOrgNode(id: string) { return api<{ id: string }>(`/api/org/tree/node/${id}`, { method: 'DELETE' }) }

export function assignNodeAssignees(nodeId: string, items: Array<{
  userId: string; primary: boolean; role: string; dataScope: DataScope; scopeNames: string[]; permissionCodes: string[]
  scopeDimensions?: ScopeDimension[]; fieldScope?: string[]
}>) { return api<{ applied: number; needsConfirm: Array<{ userId: string; token: string; superiorName: string }> }>(
  '/api/org/tree/assign', { method: 'POST', body: { nodeId, items } }) }
export function confirmEqualAssignment(token: string) { return api<{ applied: number }>('/api/org/tree/confirm', { method: 'POST', body: { token } }) }
export function removeAssignee(id: string) { return api<{ id: string }>(`/api/org/tree/assignee/${id}`, { method: 'DELETE' }) }
export function getPersonOrgDetail(userId: string) { return api<PersonOrgDetail>(`/api/org/tree/person/${userId}`) }
export function checkHierarchy(nodeId: string, dataScope: DataScope, codes: string[], scopeDimensions: ScopeDimension[] = [], fieldScope: string[] = []) {
  const params = new URLSearchParams({ nodeId, dataScope, codes: codes.join(','), scopeDimensions: scopeDimensions.join(','), fieldScope: fieldScope.join(',') })
  return api<HierarchyCheck>(`/api/org/tree/check?${params.toString()}`)
}

export function listRegionGroups() { return api<RegionGroup[]>('/api/org/regions') }
export function saveRegionGroup(input: { id?: string; name: string; description?: string; order?: number; hidden?: boolean; cities?: string[] }) {
  return api<RegionGroup>('/api/org/regions', { method: 'POST', body: input })
}
export function setRegionCities(id: string, cities: string[]) { return api<RegionGroup>(`/api/org/regions/${id}/cities`, { method: 'POST', body: { cities } }) }
export function deleteRegionGroup(id: string) { return api<{ id: string }>(`/api/org/regions/${id}`, { method: 'DELETE' }) }
export function reorderRegions(items: Array<{ id: string; order: number; hidden: boolean }>) { return api<RegionGroup[]>('/api/org/regions/reorder', { method: 'POST', body: items }) }
export function saveRoleConfig(input: { id?: string; role: string; description?: string; hidden?: boolean; order?: number }) {
  return api<RoleConfig>('/api/org/config/roles', { method: 'POST', body: input })
}
export function deleteRoleConfig(id: string) { return api<{ id: string }>(`/api/org/config/roles/${id}`, { method: 'DELETE' }) }
export function reorderRoleConfigs(items: Array<{ id: string; order: number; hidden: boolean }>) { return api<RoleConfig[]>('/api/org/config/roles/reorder', { method: 'POST', body: items }) }
export function savePermissionPoint(input: {
  id?: string; code: string; module: string; name: string; action: PermissionAction; dataScope: DataScope
  sensitive?: boolean; description?: string; scopeDimensions?: ScopeDimension[]; fieldScope?: string[]
}) { return api<PermissionPoint>('/api/org/config/points', { method: 'POST', body: input }) }
export function deletePermissionPoint(id: string) { return api<{ id: string }>(`/api/org/config/points/${id}`, { method: 'DELETE' }) }
export function reorderPermissionPoints(items: Array<{ id: string; order: number; hidden: boolean }>) { return api<PermissionPoint[]>('/api/org/config/points/reorder', { method: 'POST', body: items }) }
export function importOrgExcel(file: File) {
  const form = new FormData(); form.append('file', file)
  return uploadForm<OrgImportResult>('/api/org/import', form)
}
export function previewOrgExcel(file: File) {
  const form = new FormData(); form.append('file', file)
  return uploadForm<OrgImportPreview>('/api/org/import/preview', form)
}
export function exportOrgData() { return api<Array<Record<string, string>>>('/api/org/export') }
async function downloadTemplateBlob(path: string) {
  const token = localStorage.getItem('supply_token')
  const base = import.meta.env.VITE_API_BASE || 'http://localhost:3001'
  const res = await fetch(`${base}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (!res.ok) throw new Error(`模板下载失败 (${res.status})`)
  return res.blob()
}
export function downloadOrgTemplate() { return downloadTemplateBlob('/api/org/import/template') }
export function downloadPermissionTemplate() { return downloadTemplateBlob('/api/org/config/permissions/template') }
export function previewPermissionImport(rows: PermissionImportRow[]) {
  return api<PermissionMatrixPreview>('/api/org/permissions/import/preview', { method: 'POST', body: { rows } })
}
export function applyPermissionImport(rows: PermissionImportRow[]) {
  return api<PermissionMatrixImportResult>('/api/org/permissions/import/apply', { method: 'POST', body: { rows } })
}

export function useOrganization() {
  const [data, setData] = useState<OrganizationOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const loadedRef = useRef(false)

  // 静默刷新：已有数据时不再切到全屏加载态，避免授权/同步/导入后的操作现场被重置到页面顶部。
  const refresh = useCallback((showLoading = false) => {
    if (showLoading || !loadedRef.current) setLoading(true)
    getOrganizationOverview()
      .then((result) => {
        if (!result || !Array.isArray((result as OrganizationOverview).connectors)) {
          throw new Error('组织架构数据格式异常')
        }
        loadedRef.current = true
        setData(result); setError('')
      })
      .catch((e) => {
        console.error('组织架构数据加载失败', e)
        if (!loadedRef.current) setError('组织数据不可用，请稍后重试')
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { refresh() }, [refresh])
  return { data, loading, error, refresh }
}

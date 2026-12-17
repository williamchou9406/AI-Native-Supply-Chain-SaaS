import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Win, { SectionHead } from '../components/Win'
import { useCatalog } from '../api/useCatalog'
import {
  getOrgTree, useOrganization, getPersonOrgDetail, listRegionGroups, assignNodeAssignees,
  type OrgTreeResponse, type PersonOrgDetail, type OrgTreeNode, type RegionGroup, type ScopeDimension,
} from '../api/organization'
import { useUIStore } from '../store/ui'
import { trackBehavior } from '../api/client'
import ConfigBands from '../features/organization/ConfigBands'
import RegionPanel from '../features/organization/RegionPanel'
import OrgTree from '../features/organization/OrgTree'
import DragAssignBoard from '../features/organization/DragAssignBoard'
import NodeManager from '../features/organization/NodeManager'
import OrganizationSecondaryPanel from '../features/organization/OrganizationSecondaryPanel'
import type { PermissionExportRow } from '../features/organization/organizationExcel'
import type { PersonSummary } from '../features/organization/orgTypes'

interface Notice { text: string; kind: 'success' | 'error'; id: number }
type NodeTarget = { type: 'new'; parentId: string | null } | { type: 'edit'; node: OrgTreeNode } | null

/** 与后端 ROLE_DEFAULT_GRANTS 对齐的角色默认权限映射，拖拽赋权时套用。 */
const CODE_SET: Record<string, string[]> = {
  '系统管理员': ['region.view', 'region.manage', 'region.export', 'region.approve', 'store.view', 'store.manage', 'store.export', 'store.approve', 'people.view', 'people.manage', 'people.export', 'people.approve', 'goods.view', 'goods.manage', 'goods.export', 'goods.approve', 'metric.view', 'metric.manage', 'metric.export', 'metric.approve'],
  '总部供应链/采购': ['region.view', 'region.manage', 'region.export', 'region.approve', 'store.view', 'store.export', 'goods.view', 'goods.manage', 'goods.export', 'goods.approve', 'metric.view', 'metric.manage', 'metric.export', 'metric.approve', 'people.view'],
  '城市经理': ['region.view', 'store.view', 'store.manage', 'store.export', 'store.approve', 'people.view', 'people.manage', 'people.approve', 'goods.view', 'goods.manage', 'goods.approve', 'metric.view', 'metric.manage'],
  '店长': ['store.view', 'store.manage', 'people.view', 'people.manage', 'goods.view', 'goods.manage', 'metric.view'],
  '门店收货员': ['store.view', 'goods.view', 'goods.manage', 'people.view'],
  '仓库人员': ['store.view', 'store.manage', 'goods.view', 'goods.manage', 'goods.export', 'metric.view'],
  '物流人员': ['store.view', 'goods.view', 'goods.export', 'metric.view'],
  '供应链计划': ['goods.view', 'goods.manage', 'store.view', 'metric.view'],
  '仓库主管': ['goods.view', 'goods.manage', 'store.view'],
  '普通用户': ['store.view', 'goods.view'],
}
const ROLE_DIMENSIONS: Record<string, ScopeDimension[]> = {
  '系统管理员': ['region', 'city', 'store', 'warehouse', 'category'],
  '总部供应链/采购': ['region', 'city', 'store', 'category'], '城市经理': ['region', 'city', 'store', 'category'],
  '店长': ['store', 'category'], '门店收货员': ['store', 'category'],
  '仓库人员': ['warehouse', 'category'], '物流人员': ['warehouse', 'category'],
}
const ROLE_FIELDS: Record<string, string[]> = {
  '系统管理员': ['purchase_cost', 'supplier_quote', 'contract_price', 'metric_definition', 'driver_phone'],
  '总部供应链/采购': ['purchase_cost', 'supplier_quote', 'contract_price'], '城市经理': ['purchase_cost'],
}

export default function OrganizationPage() {
  const { data: catalog } = useCatalog()
  const { data: org, loading, error, refresh } = useOrganization()
  const currentUser = useUIStore((s) => s.currentUser)
  const [tree, setTree] = useState<OrgTreeResponse | null>(null)
  const [regions, setRegions] = useState<RegionGroup[]>([])
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [personDetail, setPersonDetail] = useState<PersonOrgDetail | null>(null)
  const [selectedPersons, setSelectedPersons] = useState<string[]>([])
  const [nodeTarget, setNodeTarget] = useState<NodeTarget>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const summaryCache = useRef(new Map<string, PersonSummary>())
  const isAdmin = currentUser?.role === '系统管理员'
  const editable = isAdmin || currentUser?.role === '城市经理' || currentUser?.role === '供应链计划'

  const notify = (text: string, kind: 'success' | 'error' = 'success') => {
    setNotice({ text, kind, id: Date.now() })
    if (kind === 'success') void trackBehavior('org.notice', undefined, { summary: text })
  }

  const loadTree = useCallback(() => {
    summaryCache.current.clear()
    getOrgTree().then(setTree).catch((e) => notify(e.message, 'error'))
    listRegionGroups().then(setRegions).catch((e) => notify(e.message, 'error'))
  }, [])

  useEffect(() => { loadTree() }, [loadTree])
  useEffect(() => {
    if (!selectedUserId) { setPersonDetail(null); return }
    let active = true
    getPersonOrgDetail(selectedUserId)
      .then((detail) => { if (active) setPersonDetail(detail) })
      .catch(() => { if (active) setPersonDetail(null) })
    return () => { active = false }
  }, [selectedUserId])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 3200)
    return () => clearTimeout(timer)
  }, [notice])

  const nodes = useMemo(() => tree?.nodes || [], [tree])
  const assignees = useMemo(() => tree?.assignees || [], [tree])
  const assignedIds = useMemo(() => assignees.map((a) => a.userId), [assignees])
  const focusRoles = useMemo(() => [...new Set((personDetail?.nodes || []).map((n) => n.role))], [personDetail])
  const focusCodes = useMemo(() => [...new Set((personDetail?.nodes || []).flatMap((n) => n.permissionCodes))], [personDetail])
  const focusCities = useMemo(() => [...new Set((personDetail?.nodes || []).flatMap((n) => n.scopeNames))], [personDetail])

  if (loading) return <div className="card">正在加载组织与权限数据…</div>
  if (error || !org) return <div className="card">组织数据加载失败：{error || '未知错误'}</div>

  const users = (catalog?.users || []).map((u) => ({ id: u.id, name: u.name, role: u.role, username: (u as { username?: string }).username || u.name }))
  const locations = tree?.locations || org.locations || []
  const refreshAll = () => { refresh(); loadTree() }

  const loadSummary = (userId: string): Promise<PersonSummary> => {
    const cached = summaryCache.current.get(userId)
    if (cached) return Promise.resolve(cached)
    const person = users.find((u) => u.id === userId)
    return getPersonOrgDetail(userId).then((detail) => {
      const summary: PersonSummary = {
        name: detail.userName !== userId ? detail.userName : person?.name || userId,
        roles: [...new Set(detail.nodes.map((n) => n.role))].length ? [...new Set(detail.nodes.map((n) => n.role))] : (person ? [person.role] : []),
        permissionNames: [...new Set(detail.nodes.flatMap((n) => n.permissionCodes))].map((c) => org.permissionPoints.find((p) => p.code === c)?.name || c),
        regions: [...new Set(detail.nodes.flatMap((n) => n.scopeNames))],
        nodes: detail.nodes.map((n) => n.nodeName),
        dimensions: [...new Set(detail.nodes.flatMap((n) => (n.scopeDimensions || []) as string[]))],
        fields: [...new Set(detail.nodes.flatMap((n) => n.fieldScope || []))],
      }
      summaryCache.current.set(userId, summary)
      return summary
    })
  }

  const onDropPerson = (nodeId: string, userId: string) => {
    const person = users.find((u) => u.id === userId)
    const node = nodes.find((n) => n.id === nodeId)
    if (!person || !node) return
    // 演示环境：拖拽即完成赋权，按人员角色套用功能权限与范围，无需进入复杂配置弹窗。
    const codeSet = CODE_SET[person.role] || CODE_SET['店长']
    const scope = node.kind === 'store' ? 'store' : 'city'
    const hasPrimary = assignees.some((a) => a.nodeId === nodeId && a.primary)
    assignNodeAssignees(nodeId, [{
      userId, primary: !hasPrimary, role: person.role, dataScope: scope,
      scopeNames: [node.name], permissionCodes: codeSet,
      scopeDimensions: ROLE_DIMENSIONS[person.role] || ROLE_DIMENSIONS['店长'],
      fieldScope: ROLE_FIELDS[person.role] || [],
    }]).then((result) => {
      refreshAll()
      if (result.needsConfirm.length) notify(`${person.name} 的权限等于上级，需上级管理者授权确认`, 'error')
      else notify(`已将 ${person.name} 分配到「${node.name}」`)
      void trackBehavior('org.assignee.drag', nodeId, { summary: `拖拽 ${person.name} 到 ${node.name} 完成赋权` })
    }).catch((e) => notify(e.message, 'error'))
  }
  const onDropCity = (nodeId: string, city: string) => {
    const region = regions.find((r) => r.cities.includes(city))
    if (region) notify(`城市「${city}」当前归属大区「${region.name}」，可在地区配置带调整`)
    else notify(`城市「${city}」尚未归类到任何大区`)
  }
  const onSelectPerson = (userId: string) => {
    setSelectedUserId(userId)
    void trackBehavior('org.person.detail', userId, { summary: '查看组织人员权限详情' })
  }
  const togglePerson = (id: string) => setSelectedPersons((prev) => prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id])

  const permissionRows: PermissionExportRow[] = org.rolePermissions.map((rp) => ({
    角色: rp.role, 数据范围: rp.dataScope, 可见场地: (rp.scopeNames || []).join('，'),
    权限点: org.permissionPoints.filter((p) => rp.permissionCode === p.code).map((p) => p.name).join('，'),
  }))

  return (
    <>
      <SectionHead kicker="功能 · 组织管理" title={<>组织架构 <span className="grad">· 分层权限工作台</span></>} swatches active="ren" />
      <Win url="app.supply-ai.cn / organization">
        <div className="org-workbench">
          <ConfigBands roles={org.roleConfigs || []} points={org.permissionPoints} isAdmin={isAdmin}
            focus={personDetail ? { name: personDetail.userName, roles: focusRoles, codes: focusCodes } : null}
            onChanged={refreshAll} onNotice={notify} />
          <RegionPanel regions={regions} locations={locations} isAdmin={isAdmin}
            focusCities={focusCities} onChanged={loadTree} onNotice={notify} />

          <div className="org-workbench-main chart-layout">
            <div className="tree-column">
              <OrgTree nodes={nodes} assignees={assignees} selectedUserId={selectedUserId} currentUserId={currentUser?.id || ''}
                editable={editable} onSelectNode={(id) => { const n = nodes.find((x) => x.id === id); if (n) setNodeTarget({ type: 'edit', node: n }) }}
                onSelectPerson={onSelectPerson} onDropPerson={onDropPerson} onDropCity={onDropCity}
                onAddNode={(parentId) => setNodeTarget({ type: 'new', parentId })}
                onEditNode={(node) => setNodeTarget({ type: 'edit', node })}
                onDeleteNode={(node) => setNodeTarget({ type: 'edit', node })} onNotice={notify} />
            </div>
            <div className="pool-column">
              <DragAssignBoard users={users} assignedIds={assignedIds} selectedIds={selectedPersons}
                loadSummary={loadSummary} onToggle={togglePerson} onFocusPerson={onSelectPerson} />
            </div>
          </div>

          <OrganizationSecondaryPanel connectors={org.connectors} guides={org.guides} orgNodes={org.orgNodes}
            orgMappings={org.orgMappings} permissionRows={permissionRows}
            memberCount={users.length} onChanged={refreshAll} onNotice={notify} />
        </div>
      </Win>

      {nodeTarget && <NodeManager key={nodeTarget.type === 'edit' ? nodeTarget.node.id : `new-${nodeTarget.parentId}`}
        nodes={nodes} target={nodeTarget.type === 'edit' ? nodeTarget.node : 'new'}
        parentId={nodeTarget.type === 'new' ? nodeTarget.parentId : null}
        onClose={() => setNodeTarget(null)} onChanged={refreshAll} onNotice={notify} />}

      {notice && <div className={`org-toast ${notice.kind}`} key={notice.id}>{notice.text}</div>}
    </>
  )
}

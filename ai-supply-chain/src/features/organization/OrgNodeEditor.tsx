import { useState } from 'react'
import { X, Crown, UserRound, Users, Check, AlertCircle } from 'lucide-react'
import type { OrgTreeNode, NodeAssignee, PermissionPoint, DataScope, RoleConfig, HierarchyCheck, ScopeDimension } from '../../api/organization'
import { assignNodeAssignees, removeAssignee, checkHierarchy, confirmEqualAssignment } from '../../api/organization'
import { useDialogA11y } from '../../hooks/useDialogA11y'
import DataScopeSelector from './DataScopeSelector'
import type { CatalogLocationLite } from './orgTypes'

interface Props {
  node: OrgTreeNode
  assignees: NodeAssignee[]
  users: Array<{ id: string; name: string; role: string; username: string }>
  points: PermissionPoint[]
  roles: RoleConfig[]
  locations: CatalogLocationLite[]
  initialPersonIds?: string[]
  isAdmin: boolean
  onClose: () => void
  onChanged: () => void
  onNotice: (message: string, kind?: 'success' | 'error') => void
}

interface Draft {
  userId: string; primary: boolean; role: string; dataScope: DataScope; scopeNames: string[]
  permissionCodes: string[]; scopeDimensions: ScopeDimension[]; fieldScope: string[]
}

export default function OrgNodeEditor({ node, assignees, users, points, roles, locations, initialPersonIds = [], isAdmin, onClose, onChanged, onNotice }: Props) {
  const [drafts, setDrafts] = useState<Draft[]>(() => {
    const base: Draft[] = assignees.map((a) => ({
      userId: a.userId, primary: a.primary, role: a.role, dataScope: a.dataScope,
      scopeNames: a.scopeNames, permissionCodes: a.permissionCodes,
      scopeDimensions: a.scopeDimensions || [], fieldScope: a.fieldScope || [],
    }))
    for (const userId of initialPersonIds) {
      if (base.some((d) => d.userId === userId)) continue
      const user = users.find((u) => u.id === userId)
      base.push({ userId, primary: base.length === 0, role: user?.role || '店长',
        dataScope: user?.role === '城市经理' ? 'city' : 'store', scopeNames: [], permissionCodes: [],
        scopeDimensions: [], fieldScope: [] })
    }
    return base
  })
  const [selectedUsers, setSelectedUsers] = useState<string[]>([])
  const [check, setCheck] = useState<HierarchyCheck | null>(null)
  const [pendingTokens, setPendingTokens] = useState<string[]>([])
  const dialogRef = useDialogA11y(true, onClose)
  const visiblePoints = points.filter((p) => !p.hidden)
  const roleOptions = roles.filter((r) => !r.hidden || isAdmin).map((r) => r.role)
  const usedUserIds = new Set(drafts.map((d) => d.userId))

  const addUser = (userId: string) => {
    if (usedUserIds.has(userId)) return
    const user = users.find((u) => u.id === userId)
    setDrafts((prev) => [...prev, { userId, primary: prev.length === 0, role: user?.role || '店长',
      dataScope: user?.role === '城市经理' ? 'city' : 'store', scopeNames: [], permissionCodes: [],
      scopeDimensions: [], fieldScope: [] }])
    setSelectedUsers((prev) => prev.filter((id) => id !== userId))
  }
  const update = (userId: string, patch: Partial<Draft>) => setDrafts((prev) => prev.map((d) => d.userId === userId ? { ...d, ...patch } : d))
  const remove = (userId: string) => setDrafts((prev) => prev.map((d) => d.userId === userId ? { ...d, primary: false } : d).filter((d) => d.userId !== userId))

  const previewCheck = (draft: Draft) => {
    checkHierarchy(node.id, draft.dataScope, draft.permissionCodes, draft.scopeDimensions, draft.fieldScope)
      .then(setCheck).catch((e) => onNotice(e.message, 'error'))
  }

  const submit = () => {
    if (!drafts.length) { onNotice('请先选择要赋权的人员', 'error'); return }
    assignNodeAssignees(node.id, drafts).then((result) => {
      onChanged()
      if (result.needsConfirm.length) {
        setPendingTokens(result.needsConfirm.map((n) => n.token))
        onNotice(`${result.needsConfirm.length} 人权限等于上级，需上级管理者授权确认`)
      } else {
        onNotice(`已为 ${result.applied} 人完成赋权`)
        onClose()
      }
    }).catch((e) => onNotice(e.message, 'error'))
  }

  const confirmTokens = () => {
    if (!pendingTokens.length) { onNotice('没有待确认的授权令牌', 'error'); return }
    Promise.all(pendingTokens.map((token) => confirmEqualAssignment(token)))
      .then(() => { setPendingTokens([]); onChanged(); onNotice('上级授权确认完成'); onClose() })
      .catch((e) => onNotice(e.message, 'error'))
  }

  return (
    <div className="org-modal-mask" onClick={onClose}>
      <div ref={dialogRef} className="org-modal wide glass" role="dialog" aria-modal="true" aria-label={`节点赋权 ${node.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="org-modal-head">
          <h3>节点赋权 · {node.name}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <div className="editor-note">一主多副：主负责人默认继承节点权限，副负责人独立配置。所有赋权经服务端层级校验，下级权限必须真小于上级。</div>

        <div className="editor-pool">
          <div className="editor-pool-title"><Users size={14} />选择人员（复选可一人管多店/多城）</div>
          <div className="editor-pool-list">
            {users.filter((u) => !usedUserIds.has(u.id)).map((u) => (
              <label key={u.id} className={`editor-person ${selectedUsers.includes(u.id) ? 'checked' : ''}`}>
                <input type="checkbox" checked={selectedUsers.includes(u.id)} onChange={() => setSelectedUsers((prev) =>
                  prev.includes(u.id) ? prev.filter((id) => id !== u.id) : [...prev, u.id])} />
                <b>{u.name}</b><em>{u.role}</em><small>@{u.username}</small>
              </label>
            ))}
          </div>
          {selectedUsers.length > 0 && <button className="org-btn primary mini" onClick={() => selectedUsers.forEach(addUser)}>加入 {selectedUsers.length} 人</button>}
        </div>

        <div className="editor-drafts">
          {drafts.map((draft) => {
            const user = users.find((u) => u.id === draft.userId)
            const saved = assignees.find((a) => a.userId === draft.userId)
            return (
              <div key={draft.userId} className="editor-draft">
                <div className="draft-head">
                  <span className={`draft-role-icon ${draft.primary ? 'primary' : ''}`}>{draft.primary ? <Crown size={14} /> : <UserRound size={14} />}</span>
                  <b>{user?.name || draft.userId}</b>
                  <button className={`role-toggle ${draft.primary ? 'on' : ''}`} onClick={() => update(draft.userId, { primary: !draft.primary })}>
                    {draft.primary ? '主' : '副'}
                  </button>
                  <span className="spacer" />
                  {saved && <button className="icon-btn danger" title="移除" onClick={() => {
                    removeAssignee(saved.id).then(() => {
                      setDrafts((prev) => prev.filter((d) => d.userId !== saved.userId))
                      onChanged()
                      onNotice('已移除负责人')
                    }).catch((e) => onNotice(e.message, 'error'))
                  }}><X size={14} /></button>}
                  <button className="icon-btn" onClick={() => remove(draft.userId)}><X size={14} /></button>
                </div>
                <div className="draft-fields">
                  <label>角色<select value={draft.role} onChange={(e) => update(draft.userId, { role: e.target.value })}>
                    {roleOptions.map((role) => <option key={role}>{role}</option>)}
                  </select></label>
                  <div className="draft-scope"><DataScopeSelector role={draft.role} locations={locations} scope={draft.dataScope}
                    selectedNames={draft.scopeNames} onScopeChange={(s) => update(draft.userId, { dataScope: s })}
                    onSelectedChange={(names) => update(draft.userId, { scopeNames: names })} /></div>
                </div>
                <div className="draft-points">
                  <div className="draft-points-title">权限点（中文展示）</div>
                  <div className="draft-point-list">
                    {visiblePoints.map((point) => (
                      <label key={point.id} className={`point-check ${draft.permissionCodes.includes(point.code) ? 'on' : ''}`}>
                        <input type="checkbox" checked={draft.permissionCodes.includes(point.code)} onChange={() =>
                          update(draft.userId, { permissionCodes: draft.permissionCodes.includes(point.code)
                            ? draft.permissionCodes.filter((c) => c !== point.code) : [...draft.permissionCodes, point.code] })} />
                        <Check size={11} />{point.name}
                      </label>
                    ))}
                  </div>
                </div>
                <button className="org-btn mini" onClick={() => previewCheck(draft)}>校验层级</button>
              </div>
            )
          })}
          {!drafts.length && <div className="side-note">从上方人员池选择人员加入，或将人员拖到组织节点上。</div>}
        </div>

        {check && <div className={`hierarchy-check ${check.allowed ? 'ok' : check.needsConfirm ? 'warn' : 'bad'}`}>
          <AlertCircle size={14} />
          {check.allowed ? `层级校验通过${check.superiorName ? ` · 上级：${check.superiorName}` : ''}` : check.reason}
        </div>}

        <div className="org-modal-actions">
          <button className="org-btn" onClick={onClose}>取消</button>
          <button className="org-btn primary" onClick={submit}>保存赋权</button>
          <button className="org-btn" onClick={confirmTokens}>上级授权确认</button>
        </div>
      </div>
    </div>
  )
}

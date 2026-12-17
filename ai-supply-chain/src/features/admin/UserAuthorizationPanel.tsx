import { useEffect, useMemo, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { getAdminUsers, updateUserPermissions, type AdminUser } from '../../api/client'
import { useCatalog } from '../../api/useCatalog'
import { useUIStore } from '../../store/ui'
import { USER_ROLE_OPTIONS } from '../organization/roleOptions'

const roles = USER_ROLE_OPTIONS

export default function UserAuthorizationPanel() {
  const currentUser = useUIStore((s) => s.currentUser)
  const { data: catalog } = useCatalog()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [role, setRole] = useState('店长')
  const [scope, setScope] = useState('')
  const [amountPermission, setAmountPermission] = useState(false)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  const load = () => {
    getAdminUsers<AdminUser[]>()
      .then((rows) => {
        setUsers(rows)
        setSelectedId((current) => current && rows.some((row) => row.id === current) ? current : '')
      })
      .catch((e: unknown) => setMessage(e instanceof Error ? e.message : '用户列表加载失败'))
  }

  useEffect(() => { if (currentUser?.role === '系统管理员') load() }, [currentUser?.role])

  const selected = useMemo(() => users.find((user) => user.id === selectedId) || null, [users, selectedId])

  useEffect(() => {
    if (!selected) return
    setRole(selected.role)
    setScope(selected.scope)
    setAmountPermission(selected.amountPermission)
    setMessage('')
  }, [selected])

  if (currentUser?.role !== '系统管理员') {
    return (
      <div className="card" style={{ marginTop: 16 }}>
        <h3><span className="tag ren-bg"><ShieldCheck size={13} aria-hidden="true" /></span>权限授权</h3>
        <p className="muted" style={{ fontSize: 12, lineHeight: 1.7 }}>
          当前账号未获得管理授权。角色、数据范围与金额权限由系统管理员在「组织架构 → 用户授权」中授予；授权后重新登录即可生效。
        </p>
      </div>
    )
  }

  const save = () => {
    if (!selected || saving) return
    setSaving(true); setMessage('')
    updateUserPermissions<AdminUser>(selected.id, { role, scope: scope.trim(), amountPermission })
      .then((updated) => {
        setUsers((rows) => rows.map((row) => row.id === updated.id ? updated : row))
        setMessage(updated.id === currentUser.id
          ? '权限已更新；你的登录凭证已失效，请重新登录。'
          : `已授权 ${updated.name}：${updated.role} · ${updated.allowedLocations.join('、') || '全租户'}。`)
      })
      .catch((e: unknown) => setMessage(e instanceof Error ? e.message : '授权失败'))
      .finally(() => setSaving(false))
  }

  const scopeOptions = catalog?.locations?.map((location) => location.name) || []

  return (
    <div className="card auth-panel" style={{ marginTop: 16 }}>
      <h3><span className="tag ren-bg"><ShieldCheck size={13} aria-hidden="true" /></span>用户授权 · 角色 / 数据范围 / 金额权限</h3>
      <p className="muted" style={{ fontSize: 12, marginBottom: 14 }}>
        选择用户后授予角色与可见场地。保存会立即触发权限版本校验，目标用户需重新登录；审计记录保留 90 天。
      </p>
      <div className="auth-user-grid">
        <div className="auth-user-list">
          {users.map((user) => (
            <button key={user.id} type="button" className={`auth-user-item ${selectedId === user.id ? 'active' : ''}`} onClick={() => setSelectedId(user.id)}>
              <span><b>{user.name}</b><small>{user.username || '未设置账号'}</small></span>
              <em>{user.role}</em>
            </button>
          ))}
        </div>
        <div className="auth-user-form">
          {!selected ? <div className="muted">请选择左侧用户</div> : (
            <>
              <div className="field"><label>角色</label>
                <select value={role} onChange={(e) => setRole(e.target.value)}>
                  {roles.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </div>
              <div className="field"><label>数据范围</label>
                <input value={scope} onChange={(e) => setScope(e.target.value)} placeholder="例如：杭州龙翔桥店，或管理员填「全租户数据」" />
                {!!scopeOptions.length && (
                  <div className="auth-scope-chips">
                    <button type="button" className="chip" onClick={() => setScope('全租户数据')}>全租户</button>
                    {scopeOptions.map((name) => <button key={name} type="button" className="chip" onClick={() => setScope(name)}>{name}</button>)}
                  </div>
                )}
              </div>
              <label className="auth-check">
                <input type="checkbox" checked={amountPermission} onChange={(e) => setAmountPermission(e.target.checked)} />
                授予金额数据查看权限
              </label>
              <button type="button" className="btn" disabled={saving} onClick={save}>{saving ? '授权中…' : '保存授权'}</button>
              {message && <p className="form-msg hint">{message}</p>}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

import { useState } from 'react'
import type { ScenarioGrant, PermissionPoint } from '../../api/organization'
import { createScenarioGrant, toggleScenarioGrant } from '../../api/organization'
import { ASSIGNABLE_ROLES } from './roleOptions'

const ROLES = ASSIGNABLE_ROLES

export default function ScenarioGrantPanel({
  grants, points, isAdmin, onChanged,
}: {
  grants: ScenarioGrant[]
  points: PermissionPoint[]
  isAdmin: boolean
  onChanged: () => void
}) {
  const [name, setName] = useState('')
  const [scene, setScene] = useState('双十一大促')
  const [industry, setIndustry] = useState('餐饮零售')
  const [role, setRole] = useState(ROLES[0])
  const [codes, setCodes] = useState<string[]>([])
  const initialWindow = makeDefaultWindow()
  const [from, setFrom] = useState(initialWindow.from)
  const [to, setTo] = useState(initialWindow.to)
  const [autoRevoke, setAutoRevoke] = useState(true)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  const toggleCode = (code: string) => {
    setCodes((prev) => prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code])
  }

  const submit = async () => {
    if (!name.trim()) { setNote('请填写授权名称。'); return }
    if (!codes.length) { setNote('请至少选择一项权限。'); return }
    setBusy(true); setNote('')
    try {
      const f = new Date(from).toISOString()
      const t = new Date(to).toISOString()
      await createScenarioGrant({
        name: name.trim(), scene, industry, role, permissionCodes: codes,
        effectiveFrom: f, effectiveTo: t, autoRevoke,
      })
      setName(''); setCodes([]); setNote('临时授权模板已创建，到期自动收紧。'); onChanged()
    } catch (e) { console.error('创建场景授权失败', e); setNote('创建失败，请检查时间范围。') }
    finally { setBusy(false) }
  }

  const toggle = async (grant: ScenarioGrant) => {
    if (!isAdmin) return
    try { await toggleScenarioGrant(grant.id, !grant.enabled); onChanged() }
    catch (e) { console.error('切换授权状态失败', e); setNote('操作失败，请重试。') }
  }

  return (
    <div className="org-scenario">
      <div className="org-scenario-create">
        <div className="org-guide-title">新建业务场景临时授权</div>
        <div className="org-scenario-form">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="授权名称，如 双十一餐饮大促临时提权" aria-label="授权名称" />
          <input value={scene} onChange={(e) => setScene(e.target.value)} placeholder="节日场景" aria-label="节日场景" />
          <input value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="业态" aria-label="业态" />
          <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="授权角色">
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <label>生效<input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>截止<input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <label className="org-check"><input type="checkbox" checked={autoRevoke} onChange={(e) => setAutoRevoke(e.target.checked)} />到期自动收紧</label>
        </div>
        <div className="org-scenario-points">
          <span className="st mute">选择权限点（可多选）</span>
          {points.map((p) => (
            <label key={p.code} className="org-point-chip">
              <input type="checkbox" checked={codes.includes(p.code)} onChange={() => toggleCode(p.code)} />
              {p.name}
            </label>
          ))}
        </div>
        <button className="org-btn primary" disabled={busy || !isAdmin} onClick={submit}>{busy ? '创建中…' : '创建临时授权'}</button>
        {!isAdmin && <span className="st warn">仅系统管理员 / 供应链计划可创建</span>}
        {note && <div className="org-guide-note">{note}</div>}
      </div>
      <div className="org-scenario-list">
        <div className="org-guide-title">授权模板列表</div>
        {grants.length === 0 && <div className="side-note">暂无场景授权模板。</div>}
        {grants.map((g) => {
          const expired = new Date(g.effectiveTo).getTime() < Date.now()
          return (
            <div className="org-scenario-row" key={g.id}>
              <div><b>{g.name}</b><span className="st info">{g.scene} × {g.industry}</span></div>
              <div className="org-scenario-meta">{g.permissionCodes.length} 项权限 · {g.role} · 至 {new Date(g.effectiveTo).toLocaleString('zh-CN')}</div>
              <div>
                {expired ? <span className="st mute">已到期</span>
                  : g.enabled ? <span className="st ok">生效中</span> : <span className="st warn">已停用</span>}
                <button className="org-btn mini" disabled={!isAdmin} onClick={() => toggle(g)}>{g.enabled ? '停用' : '启用'}</button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** datetime-local 需要的本地时间字符串（YYYY-MM-DDTHH:mm）。 */
function makeDefaultWindow() {
  const fmt = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  }
  const now = new Date()
  return { from: fmt(now), to: fmt(new Date(now.getTime() + 7 * 86400000)) }
}

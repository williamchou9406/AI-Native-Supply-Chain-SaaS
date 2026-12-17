import { useState } from 'react'
import { MapPin, Store, Users, Package, BarChart3, Layers, Eye, EyeOff, Plus, Trash2, ChevronUp, ChevronDown, ShieldCheck, Sparkles, SlidersHorizontal } from 'lucide-react'
import type { PermissionPoint, RoleConfig, PermissionAction, DataScope, ScopeDimension } from '../../api/organization'
import { saveRoleConfig, deleteRoleConfig, reorderRoleConfigs, savePermissionPoint, deletePermissionPoint, reorderPermissionPoints } from '../../api/organization'

interface Props {
  roles: RoleConfig[]
  points: PermissionPoint[]
  isAdmin: boolean
  focus: { name: string; roles: string[]; codes: string[] } | null
  onChanged: () => void
  onNotice: (message: string, kind?: 'error') => void
}

const ACTIONS: Array<{ key: PermissionAction; label: string }> = [
  { key: 'read', label: '查看' }, { key: 'write', label: '管理' },
  { key: 'approve', label: '审批' }, { key: 'export', label: '导出' },
]
const MODULES = [
  { key: '地区', icon: MapPin }, { key: '门店', icon: Store }, { key: '人员', icon: Users },
  { key: '货品', icon: Package }, { key: '指标', icon: BarChart3 },
]
const DIM_OPTIONS: Array<{ key: ScopeDimension; label: string }> = [
  { key: 'region', label: '区域' }, { key: 'city', label: '城市' }, { key: 'store', label: '门店' },
  { key: 'warehouse', label: '仓库' }, { key: 'category', label: '品类' },
]
const FIELD_OPTIONS = [
  { key: 'purchase_cost', label: '采购成本' }, { key: 'supplier_quote', label: '供应商报价' },
  { key: 'contract_price', label: '合同价' }, { key: 'metric_definition', label: '指标口径' }, { key: 'driver_phone', label: '司机电话' },
]

export default function ConfigBands({ roles, points, isAdmin, focus, onChanged, onNotice }: Props) {
  const [editingRole, setEditingRole] = useState('')
  const [editingPoint, setEditingPoint] = useState<PermissionPoint | Partial<PermissionPoint> | null>(null)

  const move = (kind: 'role' | 'point', index: number, delta: number) => {
    const list = kind === 'role' ? roles : points
    const target = index + delta
    if (target < 0 || target >= list.length) return
    const next = [...list]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    const items = next.map((it, i) => ({ id: it.id, order: i, hidden: Boolean('hidden' in it && it.hidden) }))
    const task = kind === 'role' ? reorderRoleConfigs(items) : reorderPermissionPoints(items)
    task.then(onChanged).catch((e) => onNotice(e.message, 'error'))
  }
  const toggleHide = (kind: 'role' | 'point', item: RoleConfig | PermissionPoint) => {
    const items = kind === 'role'
      ? roles.map((r) => ({ id: r.id, order: r.order, hidden: r.id === item.id ? !r.hidden : Boolean(r.hidden) }))
      : points.map((p) => ({ id: p.id, order: p.sortOrder || 0, hidden: p.id === item.id ? !p.hidden : Boolean(p.hidden) }))
    const task = kind === 'role' ? reorderRoleConfigs(items) : reorderPermissionPoints(items)
    task.then(onChanged).catch((e) => onNotice(e.message, 'error'))
  }
  const removeRole = (role: RoleConfig) => {
    deleteRoleConfig(role.id).then(onChanged).then(() => onNotice(`已删除角色「${role.role}」`)).catch((e) => onNotice(e.message, 'error'))
  }
  const removePoint = (point: PermissionPoint) => {
    deletePermissionPoint(point.id).then(onChanged).then(() => { setEditingPoint(null); onNotice(`已删除权限「${point.name}」`) }).catch((e) => onNotice(e.message, 'error'))
  }

  const extraPoints = points.filter((p) => !MODULES.some((m) => m.key === p.module))

  return (
    <div className="config-bands">
      <div className="band-row">
        <div className="band-label"><ShieldCheck size={16} /><span>角色</span></div>
        <div className="band-items">
          {roles.map((role, index) => (
            <span key={role.id} className={`band-chip ${role.hidden ? 'muted' : ''} ${focus?.roles.includes(role.role) ? 'focus-on' : ''}`}>
              <b>{role.role}</b>
              {isAdmin && <>
                <button title={role.hidden ? '显示' : '隐藏'} onClick={() => toggleHide('role', role)}>{role.hidden ? <EyeOff size={12} /> : <Eye size={12} />}</button>
                <button title="上移" disabled={index === 0} onClick={() => move('role', index, -1)}><ChevronUp size={12} /></button>
                <button title="下移" disabled={index === roles.length - 1} onClick={() => move('role', index, 1)}><ChevronDown size={12} /></button>
                <button title="删除" onClick={() => removeRole(role)}><Trash2 size={12} /></button>
              </>}
            </span>
          ))}
          {isAdmin && <button className="band-add" onClick={() => setEditingRole('new')}><Plus size={13} />新增角色</button>}
        </div>
      </div>

      <div className="band-row functional">
        <div className="band-label"><Sparkles size={16} /><span>权限</span><small>{points.length} 项 · 5 对象 × 4 动作</small></div>
        <div className="perm-matrix">
          <div className="pm-head">
            <span className="pm-corner">对象 / 动作</span>
            {ACTIONS.map((a) => <span key={a.key} className={`pm-h pm-${a.key}`}>{a.label}</span>)}
          </div>
          {MODULES.map((m) => {
            const Icon = m.icon
            return <div className="pm-row" key={m.key}>
              <span className="pm-row-label"><Icon size={13} />{m.key}</span>
              {ACTIONS.map((a) => {
                const point = points.find((p) => p.module === m.key && p.action === a.key)
                const on = Boolean(point && !point.hidden)
                return <button key={a.key}
                  className={`pm-cell pm-${a.key} ${on ? 'on' : 'off'} ${focus?.codes.includes(point?.code || '') ? 'focus-on' : ''} ${point?.sensitive ? 'sensitive' : ''}`}
                  title={point ? `${point.name}${point.fieldScope?.length ? ' · 含敏感字段' : ''}` : `未配置「${a.label}${m.key}」，点击新增`}
                  onClick={() => isAdmin && setEditingPoint(point || { module: m.key, action: a.key, name: `${a.label}${m.key}`, code: `${MODULES.indexOf(m) + 1}.${a.key}` })}>
                  <span className="pm-cell-label">{a.label}</span>
                  {!!point?.scopeDimensions?.length && <span className="pm-dims">{point.scopeDimensions.map((d) => DIM_OPTIONS.find((o) => o.key === d)?.label).join('/')}</span>}
                  {point?.sensitive && <span className="pm-sens">敏</span>}
                  {isAdmin && <SlidersHorizontal size={10} className="pm-gear" />}
                </button>
              })}
            </div>
          })}
          {extraPoints.length > 0 && <div className="pm-row extra">
            <span className="pm-row-label"><Layers size={13} />其他</span>
            <div className="pm-extra-cells">
              {extraPoints.map((p) => <button key={p.id} className={`band-chip point ${p.hidden ? 'muted' : ''} ${focus?.codes.includes(p.code) ? 'focus-on' : ''}`}
                onClick={() => isAdmin && setEditingPoint(p)}><b>{p.name}</b>{isAdmin && <SlidersHorizontal size={11} />}</button>)}
            </div>
          </div>}
        </div>
        {isAdmin && <button className="band-add pm-add" onClick={() => setEditingPoint({ module: '地区', action: 'read', name: '查看地区', code: '' })}><Plus size={13} />新增权限</button>}
      </div>

      {editingRole && <RoleEditor onClose={() => setEditingRole('')} onSaved={() => { setEditingRole(''); onChanged() }} onNotice={onNotice} />}
      {editingPoint && <PointEditor key={('id' in editingPoint && editingPoint.id) || 'new'} point={editingPoint as PermissionPoint}
        isPreset={Boolean('id' in editingPoint && editingPoint.id)}
        points={points}
        onMove={(index, delta) => move('point', index, delta)}
        onHide={() => ('id' in editingPoint && editingPoint.id) && toggleHide('point', editingPoint as PermissionPoint)}
        onDelete={() => ('id' in editingPoint && editingPoint.id) && removePoint(editingPoint as PermissionPoint)}
        onClose={() => setEditingPoint(null)} onSaved={() => { setEditingPoint(null); onChanged() }} onNotice={onNotice} />}
    </div>
  )
}

function RoleEditor({ onClose, onSaved, onNotice }: { onClose: () => void; onSaved: () => void; onNotice: (m: string, k?: 'error') => void }) {
  const [role, setRole] = useState('')
  const [description, setDescription] = useState('')
  return (
    <div className="org-modal-mask" onClick={onClose}>
      <div className="org-modal glass" onClick={(e) => e.stopPropagation()}>
        <h3>新增角色</h3>
        <label>角色名称<input value={role} onChange={(e) => setRole(e.target.value)} placeholder="例如：门店运营专员" /></label>
        <label>说明<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="该角色的职责描述" /></label>
        <div className="org-modal-actions">
          <button className="org-btn" onClick={onClose}>取消</button>
          <button className="org-btn primary" onClick={() => {
            if (!role.trim()) { onNotice('请填写角色名称', 'error'); return }
            saveRoleConfig({ role: role.trim(), description }).then(onSaved).catch((e) => onNotice(e.message, 'error'))
          }}>保存</button>
        </div>
      </div>
    </div>
  )
}

interface PointEditorProps {
  point: PermissionPoint
  isPreset: boolean
  points: PermissionPoint[]
  onMove: (index: number, delta: number) => void
  onHide: () => void
  onDelete: () => void
  onClose: () => void
  onSaved: () => void
  onNotice: (m: string, k?: 'error') => void
}
function PointEditor({ point, isPreset, points, onMove, onHide, onDelete, onClose, onSaved, onNotice }: PointEditorProps) {
  const [form, setForm] = useState({
    id: point.id, code: point.code || '', module: point.module || '', name: point.name || '',
    action: (point.action || 'read') as PermissionAction, dataScope: (point.dataScope || 'store') as DataScope,
    description: point.description || '', sensitive: Boolean(point.sensitive),
    scopeDimensions: point.scopeDimensions || [] as ScopeDimension[], fieldScope: point.fieldScope || [] as string[],
  })
  const index = points.findIndex((p) => p.id === point.id)
  const set = (key: keyof typeof form, value: string | boolean) => setForm((f) => ({ ...f, [key]: value }))
  const toggleIn = (key: 'scopeDimensions' | 'fieldScope', value: string) => setForm((f) => {
    const arr = f[key] as string[]
    return { ...f, [key]: arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value] } as typeof f
  })
  return (
    <div className="org-modal-mask" onClick={onClose}>
      <div className="org-modal glass" onClick={(e) => e.stopPropagation()}>
        <h3>{isPreset ? '权限高级设置' : '新增权限'}</h3>
        <label>权限名称<input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="例如：查看毛利" /></label>
        <label>权限标识<input value={form.code} onChange={(e) => set('code', e.target.value)} placeholder="例如：finance.margin" disabled={isPreset} /></label>
        <div className="org-form-grid">
          <label>所属模块<input value={form.module} onChange={(e) => set('module', e.target.value)} placeholder="例如：财务分析" /></label>
          <label>动作<select value={form.action} onChange={(e) => set('action', e.target.value)}>
            {ACTIONS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
          </select></label>
          <label>数据范围<select value={form.dataScope} onChange={(e) => set('dataScope', e.target.value)}>
            <option value="own">本岗</option><option value="store">门店</option><option value="city">城市</option><option value="all">全部</option>
          </select></label>
        </div>
        <div className="org-adv-section">
          <span className="org-adv-label">数据维度（ABAC）</span>
          <div className="org-adv-options">
            {DIM_OPTIONS.map((o) => <button key={o.key} className={`org-adv-chip ${form.scopeDimensions.includes(o.key) ? 'on' : ''}`} onClick={() => toggleIn('scopeDimensions', o.key)}>{o.label}</button>)}
          </div>
        </div>
        <div className="org-adv-section">
          <span className="org-adv-label">敏感字段授权</span>
          <div className="org-adv-options">
            {FIELD_OPTIONS.map((o) => <button key={o.key} className={`org-adv-chip ${form.fieldScope.includes(o.key) ? 'on' : ''}`} onClick={() => toggleIn('fieldScope', o.key)}>{o.label}</button>)}
          </div>
        </div>
        <div className="org-modal-actions">
          {isPreset && <div className="org-modal-tools">
            <button title="隐藏/显示" onClick={onHide}>{point.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>
            <button title="上移" disabled={index <= 0} onClick={() => onMove(index, -1)}><ChevronUp size={13} /></button>
            <button title="下移" disabled={index < 0 || index >= points.length - 1} onClick={() => onMove(index, 1)}><ChevronDown size={13} /></button>
            <button title="删除" onClick={onDelete}><Trash2 size={13} /></button>
          </div>}
          <button className="org-btn" onClick={onClose}>取消</button>
          <button className="org-btn primary" onClick={() => {
            if (!form.name.trim() || !form.code.trim()) { onNotice('请填写权限名称与标识', 'error'); return }
            savePermissionPoint({ ...form }).then(onSaved).catch((e) => onNotice(e.message, 'error'))
          }}>保存</button>
        </div>
      </div>
    </div>
  )
}

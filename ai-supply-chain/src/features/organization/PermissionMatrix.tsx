import { useEffect, useMemo, useRef, useState } from 'react'
import type { PermissionPoint, RolePermission, DataScope, ScenarioGrant, ScopeDimension } from '../../api/organization'
import { saveRolePermissions } from '../../api/organization'
import type { CatalogLocationLite } from './orgTypes'
import { SectionBlock } from './DashboardDetailDrawer'
import ScenarioGrantPanel from './ScenarioGrantPanel'
import DataScopeSelector from './DataScopeSelector'
import { exportPermissionExcel, importPermissionExcel, type PermissionExportRow } from './organizationExcel'
import { ASSIGNABLE_ROLES } from './roleOptions'

const ROLES = ASSIGNABLE_ROLES

const SCOPE_LABEL: Record<string, string> = { own: '本人', store: '门店', city: '城市', all: '全租户' }
const DIM_LABEL: Record<string, string> = { region: '区域', city: '城市', store: '门店', warehouse: '仓库', category: '品类' }
const FIELD_LABEL: Record<string, string> = { purchase_cost: '采购成本', supplier_quote: '供应商报价', contract_price: '合同价', metric_definition: '指标口径', driver_phone: '司机电话' }

export default function PermissionMatrix({
  points, rolePermissions, grants, locations, isAdmin, onChanged,
}: {
  points: PermissionPoint[]
  rolePermissions: RolePermission[]
  grants: ScenarioGrant[]
  locations: CatalogLocationLite[]
  isAdmin: boolean
  onChanged: () => void
}) {
  const [mode, setMode] = useState<'role' | 'scenario'>('role')
  const [role, setRole] = useState(ROLES[0])
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [scope, setScope] = useState<DataScope>('store')
  const [selectedNames, setSelectedNames] = useState<string[]>([])
  const [scopeDimensions, setScopeDimensions] = useState<ScopeDimension[]>([])
  const [fieldScope, setFieldScope] = useState<string[]>([])
  const [categoryScopeText, setCategoryScopeText] = useState('')
  const [busy, setBusy] = useState(false)
  const initialized = useRef(false)
  useEffect(() => {
    if (initialized.current || !rolePermissions.length) return
    initialized.current = true
    const bound = rolePermissions.filter((r) => r.role === role)
    setScopeDimensions(bound.flatMap((b) => b.scopeDimensions || []).filter((v, i, a) => a.indexOf(v) === i))
    setFieldScope(bound.flatMap((b) => b.fieldScope || []).filter((v, i, a) => a.indexOf(v) === i))
    setCategoryScopeText((bound[0]?.categoryScope || []).join('、'))
  }, [rolePermissions, role])
  const [note, setNote] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const modules = useMemo(() => {
    const map = new Map<string, PermissionPoint[]>()
    for (const p of points) {
      if (!map.has(p.module)) map.set(p.module, [])
      map.get(p.module)!.push(p)
    }
    return [...map.entries()]
  }, [points])

  const chooseRole = (nextRole: string) => {
    setRole(nextRole)
    const bound = rolePermissions.filter((r) => r.role === nextRole)
    setSelected(new Set(bound.map((b) => b.permissionCode)))
    setScope((bound[0]?.dataScope as DataScope) || 'store')
    setSelectedNames(bound[0]?.scopeNames || [])
    // 加载已有 属性权限 维度与敏感字段，避免保存时被清空。
    setScopeDimensions(bound.flatMap((b) => b.scopeDimensions || []).filter((v, i, a) => a.indexOf(v) === i))
    setFieldScope(bound.flatMap((b) => b.fieldScope || []).filter((v, i, a) => a.indexOf(v) === i))
    setCategoryScopeText((bound[0]?.categoryScope || []).join('、'))
  }

  const toggle = (code: string) => setSelected((prev) => {
    const next = new Set(prev)
    if (next.has(code)) next.delete(code); else next.add(code)
    return next
  })

  const toggleModule = (modulePoints: PermissionPoint[]) => {
    const all = modulePoints.every((p) => selected.has(p.code))
    setSelected((prev) => {
      const next = new Set(prev)
      for (const p of modulePoints) { if (all) next.delete(p.code); else next.add(p.code) }
      return next
    })
  }

  const selectAll = () => setSelected(new Set(points.map((p) => p.code)))
  const clearAll = () => setSelected(new Set())
  const single = (code: string) => setSelected(new Set([code]))

  const save = async () => {
    setBusy(true); setNote('')
    try {
      const result = await saveRolePermissions({
        role, codes: [...selected], dataScope: scope, scopeNames: selectedNames,
        scopeDimensions, fieldScope,
        categoryScope: categoryScopeText.split(/[、,，\s]+/).map((v) => v.trim()).filter(Boolean),
      })
      setNote(`已保存 ${result.length} 项权限，相关用户凭证已失效需重新登录。`)
      onChanged()
    } catch (e) { console.error('保存权限失败', e); setNote('保存失败，请重试。') }
    finally { setBusy(false) }
  }

  const doExport = () => {
    const rows: PermissionExportRow[] = ROLES.map((r) => {
      const bound = rolePermissions.filter((b) => b.role === r)
      const categoryScope = [...new Set(bound.flatMap((b) => b.categoryScope || []))]
      const dims = [...new Set(bound.flatMap((b) => b.scopeDimensions || []))]
      const fields = [...new Set(bound.flatMap((b) => b.fieldScope || []))]
      return {
        角色: r,
        数据范围: SCOPE_LABEL[bound[0]?.dataScope || 'store'] || '门店',
        可见场地: (bound[0]?.scopeNames || []).join('、'),
        品类范围: categoryScope.join('、'),
        数据维度: dims.map((dim) => DIM_LABEL[dim] || dim).join('、'),
        敏感字段: fields.map((field) => FIELD_LABEL[field] || field).join('、'),
        权限点: bound.map((b) => points.find((p) => p.code === b.permissionCode)?.name || b.permissionCode).join('、'),
      }
    })
    exportPermissionExcel(rows)
      .then(() => setNote('已导出角色权限矩阵 电子表格。'))
      .catch((e) => { console.error('导出失败', e); setNote('导出失败，请重试。') })
  }

  const doImport = (file: File) => {
    importPermissionExcel(file).then((rows) => {
      setNote(`已读取 ${rows.length} 行导入数据，请核对后逐角色保存。`)
      const first = rows[0]
      if (first?.角色 && ROLES.includes(first.角色)) {
        chooseRoleByName(first.角色)
      }
    }).catch((e) => { console.error('导入失败', e); setNote('导入失败，请检查表格格式。') })
  }

  const chooseRoleByName = (nextRole: string) => {
    chooseRole(nextRole)
  }

  return (
    <SectionBlock title="权限 · 数据范围矩阵" icon="🛡"
      extra={<div className="org-tabs">
        <button className={mode === 'role' ? 'on' : ''} onClick={() => setMode('role')}>按角色分配</button>
        <button className={mode === 'scenario' ? 'on' : ''} onClick={() => setMode('scenario')}>按场景分配</button>
      </div>}>
      {mode === 'scenario' ? (
        <ScenarioGrantPanel grants={grants} points={points} isAdmin={isAdmin} onChanged={onChanged} />
      ) : (
        <div>
          <div className="org-matrix-bar">
            <label>分配角色
              <select value={role} onChange={(e) => chooseRole(e.target.value)}>
                {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <DataScopeSelector role={role} locations={locations} scope={scope}
              selectedNames={selectedNames} onScopeChange={setScope} onSelectedChange={setSelectedNames} />
            <label>品类范围
              <input value={categoryScopeText} onChange={(e) => setCategoryScopeText(e.target.value)}
                placeholder="留空不限；如 常温乳品、冷冻食品" style={{ width: 170, marginLeft: 6 }} />
            </label>
            <span className="spacer" />
            <button className="org-btn" onClick={selectAll}>全选</button>
            <button className="org-btn" onClick={clearAll}>清空</button>
            <button className="org-btn" onClick={doExport}>导出表格</button>
            <button className="org-btn" onClick={() => fileRef.current?.click()}>导入表格</button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: 'none' }}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = '' }} />
            <button className="org-btn primary" disabled={busy || !isAdmin} onClick={save}>{busy ? '保存中…' : '保存分配'}</button>
          </div>
          {!isAdmin && <div className="st warn">仅系统管理员可修改权限分配</div>}
          {note && <div className="org-guide-note">{note}</div>}
          <div className="org-matrix">
            <div className="org-matrix-row head">
              <span>模块 / 权限项</span><span>查看</span><span>编辑</span><span>审批</span><span>敏感</span><span>操作</span>
            </div>
            {modules.map(([moduleName, modulePoints]) => {
              const all = modulePoints.every((p) => selected.has(p.code))
              return (
                <div key={moduleName}>
                  <div className="org-matrix-row group">
                    <input type="checkbox" checked={all} onChange={() => toggleModule(modulePoints)} aria-label={`全选${moduleName}`} />
                    <b>{moduleName}</b><span className="st mute">{modulePoints.length} 项</span>
                  </div>
                  {modulePoints.map((p) => (
                    <div className="org-matrix-row" key={p.code}>
                      <span className="org-point"><b>{p.name}</b><small>{p.description}</small></span>
                      <span>{p.action === 'read' ? '✓' : '—'}</span>
                      <span>{p.action === 'write' ? '✓' : '—'}</span>
                      <span>{p.action === 'approve' ? '✓' : '—'}</span>
                      <span>{p.sensitive ? <span className="st warn">敏感</span> : <span className="st mute">普通</span>}</span>
                      <span>
                        <input type="checkbox" checked={selected.has(p.code)} onChange={() => toggle(p.code)} aria-label={`选择${p.name}`} />
                        <button className="org-btn mini" onClick={() => single(p.code)}>仅此项</button>
                      </span>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
          <div className="side-note">数据范围按角色颗粒度展示：店长为门店、城市经理为城市、其余为场地；支持 电子表格批量导入导出。权限变更会递增用户凭证版本，所有分配均写入审计记录。</div>
        </div>
      )}
    </SectionBlock>
  )
}

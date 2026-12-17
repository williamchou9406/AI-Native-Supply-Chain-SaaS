import { useMemo, useState } from 'react'
import type { CatalogLocationLite } from './orgTypes'

type DataScope = 'own' | 'store' | 'city' | 'all'

const SCOPE_LABELS: Record<DataScope, string> = {
  own: '本人', store: '本店', city: '本市', all: '全租户',
}

/** 按角色推导数据颗粒度：店长→门店，城市经理→城市，其余→场地全量。 */
function granularity(role: string): 'store' | 'city' | 'all' {
  if (role === '店长') return 'store'
  if (role === '城市经理') return 'city'
  return 'all'
}

/** 提取城市名：场地名中的「xx市」，否则按场地类型归为仓库/前置仓。 */
function cityOf(name: string): string {
  const match = name.match(/([\u4e00-\u9fa5]{2,4})市/)
  return match ? match[1] + '市' : '其他区域'
}

/**
 * 数据范围选择器：下拉展开复选列表，展示权限内全部场地。
 * 店长按门店粒度、城市经理按城市粒度、其余按场地粒度。
 */
export default function DataScopeSelector({
  role, locations, scope, selectedNames, onScopeChange, onSelectedChange,
}: {
  role: string
  locations: CatalogLocationLite[]
  scope: DataScope
  selectedNames: string[]
  onScopeChange: (scope: DataScope) => void
  onSelectedChange: (names: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const level = granularity(role)

  // 按颗粒度把场地聚合成可复选项：店长=每个门店，城市经理=每个城市，其余=每个场地
  const options = useMemo(() => {
    if (level === 'store') return locations.filter((l) => l.type === 'store').map((l) => l.name)
    if (level === 'city') return [...new Set(locations.map((l) => cityOf(l.name)))]
    return locations.map((l) => l.name)
  }, [locations, level])

  const toggle = (name: string) => {
    onSelectedChange(selectedNames.includes(name)
      ? selectedNames.filter((n) => n !== name)
      : [...selectedNames, name])
  }

  const selectAll = () => onSelectedChange([...options])
  const clearAll = () => onSelectedChange([])

  return (
    <div className="org-scope-select">
      <div className="org-scope-trigger" onClick={() => setOpen(!open)} role="button" tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(!open) } }}>
        <span>数据范围：{SCOPE_LABELS[scope]} · 已选 {selectedNames.length} 项</span>
        <span className="org-scope-arrow">{open ? '▲' : '▼'}</span>
      </div>
      {open && (
        <div className="org-scope-panel">
          <div className="org-scope-level">当前颗粒度：<b>{level === 'store' ? '门店' : level === 'city' ? '城市' : '场地'}</b>（共 {options.length} 项）</div>
          <div className="org-scope-scopes">
            {(Object.keys(SCOPE_LABELS) as DataScope[]).map((s) => (
              <button key={s} type="button" className={`chip ${scope === s ? 'on' : ''}`} onClick={() => onScopeChange(s)}>{SCOPE_LABELS[s]}</button>
            ))}
          </div>
          <div className="org-scope-actions">
            <button type="button" className="org-btn mini" onClick={selectAll}>全选场地</button>
            <button type="button" className="org-btn mini" onClick={clearAll}>清空</button>
          </div>
          <div className="org-scope-options">
            {options.length === 0 && <div className="side-note">当前无可选场地。</div>}
            {options.map((name) => (
              <label key={name} className="org-scope-option">
                <input type="checkbox" checked={selectedNames.includes(name)} onChange={() => toggle(name)} />
                {name}
              </label>
            ))}
          </div>
          <button type="button" className="org-btn primary org-scope-done" onClick={() => setOpen(false)}>完成</button>
        </div>
      )}
    </div>
  )
}

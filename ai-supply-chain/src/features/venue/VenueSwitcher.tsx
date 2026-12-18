import { useEffect, useMemo, useRef, useState } from 'react'
import { Building2, ChevronDown, Search, X } from 'lucide-react'
import type { CatalogVenue } from '../../api/catalog'
import { Pagination } from '../../components/ui'
import { venueTypeLabel } from '../../utils/labels'

type TypeFilter = 'all' | 'store' | 'warehouse' | 'front'
const TYPE_TABS: Array<{ key: TypeFilter; label: string }> = [
  { key: 'all', label: '全部' }, { key: 'store', label: '门店' },
  { key: 'warehouse', label: '仓库' }, { key: 'front', label: '前置仓' },
]

export default function VenueSwitcher({ venues, value, industryNames = {}, onChange }: {
  venues: CatalogVenue[]; value: string; industryNames?: Record<string, string>; onChange: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<TypeFilter>('all')
  const [keyword, setKeyword] = useState('')
  const [industry, setIndustry] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(12)
  const ref = useRef<HTMLDivElement>(null)
  const current = venues.find((venue) => venue.id === value) || venues[0]
  const industries = useMemo(() => [...new Set(venues.map((venue) => venue.industry).filter(Boolean))], [venues])
  const industryName = (id: string) => industryNames[id] || '未分业态'

  useEffect(() => {
    if (!open) return
    const onDoc = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])

  useEffect(() => { setPage(1) }, [type, keyword, industry, pageSize])

  const filtered = useMemo(() => {
    const key = keyword.trim().toLowerCase()
    return venues.filter((venue) => {
      if (type !== 'all' && venue.type !== type) return false
      if (industry && venue.industry !== industry) return false
      if (key && !`${venue.name} ${venue.code}`.toLowerCase().includes(key)) return false
      return true
    })
  }, [venues, type, industry, keyword])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageItems = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
  const counts = {
    all: venues.length,
    store: venues.filter((venue) => venue.type === 'store').length,
    warehouse: venues.filter((venue) => venue.type === 'warehouse').length,
    front: venues.filter((venue) => venue.type === 'front').length,
  }

  return (
    <div className="venue-switcher" ref={ref}>
      <div className="venue-switcher-bar">
        <button type="button" className="venue-switcher-current" aria-expanded={open} aria-controls="venue-switcher-panel" onClick={() => setOpen((prev) => !prev)}>
          <Building2 size={14} aria-hidden="true" />
          {current ? `${venueTypeLabel(current.type)} · ${current.name}` : '选择场地'}
          <span>共 {venues.length} 个场地</span>
          <ChevronDown size={13} aria-hidden="true" />
        </button>
        {current && <span className="venue-source-tag">编码 {current.code || '—'}</span>}
        {current && <span className="venue-source-tag">{current.industry ? industryName(current.industry) : '未分业态'}</span>}
        {current && current.area > 0 && <span className="venue-source-tag">面积 {current.area}㎡</span>}
        <span className="spacer" />
      </div>

      {open && (
        <div className="venue-switcher-panel" id="venue-switcher-panel">
          <div className="venue-switcher-filters">
            <div className="seg2" style={{ marginBottom: 0 }} role="tablist" aria-label="场地类型筛选">
              {TYPE_TABS.map((tab) => (
                <button key={tab.key} type="button" role="tab" aria-selected={type === tab.key} className={type === tab.key ? 'active' : ''} onClick={() => setType(tab.key)}>
                  {tab.label} {counts[tab.key]}
                </button>
              ))}
            </div>
            <label className="ui-search">
              <Search size={13} aria-hidden="true" />
              <input value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="搜索场地名称或编码" aria-label="搜索场地" />
              {keyword && <button type="button" onClick={() => setKeyword('')} aria-label="清空场地搜索"><X size={12} /></button>}
            </label>
            {industries.length > 1 && (
              <select className="ui-tool-btn" value={industry} onChange={(event) => setIndustry(event.target.value)} aria-label="按业务类型筛选场地" style={{ paddingRight: 8 }}>
                <option value="">全部业务类型</option>
                {industries.map((item) => <option key={item} value={item}>{industryName(item)}</option>)}
              </select>
            )}
            <span className="ui-filter-summary">命中 {filtered.length} 个</span>
            {(type !== 'all' || keyword || industry) && (
              <button type="button" className="ui-filter-clear" onClick={() => { setType('all'); setKeyword(''); setIndustry('') }}>清空筛选</button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="scene-month-empty">没有符合条件的场地，请调整筛选条件。</div>
          ) : (
            <div className="venue-switcher-list" role="listbox" aria-label="场地列表">
              {pageItems.map((venue) => (
                <button key={venue.id} type="button" role="option" aria-selected={venue.id === current?.id}
                  className={`venue-option ${venue.id === current?.id ? 'active' : ''}`}
                  onClick={() => { onChange(venue.id); setOpen(false) }}>
                  <b>{venue.name}</b>
                  <span>{venueTypeLabel(venue.type)}{venue.industry ? ` · ${industryName(venue.industry)}` : ''}{venue.code ? ` · ${venue.code}` : ''}</span>
                  <em>占用 {venue.occupancyPct}% · 快照 {venue.snapshotCount} 条 · 待处理 {venue.pendingRows}</em>
                </button>
              ))}
            </div>
          )}

          <Pagination page={safePage} pageSize={pageSize} total={filtered.length}
            onPageChange={setPage} pageSizeOptions={[12, 24, 48]} onPageSizeChange={setPageSize} unit="个场地" />
        </div>
      )}
    </div>
  )
}

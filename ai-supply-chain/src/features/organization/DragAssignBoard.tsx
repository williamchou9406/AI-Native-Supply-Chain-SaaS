import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Users, GripVertical, Search, Crown, CheckCircle2, X } from 'lucide-react'
import type { PersonSummary } from './orgTypes'

interface Props {
  users: Array<{ id: string; name: string; role: string; username: string }>
  assignedIds: string[]
  selectedIds: string[]
  loadSummary: (id: string) => Promise<PersonSummary>
  onToggle: (id: string) => void
  onFocusPerson: (id: string) => void
}

const CARD_W = 250
const CARD_H = 178
const GAP = 10

interface HoverState {
  id: string
  x: number
  y: number
  side: 'left' | 'right'
  data: PersonSummary | null
}

export default function DragAssignBoard({ users, assignedIds, selectedIds, loadSummary, onToggle, onFocusPerson }: Props) {
  const [keyword, setKeyword] = useState('')
  const [hover, setHover] = useState<HoverState | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const anchorRef = useRef<HTMLElement | null>(null)
  const hideTimer = useRef<number | null>(null)

  const cancelHide = () => { if (hideTimer.current) { window.clearTimeout(hideTimer.current); hideTimer.current = null } }
  const scheduleHide = () => { cancelHide(); hideTimer.current = window.setTimeout(() => setHover(null), 160) }
  useEffect(() => () => cancelHide(), [])

  const matched = users.filter((u) => !keyword || u.name.includes(keyword) || u.username.includes(keyword) || u.id.includes(keyword) || u.role.includes(keyword))
  const list = matched.slice(0, 60)

  const computePos = useCallback((el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    const leftX = r.left - CARD_W - GAP
    const side: 'left' | 'right' = leftX >= 8 ? 'left' : 'right'
    const x = side === 'left' ? leftX : Math.min(r.right + GAP, window.innerWidth - CARD_W - 8)
    const y = Math.max(8, Math.min(r.top + r.height / 2 - CARD_H / 2, window.innerHeight - CARD_H - 8))
    return { x, y, side }
  }, [])

  const reposition = useCallback(() => {
    const el = anchorRef.current
    if (!el || !document.contains(el)) { setHover(null); return }
    const pos = computePos(el)
    setHover((h) => (h && (Math.abs(h.x - pos.x) > 0.5 || Math.abs(h.y - pos.y) > 0.5 || h.side !== pos.side) ? { ...h, ...pos } : h))
  }, [computePos])

  const hoverId = hover?.id
  useLayoutEffect(() => {
    if (!hoverId) return
    reposition()
    const listEl = listRef.current
    listEl?.addEventListener('scroll', reposition, { passive: true })
    window.addEventListener('scroll', reposition, { passive: true })
    window.addEventListener('resize', reposition)
    return () => {
      listEl?.removeEventListener('scroll', reposition)
      window.removeEventListener('scroll', reposition)
      window.removeEventListener('resize', reposition)
    }
  }, [hoverId, reposition])

  const showHover = (id: string, e: React.MouseEvent) => {
    cancelHide()
    const el = e.currentTarget as HTMLElement
    anchorRef.current = el
    setHover({ id, ...computePos(el), data: null })
    loadSummary(id).then((data) => setHover((h) => (h?.id === id ? { ...h, data } : h))).catch(() => undefined)
  }

  return (
    <div className="drag-board compact">
      <div className="drag-board-head">
        <Users size={14} /><b>人员池</b>
        <span className="drag-hint">拖拽赋权 · 点击定位</span>
        <span className="spacer" />
        <span className="search-mini"><Search size={12} /><input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="姓名 / 编号" /></span>
      </div>
      <div className="drag-person-list compact" ref={listRef}>
        {list.map((u) => (
          <div key={u.id} className={`drag-person compact ${selectedIds.includes(u.id) ? 'selected' : ''}`} draggable
            onDragStart={(e) => { e.dataTransfer.setData('text/person', u.id); e.dataTransfer.effectAllowed = 'copy' }}
            onMouseEnter={(e) => showHover(u.id, e)} onMouseLeave={scheduleHide}>
            <GripVertical size={10} className="grip" />
            <span className="person-avatar small">{u.name.slice(0, 1)}</span>
            <div className="person-meta" onClick={() => { onFocusPerson(u.id); cancelHide() }}>
              <b>{u.name}{assignedIds.includes(u.id) && <span className="in-org" title="已在组织中">在组织</span>}</b>
              <em>{u.role} · {u.username}</em>
            </div>
            <button className="person-pick" title="选择" onClick={() => onToggle(u.id)}>
              {selectedIds.includes(u.id) ? <CheckCircle2 size={13} className="checked-icon" /> : <span className="pick-dot" />}
            </button>
          </div>
        ))}
        {!list.length && <div className="side-note">没有匹配的人员。</div>}
      </div>
      <div className="drag-board-foot compact">
        {selectedIds.length > 0 ? <><Crown size={11} />已选 {selectedIds.length} 人 · 拖入组织节点</> : `共 ${users.length} 人 · 悬停查看权限，点击姓名定位`}
      </div>

      {hover && createPortal(
        <div className={`person-hover glass side-${hover.side}`}
          style={{ left: hover.x, top: hover.y }}
          onMouseEnter={cancelHide} onMouseLeave={scheduleHide}>
          <div className="ph-head"><b>{hover.data?.name || users.find((u) => u.id === hover.id)?.name || '人员'}</b><button onClick={() => setHover(null)}><X size={12} /></button></div>
          {!hover.data ? <div className="ph-loading">加载权限摘要…</div> : <>
            <div className="ph-row"><span>角色</span><b>{hover.data.roles.join('、') || '—'}</b></div>
            <div className="ph-row"><span>权限</span><b>{hover.data.permissionNames.join('、') || '—'}</b></div>
            <div className="ph-row"><span>范围</span><b>{hover.data.regions.join('、') || '—'}</b></div>
            {!!hover.data.dimensions?.length && <div className="ph-row"><span>维度</span><b>{hover.data.dimensions.map((d) => ({ region: '区域', city: '城市', store: '门店', warehouse: '仓库', category: '品类' } as Record<string, string>)[d] || d).join('、')}</b></div>}
            {!!hover.data.fields?.length && <div className="ph-row sensitive"><span>敏感</span><b>{hover.data.fields.join('、')}</b></div>}
            <div className="ph-row"><span>节点</span><b>{hover.data.nodes.join('、') || '—'}</b></div>
          </>}
        </div>, document.body,
      )}
    </div>
  )
}

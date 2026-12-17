import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Crown, UserRound, Lock, MapPin, Building2, Network, Store, ChevronUp, Minus, Plus, LocateFixed, Edit3, Trash2, UserPlus, UsersRound, Layers3 } from 'lucide-react'
import type { OrgTreeNode, NodeAssignee, OrgNodeKind } from '../../api/organization'

interface Props {
  nodes: OrgTreeNode[]
  assignees: NodeAssignee[]
  selectedUserId: string | null
  currentUserId: string
  editable: boolean
  onSelectNode: (id: string) => void
  onSelectPerson: (userId: string) => void
  onDropPerson: (nodeId: string, userId: string) => void
  onDropCity: (nodeId: string, city: string) => void
  onAddNode: (parentId: string | null) => void
  onEditNode: (node: OrgTreeNode) => void
  onDeleteNode: (node: OrgTreeNode) => void
  onNotice: (message: string, kind?: 'error') => void
}

const KIND_META: Record<OrgNodeKind, { label: string; icon: typeof Crown; tint: string }> = {
  decision: { label: '决策层', icon: Crown, tint: '#6A5BD8' }, department: { label: '部门', icon: Building2, tint: '#8A7BFF' },
  region: { label: '大区', icon: MapPin, tint: '#2563EB' }, city: { label: '城市', icon: Network, tint: '#16A34A' }, store: { label: '门店', icon: Store, tint: '#F59E0B' },
}
const UP_LIMIT = 2
const DOWN_LIMIT = 2
const FOCUS_STORAGE_KEY = 'org-tree-focus'
const VIEW_STORAGE_KEY = 'org-tree-view'

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch { return fallback }
}

function writeStored(key: string, value: unknown) {
  try { sessionStorage.setItem(key, JSON.stringify(value)) } catch { /* 隐私模式忽略 */ }
}

interface TreeItem extends OrgTreeNode { children: TreeItem[] }

function buildTree(nodes: OrgTreeNode[]): TreeItem[] {
  const map = new Map<string, TreeItem>()
  nodes.forEach((n) => map.set(n.id, { ...n, children: [] }))
  const roots: TreeItem[] = []
  map.forEach((item) => {
    const parent = item.parentId && map.get(item.parentId)
    if (parent) parent.children.push(item)
    else roots.push(item)
  })
  const sort = (items: TreeItem[]) => { items.sort((a, b) => a.order - b.order); items.forEach((i) => sort(i.children)) }
  sort(roots)
  return roots
}

/** 从指定节点出发，保留自身完整下级链与上 2 级直系祖先；祖先节点仅保留通向自身的唯一分支，不展示兄弟部门。 */
function scopedTree(roots: TreeItem[], focusId: string | null): { tree: TreeItem[]; focus: TreeItem | null; path: TreeItem[] } {
  const find = (items: TreeItem[], id: string, chain: TreeItem[]): { node: TreeItem; path: TreeItem[] } | null => {
    for (const item of items) {
      if (item.id === id) return { node: item, path: [...chain, item] }
      const hit = find(item.children, id, [...chain, item])
      if (hit) return hit
    }
    return null
  }
  let hit = focusId ? find(roots, focusId, []) : null
  if (!hit) hit = roots[0] ? { node: roots[0], path: [roots[0]] } : null
  if (!hit) return { tree: [], focus: null, path: [] }

  const cutDown = (node: TreeItem, depth: number): TreeItem => ({
    ...node, children: depth >= DOWN_LIMIT ? [] : node.children.map((c) => cutDown(c, depth + 1)),
  })
  let tree = cutDown(hit.node, 0)
  const path = hit.path
  for (let i = Math.max(0, path.length - 1 - UP_LIMIT); i < path.length - 1; i++) {
    tree = { ...path[i], children: [tree] }
  }
  return { tree: [tree], focus: hit.node, path }
}

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg,#6A5BD8,#9B8CFF)', 'linear-gradient(135deg,#2563EB,#60A5FA)',
  'linear-gradient(135deg,#16A34A,#4ADE80)', 'linear-gradient(135deg,#EA580C,#FBBF24)',
  'linear-gradient(135deg,#DB2777,#F472B6)', 'linear-gradient(135deg,#0891B2,#67E8F9)',
]
const avatarGradient = (name: string) => {
  let sum = 0
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i)
  return AVATAR_GRADIENTS[sum % AVATAR_GRADIENTS.length]
}

export default function OrgTree({ nodes, assignees, selectedUserId, currentUserId, editable, onSelectNode, onSelectPerson, onDropPerson, onDropCity, onAddNode, onEditNode, onDeleteNode, onNotice }: Props) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const visibleNodes = useMemo(() => nodes.filter((n) => !n.hidden), [nodes])
  const roots = useMemo(() => buildTree(visibleNodes), [visibleNodes])
  const byNode = useMemo(() => {
    const map = new Map<string, NodeAssignee[]>()
    assignees.forEach((a) => map.set(a.nodeId, [...(map.get(a.nodeId) || []), a]))
    return map
  }, [assignees])

  const ownNode = useMemo(() => assignees.find((a) => a.userId === currentUserId)?.nodeId || null, [assignees, currentUserId])
  const [focusId, setFocusId] = useState<string | null>(() => readStored<string | null>(FOCUS_STORAGE_KEY, null) || ownNode)
  const didInitFocus = useRef(false)
  useEffect(() => {
    if (!didInitFocus.current) { didInitFocus.current = true; return }
    if (!readStored<string | null>(FOCUS_STORAGE_KEY, null) && ownNode) setFocusId(ownNode)
  }, [ownNode])
  useEffect(() => {
    if (!selectedUserId) return
    const nodeId = assignees.find((a) => a.userId === selectedUserId)?.nodeId
    if (nodeId) setFocusId(nodeId)
  }, [selectedUserId, assignees])
  useEffect(() => { writeStored(FOCUS_STORAGE_KEY, focusId) }, [focusId])

  const scoped = useMemo(() => scopedTree(roots, focusId), [roots, focusId])

  const stats = useMemo(() => {
    let nodeCount = 0
    let peopleCount = 0
    const walk = (n: TreeItem) => { nodeCount += 1; peopleCount += (byNode.get(n.id) || []).length; n.children.forEach(walk) }
    scoped.tree.forEach(walk)
    return { nodeCount, peopleCount, depth: Math.max(0, scoped.path.length - 2) }
  }, [scoped.tree, scoped.path, byNode])

  const applyZoom = useCallback((delta: number) => setZoom((z) => Math.min(1.8, Math.max(0.5, Number((z + delta).toFixed(2))))), [])
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const stored = readStored<{ left: number; top: number; zoom: number } | null>(VIEW_STORAGE_KEY, null)
    if (stored) {
      setZoom(stored.zoom)
      zoomRef.current = stored.zoom
      requestAnimationFrame(() => { el.scrollLeft = stored.left; el.scrollTop = stored.top })
    }
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      applyZoom(e.deltaY > 0 ? -0.1 : 0.1)
    }
    const save = () => writeStored(VIEW_STORAGE_KEY, { left: el.scrollLeft, top: el.scrollTop, zoom: zoomRef.current })
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('scroll', save, { passive: true })
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('scroll', save); save() }
  }, [applyZoom])

  const clearFocus = () => {
    setFocusId(null)
    try { sessionStorage.removeItem(FOCUS_STORAGE_KEY) } catch { /* 隐私模式忽略 */ }
  }
  const goUp = () => {
    const parent = scoped.path.length > 1 ? scoped.path[scoped.path.length - 2].id : null
    if (parent) setFocusId(parent)
    else onNotice('已在最高可视层级', 'error')
  }

  const renderNode = (node: TreeItem) => {
    const meta = KIND_META[node.kind]
    const Icon = meta.icon
    const owners = byNode.get(node.id) || []
    const isFocus = scoped.focus?.id === node.id
    const isOwn = node.id === ownNode
    return (
      <li key={node.id} className="chart-branch">
        <div className={`chart-card kind-${node.kind} ${dragOver === node.id ? 'drag-over' : ''} ${isFocus ? 'is-focus' : ''} ${isOwn ? 'is-own' : ''}`}
          style={{ ['--kind-tint' as string]: meta.tint }}
          onDragOver={(e) => { e.preventDefault(); setDragOver(node.id) }} onDragLeave={() => setDragOver(null)}
          onDrop={(e) => {
            e.preventDefault(); setDragOver(null)
            const person = e.dataTransfer.getData('text/person')
            const city = e.dataTransfer.getData('text/city')
            if (person) onDropPerson(node.id, person)
            else if (city) onDropCity(node.id, city)
          }}>
          <div className="chart-card-glow" />
          <div className="chart-card-top">
            <span className="chart-kind-icon"><Icon size={14} /></span>
            <span className="chart-kind-label">{meta.label}</span>
            {isOwn && <span className="chart-own-badge"><LocateFixed size={9} />我的岗位</span>}
            {isFocus && !isOwn && <span className="chart-focus-badge">当前视野</span>}
            {node.source === 'oa' && <span className="chart-oa" title="OA 来源只读"><Lock size={10} /></span>}
            {editable && node.source !== 'oa' && <span className="chart-node-actions">
              <button title="新增下级部门" onClick={() => onAddNode(node.id)}><UserPlus size={11} /></button>
              <button title="编辑部门" onClick={() => onEditNode(node)}><Edit3 size={11} /></button>
              <button title="删除部门" onClick={() => onDeleteNode(node)}><Trash2 size={11} /></button>
            </span>}
          </div>
          <div className="chart-card-name" onClick={() => onSelectNode(node.id)}>{node.name}</div>
          <div className="chart-owners">
            {owners.map((o) => (
              <span key={o.id} className={`chart-owner ${o.primary ? 'primary' : 'deputy'} ${selectedUserId === o.userId ? 'active' : ''}`}
                onClick={() => onSelectPerson(o.userId)} title={`${o.userName} · ${o.role}`}>
                <span className="chart-owner-avatar" style={{ background: avatarGradient(o.userName) }}>{o.userName.slice(0, 1)}</span>
                <span className="chart-owner-info"><b>{o.userName}</b><em>{o.role}</em></span>
                {o.primary && <Crown size={9} className="chart-owner-crown" />}
              </span>
            ))}
            {!owners.length && <span className="chart-empty"><UserRound size={11} />拖入人员即可快速赋权</span>}
          </div>
          <div className="chart-card-foot">
            <button onClick={() => setFocusId(node.id)}>下钻查看</button>
            <span className="chart-foot-stats"><b>{owners.length}</b> 人{node.children.length > 0 && <><i>·</i><b>{node.children.length}</b> 下级</>}</span>
          </div>
        </div>
        {node.children.length > 0 && <ul className="chart-children">{node.children.map(renderNode)}</ul>}
      </li>
    )
  }

  return (
    <div className="org-tree chart-mode">
      <div className="org-tree-head">
        <Network size={16} /><b>组织架构图</b>
        <span className="chart-head-stats"><Layers3 size={12} />{stats.nodeCount} 节点<UsersRound size={12} />{stats.peopleCount} 人</span>
        <span className="spacer" />
        {editable && <button className="chart-add-root" onClick={() => onAddNode(null)}><Plus size={13} />新增部门</button>}
        <div className="chart-zoom">
          <button onClick={() => applyZoom(-0.1)} title="缩小"><Minus size={13} /></button>
          <span>{Math.round(zoom * 100)}%</span>
          <button onClick={() => applyZoom(0.1)} title="放大"><Plus size={13} /></button>
          <button onClick={goUp} title="返回上级"><ChevronUp size={13} /></button>
          <button onClick={() => setFocusId(ownNode || roots[0]?.id || null)} title="回到我的视野"><LocateFixed size={13} /></button>
          <button onClick={clearFocus} title="显示全部层级"><Network size={13} /></button>
        </div>
      </div>
      <div className="chart-path">
        <span className="chart-path-label">路径</span>
        {scoped.path.map((p, i) => <button key={p.id} className={i === scoped.path.length - 1 ? 'current' : ''} onClick={() => setFocusId(p.id)}>{p.name}</button>)}
      </div>
      <div className="chart-viewport" ref={viewportRef}>
        <div className="chart-canvas" style={{ transform: `scale(${zoom})` }}>
          {scoped.tree.length ? <ul className="chart-tree">{scoped.tree.map(renderNode)}</ul> : <div className="side-note">暂无可视组织节点。</div>}
        </div>
      </div>
      <div className="chart-legend">
        <span className="chart-legend-title">图例</span>
        {(Object.keys(KIND_META) as OrgNodeKind[]).map((k) => <span key={k} className="legend-item"><i style={{ background: KIND_META[k].tint }} />{KIND_META[k].label}</span>)}
        <span className="legend-sep" />
        <span className="legend-item"><i className="legend-primary" />主负责人</span>
        <span className="legend-item"><i className="legend-deputy" />协作成员</span>
        <span className="legend-hint">Ctrl + 滚轮缩放 · 拖入人员赋权</span>
      </div>
    </div>
  )
}

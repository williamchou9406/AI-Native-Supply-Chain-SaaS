import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Eye, EyeOff, GripVertical, Plus, Settings2, X } from 'lucide-react'
import { savePlaybookScenes, type PlaybookScenePreference } from '../../api/client'

interface Props {
  scenes: PlaybookScenePreference[]
  active: string
  defaultScenes: string[]
  onSelect: (scene: string) => void
  onSaved: (scenes: PlaybookScenePreference[], memory: string) => void
}

type DraftScene = PlaybookScenePreference & { _key: string }
function withKeys(items: PlaybookScenePreference[]): DraftScene[] {
  return items.map((item) => ({ ...item, _key: crypto.randomUUID() }))
}

function move<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length || from === to) return items
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

export default function SceneTagBar({ scenes, active, defaultScenes, onSelect, onSaved }: Props) {
  const [expanded, setExpanded] = useState(true)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<DraftScene[]>(() => withKeys(scenes))
  const [newTag, setNewTag] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const dragIndex = useRef<number | null>(null)

  useEffect(() => { if (!editing) setDraft(withKeys(scenes)) }, [scenes, editing])

  const visible = useMemo(() => scenes.filter((item) => !item.hidden), [scenes])
  const displayed = editing || expanded ? scenes : visible

  const startEdit = () => {
    setDraft(withKeys(scenes))
    setEditing(true)
    setMessage('')
  }

  const cancelEdit = () => {
    setDraft(withKeys(scenes))
    setEditing(false)
    setMessage('')
  }

  const save = () => {
    const cleaned = draft
      .map((item) => ({ name: item.name.trim(), hidden: item.hidden, custom: item.custom }))
      .filter((item) => item.name)
    if (!cleaned.length) { setMessage('至少保留一个场景标签'); return }
    setSaving(true)
    savePlaybookScenes(cleaned)
      .then((res) => {
        setEditing(false)
        onSaved(res.scenes, res.memory)
        if (!res.scenes.some((item) => !item.hidden && item.name === active)) {
          onSelect(res.scenes.find((item) => !item.hidden)?.name || '')
        }
        setMessage('已保存并记入 Agent 偏好')
      })
      .catch((e: unknown) => setMessage(e instanceof Error ? e.message : '保存失败'))
      .finally(() => setSaving(false))
  }

  const addTag = () => {
    const name = newTag.trim()
    if (!name) return
    if (draft.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      setMessage('标签已存在'); return
    }
    setDraft([...draft, { name, hidden: false, custom: true, _key: crypto.randomUUID() }])
    setNewTag('')
    setMessage('')
  }

  const resetOrder = () => {
    const map = new Map(draft.map((item) => [item.name, item]))
    setDraft(withKeys(defaultScenes.map((name) => map.get(name) || { name, hidden: false, custom: false })
      .concat(draft.filter((item) => !defaultScenes.includes(item.name)))))
  }

  if (!editing) {
    return (
      <div className="scene-tag-section">
        <div className="scene-tag-toolbar">
          <div className="scene-tag-title">场景标签 <span>{visible.length} / {scenes.length} 可见</span></div>
          <div className="scene-tag-actions">
            <button type="button" className="chip" onClick={() => setExpanded((value) => !value)}>
              {expanded ? <EyeOff size={12} /> : <Eye size={12} />} {expanded ? '收起已隐藏' : '全部展开'}
            </button>
            <button type="button" className="chip" onClick={startEdit}><Settings2 size={12} /> 编辑标签</button>
          </div>
        </div>
        <div className="scenario-bar">
          {displayed.map((item) => (
            <button
              key={item.name}
              className={`${active === item.name ? 'active' : ''} ${item.hidden ? 'hidden-tag' : ''}`}
              onClick={() => !item.hidden && onSelect(item.name)}
              disabled={item.hidden}
              title={item.hidden ? '已隐藏' : item.custom ? '自定义场景' : item.name}
            >
              {item.name}
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="scene-editor">
      <div className="scene-editor-head">
        <div><b>编辑场景标签</b><small>拖动或点击箭头调整顺序；隐藏的标签不会出现在日常视图，但会保留在编辑区</small></div>
        <button type="button" className="chip" onClick={resetOrder}>恢复默认顺序</button>
      </div>
      <div className="scene-editor-list">
        {draft.map((item, index) => (
          <div
            key={item._key || `${item.name}-${index}`}
            className="scene-editor-row"
            draggable
            onDragStart={() => { dragIndex.current = index }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => {
              if (dragIndex.current === null) return
              setDraft(move(draft, dragIndex.current, index))
              dragIndex.current = null
            }}
          >
            <GripVertical size={14} className="scene-grip" aria-hidden="true" />
            <input
              value={item.name}
              onChange={(event) => setDraft(draft.map((row, i) => i === index ? { ...row, name: event.target.value } : row))}
              aria-label={`场景名称 ${index + 1}`}
            />
            <button type="button" className="icon-btn" disabled={index === 0} onClick={() => setDraft(move(draft, index, index - 1))} title="上移"><ArrowUp size={13} /></button>
            <button type="button" className="icon-btn" disabled={index === draft.length - 1} onClick={() => setDraft(move(draft, index, index + 1))} title="下移"><ArrowDown size={13} /></button>
            <button
              type="button"
              className={`icon-btn ${item.hidden ? 'muted-on' : ''}`}
              onClick={() => setDraft(draft.map((row, i) => i === index ? { ...row, hidden: !row.hidden } : row))}
              title={item.hidden ? '显示' : '隐藏'}
            >
              {item.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
            <button type="button" className="icon-btn danger" onClick={() => setDraft(draft.filter((_, i) => i !== index))} title="删除"><X size={13} /></button>
          </div>
        ))}
      </div>
      <div className="scene-editor-add">
        <input value={newTag} onChange={(event) => setNewTag(event.target.value)} placeholder="新增业态或节日，例如：开学季、会员日" />
        <button type="button" className="chip" onClick={addTag}><Plus size={12} /> 添加</button>
      </div>
      <div className="scene-editor-foot">
        <span>{message}</span>
        <div>
          <button type="button" className="chip" onClick={cancelEdit}>取消</button>
          <button type="button" className="btn primary" style={{ width: 'auto', padding: '0 20px' }} disabled={saving} onClick={save}>
            <Check size={14} /> {saving ? '保存中…' : '保存并记忆'}
          </button>
        </div>
      </div>
    </div>
  )
}

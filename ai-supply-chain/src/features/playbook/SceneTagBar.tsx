import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CalendarDays, Check, ChevronDown, Eye, EyeOff, GripVertical, Plus, Settings2, X } from 'lucide-react'
import { savePlaybookScenes, type CalendarHoliday, type PlaybookScenePreference, type SceneCalendar } from '../../api/client'
import { sceneLevelLabel } from '../../utils/labels'
import { uuid } from '../../lib/uuid'

type SceneGroup = { month: number; label: string; scenes: string[] }

interface Props {
  scenes: PlaybookScenePreference[]
  active: string
  defaultScenes: string[]
  groups?: SceneGroup[]
  calendar: SceneCalendar | null
  onSelect: (scene: string) => void
  onSaved: (scenes: PlaybookScenePreference[], memory: string) => void
}

type DraftScene = PlaybookScenePreference & { _key: string }
function withKeys(items: PlaybookScenePreference[]): DraftScene[] {
  return items.map((item) => ({ ...item, _key: uuid() }))
}

function move<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length || from === to) return items
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

export default function SceneTagBar({ scenes, active, defaultScenes, groups, calendar, onSelect, onSaved }: Props) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<DraftScene[]>(() => withKeys(scenes))
  const [newTag, setNewTag] = useState('')
  const [newMonth, setNewMonth] = useState('1')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [month, setMonth] = useState(() => calendar?.currentMonth || new Date().getMonth() + 1)
  const [open, setOpen] = useState(false)
  const dragIndex = useRef<number | null>(null)
  const barRef = useRef<HTMLDivElement>(null)

  useEffect(() => { if (!editing) setDraft(withKeys(scenes)) }, [scenes, editing])
  useEffect(() => { if (calendar && !open) setMonth((current) => current || calendar.currentMonth) }, [calendar, open])
  useEffect(() => {
    if (!open) return
    const onDoc = (event: MouseEvent) => { if (!barRef.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])

  const sceneMonth = (scene: PlaybookScenePreference): number => {
    if (scene.month !== undefined) return scene.month
    if (calendar?.sceneMonths?.[scene.name] !== undefined) return calendar.sceneMonths[scene.name]
    const group = (groups || []).find((item) => item.scenes.includes(scene.name))
    return group?.month ?? 0
  }

  const hiddenCount = scenes.filter((item) => item.hidden).length
  const holidayMap = new Map<string, CalendarHoliday>()
  for (const item of calendar?.months || []) for (const holiday of item.holidays) holidayMap.set(holiday.name, holiday)

  const monthHolidays: CalendarHoliday[] = []
  {
    const seen = new Set<string>()
    for (const holiday of calendar?.months.find((item) => item.month === month)?.holidays || []) {
      if (!seen.has(holiday.name)) { seen.add(holiday.name); monthHolidays.push(holiday) }
    }
    // 自定义标签（含自定义月份）也进入对应月份弹出层
    for (const scene of scenes) {
      if (seen.has(scene.name) || scene.hidden) continue
      if (sceneMonth(scene) === month) {
        seen.add(scene.name)
        monthHolidays.push({
          name: scene.name, month, date: '', daysLeft: 0, level: '自定义场景',
          description: '你的自定义场景标签，按当前业态与实时态势生成作战计划。', upcoming: true,
        })
      }
    }
  }

  const currentMonthLabel = `${calendar?.currentMonth || month} 月`
  const nextHoliday = calendar?.nextHoliday || null
  const activeHoliday = holidayMap.get(active)
  const monthLabels = Array.from({ length: 12 }, (_, index) => index + 1)
  const monthHasHoliday = (value: number) => {
    const calendarHolidays = calendar?.months.find((item) => item.month === value)?.holidays || []
    if (calendarHolidays.length) return true
    return scenes.some((scene) => !scene.hidden && sceneMonth(scene) === value)
  }

  const save = () => {
    const cleaned: PlaybookScenePreference[] = []
    const seen = new Set<string>()
    for (const item of draft) {
      const name = item.name.trim()
      const key = name.toLowerCase()
      if (!name || seen.has(key)) continue
      seen.add(key)
      cleaned.push({ name, hidden: item.hidden, custom: item.custom, month: item.month })
    }
    if (!cleaned.length) { setMessage('至少保留一个场景标签'); return }
    setSaving(true)
    savePlaybookScenes(cleaned)
      .then((res) => {
        setEditing(false)
        onSaved(res.scenes, res.memory)
        if (!res.scenes.some((item) => !item.hidden && item.name === active)) {
          onSelect(res.scenes.find((item) => !item.hidden)?.name || '')
        }
        setMessage('已保存并记入智能助理偏好')
      })
      .catch((e: unknown) => setMessage(e instanceof Error ? e.message : '保存失败'))
      .finally(() => setSaving(false))
  }

  const addTag = () => {
    const name = newTag.trim()
    if (!name) return
    if (draft.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      setMessage('标签已存在，已自动去重'); return
    }
    const parsedMonth = Number(newMonth)
    setDraft([...draft, { name, hidden: false, custom: true, month: parsedMonth, _key: uuid() }])
    setNewTag('')
    setMessage('')
  }

  const resetOrder = () => {
    const map = new Map(draft.map((item) => [item.name, item]))
    const rest = draft.filter((item) => !defaultScenes.includes(item.name))
    setDraft(withKeys(defaultScenes.map((name) => map.get(name) || {
      name, hidden: false, custom: false, month: calendar?.sceneMonths?.[name] ?? 0,
    }).concat(rest)))
  }

  const toggleDraftHidden = (index: number) => setDraft(draft.map((row, i) => i === index ? { ...row, hidden: !row.hidden } : row))

  if (editing) {
    return (
      <div className="scene-editor">
        <div className="scene-editor-head">
          <div><b>编辑场景标签</b><small>标签按月份归组；隐藏的标签不会出现在月份弹层中，自定义标签可选择所属月份</small></div>
          <button type="button" className="chip" onClick={resetOrder}>恢复默认顺序</button>
        </div>
        <div className="scene-editor-list">
          {draft.map((item, index) => (
            <div key={item._key || `${item.name}-${index}`} className="scene-editor-row" draggable
              onDragStart={() => { dragIndex.current = index }} onDragOver={(event) => event.preventDefault()}
              onDrop={() => { if (dragIndex.current === null) return; setDraft(move(draft, dragIndex.current, index)); dragIndex.current = null }}>
              <GripVertical size={14} className="scene-grip" aria-hidden="true" />
              <input value={item.name} onChange={(event) => setDraft(draft.map((row, i) => i === index ? { ...row, name: event.target.value } : row))} aria-label={`场景名称 ${index + 1}`} />
              <select value={item.month ?? sceneMonth(item)} onChange={(event) => setDraft(draft.map((row, i) => i === index ? { ...row, month: Number(event.target.value) } : row))} aria-label={`${item.name} 所属月份`} title="所属月份">
                {monthLabels.map((value) => <option key={value} value={value}>{value} 月</option>)}
                <option value={0}>常态</option>
              </select>
              <button type="button" className="icon-btn" disabled={index === 0} onClick={() => setDraft(move(draft, index, index - 1))} title="上移"><ArrowUp size={13} /></button>
              <button type="button" className="icon-btn" disabled={index === draft.length - 1} onClick={() => setDraft(move(draft, index, index + 1))} title="下移"><ArrowDown size={13} /></button>
              <button type="button" className={`icon-btn ${item.hidden ? 'muted-on' : ''}`} onClick={() => toggleDraftHidden(index)} title={item.hidden ? '显示' : '隐藏'}>
                {item.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
              <button type="button" className="icon-btn danger" onClick={() => setDraft(draft.filter((_, i) => i !== index))} title="删除"><X size={13} /></button>
            </div>
          ))}
        </div>
        <div className="scene-editor-add">
          <input value={newTag} onChange={(event) => setNewTag(event.target.value)} placeholder="新增自定义场景，例如：店庆日" aria-label="新增自定义场景" />
          <select value={newMonth} onChange={(event) => setNewMonth(event.target.value)} aria-label="新增场景所属月份">
            {monthLabels.map((value) => <option key={value} value={value}>{value} 月</option>)}
            <option value={0}>常态</option>
          </select>
          <button type="button" className="chip" onClick={addTag}><Plus size={12} /> 添加</button>
        </div>
        <div className="scene-editor-foot">
          <span>{message}</span>
          <div>
            <button type="button" className="chip" onClick={() => { setDraft(withKeys(scenes)); setEditing(false); setMessage('') }}>取消</button>
            <button type="button" className="btn primary" style={{ width: 'auto', padding: '0 20px' }} disabled={saving} onClick={save}>
              <Check size={14} /> {saving ? '保存中…' : '保存并记忆'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="scene-tag-section" ref={barRef}>
      <div className="scene-tag-toolbar">
        <div className="scene-tag-title">场景标签 <span>{currentMonthLabel} · 已选「{active || '未选择'}」{hiddenCount ? ` · 隐藏 ${hiddenCount}` : ''}</span></div>
        <div className="scene-tag-actions">
          <button type="button" className="chip" onClick={() => setEditing(true)}><Settings2 size={12} /> 编辑标签</button>
        </div>
      </div>

      <div className="scene-month-rail" role="tablist" aria-label="按月份查看节假日">
        {monthLabels.map((value) => {
          const selected = month === value
          const isCurrent = calendar?.currentMonth === value
          return (
            <button key={value} type="button" role="tab" aria-selected={selected} aria-controls="scene-month-popover"
              className={`scene-month-tab ${selected ? 'active' : ''} ${isCurrent ? 'is-current' : ''}`}
              onClick={() => { setMonth(value); setOpen((prev) => (selected ? !prev : true)) }}>
              <span>{value} 月</span>
              {isCurrent && <em>本月</em>}
              {monthHasHoliday(value) && <i aria-hidden="true" />}
            </button>
          )
        })}
        <button type="button" role="tab" aria-selected={month === 0} aria-controls="scene-month-popover"
          className={`scene-month-tab scene-month-tab-regular ${month === 0 ? 'active' : ''}`}
          onClick={() => { setMonth(0); setOpen((prev) => (month === 0 ? !prev : true)) }}>
          <span>常态</span>
        </button>
      </div>

      <div className="scene-default-info">
        <CalendarDays size={14} aria-hidden="true" />
        {nextHoliday ? (
          <span>
            {calendar?.currentMonth || month} 月临近节假日：
            <button type="button" className="scene-next-link" onClick={() => onSelect(nextHoliday.name)}>
              {nextHoliday.name}（{nextHoliday.date.slice(5)}，{nextHoliday.daysLeft === 0 ? '就是今天' : `还有 ${nextHoliday.daysLeft} 天`}）
            </button>
            {activeHoliday && activeHoliday.name !== nextHoliday.name ? ` · 当前已选：${activeHoliday.date.slice(5)} ${activeHoliday.name}` : ''}
          </span>
        ) : <span>当前月份暂无临近节假日，可点击月份查看或编辑自定义场景。</span>}
        <span className="spacer" />
        <button type="button" className="chip" onClick={() => setOpen((prev) => !prev)} aria-expanded={open} aria-controls="scene-month-popover">
          {month === 0 ? '常态场景' : `${month} 月节假日`} <ChevronDown size={12} className={open ? 'rot' : ''} aria-hidden="true" />
        </button>
      </div>

      {open && (
        <div id="scene-month-popover" className="scene-month-popover" role="region" aria-label={month === 0 ? '常态场景' : `${month} 月节假日`}>
          {month === 0 ? (
            <div className="scene-holiday-grid">
              {scenes.filter((scene) => sceneMonth(scene) === 0 && !scene.hidden).map((scene) => (
                <button key={scene.name} type="button" className={`scene-holiday-card ${active === scene.name ? 'active' : ''}`} onClick={() => { onSelect(scene.name); setOpen(false) }}>
                  <b>{scene.name}</b><span>常态场景 · 按需启用</span>
                </button>
              ))}
            </div>
          ) : monthHolidays.length === 0 ? (
            <div className="scene-month-empty">本月暂无内置节假日，可点击右上角「编辑标签」新增自定义场景并指定月份。</div>
          ) : (
            <div className="scene-holiday-grid">
              {monthHolidays.map((holiday) => {
                const pref = scenes.find((item) => item.name === holiday.name)
                const hidden = pref?.hidden
                if (hidden) return null
                return (
                  <button key={holiday.name} type="button" className={`scene-holiday-card ${active === holiday.name ? 'active' : ''}`}
                    onClick={() => { onSelect(holiday.name); setOpen(false) }}>
                    <div className="scene-holiday-card-head">
                      <b>{holiday.name}</b>
                      <span className={`st ${holiday.level.includes('L5') ? 'bad' : holiday.level.includes('L4') ? 'warn' : 'info'}`}>{sceneLevelLabel(holiday.level)}</span>
                    </div>
                    {holiday.date && (
                      <span className="scene-holiday-date">
                        {holiday.date} · {holiday.daysLeft === 0 ? '就是今天' : holiday.daysLeft > 0 ? `还有 ${holiday.daysLeft} 天` : '已过'}
                      </span>
                    )}
                    <p>{holiday.description}</p>
                    {active === holiday.name && <em className="scene-holiday-current">当前场景</em>}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

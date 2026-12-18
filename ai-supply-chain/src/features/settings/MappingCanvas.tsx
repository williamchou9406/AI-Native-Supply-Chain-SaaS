import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import type {
  Binding, ConnectorFieldMeta, ConnectorObjectMeta, ConnectorView, DraftMappingInput,
  ExternalField, ValueMapping,
} from '../../api/connectors'
import { addConnectorBinding, deleteConnectorBinding, requestAssistPlan, saveConnectorMappings } from '../../api/connectors'
import { assistReducer, initialAssistState } from '../integration/assistState'

const TYPE_LABEL: Record<string, string> = {
  text: '文本', number: '数字', integer: '整数', date: '日期', datetime: '时间', enum: '选项', multienum: '多选',
  string: '文本', boolean: '布尔', array: '列表', object: '对象',
}

interface LineGeometry { externalField: string; internalField: string; path: string; x1: number; y1: number; x2: number; y2: number }

function transformForField(field: ConnectorFieldMeta | undefined): string {
  if (!field) return 'direct'
  if (field.type === 'date') return 'date'
  if (field.type === 'number' || field.type === 'integer') return 'number'
  return 'direct'
}

export default function MappingCanvas({
  connector, objectType, objectMeta, transforms, externalFields, initialDraft, savedValueMappings, bindings, onSaved, onBindingsChanged,
}: {
  connector: ConnectorView
  objectType: string
  objectMeta: ConnectorObjectMeta
  transforms: Array<{ value: string; label: string }>
  externalFields: ExternalField[]
  initialDraft: DraftMappingInput[]
  savedValueMappings: ValueMapping[]
  bindings: Binding[]
  onSaved: () => void
  onBindingsChanged: () => void
}) {
  const [assist, dispatch] = useReducer(assistReducer, initialDraft, initialAssistState)
  const [selectedInternal, setSelectedInternal] = useState('')
  const [selectedExternal, setSelectedExternal] = useState('')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState('')
  const [agentMessage, setAgentMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [lines, setLines] = useState<LineGeometry[]>([])
  const [valueMappings, setValueMappings] = useState<ValueMapping[]>(() =>
    savedValueMappings.filter((row) => row.objectType === objectType).map((row) => ({ ...row })))
  const enumFields = useMemo(() => objectMeta.fields.filter((field) => field.enumValues.length > 0), [objectMeta.fields])
  const [valueForm, setValueForm] = useState({
    fieldName: enumFields[0]?.key || '', externalValue: '', internalValue: enumFields[0]?.enumValues[0] || '',
  })
  const valueFieldMeta = enumFields.find((field) => field.key === valueForm.fieldName)
  const [bindingForm, setBindingForm] = useState({ entityType: 'location', externalId: '', internalId: '' })
  const workspaceRef = useRef<HTMLDivElement>(null)
  const leftRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const rightRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const settleTimer = useRef<number | null>(null)

  const draft = assist.draft
  const mappingByInternal = useMemo(() => new Map(draft.map((item) => [item.internalField, item])), [draft])
  const mappingByExternal = useMemo(() => new Map(draft.map((item) => [item.externalField, item])), [draft])
  const internalByKey = useMemo(() => new Map(objectMeta.fields.map((field) => [field.key, field])), [objectMeta.fields])
  const externalByRaw = useMemo(() => new Map(externalFields.map((field) => [field.rawName, field])), [externalFields])

  const rightFields = useMemo(() => {
    const list = [...externalFields]
    for (const item of draft) {
      if (!list.some((field) => field.rawName === item.externalField)) {
        list.push({
          rawName: item.externalField, label: item.externalField, description: '已有对接关系中的第三方字段',
          type: 'string', required: false, example: '',
        })
      }
    }
    return list
  }, [externalFields, draft])
  const filteredRight = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    if (!keyword) return rightFields
    return rightFields.filter((field) =>
      field.label.toLowerCase().includes(keyword) || field.rawName.toLowerCase().includes(keyword)
      || field.example.toLowerCase().includes(keyword))
  }, [rightFields, search])

  const updateLines = useCallback(() => {
    const container = workspaceRef.current
    if (!container) return
    const base = container.getBoundingClientRect()
    const next: LineGeometry[] = []
    for (const item of draft) {
      const left = leftRefs.current[item.internalField]
      const right = rightRefs.current[item.externalField]
      if (!left || !right) continue
      const lr = left.getBoundingClientRect()
      const rr = right.getBoundingClientRect()
      const x1 = lr.right - base.left
      const y1 = lr.top + lr.height / 2 - base.top
      const x2 = rr.left - base.left
      const y2 = rr.top + rr.height / 2 - base.top
      const mid = Math.max(18, (x2 - x1) / 2)
      next.push({
        externalField: item.externalField, internalField: item.internalField,
        x1, y1, x2, y2, path: `M ${x1} ${y1} C ${x1 + mid} ${y1}, ${x2 - mid} ${y2}, ${x2} ${y2}`,
      })
    }
    setLines(next)
  }, [draft])

  useLayoutEffect(() => {
    updateLines()
    const container = workspaceRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => updateLines())
    observer.observe(container)
    return () => observer.disconnect()
  }, [updateLines, assist.phase])

  useEffect(() => {
    const onResize = () => updateLines()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [updateLines])

  useEffect(() => {
    if (assist.phase !== 'planning') return
    const timer = window.setTimeout(() => dispatch({ type: 'tick' }), 420)
    return () => window.clearTimeout(timer)
  }, [assist.phase, assist.queue.length, assist.draft.length])

  const prevPhaseRef = useRef(assist.phase)
  useEffect(() => {
    const prev = prevPhaseRef.current
    prevPhaseRef.current = assist.phase
    if (prev === 'planning' && assist.phase === 'idle' && assist.applied.length > 0) {
      setAgentMessage(`已按建议自动对齐 ${assist.applied.length} 个字段，请核对后点击「保存对接方案」。`)
      }
  }, [assist.phase, assist.applied.length])

  useEffect(() => () => {
    if (settleTimer.current !== null) window.clearTimeout(settleTimer.current)
  }, [])

  const connect = (internalField: string, externalField: string) => {
    if (!internalField || !externalField) return
    const field = internalByKey.get(internalField)
    const existing = mappingByExternal.get(externalField)
    const current = mappingByInternal.get(internalField)
    dispatch({
      type: 'edit',
      mapping: {
        internalField, externalField,
        transform: current?.transform || existing?.transform || transformForField(field),
        transformConfig: current?.transformConfig || existing?.transformConfig || {},
      },
    })
    setSelectedInternal('')
    setSelectedExternal('')
    setNotice(`已连接「${externalByRaw.get(externalField)?.label || externalField}」→「${field?.label || internalField}」`)
  }

  const disconnect = (externalField: string) => {
    dispatch({ type: 'edit', removeExternal: externalField })
    setNotice('已断开该字段连接')
  }

  const changeTransform = (internalField: string, externalField: string, transform: string) => {
    const current = mappingByInternal.get(internalField)
    const transformConfig = transform === 'constant'
      ? { ...(current?.transformConfig || {}), value: String(current?.transformConfig?.value ?? '') }
      : {}
    dispatch({ type: 'edit', mapping: { internalField, externalField, transform, transformConfig } })
  }

  const changeTransformConfigValue = (internalField: string, externalField: string, value: string) => {
    const current = mappingByInternal.get(internalField)
    dispatch({
      type: 'edit',
      mapping: {
        internalField, externalField, transform: current?.transform || 'constant',
        transformConfig: { ...(current?.transformConfig || {}), value },
      },
    })
  }

  const addValueMapping = () => {
    if (!valueForm.fieldName || !valueForm.externalValue.trim() || !valueForm.internalValue.trim()) { setNotice('请填写完整的值映射字段、外部值与内部值'); return }
    const exists = valueMappings.some((row) => row.fieldName === valueForm.fieldName && row.externalValue === valueForm.externalValue.trim())
    if (exists) { setNotice('该外部值已存在映射，请直接修改或删除原映射'); return }
    setValueMappings((prev) => [...prev, {
      objectType, fieldName: valueForm.fieldName, externalValue: valueForm.externalValue.trim(), internalValue: valueForm.internalValue.trim(),
    }])
    setValueForm((prev) => ({ ...prev, externalValue: '' }))
    setNotice('已添加值映射，点击「保存对接方案」后生效')
  }

  const removeValueMapping = (fieldName: string, externalValue: string) => {
    setValueMappings((prev) => prev.filter((row) => !(row.fieldName === fieldName && row.externalValue === externalValue)))
    setNotice('已删除值映射，点击「保存对接方案」后生效')
  }

  const addBinding = async () => {
    if (!bindingForm.externalId.trim() || !bindingForm.internalId.trim()) { setNotice('请填写外部编号与内部编号或编码'); return }
    try {
      await addConnectorBinding(connector.id, {
        entityType: bindingForm.entityType, externalId: bindingForm.externalId.trim(), internalId: bindingForm.internalId.trim(),
      })
      setBindingForm({ ...bindingForm, externalId: '', internalId: '' })
      setNotice('✓ 已新增内外编号绑定')
      onBindingsChanged()
    } catch (error) {
      setNotice(`✗ 绑定失败：${error instanceof Error ? error.message : '未知错误'}`)
    }
  }

  const removeBinding = async (bindingId: string) => {
    try {
      await deleteConnectorBinding(connector.id, bindingId)
      setNotice('✓ 已删除内外编号绑定')
      onBindingsChanged()
    } catch (error) {
      setNotice(`✗ 删除绑定失败：${error instanceof Error ? error.message : '未知错误'}`)
    }
  }

  const onWorkspacePointerMove = () => {
    if (assist.phase === 'planning' || assist.phase === 'paused') {
      if (assist.phase === 'planning') {
        dispatch({ type: 'interrupt' })
        setAgentMessage('检测到你在调整字段关系，已暂停自动对齐，请停稳后确认是否继续。')
      }
      if (settleTimer.current !== null) window.clearTimeout(settleTimer.current)
      settleTimer.current = window.setTimeout(() => {
        dispatch({ type: 'settled' })
        setAgentMessage('已暂停自动对齐。是否基于你刚才的调整继续自动对齐剩余字段？')
      }, 700)
    }
  }

  const startAssist = async () => {
    setAgentMessage('AI 助手正在读取接口文档与当前对接关系…')
    try {
      const plan = await requestAssistPlan(connector.id, {
        objectType, draftMappings: draft, externalFields: rightFields,
      })
      if (!plan.suggestions.length) {
        dispatch({ type: 'stop' })
        setAgentMessage('当前映射已完整，或剩余字段暂无可自动对齐的高把握建议；你可以手动连接或先完善接口文档。')
        return
      }
      dispatch({ type: 'start', suggestions: plan.suggestions })
      setAgentMessage(`已梳理 ${plan.suggestions.length} 条对接建议，正在自动对齐并连接字段…`)
    } catch (error) {
      setAgentMessage(`AI 助手规划失败：${error instanceof Error ? error.message : '未知错误'}`)
    }
  }

  const continueAssist = async () => {
    setAgentMessage('Agent 正在基于你的最新调整重新识别剩余字段…')
    try {
      const plan = await requestAssistPlan(connector.id, {
        objectType, draftMappings: draft, externalFields: rightFields,
      })
      if (!plan.suggestions.length) {
        dispatch({ type: 'stop' })
        setAgentMessage('剩余字段暂无自动对齐建议，已保留你当前的对接关系，可继续手动完成。')
        return
      }
      dispatch({ type: 'resume', suggestions: plan.suggestions })
      setAgentMessage(`已按最新调整重新规划 ${plan.suggestions.length} 条建议，继续自动对齐…`)
    } catch (error) {
      setAgentMessage(`重新识别失败：${error instanceof Error ? error.message : '未知错误'}`)
    }
  }

  const stopAssist = () => {
    if (settleTimer.current !== null) window.clearTimeout(settleTimer.current)
    dispatch({ type: 'stop' })
    setAgentMessage('已停止自动对齐，保留你的手动调整；再次点击「AI 助手」时会基于当前最新对接关系重新识别。')
  }

  const save = async () => {
    setSaving(true)
    setNotice('')
    try {
      await saveConnectorMappings(connector.id, {
        objectType,
        fieldMappings: draft.map((item, index) => ({
          externalField: item.externalField, internalField: item.internalField,
          transform: item.transform || 'direct', transformConfig: item.transformConfig || {}, sortOrder: index,
        })),
        valueMappings: valueMappings.map((row) => ({
          fieldName: row.fieldName, externalValue: row.externalValue, internalValue: row.internalValue,
        })),
      })
      setNotice(`✓ 对接方案已保存（${draft.length} 条字段连线）`)
      onSaved()
    } catch (error) {
      setNotice(`✗ 保存失败：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      setSaving(false)
    }
  }

  const connectedInternal = objectMeta.fields.filter((field) => mappingByInternal.has(field.key)).length
  const requiredMissing = objectMeta.fields.filter((field) => field.required && !mappingByInternal.has(field.key))

  return (
    <div className="mapping-canvas" data-phase={assist.phase}>
      <div className="mapping-toolbar">
        <div>
          <b>字段可视化对接 · {objectMeta.label}</b>
          <small>把右侧第三方字段拖到左侧本系统字段（或先点左再点右）即可建立连接，无需写代码</small>
        </div>
        <div className="mapping-toolbar-stats">
          <span className="chip">已连接 {connectedInternal}/{objectMeta.fields.length}</span>
          {requiredMissing.length > 0 && <span className="chip warn">待必填 {requiredMissing.length}</span>}
          <button type="button" className="btn primary mapping-ai-btn" onClick={startAssist} disabled={assist.phase === 'planning'}>
            ✨ AI 助手协助对接
          </button>
        </div>
      </div>

      <div className="mapping-agent-bar" role="status" aria-live="polite">
        <span className={`mapping-agent-dot ${assist.phase}`} />
        <span>{agentMessage || '可手动连接字段，也可以点击「AI 助手协助对接」自动生成对齐方案。'}</span>
        {assist.phase === 'planning' && <em>正在自动对齐 · 移动鼠标可随时打断</em>}
        {assist.phase === 'paused' && <em>已暂停</em>}
      </div>

      {assist.phase === 'awaiting_user' && (
        <div className="mapping-ai-prompt" role="alertdialog" aria-label="AI 助手询问是否继续">
          <div className="mapping-ai-avatar" aria-hidden="true">AI</div>
          <div className="mapping-ai-prompt-body">
            <b>检测到你在调整字段关系，自动对齐已暂停。是否基于你最新的调整继续自动对齐？</b>
            <small>你的手动修改优先，Agent 会以当前最新映射为基础重新识别。</small>
            <div className="mapping-ai-actions">
              <button type="button" className="btn primary" onClick={continueAssist}>继续自动对齐</button>
              <button type="button" className="btn ghost" onClick={stopAssist}>不继续，手动对接</button>
            </div>
          </div>
        </div>
      )}

      <div
        ref={workspaceRef}
        className="mapping-workspace"
        onPointerMove={onWorkspacePointerMove}
      >
        <svg className="mapping-lines" aria-hidden="true">
          {lines.map((line) => (
            <g key={`${line.internalField}-${line.externalField}`}>
              <path d={line.path} className="mapping-line" />
              <circle cx={line.x1} cy={line.y1} r="3.5" className="mapping-line-dot" />
              <circle cx={line.x2} cy={line.y2} r="3.5" className="mapping-line-dot" />
            </g>
          ))}
        </svg>

        <div className="mapping-column mapping-column-left">
          <div className="mapping-col-head">
            <b>本系统字段</b>
            <small>{objectMeta.label} · 共 {objectMeta.fields.length} 个字段</small>
          </div>
          <div className="mapping-list">
            {objectMeta.fields.map((field) => {
              const mapped = mappingByInternal.get(field.key)
              const external = mapped ? rightFields.find((item) => item.rawName === mapped.externalField) : undefined
              return (
                <div
                  key={field.key}
                  ref={(node) => { leftRefs.current[field.key] = node }}
                  className={`mapping-item mapping-left-item ${mapped ? 'connected' : ''} ${selectedInternal === field.key ? 'selected' : ''} ${field.required && !mapped ? 'missing' : ''}`}
                  data-field={field.key}
                  draggable
                  onDragStart={(event) => { event.dataTransfer.setData('text/plain', `internal:${field.key}`) }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault()
                    const data = event.dataTransfer.getData('text/plain')
                    if (data.startsWith('external:')) connect(field.key, data.slice('external:'.length))
                  }}
                  onClick={() => {
                    if (selectedExternal) connect(field.key, selectedExternal)
                    else setSelectedInternal(selectedInternal === field.key ? '' : field.key)
                  }}
                >
                  <div className="mapping-item-main">
                    <div className="mapping-item-title">
                      <b>{field.label}</b>
                      {field.required && <span className="mapping-required">必填</span>}
                      <span className="mapping-type">{TYPE_LABEL[field.type] || field.type}</span>
                    </div>
                    <small>{field.key}</small>
                  </div>
                  <div className="mapping-item-link" onClick={(event) => event.stopPropagation()}>
                    {mapped ? (
                      <>
                        <span className="mapping-connected-to">← {external?.label || mapped.externalField}</span>
                        <select
                          aria-label={`${field.label} 转换方式`}
                          value={mapped.transform || 'direct'}
                          onChange={(event) => changeTransform(field.key, mapped.externalField, event.target.value)}
                        >
                          {transforms.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                        {mapped.transform === 'constant' && (
                          <input
                            className="mapping-constant-input" aria-label={`${field.label} 固定值`}
                            placeholder="固定值" value={String(mapped.transformConfig?.value ?? '')}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) => changeTransformConfigValue(field.key, mapped.externalField, event.target.value)}
                          />
                        )}
                        <button type="button" className="mapping-disconnect" onClick={() => disconnect(mapped.externalField)}>断开</button>
                      </>
                    ) : (
                      <span className="mapping-waiting">{selectedInternal === field.key ? '请选择右侧字段…' : '待对接'}</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="mapping-column mapping-column-right">
          <div className="mapping-col-head">
            <b>第三方系统字段</b>
            <input
              className="mapping-search" aria-label="搜索第三方字段" placeholder="搜索中文名 / 原始字段 / 示例值"
              value={search} onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div className="mapping-list">
            {filteredRight.map((field) => {
              const mapped = mappingByExternal.get(field.rawName)
              return (
                <div
                  key={field.rawName}
                  ref={(node) => { rightRefs.current[field.rawName] = node }}
                  className={`mapping-item mapping-right-item ${mapped ? 'connected' : ''} ${selectedExternal === field.rawName ? 'selected' : ''}`}
                  data-raw={field.rawName}
                  draggable
                  onDragStart={(event) => { event.dataTransfer.setData('text/plain', `external:${field.rawName}`) }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault()
                    const data = event.dataTransfer.getData('text/plain')
                    if (data.startsWith('internal:')) connect(data.slice('internal:'.length), field.rawName)
                  }}
                  onClick={() => {
                    if (selectedInternal) connect(selectedInternal, field.rawName)
                    else setSelectedExternal(selectedExternal === field.rawName ? '' : field.rawName)
                  }}
                >
                  <div className="mapping-item-main">
                    <div className="mapping-item-title">
                      <b>{field.label}</b>
                      {field.required && <span className="mapping-required-soft">必填</span>}
                      <span className="mapping-type">{TYPE_LABEL[field.type] || field.type || '文本'}</span>
                    </div>
                    <small>{field.rawName}{field.example ? ` · 示例：${field.example}` : ''}</small>
                    {field.description && field.description !== `接口原始字段：${field.rawName}` && <p>{field.description}</p>}
                  </div>
                  <div className="mapping-item-link" onClick={(event) => event.stopPropagation()}>
                    {mapped ? (
                      <>
                        <span className="mapping-connected-to">→ {internalByKey.get(mapped.internalField)?.label || mapped.internalField}</span>
                        <button type="button" className="mapping-disconnect" onClick={() => disconnect(field.rawName)}>断开</button>
                      </>
                    ) : (
                      <span className="mapping-waiting">{selectedExternal === field.rawName ? '请选择左侧字段…' : '未连接'}</span>
                    )}
                  </div>
                </div>
              )
            })}
            {filteredRight.length === 0 && <div className="mapping-empty">没有匹配的第三方字段，请调整搜索词或先识别接口文档。</div>}
          </div>
        </div>
      </div>

      <div className="mapping-extras">
        <details className="mapping-extra-block" aria-label="值字典映射">
          <summary>值字典映射（{valueMappings.length}）· 把第三方枚举值转换成本系统允许值</summary>
          <div className="mapping-extra-body">
            {valueMappings.length === 0 ? <div className="mapping-extra-empty">暂未配置值字典映射</div> : (
              <div className="mapping-extra-list">
                {valueMappings.map((row) => (
                  <div key={`${row.fieldName}-${row.externalValue}`} className="mapping-extra-row">
                    <b>{objectMeta.fields.find((field) => field.key === row.fieldName)?.label || row.fieldName}</b>
                    <span>{row.externalValue}</span>
                    <span aria-hidden="true">→</span>
                    <span>{row.internalValue}</span>
                    <button type="button" className="mapping-disconnect" onClick={() => removeValueMapping(row.fieldName, row.externalValue)}>删除</button>
                  </div>
                ))}
              </div>
            )}
            {enumFields.length > 0 ? (
              <div className="mapping-extra-form">
                <select aria-label="值映射字段" value={valueForm.fieldName} onChange={(event) => {
                  const meta = enumFields.find((field) => field.key === event.target.value)
                  setValueForm({ fieldName: event.target.value, externalValue: valueForm.externalValue, internalValue: meta?.enumValues[0] || '' })
                }}>
                  {enumFields.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}
                </select>
                <input aria-label="外部值" placeholder="第三方值，如 AVAILABLE" value={valueForm.externalValue}
                  onChange={(event) => setValueForm({ ...valueForm, externalValue: event.target.value })} />
                <select aria-label="内部值" value={valueForm.internalValue} onChange={(event) => setValueForm({ ...valueForm, internalValue: event.target.value })}>
                  {(valueFieldMeta?.enumValues || []).map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
                <button type="button" className="btn ghost mapping-add-value-btn" onClick={addValueMapping}>添加值映射</button>
              </div>
            ) : <div className="mapping-extra-empty">当前标准对象没有可配置的枚举字段</div>}
          </div>
        </details>
        <details className="mapping-extra-block" aria-label="内外编号绑定">
          <summary>内外编号绑定（{bindings.length}）· 把第三方编码绑定到本系统场地或商品</summary>
          <div className="mapping-extra-body">
            {bindings.length === 0 ? <div className="mapping-extra-empty">暂未配置内外编号绑定</div> : (
              <div className="mapping-extra-list">
                {bindings.map((binding) => (
                  <div key={binding.id} className="mapping-extra-row">
                    <b>{{ location: '位置', sku: '商品', inbound: '入库单', supplier: '供应商' }[binding.entityType] || binding.entityType}</b>
                    <span>{binding.externalId}</span>
                    <span aria-hidden="true">→</span>
                    <span>{binding.internalId}</span>
                    <button type="button" className="mapping-disconnect" onClick={() => void removeBinding(binding.id)}>删除</button>
                  </div>
                ))}
              </div>
            )}
            <div className="mapping-extra-form">
              <select aria-label="绑定对象类型" value={bindingForm.entityType} onChange={(event) => setBindingForm({ ...bindingForm, entityType: event.target.value })}>
                {[['location', '位置'], ['sku', '商品'], ['inbound', '入库单'], ['supplier', '供应商']].map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <input aria-label="外部编号" placeholder="第三方编码，如 ST-100" value={bindingForm.externalId}
                onChange={(event) => setBindingForm({ ...bindingForm, externalId: event.target.value })} />
              <input aria-label="内部编号" placeholder="本系统编码或 ID，如 SEED-1" value={bindingForm.internalId}
                onChange={(event) => setBindingForm({ ...bindingForm, internalId: event.target.value })} />
              <button type="button" className="btn ghost mapping-add-binding-btn" onClick={() => void addBinding()}>新增绑定</button>
            </div>
          </div>
        </details>
      </div>

      <div className="mapping-footer">
        <div className="mapping-footer-note">
          {requiredMissing.length > 0
            ? `还有 ${requiredMissing.length} 个必填字段待对接：${requiredMissing.map((field) => field.label).join('、')}`
            : '必填字段均已对接，可保存方案并进入沙箱验收。'}
        </div>
        <div className="mapping-footer-actions">
          {notice && <span className={`mapping-notice ${notice.startsWith('✗') ? 'bad' : 'ok'}`} role="status">{notice}</span>}
          <button type="button" className="btn primary mapping-save-btn" onClick={save} disabled={saving || assist.phase === 'planning'}>
            {saving ? '保存中…' : '保存对接方案'}
          </button>
        </div>
      </div>
    </div>
  )
}


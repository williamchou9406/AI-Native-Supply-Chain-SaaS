import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { AgentMessage, ScreenId } from '../../types'
import type { ConfirmOptions } from '../../api/client'
import { useUIStore } from '../../store/ui'
import { useAgentStore } from '../../store/agent'

interface Props {
  message: AgentMessage
  onConfirm: (id: string, options?: ConfirmOptions) => void
  confirming?: boolean
  onAdjust?: (planId: string, label: string) => void
}

const planStatusLabel: Record<string, string> = {
  draft: '草稿', authorized: '待执行', executing: '执行中', done: '已完成', failed: '失败',
}

function cleanResult(result?: string) {
  if (!result) return ''
  return result.replace(/[（(]?synthetic[）)]?/gi, '').replace(/\s+/g, ' ').trim()
}

export function AgentActionCard({ message, onConfirm, confirming, onAdjust }: Props) {
  const setScreen = useUIStore((s) => s.setScreen)
  const pendingId = useAgentStore((s) => s.pendingConfirmation?.id)
  const checklist = message.confirmation?.checklist
  const stage = message.confirmation?.stage || 'plan'
  const [choices, setChoices] = useState<Record<string, boolean>>({})
  const [values, setValues] = useState<Record<string, string>>({})
  const [showReasoning, setShowReasoning] = useState(false)
  const [showAllItems, setShowAllItems] = useState(false)
  const [editingParams, setEditingParams] = useState(false)

  useEffect(() => {
    setChoices(Object.fromEntries((checklist || []).map((item) => [item.id, item.accepted])))
    setValues(Object.fromEntries((checklist || []).map((item) => [item.id, item.suggestedValue])))
  }, [checklist, message.confirmation?.id])

  const hasContent = !!message.reasoning?.length || !!message.confirmation || !!message.plans?.length
  if (!hasContent) return null

  const changedValues = Object.fromEntries(
    Object.entries(values).filter(([id, value]) => checklist?.some((item) => item.id === id && item.suggestedValue !== value)),
  )
  const isCurrentConfirmation = !!message.confirmation && message.confirmation.id === pendingId

  return (
    <div className="agent-action-card">
      {!!message.reasoning?.length && (
        <div className="reasoning-trace">
          <button type="button" className="fold-head" onClick={() => setShowReasoning(!showReasoning)}>
            <b>深度思考</b><span>{showReasoning ? '收起' : `展开 ${message.reasoning.length} 步`}</span>
          </button>
          {showReasoning && <ol>{message.reasoning.map((step, i) => <li key={i}>{step}</li>)}</ol>}
        </div>
      )}
      {message.plans?.map((plan) => {
        const visibleItems = showAllItems ? plan.items : plan.items.slice(0, 3)
        return (
          <div key={plan.planId} className="plan-block">
            <div className="plan-title">{plan.scenario} <span className="chip">{planStatusLabel[plan.status] || plan.status}</span></div>
            {visibleItems.map((item) => (
              <div key={item.id} className="plan-item">
                <div className="plan-item-head">
                  <span>{item.title}</span>
                  <span className="plan-progress">{item.progress}%</span>
                </div>
                <div className="plan-progress-track" role="progressbar" aria-valuenow={item.progress} aria-valuemin={0} aria-valuemax={100}>
                  <i className={item.status} style={{ width: `${item.progress}%` }} />
                </div>
                <small>{item.status === 'manual_required' ? '需人工处理' : cleanResult(item.result)}</small>
                {showAllItems && (item.currentValue || item.suggestion || item.evidence) && (
                  <div className="plan-evidence">
                    {item.currentValue && <span>当前：{item.currentValue}</span>}
                    {item.suggestion && <span>建议：{item.suggestion}</span>}
                    {item.evidence && <span>依据：{item.evidence}</span>}
                  </div>
                )}
                {item.screen && (
                  <button type="button" className="plan-nav-btn" onClick={() => setScreen(item.screen as ScreenId)}>
                    {item.navLabel || '前往处理'} <ArrowUpRight size={12} aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
            {plan.items.length > 3 && (
              <button type="button" className="chip fold-head" onClick={() => setShowAllItems(!showAllItems)}>
                {showAllItems ? '收起明细' : `展开其余 ${plan.items.length - 3} 项`}
              </button>
            )}
            {onAdjust && ['executing', 'done', 'authorized'].includes(plan.status) && (
              <button type="button" className="chip plan-adjust-btn" onClick={() => onAdjust(plan.planId, plan.scenario)}>
                临时调整方案参数
              </button>
            )}
          </div>
        )
      })}
      {message.confirmation && (
        <div className="confirm-block">
          <div className="confirm-head">
            <b>{message.confirmation.title}</b>
            <p>{message.confirmation.message}</p>
            <small>{message.confirmation.argsSummary}</small>
          </div>
          {!!checklist?.length && stage === 'execute' && (
            <div className="confirm-checklist confirm-summary">
              {checklist.map((item) => (
                <div key={item.id} className="confirm-check-item">
                  <span>
                    <b>{item.title}</b>
                    <em>已定稿：{item.suggestedValue || item.currentValue}</em>
                    {item.edited && <em className="edited-tag">已按你的意见调整</em>}
                  </span>
                </div>
              ))}
            </div>
          )}
          {!!checklist?.length && stage !== 'execute' && (
            <div className="confirm-checklist">
              <div className="fold-head checklist-head">
                <span>参数清单 · {checklist.length} 项</span>
                <button type="button" className="chip" onClick={() => setEditingParams(!editingParams)}>
                  {editingParams ? '收起修改' : '修改参数'}
                </button>
              </div>
              {editingParams ? checklist.map((item) => {
                const value = values[item.id] ?? item.suggestedValue
                if (item.fieldType === 'fixed') {
                  return (
                    <div key={item.id} className="confirm-check-item confirm-check-row">
                      <span><b>{item.title}</b><em>固定：{value || item.currentValue}</em></span>
                    </div>
                  )
                }
                const options = item.options?.length ? item.options : [value]
                return (
                  <label key={item.id} className="confirm-check-item">
                    <input
                      type="checkbox"
                      checked={choices[item.id] ?? item.accepted}
                      onChange={(event) => setChoices((prev) => ({ ...prev, [item.id]: event.target.checked }))}
                    />
                    <span>
                      <b>{item.title}</b>
                      <em>当前：{item.currentValue || '未记录'}</em>
                      {item.fieldType === 'select' ? (
                        <select
                          className="confirm-value-input"
                          value={value}
                          onChange={(event) => setValues((prev) => ({ ...prev, [item.id]: event.target.value }))}
                          onClick={(event) => event.stopPropagation()}
                          aria-label={`${item.title}建议值`}
                        >
                          {options.map((option) => <option key={option} value={option}>{option}</option>)}
                        </select>
                      ) : (
                        <input
                          className="confirm-value-input"
                          type={item.fieldType === 'number' ? 'number' : 'text'}
                          value={value}
                          onChange={(event) => setValues((prev) => ({ ...prev, [item.id]: event.target.value }))}
                          onClick={(event) => event.stopPropagation()}
                          aria-label={`${item.title}建议值`}
                        />
                      )}
                      {item.unit && <em>单位：{item.unit}</em>}
                      {item.edited && <em className="edited-tag">已调整：{item.editedFrom || '原建议值'}</em>}
                    </span>
                  </label>
                )
              }) : checklist.slice(0, 3).map((item) => (
                <div key={item.id} className="confirm-check-item confirm-check-row">
                  <span><b>{item.title}</b><em>{item.suggestedValue || item.currentValue}</em></span>
                </div>
              ))}
            </div>
          )}
          <div className="confirm-actions">
            {!isCurrentConfirmation ? (
              <span className="confirm-done">该确认已处理</span>
            ) : stage === 'execute' ? (
              <>
                {message.confirmation.planId && onAdjust && (
                  <button className="chip" disabled={confirming} onClick={() => onAdjust(message.confirmation!.planId!, '执行前调整方案')}>
                    还需要调整
                  </button>
                )}
                <button className="btn primary" disabled={confirming} onClick={() => onConfirm(message.confirmation!.id)}>
                  确认执行
                </button>
              </>
            ) : (
              <>
                <button className="chip ai" disabled={confirming} onClick={() => onConfirm(message.confirmation!.id, { acceptSuggestions: true })}>
                  按建议值一键定稿
                </button>
                <button
                  className="btn primary"
                  disabled={confirming}
                  onClick={() => onConfirm(message.confirmation!.id, { choices, values: changedValues })}
                >
                  {stage === 'revision' ? '确认调整' : '确认方案'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

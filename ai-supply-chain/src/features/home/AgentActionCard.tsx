import { ArrowUpRight } from 'lucide-react'
import type { AgentMessage, ScreenId } from '../../types'
import { useUIStore } from '../../store/ui'

interface Props {
  message: AgentMessage
  onConfirm: (id: string) => void
  confirming?: boolean
}

const planStatusLabel: Record<string, string> = { draft: '草稿', executing: '执行中', done: '已完成' }

function cleanResult(result?: string) {
  if (!result) return ''
  return result.replace(/[（(]?synthetic[）)]?/gi, '').replace(/\s+/g, ' ').trim()
}

export function AgentActionCard({ message, onConfirm, confirming }: Props) {
  const setScreen = useUIStore((s) => s.setScreen)
  const hasContent = !!message.reasoning?.length || !!message.confirmation || !!message.plans?.length
  if (!hasContent) return null

  return (
    <div className="agent-action-card">
      {!!message.reasoning?.length && (
        <div className="reasoning-trace">
          <b>深度思考 · 已调用能力</b>
          <ol>{message.reasoning.map((step, i) => <li key={i}>{step}</li>)}</ol>
        </div>
      )}
      {message.plans?.map((plan) => (
        <div key={plan.planId} className="plan-block">
          <div className="plan-title">{plan.scenario} <span className="chip">{planStatusLabel[plan.status] || plan.status}</span></div>
          {plan.items.map((item) => (
            <div key={item.id} className="plan-item">
              <div className="plan-item-head">
                <span>{item.title}</span>
                <span className="plan-progress">{item.progress}%</span>
              </div>
              <div className="plan-progress-track" role="progressbar" aria-valuenow={item.progress} aria-valuemin={0} aria-valuemax={100}>
                <i className={item.status} style={{ width: `${item.progress}%` }} />
              </div>
              <small>{item.status === 'manual_required' ? '需人工处理' : cleanResult(item.result)}</small>
              {item.screen && (
                <button type="button" className="plan-nav-btn" onClick={() => setScreen(item.screen as ScreenId)}>
                  {item.navLabel || '前往处理'} <ArrowUpRight size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
        </div>
      ))}
      {message.confirmation && (
        <div className="confirm-block">
          <div><b>{message.confirmation.title}</b><p>{message.confirmation.message}</p><small>{message.confirmation.argsSummary}</small></div>
          <button className="btn primary" disabled={confirming} onClick={() => onConfirm(message.confirmation!.id)}>授权执行</button>
        </div>
      )}
    </div>
  )
}

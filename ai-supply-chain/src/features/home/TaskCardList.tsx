import type { KeyboardEvent, MouseEvent } from 'react'
import { ArrowUpRight, Check, Loader2, RotateCcw, ShieldCheck, Sparkles } from 'lucide-react'
import { useAgentStore } from '../../store/agent'
import type { AgentTaskCard, TaskCardPriority } from '../../types'
import { priorityLabel } from '../../utils/labels'

const priorityOrder: Record<TaskCardPriority, number> = { urgent: 0, high: 1, mid: 2, low: 3 }

const statusLabel: Record<AgentTaskCard['status'], string> = {
  pending: '点击执行',
  running: '分析中',
  awaiting_confirm: '待授权',
  done: '已完成',
  failed: '重试',
}

export default function TaskCardList({ cards }: { cards:AgentTaskCard[] }) {
  const runTaskCard = useAgentStore((s) => s.runTaskCard)
  const retryTaskCard = useAgentStore((s) => s.retryTaskCard)
  const confirm = useAgentStore((s) => s.confirm)
  const thinking = useAgentStore((s) => s.thinking)
  const sorted = [...cards].sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority])
  const urgent = sorted.filter((c) => c.priority === 'urgent').length
  const high = sorted.filter((c) => c.priority === 'high').length
  const done = sorted.filter((c) => c.status === 'done').length

  const handleCardClick = (card:AgentTaskCard) => {
    if (thinking || card.status === 'running' || card.status === 'awaiting_confirm' || card.status === 'done') return
    runTaskCard(card)
  }

  const handleCardKeyDown = (event: KeyboardEvent<HTMLDivElement>, card:AgentTaskCard) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    // 焦点在卡片内嵌按钮上时交给按钮自身处理，避免拦截其 Enter/Space。
    if (event.target !== event.currentTarget) return
    event.preventDefault()
    handleCardClick(card)
  }

  const handleConfirm = (event: MouseEvent<HTMLButtonElement>, card:AgentTaskCard) => {
    event.stopPropagation()
    if (card.confirmationId) confirm(card.confirmationId)
    else retryTaskCard(card)
  }

  return (
    <section className="task-deck" aria-label="今日任务卡清单">
      <header className="task-deck-head">
        <div>
          <b><Sparkles size={14} aria-hidden="true" /> 今日工作清单</b>
          <span>共 {sorted.length} 项 · {urgent} 项紧急 · {high} 项高优先级 · 已完成 {done} 项</span>
        </div>
        <small>按优先级排列，点击卡片即开始执行</small>
      </header>
      <div className="task-card-grid">
        {sorted.map((card, index) => {
          const interactive = !thinking && card.status !== 'running' && card.status !== 'awaiting_confirm' && card.status !== 'done'
          return (
            <div
              key={card.id}
              data-kind={card.kind}
              role="button"
              tabIndex={interactive ? 0 : -1}
              className={`task-card priority-${card.priority} status-${card.status} ${interactive ? '' : 'static'}`}
              onClick={() => handleCardClick(card)}
              onKeyDown={(event) => handleCardKeyDown(event, card)}
              aria-label={`${priorityLabel(card.priorityLabel)} ${card.title}，${statusLabel[card.status]}`}
            >
              <div className="task-card-top">
                <span className="task-order">{String(index + 1).padStart(2, '0')}</span>
                <span className={`task-priority ${card.priority}`}>{priorityLabel(card.priorityLabel)}</span>
                <span className="task-status">{statusLabel[card.status]}</span>
              </div>
              <b className="task-title">{card.title}</b>
              <p className="task-summary">{card.summary}</p>
              <div className="task-suggestion">
                <span>建议值</span>
                <strong>{card.suggestion}</strong>
              </div>
              {card.impact && <small className="task-impact">{card.impact}</small>}
              {card.status === 'awaiting_confirm' && (
                <button
                  type="button"
                  className="task-confirm-btn"
                  disabled={thinking}
                  onClick={(event) => handleConfirm(event, card)}
                  title={card.confirmationId ? '授权后执行写操作' : '授权令牌已失效，点击重新分析并获取新令牌'}
                >
                  <ShieldCheck size={13} aria-hidden="true" />
                  {card.confirmationId ? '授权执行' : '重新分析'}
                </button>
              )}
              <div className="task-card-foot">
                <span>{card.source}</span>
                <em>
                  {card.status === 'running' && <Loader2 size={13} className="spin" aria-hidden="true" />}
                  {card.status === 'done' && <Check size={13} aria-hidden="true" />}
                  {card.status === 'failed' && <RotateCcw size={13} aria-hidden="true" />}
                  {card.status === 'pending' && <ArrowUpRight size={13} aria-hidden="true" />}
                  {statusLabel[card.status]}
                </em>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

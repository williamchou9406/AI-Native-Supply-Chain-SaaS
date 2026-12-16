import type { AgentMessage } from '../../types'

interface Props {
  message: AgentMessage
  onConfirm: (id: string) => void
  confirming?: boolean
}

export function AgentActionCard({ message, onConfirm, confirming }: Props) {
  const hasContent = !!message.reasoning?.length || !!message.toolCalls?.length || !!message.confirmation || !!message.plans?.length
  if (!hasContent) return null

  return (
    <div className="agent-action-card">
      {!!message.reasoning?.length && (
        <div className="reasoning-trace">
          <b>深度思考 · 已调用能力</b>
          <ol>{message.reasoning.map((step, i) => <li key={i}>{step}</li>)}</ol>
        </div>
      )}
      {message.toolCalls?.map((call) => (
        <div key={call.id} className="tool-row">
          <span className={`tool-risk ${call.risk}`}>{call.risk}</span>
          <b>{call.name}</b>
          <span>{call.argsSummary}</span>
          <em>{call.status}</em>
        </div>
      ))}
      {message.plans?.map((plan) => (
        <div key={plan.planId} className="plan-block">
          <div className="plan-title">{plan.scenario} <span className="chip">{plan.status}</span></div>
          {plan.items.map((item) => (
            <div key={item.id} className="plan-item">
              <div className="plan-item-head">
                <span>{item.title}</span>
                <span className="plan-progress">{item.progress}%</span>
              </div>
              <div className="plan-progress-track" role="progressbar" aria-valuenow={item.progress} aria-valuemin={0} aria-valuemax={100}>
                <i className={item.status} style={{ width: `${item.progress}%` }} />
              </div>
              <small>{item.status === 'manual_required' ? '需人工处理' : item.result}</small>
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

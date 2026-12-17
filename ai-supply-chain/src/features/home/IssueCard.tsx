import type { Issue } from '../../types'

interface Props {
  issues: Issue[]
  selected: number
  confirmed: Record<number, boolean>
  onSelect: (i: number) => void
  onAskAgent: (issue: Issue) => void
}

export default function IssueCards({ issues, selected, confirmed, onSelect, onAskAgent }: Props) {
  return (
    <div className="top3">
      <div className="top3-head">
        <h4><span className="ai-star">✦</span> 洞察层 · Agent 生成的 Top3</h4>
        <div className="top3-tools">
          <span className="pill"><span className="live-dot" />分钟级巡检 · {issues.length} 项待确认</span>
        </div>
      </div>
      <div className="top3-grid">
        {issues.map((x, i) => (
          <div key={x.id} className={`top-card issue ${i === selected ? 'sel' : ''}`} onClick={() => onSelect(i)}
            role="button" tabIndex={0} aria-pressed={i === selected}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(i) } }}>
            <span className={`badge ${confirmed[i] ? 'ok' : x.level}`}>{confirmed[i] ? '已确认' : x.badge}</span>
            <div className="t">{x.title}</div>
            <div className="v">{x.metrics?.[0]?.[1] ?? '—'} <small>{x.metrics?.[0]?.[0] ?? ''}</small></div>
            <div className="d">{x.meta}</div>
            <div className="itm">✦ AI {x.time} · {x.sols?.length || 0} 个方案已备好 →</div>
            <button className="ask-agent" onClick={(e) => { e.stopPropagation(); onAskAgent(x) }}>交给 Agent 处理</button>
          </div>
        ))}
      </div>
      <p className="home-cmd-hint">分层协作：Top3 是洞察层，Agent 对话是决策与执行层；点「交给 Agent 处理」进入方案确认。</p>
    </div>
  )
}

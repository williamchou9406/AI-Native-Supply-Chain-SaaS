import type { Issue } from '../../types'

interface Props {
  issues: Issue[]
  selected: number
  confirmed: Record<number, boolean>
  onSelect: (i: number) => void
  onSpeak: (text: string) => void
}

export default function IssueCards({ issues, selected, confirmed, onSelect, onSpeak }: Props) {
  return (
    <div className="top3">
      <div className="top3-head">
        <h4><span className="ai-star">✦</span> 今日 Top3 · AI 主动发现</h4>
        <div className="top3-tools">
          <span className="pill"><span className="live-dot" />分钟级巡检 · {issues.length} 项待确认</span>
          <button className="proactive-btn" onClick={() => onSpeak(issues[selected]?.diag ?? '')} disabled={!issues[selected]}>🔊 听 AI 主动播报</button>
        </div>
      </div>
      <div className="top3-grid">
        {issues.map((x, i) => (
          <div key={x.id} className={`top-card issue ${i === selected ? 'sel' : ''}`} onClick={() => onSelect(i)}>
            <span className={`badge ${confirmed[i] ? 'ok' : x.level}`}>{confirmed[i] ? '已确认' : x.badge}</span>
            <div className="t">{x.title}</div>
            <div className="v">{x.metrics?.[0]?.[1] ?? '—'} <small>{x.metrics?.[0]?.[0] ?? ''}</small></div>
            <div className="d">{x.meta}</div>
            <div className="itm">✦ AI {x.time} · {x.sols?.length || 0} 个答案已备好 →</div>
          </div>
        ))}
      </div>
      <p className="home-cmd-hint">↑ 点击任一问题卡片：AI 已带着诊断与答案找到有权者，你只需确认或改选；AI 不会自动执行。</p>
    </div>
  )
}

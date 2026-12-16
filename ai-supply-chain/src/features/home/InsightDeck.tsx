import { ArrowUpRight, MapPin, Sparkles, TrendingUp } from 'lucide-react'
import { useAgentStore } from '../../store/agent'
import type { InsightCard, TaskCardPriority } from '../../types'

const priorityOrder: Record<TaskCardPriority, number> = { urgent: 0, high: 1, mid: 2, low: 3 }
const priorityLabel: Record<TaskCardPriority, string> = { urgent: 'P0 紧急', high: 'P1 高', mid: 'P2 关注', low: 'P3 常规' }
const kindLabel: Record<InsightCard['kind'], string> = {
  risk: '风险预测', expiry: '效期预测', stock: '库存预测', logistics: '物流预测', finance: '经营预测',
  demand: '动销预测', coverage: '结构预测',
}

export default function InsightDeck() {
  const insights = useAgentStore((s) => s.insights)
  const thinking = useAgentStore((s) => s.thinking)
  const runInsightCard = useAgentStore((s) => s.runInsightCard)
  const cards = [...insights].sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority] || b.confidence - a.confidence)

  return (
    <section className="home-layer insight-layer" aria-label="预测型洞察层">
      <div className="layer-head">
        <span className="layer-index">03</span>
        <div className="layer-title">
          <h3><TrendingUp size={15} aria-hidden="true" /> 洞察层 · Top10 预测卡</h3>
          <p>基于当前数据推断潜在问题；卡片同样可作为 Agent 任务输入</p>
        </div>
        <span className="chip">{cards.length} / 10</span>
      </div>

      {!cards.length ? (
        <div className="insight-empty">当前权限范围内暂无可预测的数据，或主动巡检尚未完成。</div>
      ) : (
        <div className="insight-grid">
          {cards.slice(0, 10).map((card, index) => (
            <button
              key={card.id}
              type="button"
              className={`insight-card priority-${card.priority}`}
              disabled={thinking}
              onClick={() => runInsightCard(card)}
              aria-label={`${priorityLabel[card.priority]} ${card.title}，点击让 Agent 给出解决方案`}
            >
              <div className="insight-top">
                <span className="insight-rank">{String(index + 1).padStart(2, '0')}</span>
                <span className={`task-priority ${card.priority}`}>{priorityLabel[card.priority]}</span>
                <span className="insight-kind"><Sparkles size={11} aria-hidden="true" /> {kindLabel[card.kind]}</span>
              </div>
              <b className="insight-title">{card.title}</b>
              <div className="insight-signal"><span>观测信号</span>{card.signal}</div>
              <div className="insight-prediction"><span>趋势预测</span>{card.prediction}</div>
              <div className="insight-suggestion"><span>建议</span>{card.suggestion}</div>
              <div className="insight-foot">
                <span><MapPin size={11} aria-hidden="true" /> {card.locationName || '当前权限范围'} · 置信度 {Math.round(card.confidence * 100)}%</span>
                <em>解决方案 <ArrowUpRight size={12} aria-hidden="true" /></em>
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

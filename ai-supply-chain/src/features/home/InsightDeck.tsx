import { ArrowUpRight, MapPin, Sparkles, TrendingUp } from 'lucide-react'
import { useAgentStore } from '../../store/agent'
import type { InsightCard, TaskCardPriority } from '../../types'
import { priorityLabel as localizePriority } from '../../utils/labels'

const priorityOrder: Record<TaskCardPriority, number> = { urgent: 0, high: 1, mid: 2, low: 3 }
const priorityLabel: Record<TaskCardPriority, string> = { urgent: localizePriority('P0 紧急'), high: localizePriority('P1 高'), mid: localizePriority('P2 关注'), low: localizePriority('P3 常规') }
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
          <h3><TrendingUp size={15} aria-hidden="true" /> 洞察层 · 十大预测卡</h3>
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
              title={`${card.title}\n信号：${card.signal}\n预测：${card.prediction}\n建议：${card.suggestion}`}
              aria-label={`${priorityLabel[card.priority]} ${card.title}，点击让智能助理给出解决方案`}
            >
              <div className="insight-top">
                <span className="insight-rank">{String(index + 1).padStart(2, '0')}</span>
                <span className={`task-priority ${card.priority}`}>{priorityLabel[card.priority]}</span>
                <span className="insight-kind"><Sparkles size={11} aria-hidden="true" /> {kindLabel[card.kind]}</span>
                <span className="insight-confidence">{Math.round(card.confidence * 100)}%</span>
              </div>
              <b className="insight-title">{card.title}</b>
              <div className="insight-copy">
                <div className="insight-signal"><span>信号</span><p>{card.signal}</p></div>
                <div className="insight-prediction"><span>预测</span><p>{card.prediction}</p></div>
                <div className="insight-suggestion"><span>建议</span><p>{card.suggestion}</p></div>
              </div>
              <div className="insight-foot">
                <span><MapPin size={11} aria-hidden="true" /> {card.locationName || '当前权限范围'}</span>
                <em>生成方案 <ArrowUpRight size={12} aria-hidden="true" /></em>
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

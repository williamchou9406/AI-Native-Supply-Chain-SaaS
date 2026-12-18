export interface BoardMetric {
  key: string
  label: string
  value: string
  desc?: string
  tone?: string
  onClick?: () => void
  active?: boolean
  title?: string
}

/** 顶部运行看板指标条：统一卡片样式，可点击联动下方内容。 */
export function BoardKpis({ metrics, className = '' }: { metrics: BoardMetric[]; className?: string }) {
  return (
    <div className={`ui-board ${className}`.trim()}>
      {metrics.map((metric) => {
        const content = (
          <>
            <span className="ui-board-label">{metric.label}</span>
            <strong className="ui-board-value" style={metric.tone ? { color: metric.tone } : undefined}>{metric.value}</strong>
            {metric.desc && <span className="ui-board-desc">{metric.desc}</span>}
          </>
        )
        return metric.onClick ? (
          <button type="button" key={metric.key} className={`ui-board-metric clickable ${metric.active ? 'active' : ''}`.trim()} onClick={metric.onClick} title={metric.title} aria-pressed={metric.active}>
            {content}
          </button>
        ) : (
          <div key={metric.key} className="ui-board-metric" title={metric.title}>{content}</div>
        )
      })}
    </div>
  )
}

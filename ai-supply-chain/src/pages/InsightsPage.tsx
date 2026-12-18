import { useCallback, useEffect, useState } from 'react'
import Win, { SectionHead } from '../components/Win'
import { useUIStore } from '../store/ui'
import { useAgentStore } from '../store/agent'
import { getBriefing, getFinanceSummary } from '../api/client'
import { EmptyState, ErrorState, LoadingState, Notice, SegmentedTabs } from '../components/ui'
import { priorityLabel } from '../utils/labels'

interface Finance {
  period: string
  current: { amount: number; quantity: number }
  yoy: number
  mom: number
  synthetic: boolean
}
interface BriefingInsight {
  id: string
  kind: string
  title: string
  signal: string
  prediction: string
  suggestion: string
  confidence: number
  priority: 'urgent' | 'high' | 'mid' | 'low'
  locationName?: string
  prompt?: string
  synthetic?: boolean
}
interface BriefingResponse { insights: BriefingInsight[] }

const KIND_LABEL: Record<string, string> = {
  risk: '风险预测', expiry: '效期预测', stock: '库存预测', logistics: '物流预测',
  finance: '经营预测', demand: '动销预测', coverage: '结构预测',
}
const PRIORITY_LABEL: Record<string, string> = { urgent: priorityLabel('P0 紧急'), high: priorityLabel('P1 高'), mid: priorityLabel('P2 关注'), low: priorityLabel('P3 常规') }

export default function InsightsPage() {
  const user = useUIStore((s) => s.currentUser)
  const openWithPrompt = useAgentStore((s) => s.openWithPrompt)
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day')
  const [finance, setFinance] = useState<Finance | null>(null)
  const [finLoading, setFinLoading] = useState(false)
  const [finError, setFinError] = useState('')
  const [insights, setInsights] = useState<BriefingInsight[]>([])
  const [insLoading, setInsLoading] = useState(true)
  const [insError, setInsError] = useState('')
  const [insReload, setInsReload] = useState(0)

  useEffect(() => {
    if (!user?.amountPermission) { setFinance(null); return }
    setFinLoading(true); setFinError('')
    getFinanceSummary<Finance>(period)
      .then(setFinance)
      .catch((e) => setFinError(e instanceof Error ? e.message : '财务数据加载失败'))
      .finally(() => setFinLoading(false))
  }, [period, user?.amountPermission])

  const loadInsights = useCallback(() => {
    setInsLoading(true); setInsError('')
    getBriefing<BriefingResponse>()
      .then((res) => setInsights(Array.isArray(res.insights) ? res.insights.slice(0, 10) : []))
      .catch((e) => setInsError(e instanceof Error ? e.message : '洞察数据加载失败'))
      .finally(() => setInsLoading(false))
  }, [])

  useEffect(() => { loadInsights() }, [loadInsights, insReload])

  return (
    <>
      <SectionHead kicker="经营 · 数据洞察" title={<>人场货变化<span className="grad">一目了然</span></>} desc="权限内预测洞察、经营趋势与演示财务数据；点击洞察卡可让智能助理给出解决方案。" extra="✦ 权限内数据" />
      <Win url="app.supply-ai.cn / insights">
        <div className="agent-page-stack">
          {user?.amountPermission && (
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                <h3 style={{ margin: 0 }}>经营概览</h3>
                <span className="spacer" />
                <SegmentedTabs
                  ariaLabel="财务统计周期"
                  value={period}
                  onChange={setPeriod}
                  options={[{ value: 'day', label: '日' }, { value: 'week', label: '周' }, { value: 'month', label: '月' }]}
                />
              </div>
              {finLoading && <LoadingState label="正在加载经营数据…" lines={2} />}
              {!finLoading && finError && <ErrorState message={finError} onRetry={() => setPeriod((p) => p)} />}
              {!finLoading && !finError && (
                <div className="metric-card" style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <div>
                    <span className="kicker">{period === 'week' ? '本周' : period === 'month' ? '本月' : '当日'}销售金额</span>
                    <h2 style={{ margin: '6px 0 0' }}>￥{Math.round(finance?.current?.amount ?? 0).toLocaleString('zh-CN')}</h2>
                    <p style={{ margin: '6px 0 0' }}>同比 {((finance?.yoy ?? 0) * 100).toFixed(1)}% · 环比 {((finance?.mom ?? 0) * 100).toFixed(1)}%</p>
                  </div>
                  <div>
                    <span className="kicker">销售数量</span>
                    <h2 style={{ margin: '6px 0 0' }}>{Math.round(finance?.current?.quantity ?? 0).toLocaleString('zh-CN')}</h2>
                    <p style={{ margin: '6px 0 0' }}>当前统计周期内已授权范围</p>
                  </div>
                </div>
              )}
            </div>
          )}
          {!user?.amountPermission && (
            <div className="card"><Notice kind="info">当前角色无金额权限，仅展示非金额人场货洞察；财务数据不下发。</Notice></div>
          )}

          <div className="card">
            <h3>预测洞察 <span className="pill">{insights.length} / 10</span></h3>
            {insLoading && <LoadingState label="正在加载预测洞察…" />}
            {!insLoading && insError && <ErrorState message={insError} onRetry={() => setInsReload((key) => key + 1)} />}
            {!insLoading && !insError && insights.length === 0 && (
              <EmptyState title="当前权限范围内暂无可预测的洞察" desc="完成数据录入/导入或等待主动巡检后，这里会出现预测卡。" />
            )}
            {!insLoading && !insError && insights.length > 0 && (
              <div className="insight-grid">
                {insights.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    className={`insight-card priority-${card.priority}`}
                    onClick={() => openWithPrompt(card.prompt || `分析预测卡：${card.title}，给出可执行方案并说明依据。`, '分析预测卡')}
                    aria-label={`${PRIORITY_LABEL[card.priority] || card.priority} ${card.title}，点击让智能助理给出解决方案`}
                  >
                    <div className="insight-top">
                      <span className={`task-priority ${card.priority}`}>{PRIORITY_LABEL[card.priority] || card.priority}</span>
                      <span className="insight-kind">{KIND_LABEL[card.kind] || card.kind}</span>
                      <span className="spacer" />
                      <span className="insight-confidence">{Math.round((card.confidence || 0) * 100)}%</span>
                    </div>
                    <b className="insight-title">{card.title}</b>
                    <div className="insight-copy">
                      <div className="insight-signal"><span>信号</span><p>{card.signal}</p></div>
                      <div className="insight-prediction"><span>预测</span><p>{card.prediction}</p></div>
                      <div className="insight-suggestion"><span>建议</span><p>{card.suggestion}</p></div>
                    </div>
                    <div className="insight-foot">
                      <span>{card.locationName || '当前权限范围'}</span>
                      <em>生成方案 →</em>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </Win>
    </>
  )
}

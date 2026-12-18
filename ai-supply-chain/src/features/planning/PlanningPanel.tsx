import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, Sparkles } from 'lucide-react'
import { ErrorState, LoadingState, Notice, SegmentedTabs } from '../../components/ui'
import { useAgentStore } from '../../store/agent'
import {
  downloadPlanningExport, getPlanningContext, getPlanningOverview, savePlanningParams,
  type PlanningContext, type PlanningOverview, type PlanningRisk,
} from '../../api/planning'
import BattlePlanView from './BattlePlanView'
import type { EvaluatedPlan } from './planMath'
import { categoryLabel, localizeVisible, unitLabel } from '../../utils/labels'

const SEVERITY_CLASS: Record<string, string> = { urgent: 'bad', high: 'warn', mid: 'info', low: 'mute' }
const SEVERITY_RANK: Record<string, number> = { urgent: 0, high: 1, mid: 2, low: 3 }
const PHASE_SHORT: Record<string, string> = { pre: '前', peak: '中', post: '后' }
type Layer = 'ren' | 'chang' | 'huo'
const LAYERS: Array<{ id: Layer; label: string }> = [
  { id: 'ren', label: '人 · 排班' },
  { id: 'chang', label: '场 · 承载' },
  { id: 'huo', label: '货 · 供需' },
]

function phaseText(phase: PlanningContext['phase']) {
  return `${phase.name}（${PHASE_SHORT[phase.id] || ''}）`
}

export default function PlanningPanel({ industry, scene, onProbabilityChange }: {
  industry: string; scene: string
  onProbabilityChange?: (probability: { score: number; level: '高' | '中' | '低' }) => void
}) {
  const openWithPrompt = useAgentStore((s) => s.openWithPrompt)
  const [context, setContext] = useState<PlanningContext | null>(null)
  const [phase, setPhase] = useState<'pre' | 'peak' | 'post'>('peak')
  const [overview, setOverview] = useState<PlanningOverview | null>(null)
  const [layer, setLayer] = useState<Layer>('huo')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [reloadKey, setReloadKey] = useState(0)
  const [riskFilter, setRiskFilter] = useState<'all' | 'urgent' | 'high' | 'mid' | 'low'>('all')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [strategyOpen, setStrategyOpen] = useState(false)
  const [showAllRisks, setShowAllRisks] = useState(false)
  const [savingParams, setSavingParams] = useState(false)

  useEffect(() => {
    getPlanningContext({ phase })
      .then(setContext)
      .catch((e) => setError(e instanceof Error ? e.message : '加载失败'))
  }, [phase, reloadKey])

  useEffect(() => {
    if (!context) return
    setLoading(true)
    getPlanningOverview(industry, { date: context.date, phase, time: context.time, scene: scene || undefined })
      .then((data) => { setOverview(data); setError(''); onProbabilityChange?.(data.sceneProbability) })
      .catch((e) => setError(e instanceof Error ? e.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [industry, phase, context, reloadKey, scene, onProbabilityChange])

  const exportExcel = async () => {
    try {
      const { blob, filename } = await downloadPlanningExport(industry, { date: context?.date, phase, time: context?.time, scene: scene || undefined })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      setNotice(`✓ 已导出节假日时段作战计划：${filename}`)
    } catch (e) {
      setNotice(`✗ 导出失败：${e instanceof Error ? e.message : '未知错误'}`)
    }
  }

  const sortedRisks = useMemo(
    () => [...(overview?.risks || [])].sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9)),
    [overview],
  )

  if (error) return <div className="page-state"><ErrorState title="人-场-货规划加载失败" message={error} onRetry={() => setReloadKey((key) => key + 1)} /></div>
  if (!context || !overview || loading) return <div className="page-state"><LoadingState label="正在加载节假日时段人-场-货作战计划…" lines={5} /></div>

  const activePhase = overview.context.phase
  const peakWindow = overview.context.peakWindow
  const filteredRisks = riskFilter === 'all' ? sortedRisks : sortedRisks.filter((risk) => risk.severity === riskFilter)
  const visibleRisks = showAllRisks ? filteredRisks : filteredRisks.slice(0, 3)

  const peakPeople = overview.people.reduce((max, item) => Math.max(max, item.peakRecommended), 0)
  const basePeople = overview.people.reduce((max, item) => Math.max(max, item.baseStaff), 0)
  const hottestVenue = overview.venues.reduce<typeof overview.venues[number] | null>(
    (max, item) => (!max || item.occupancyPct > max.occupancyPct ? item : max), null,
  )
  const stockoutCount = overview.goods.filter((item) => item.status === '缺货风险').length
  const expiryCount = overview.goods.filter((item) => item.status === '临期').length
  const totalGap = overview.goods.reduce((sum, item) => sum + Math.max(0, item.gap), 0)
  const bestPlan = overview.battlePlan.bestPlan
  const sceneName = overview.scene?.name || scene || '通用节假日'

  const askAgent= (plan: EvaluatedPlan) => {
    const params = plan.editableParams || []
    const paramText = params.map((param) => `${param.label}=${plan.paramValues[param.key] ?? param.value}${param.unit}`).join('；')
    const tasks = (plan.tasks || []).map((task, index) => `${index + 1}. ${task.title}`).join('；')
    openWithPrompt(
      `[playbook-plan] 业态=${overview.industry.name}；节日=${sceneName}；请按作战计划「${plan.title}」生成执行任务清单，写操作先列出参数让我确认。关键参数：${paramText}；任务：${tasks}`,
      `执行作战计划：${plan.title}`,
    )
  }

  const saveParams = async (values: Record<string, number>) => {
    setSavingParams(true); setNotice('')
    try {
      await savePlanningParams(industry, {
        safetyStockDays: values.safetyStockDays, venueBufferPct: values.venueBufferPct,
        leadTimeHours: values.leadTimeHours, serviceLevel: values.serviceLevel,
      })
      setNotice('✓ 已保存为我的历史参数，下次生成作战计划将优先采用。')
      setReloadKey((key) => key + 1)
    } catch (e) {
      setNotice(`✗ 保存失败：${e instanceof Error ? e.message : '未知错误'}`)
    } finally { setSavingParams(false) }
  }

  const riskSummary = `场景「${sceneName}」× ${overview.industry.name} × ${phaseText(activePhase)}：场景概率 ${overview.sceneProbability.score}%（${overview.sceneProbability.label}）`

  return (
    <div className="ui-card planning-report">
      <div className="planning-report-head">
        <div>
          <h3><span className="tag ai-bg">✦</span>人-场-货 · 节假日时段作战计划</h3>
          <div className="planning-meta">
            数据时间 {overview.context.date} {overview.context.time}（{overview.context.timezone === 'Asia/Shanghai' ? '北京时间' : overview.context.timezone}） · 当前业态 {overview.industry.name} · 节假日时段 {phaseText(activePhase)} · 场景 {sceneName} · 依据：实时数据 + 行业/历史参数 + 节假日时段
          </div>
        </div>
        <div className="planning-head-actions">
          <span className="chip">场景概率 {overview.sceneProbability.score}% · {overview.sceneProbability.level}</span>
          <button type="button" className="btn ghost" onClick={exportExcel}>导出表格</button>
        </div>
      </div>

      <div className="planning-controls">
        <div className="planning-control">
          <span>节假日时段</span>
          <SegmentedTabs
            ariaLabel="节假日时段切换"
            value={phase}
            onChange={setPhase}
            options={context.phases.map((item) => ({ value: item.id, label: `${item.name}（${PHASE_SHORT[item.id] || ''}）` }))}
          />
        </div>
      </div>

      <div className="assistant-brief">
        <div className="assistant-brief-head">
          <span className="assistant-badge"><Sparkles size={13} aria-hidden="true" /> 助理汇报</span>
          <b>{riskSummary}</b>
        </div>
        <p>
          基于「{sceneName}」× {overview.industry.name} × {phaseText(activePhase)}，结合{overview.parameterSources.userHistory ? '行业标准与你的历史参数' : '行业标准参数'}及实时人-场-货态势（{overview.industry.businessNeed}），
          已生成 {overview.battlePlan.plans.length} 套作战计划。最佳方案「{bestPlan.title}」置信度 {bestPlan.confidence}%、可行度 {bestPlan.feasibilityLabel} {bestPlan.feasibility}%，建议优先采纳。
        </p>
        <div className="assistant-facts">
          <span><b>场景概率</b>{overview.sceneProbability.score}% · {overview.sceneProbability.label}</span>
          <span><b>人</b>峰值建议 {peakPeople || '—'} 人（基础 {basePeople || '—'} 人）</span>
          <span><b>场</b>{hottestVenue ? `${hottestVenue.locationName} 负载 ${hottestVenue.occupancyPct}%` : '暂无场地负载'}</span>
          <span><b>货</b>缺货风险 {stockoutCount} 项 · 临期 {expiryCount} 项 · 预计缺口 {totalGap}</span>
          <span><b>参数</b>{overview.parameterSources.userHistory ? '行业标准 + 用户历史' : '行业标准'} + 实时数据</span>
        </div>
        <div className="scene-probability-factors">
          {overview.sceneProbability.factors.map((factor) => (
            <span key={factor.key} title={factor.detail}>
              <em>{factor.label}</em><b>{factor.score}</b>
            </span>
          ))}
        </div>
      </div>

      <BattlePlanView overview={overview} savingParams={savingParams} onAskAgent={askAgent} onSaveParams={saveParams} />

      <div className="report-section">
        <div className="report-section-head">
          <div>
            <h4>风险预警（辅助参考，展示 {visibleRisks.length} / {overview.risks.length} 项）</h4>
            <p>风险用于校验作战计划的假设与边界；日常请优先查看上方最佳方案与人-场-货调配。</p>
          </div>
          <SegmentedTabs
            ariaLabel="风险级别筛选"
            value={riskFilter}
            onChange={(next) => { setRiskFilter(next); setShowAllRisks(false) }}
            options={[
              { value: 'all', label: '全部' }, { value: 'urgent', label: '紧急' }, { value: 'high', label: '高' },
              { value: 'mid', label: '中' }, { value: 'low', label: '低' },
            ]}
          />
        </div>
        {overview.risks.length === 0 && <div className="side-note">当前范围内暂无风险预警。</div>}
        {overview.risks.length > 0 && filteredRisks.length === 0 && <div className="side-note">当前级别下暂无风险预警，请切换其他级别。</div>}
        <div className="risk-list">
          {visibleRisks.map((risk: PlanningRisk) => (
            <article key={risk.id} className="risk-card">
              <div className="risk-card-head">
                <span className={`st ${SEVERITY_CLASS[risk.severity] || 'info'}`}>{risk.severityLabel}</span>
                <b>{localizeVisible(risk.title)}</b>
                <span className="solution-meta">{risk.locationName} · {risk.typeLabel}</span>
                <span className="spacer" />
                <span className="solution-meta">置信度 {(risk.confidence * 100).toFixed(0)}%</span>
              </div>
              <div className="risk-card-body">
                <span><em>观测</em>{localizeVisible(risk.signal)}</span>
                <span><em>预测</em>{localizeVisible(risk.prediction)}</span>
                <span><em>建议</em>{localizeVisible(risk.suggestion)}</span>
              </div>
              <div className="solution-basis">依据：{localizeVisible(risk.basis)}</div>
            </article>
          ))}
        </div>
        {filteredRisks.length > 3 && (
          <div className="solution-more">
            <button type="button" className="chip" onClick={() => setShowAllRisks((value) => !value)}>
              {showAllRisks ? '收起，仅看前 3 项风险' : `展开其余 ${filteredRisks.length - 3} 项风险`}
              <ChevronDown size={13} className={showAllRisks ? 'rot' : ''} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div className="report-section">
        <div className="report-section-head">
          <div>
            <h4>人 · 场 · 货 明细数据</h4>
            <p>需要核对原始数据时展开；日常只需查看上方作战计划与方案。</p>
          </div>
          <button type="button" className="chip" onClick={() => setDetailsOpen((value) => !value)} aria-expanded={detailsOpen}>
            {detailsOpen ? '收起明细' : '查看明细数据'} <ChevronDown size={13} className={detailsOpen ? 'rot' : ''} aria-hidden="true" />
          </button>
        </div>
        {detailsOpen && (
          <div className="planning-details">
            <SegmentedTabs ariaLabel="人-场-货明细切换" value={layer} onChange={setLayer} options={LAYERS.map((item) => ({ value: item.id, label: item.label }))} />
            {layer === 'ren' && (
              <div className="detail-card-grid">
                {overview.people.length === 0 && <div className="side-note">当前范围内暂无排班数据。</div>}
                {overview.people.map((person) => (
                  <div key={person.locationId} className="detail-card">
                    <div className="detail-card-head"><b>{person.locationName}</b><span className="st info">基础 {person.baseStaff} 人 → 峰值 {person.peakRecommended} 人</span></div>
                    <div className="detail-lines">
                      {person.slots.map((slot) => <div key={slot.slotId}>{slot.label}（{slot.hours} · ×{slot.traffic}）：建议 {slot.recommendedStaff} 人 · {slot.roles.join('/')}</div>)}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {layer === 'chang' && (
              <div className="detail-card-grid">
                {overview.venues.length === 0 && <div className="side-note">当前范围内暂无场地数据。</div>}
                {overview.venues.map((venue) => (
                  <div key={venue.locationId} className="detail-card">
                    <div className="detail-card-head">
                      <b>{venue.locationName}</b><span className="st mute">{venue.type === 'warehouse' ? '仓库' : '门店'}</span>
                      <span className={`st ${venue.occupancyPct >= 90 ? 'bad' : venue.occupancyPct >= 75 ? 'warn' : 'ok'}`}>负载 {venue.occupancyPct}%</span>
                    </div>
                    <div className="detail-lines">
                      <div>面积 {venue.area}㎡ · 可售 {venue.totalAvailable} · 快照 {venue.snapshotRows} 条 · 峰值窗口 {venue.peakSlot}</div>
                      <div>建议：{venue.suggestions.map((s) => localizeVisible(s)).join('；')}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {layer === 'huo' && (
              <div className="ui-table-scroll detail-table" role="region" aria-label="货品需求与缺口明细表" tabIndex={0}>
                <table className="tbl">
                  <thead><tr><th>场地</th><th>商品编码</th><th>品名</th><th>品类</th><th>可用</th><th>近7天日均</th><th>节假日系数</th><th>预测需求</th><th>缺口</th><th>覆盖天数</th><th>到期</th><th>状态</th></tr></thead>
                  <tbody>
                    {overview.goods.map((item) => (
                      <tr key={`${item.locationId}-${item.skuCode}`}>
                        <td>{item.locationName}</td><td><b>{item.skuCode}</b></td><td>{localizeVisible(item.skuName)}</td><td>{categoryLabel(item.category)}</td>
                        <td>{item.available}{unitLabel(item.unit)}</td><td>{item.avgDailySales === null ? '冷启动' : item.avgDailySales}</td>
                        <td>×{item.demandMultiplier}</td><td>{item.projectedDemand}{unitLabel(item.unit)}</td><td>{item.gap > 0 ? item.gap : '—'}</td>
                        <td>{item.daysOfCover === null ? '—' : item.daysOfCover}</td><td>{item.expiryDays === null ? '—' : `${item.expiryDays}天`}</td>
                        <td><span className={`st ${item.status === '缺货风险' ? 'bad' : item.status === '临期' || item.status === '偏低' ? 'warn' : item.status === '积压' ? 'mute' : 'ok'}`}>{item.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <details className="strategy-fold" open={strategyOpen} onToggle={(event) => setStrategyOpen((event.target as HTMLDetailsElement).open)}>
        <summary>节假日时段策略、排班与营销执行（当前：{phaseText(activePhase)}）</summary>
        <div className="strategy-grid">
          <div className="detail-card">
            <div className="detail-card-head"><b>时段策略</b><span className="st info">{activePhase.trafficLevel} · ×{activePhase.demandMultiplier}</span></div>
            <div className="detail-lines">
              {context.phases.map((item) => (
                <div key={item.id} style={{ opacity: item.id === phase ? 1 : 0.65 }}><b>{phaseText(item)}</b>（×{item.demandMultiplier}）：{item.focus}</div>
              ))}
              <div>准备要点：{activePhase.preparation}</div>
              <div>峰值窗口：{peakWindow.label}（{peakWindow.hours}） · 人力参考：{context.shiftWindows.map((s) => `${s.label}×${s.traffic}`).join(' · ')}</div>
            </div>
          </div>
          <div className="detail-card">
            <div className="detail-card-head"><b>营销与执行</b><span className="st info">{overview.marketing.phase}</span></div>
            <div className="detail-lines">
              <div><b>营销主题</b>：{overview.marketing.themes.join(' / ')}</div>
              <div><b>业态动作</b>：{overview.marketing.industryActions.join('；')}</div>
              <div><b>排班提示</b>：{activePhase.staffingNote}</div>
              <div><b>物流提示</b>：{overview.logistics.tips.map((s) => localizeVisible(s)).join('；')}</div>
              <div><b>数据源</b>：{localizeVisible(overview.source)}</div>
            </div>
          </div>
        </div>
      </details>

      {notice && <div style={{ marginTop: 12 }}><Notice kind={notice.startsWith('✗') ? 'error' : 'success'}>{notice}</Notice></div>}
    </div>
  )
}

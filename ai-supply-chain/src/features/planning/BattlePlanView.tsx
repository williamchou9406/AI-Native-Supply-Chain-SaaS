import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Save, Send, ShieldAlert } from 'lucide-react'
import type { PlanningOverview, PlanningTaskItem } from '../../api/planning'
import { defaultParamValues, evaluateAndSortPlans, type EvaluatedPlan } from './planMath'
import { localizeVisible, priorityLabel } from '../../utils/labels'

interface Props {
  overview: PlanningOverview
  savingParams?: boolean
  onAskAgent: (plan: EvaluatedPlan) => void
  onSaveParams: (params: Record<string, number>) => void
}

function taskQuantity(task: PlanningTaskItem | undefined, values: Record<string, number>) {
  if (!task || !task.qtyParam) return ''
  const value = values[task.qtyParam]
  return value === undefined ? '' : `${value}${task.qtyUnit || ''}`
}

export default function BattlePlanView({ overview, savingParams, onAskAgent, onSaveParams }: Props) {
  const rawPlans = useMemo(() => overview.battlePlan?.plans || [], [overview])
  const [paramValues, setParamValues] = useState<Record<string, Record<string, number>>>(() =>
    Object.fromEntries(rawPlans.map((plan) => [plan.planId, defaultParamValues(plan.editableParams)])),
  )

  useEffect(() => {
    setParamValues(Object.fromEntries(rawPlans.map((plan) => [plan.planId, defaultParamValues(plan.editableParams)])))
  }, [rawPlans])

  const sorted = useMemo(() => evaluateAndSortPlans(rawPlans, paramValues), [rawPlans, paramValues])
  const best = sorted[0]
  const alternatives = sorted.slice(1)
  const contextLabel = `${overview.industry.name} × ${overview.context.phase.name}（前/中/后）${overview.scene ? ` × ${overview.scene.name}` : ''}`

  const updateParam = (planId: string, key: string, value: number) => {
    setParamValues((prev) => ({ ...prev, [planId]: { ...(prev[planId] || {}), [key]: value } }))
  }

  const renderPlan = (plan: EvaluatedPlan, index: number, isBest: boolean) => {
    const values = paramValues[plan.planId] || defaultParamValues(plan.editableParams)
    const pillars = plan.pillars || overview.battlePlan.pillars
    return (
      <article key={plan.planId} className={`ui-card battle-plan-card ${isBest ? 'best' : 'alternative'}`}>
        <header className="battle-plan-head">
          <div className="battle-plan-title">
            <span className={`battle-rank ${isBest ? 'best' : ''}`}>{isBest ? '最佳方案' : `备选方案 ${index}`}</span>
            <b>{localizeVisible(plan.title)}</b>
            <span className="battle-owner">{plan.ownerRole} · 响应时效 {plan.sla}</span>
          </div>
          <div className="battle-plan-scores">
            <div className="battle-score confidence">
              <span>置信度</span><b>{plan.confidence}%</b>
              <div className="battle-meter" aria-hidden="true"><i style={{ width: `${plan.confidence}%` }} /></div>
            </div>
            <div className="battle-score feasibility">
              <span>可行度</span><b>{plan.feasibilityLabel} · {plan.feasibility}%</b>
              <div className="battle-meter" aria-hidden="true"><i style={{ width: `${plan.feasibility}%` }} /></div>
            </div>
          </div>
        </header>

        <p className="battle-impact">{localizeVisible(plan.expectedImpact)}</p>

        <div className="battle-plan-grid">
          <div className="battle-pillars">
            {pillars.map((pillar) => (
              <section key={pillar.key} className="battle-pillar">
                <div className="battle-pillar-head">
                  <b>{pillar.title}</b>
                  <span className={`st ${pillar.gapValue > 0 ? 'warn' : 'ok'}`}>{pillar.gap}</span>
                </div>
                <div className="battle-pillar-figures">
                  <span><em>当前</em>{pillar.current}</span>
                  <span><em>目标</em>{pillar.target}</span>
                </div>
                <div className="battle-pillar-block">
                  <strong>调配与准备</strong>
                  <ul>{pillar.allocation.map((item, i) => <li key={i}>{localizeVisible(item)}</li>)}</ul>
                </div>
                <div className="battle-pillar-block">
                  <strong>解决步骤</strong>
                  <ol>{pillar.steps.map((item, i) => <li key={i}>{localizeVisible(item)}</li>)}</ol>
                </div>
              </section>
            ))}
          </div>

          <div className="battle-side">
            <section className="battle-params">
              <div className="battle-side-title">关键参数 <span>修改后置信度 / 可行度实时重算，并按冒泡排序更新方案顺序</span></div>
              <div className="battle-param-grid">
                {(plan.editableParams || []).map((param) => (
                  <label key={param.key} className="battle-param">
                    <span className="battle-param-label">{param.label}<em className="battle-param-source">{param.source}</em></span>
                    <span className="battle-param-input">
                      <input type="number" min={param.min} max={param.max} step={param.step}
                        value={values[param.key] ?? param.value}
                        onChange={(event) => {
                          const next = Number(event.target.value)
                          if (Number.isFinite(next)) updateParam(plan.planId, param.key, Math.min(param.max, Math.max(param.min, next)))
                        }}
                        aria-label={`${plan.title} ${param.label}`} />
                      <i>{param.unit}</i>
                    </span>
                    <small title={param.description}>{param.description}</small>
                  </label>
                ))}
              </div>
            </section>

            <section className="battle-risks">
              <div className="battle-side-title"><ShieldAlert size={13} aria-hidden="true" /> 风险提示</div>
              <div className="battle-risk-list">
                {(plan.risks || []).map((risk, i) => (
                  <div key={`${risk.label}-${i}`} className={`battle-risk ${risk.level}`}>
                    <span className={`st ${risk.level === 'high' ? 'bad' : risk.level === 'mid' ? 'warn' : 'mute'}`}>{risk.label}</span>
                    <span>{localizeVisible(risk.description)}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>

        <section className="battle-tasks">
          <div className="battle-side-title">任务清单 <span>共 {plan.tasks?.length || 0} 项 · 责任到人、限时闭环</span></div>
          <div className="ui-table-scroll">
            <table className="tbl battle-task-table">
              <thead><tr><th>优先级</th><th>维度</th><th>任务</th><th>责任角色</th><th>时限</th><th>关键数量</th></tr></thead>
              <tbody>
                {(plan.tasks || []).map((task) => (
                  <tr key={task.id}>
                    <td><span className={`st ${task.priority === 'P0' ? 'bad' : task.priority === 'P1' ? 'warn' : 'mute'}`}>{priorityLabel(task.priority)}</span></td>
                    <td>{task.pillar === 'ren' ? '人' : task.pillar === 'chang' ? '场' : task.pillar === 'huo' ? '货' : '风险'}</td>
                    <td><b>{localizeVisible(task.title)}</b>{task.detail && <small className="battle-task-detail">{localizeVisible(task.detail)}</small>}</td>
                    <td>{task.ownerRole}</td>
                    <td>{task.sla}</td>
                    <td>{taskQuantity(task, values) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="battle-plan-actions">
          <button type="button" className="btn primary" onClick={() => onAskAgent(plan)}>
            <Send size={13} aria-hidden="true" /> 交由智能助理执行
          </button>
          {isBest && (
            <button type="button" className="btn ghost" disabled={savingParams} onClick={() => onSaveParams(values)}>
              <Save size={13} aria-hidden="true" /> {savingParams ? '保存中…' : '保存为我的参数'}
            </button>
          )}
          <span className="battle-plan-basis">依据：{localizeVisible(plan.basis)}</span>
        </footer>
      </article>
    )
  }

  if (!best) return null

  return (
    <section className="battle-plan-section" aria-label="作战计划详情">
      <div className="report-section-head">
        <div>
          <h4>作战计划详情 <span className="battle-context-chip">{contextLabel}</span></h4>
          <p>优先给出最佳解决方案，修改任意方案的关键参数后，置信度/可行度实时更新并按冒泡排序重新确定最佳方案。</p>
        </div>
        <div className="battle-param-source-note">
          <CheckCircle2 size={13} aria-hidden="true" /> 参数来源：{overview.parameterSources.userHistory ? '行业标准 + 用户历史参数' : '行业标准参数'} + 实时态势
        </div>
      </div>
      {renderPlan(best, 0, true)}
      {alternatives.length > 0 && (
        <div className="battle-alternatives">
          <h5>备选方案（{alternatives.length}）</h5>
          {alternatives.map((plan, index) => renderPlan(plan, index + 1, false))}
        </div>
      )}
    </section>
  )
}

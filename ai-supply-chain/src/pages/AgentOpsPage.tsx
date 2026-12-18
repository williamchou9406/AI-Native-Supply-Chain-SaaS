import { useEffect, useState } from 'react'
import Win, { SectionHead } from '../components/Win'
import { useUIStore } from '../store/ui'
import { getBehaviorAnomalies, triggerAgentJob, type BehaviorAnomaly } from '../api/client'
import { useAgentStore } from '../store/agent'
import { EmptyState, ErrorState, LoadingState, Notice } from '../components/ui'

const ANOMALY_KIND_LABEL: Record<string, string> = {
  confirmation_avoidance: '关闭确认偏多',
  late_decision_cluster: '延迟决策集中',
  low_confirmation_rate: '确认完成率偏低',
  entry_preference_shift: '入口偏好变化',
  interaction_spike: '交互量突增',
  off_hours_activity: '非工作时段交互',
  plan_revision_cluster: '方案调整频繁',
}

export default function AgentOpsPage() {
  const user = useUIStore((s) => s.currentUser)
  const openWithPrompt = useAgentStore((s) => s.openWithPrompt)
  const [result, setResult] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [anomalies, setAnomalies] = useState<BehaviorAnomaly[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [busyJob, setBusyJob] = useState('')
  const isAdmin = user?.role === '系统管理员'

  useEffect(() => {
    setLoading(true)
    getBehaviorAnomalies()
      .then((rows) => { setAnomalies(Array.isArray(rows) ? rows : []); setError('') })
      .catch((e) => setError(e instanceof Error ? e.message : '异常行为加载失败'))
      .finally(() => setLoading(false))
  }, [reloadKey])

  const runJob = (job: string, label: string) => {
    if (busyJob) return
    setBusyJob(job); setResult(null)
    triggerAgentJob<{ processed: number }>(job)
      .then((res) => setResult({ kind: 'success', text: `${label}处理 ${res.processed} 条` }))
      .catch((e) => setResult({ kind: 'error', text: e instanceof Error ? e.message : `${label}失败` }))
      .finally(() => setBusyJob(''))
  }

  return (
    <>
      <SectionHead kicker="智能体 · 运维" title={<>定时分析<span className="grad">可控可追溯</span></>} desc="0 点行为记忆、1:30 全盘分析；支持管理员手动触发，异常行为持续观察。" extra="✦ 定时任务" />
      <Win url="app.supply-ai.cn / agent-ops">
        <div className="agent-page-stack">
          <div className="card">
            <h3>定时任务</h3>
            <p>0 点抽取行为记忆，1:30 执行全盘核验与大数据分析，需人工确认的部分自动隔离。</p>
            {isAdmin && (
              <div className="filter-row">
                <button type="button" className="chip ai" disabled={!!busyJob} aria-busy={busyJob === 'memory'} onClick={() => runJob('memory', '记忆任务')}>
                  {busyJob === 'memory' ? '执行中…' : '手动跑记忆'}
                </button>
                <button type="button" className="chip ai" disabled={!!busyJob} aria-busy={busyJob === 'fullScan'} onClick={() => runJob('fullScan', '全盘分析')}>
                  {busyJob === 'fullScan' ? '执行中…' : '手动跑全盘'}
                </button>
              </div>
            )}
            {!isAdmin && <p className="muted">仅系统管理员可手动触发定时任务。</p>}
            {result && <div style={{ marginTop: 10 }}><Notice kind={result.kind}>{result.text}</Notice></div>}
          </div>
          <div className="card">
            <h3>异常行为观察 <span className="pill">{anomalies.length}</span></h3>
            {loading && <LoadingState label="正在加载异常行为…" lines={2} />}
            {!loading && error && <ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} />}
            {!loading && !error && anomalies.length === 0 && (
              <EmptyState title="当前没有需要持续观察的异常行为" desc="智能助理会基于行为事件持续学习，发现异常时在此汇总。" />
            )}
            {!loading && !error && anomalies.length > 0 && (
              <div className="anomaly-list">
                {anomalies.map((item) => (
                  <div key={`${item.kind}-${item.last_seen}`} className="anomaly-item">
                    <b>{ANOMALY_KIND_LABEL[item.kind] || '异常行为'}</b><span>{item.detail}</span>
                    <small>观察 {item.occurrences} 次 · 置信度 {Math.round(item.confidence * 100)}% · {new Date(item.last_seen).toLocaleString('zh-CN', { hour12: false })}</small>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="card">
            <h3>长期记忆</h3>
            <p>记忆跟随账号保存，可查看、修改与清除；智能助理依据记忆与当前权限提供贴身建议。</p>
            <button type="button" className="btn primary" onClick={() => openWithPrompt('我的记忆和未完成事项', '查看我的记忆')}>查看我的记忆</button>
          </div>
        </div>
      </Win>
    </>
  )
}

import { useEffect, useState } from 'react'
import Win, { SectionHead } from '../components/Win'
import { useUIStore } from '../store/ui'
import { getBehaviorAnomalies, triggerAgentJob, type BehaviorAnomaly } from '../api/client'
import { useAgentStore } from '../store/agent'

export default function AgentOpsPage() {
  const user = useUIStore((s) => s.currentUser)
  const openWithPrompt = useAgentStore((s) => s.openWithPrompt)
  const [result, setResult] = useState('')
  const [anomalies, setAnomalies] = useState<BehaviorAnomaly[]>([])
  useEffect(() => { getBehaviorAnomalies().then(setAnomalies).catch(() => undefined) }, [])
  const isAdmin = user?.role === '系统管理员'
  return (
    <>
      <SectionHead kicker="智能体 · 运维" title={<>定时分析<span className="grad">可控可追溯</span></>} desc="0 点行为记忆、1:30 全盘分析；支持管理员手动触发。" />
      <Win url="app.supply-ai.cn / agent-ops">
        <div className="agent-page-stack">
          <div className="card">
            <h3>定时任务</h3>
            <p>0 点抽取行为记忆，1:30 执行全盘核验与大数据分析，需人工确认的部分自动隔离。</p>
            {isAdmin && <div className="filter-row">
              <button className="chip ai" onClick={() => triggerAgentJob<{ processed: number }>('memory').then((r) => setResult(`记忆任务处理 ${r.processed} 条`)).catch((e) => setResult(String(e)))}>手动跑记忆</button>
              <button className="chip ai" onClick={() => triggerAgentJob<{ processed: number }>('fullScan').then((r) => setResult(`全盘分析处理 ${r.processed} 条`)).catch((e) => setResult(String(e)))}>手动跑全盘</button>
            </div>}
            {result && <p className="form-msg success">{result}</p>}
          </div>
          <div className="card">
            <h3>异常行为观察</h3>
            {anomalies.length === 0 ? <p className="muted">当前没有需要持续观察的异常行为。</p> : (
              <div className="anomaly-list">
                {anomalies.map((item) => <div key={`${item.kind}-${item.last_seen}`} className="anomaly-item">
                  <b>{item.kind}</b><span>{item.detail}</span>
                  <small>观察 {item.occurrences} 次 · 置信度 {Math.round(item.confidence * 100)}% · {new Date(item.last_seen).toLocaleString('zh-CN')}</small>
                </div>)}
              </div>
            )}
          </div>
          <div className="card">
            <h3>长期记忆</h3>
            <button className="btn primary" onClick={() => openWithPrompt('我的记忆和未完成事项', '查看我的记忆')}>查看我的记忆</button>
          </div>
        </div>
      </Win>
    </>
  )
}

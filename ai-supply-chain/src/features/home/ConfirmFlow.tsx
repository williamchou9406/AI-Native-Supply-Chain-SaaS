import { useEffect, useState } from 'react'
import type { Issue } from '../../types'

interface Props {
  issue: Issue
  confirmed: boolean
  onConfirm: (id: number, picked: number) => void
  onReject: (id: number) => void
}

export default function ConfirmFlow({ issue, confirmed, onConfirm, onReject }: Props) {
  const [picked, setPicked] = useState(0)

  useEffect(() => { setPicked(0) }, [issue.id])

  return (
    <div className="cmd-chat home-ai-detail" style={{ marginTop: 14 }}>
      <div className="msg ai">
        <div className="ava ai">✦</div>
        <div style={{ flex: 1 }}>
          <div className="bubble" style={{ maxWidth: '100%' }}>
            <b>🔊 智能主动发现并播报</b> · {issue.time}<br />
            {issue.diag}
            <span className="src">自动巡检发现 · 场景双十一 L4 · <b>置信度 {Math.round((issue.confidence || 0) <= 1 ? (issue.confidence || 0) * 100 : (issue.confidence || 0))}%</b></span>
          </div>

          <div className="diag-card">
            <h5>⚠ 智能已完成的诊断</h5>
            <div className="diag-metrics">
              {(issue.metrics || []).map((m) => <div key={m[0]}><span>{m[0]}</span><b>{m[1]}</b></div>)}
            </div>
            <div style={{ fontSize: 11.5, lineHeight: 1.6, color: 'var(--text2)' }}>
              <b style={{ color: 'var(--text)' }}>根因：</b>{issue.cause}
            </div>
          </div>

          <div className="bubble" style={{ maxWidth: '100%', marginTop: 10 }}>这是 {issue.sols?.length || 0} 个可执行方案（点选可改选）：</div>
          <div className="sol-grid">
            {(issue.sols || []).map((s, j) => (
              <div
                key={s[1]}
                className={`sol-card ${j === picked ? 'rec' : ''}`}
                onClick={() => setPicked(j)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(j) } }}
              >
                <span className="tag2">{s[0]}</span>
                <h6>{s[1]}</h6>
                <p>{s[2]}</p>
                <div className="eta">{s[3]}</div>
              </div>
            ))}
          </div>

          {confirmed ? (
            <div className="exec-status">
              <div className="eh">✅ 有权者已确认 · 智能助理正在执行</div>
              <div className="es">
                {issue.execText}
                <div className="bar"><i style={{ width: '62%' }} /></div>
              </div>
            </div>
          ) : (
            <div className="confirm-flow">
              <h5>👥 智能助理已带着答案找到这些强相关人员 · 请有权者确认</h5>
              <div className="people-row">
                {(issue.people || []).map((p) => (
                  <div key={p[0]} className="person">
                    <span className="pa">{p[0].slice(0, 1)}</span>
                    <span className="pn">{p[0]}</span>
                    <span className="ps wait">待确认</span>
                  </div>
                ))}
              </div>
              <div className="bubble" style={{ maxWidth: '100%', fontSize: 11.5, color: 'var(--text2)' }}>
                {issue.sols.length > 0
                  ? `我已备好 ${issue.sols.length} 个方案，当前选中「${issue.sols[picked]?.[1] ?? '—'}」。你只需确认或改选，我不会自动执行、不会写回 仓储系统 / 企业资源系统。`
                  : '智能助理正在基于确定性计算服务生成方案，请稍候…'}
              </div>
              <div className="confirm-btns">
                <button className="yes" disabled={issue.sols.length === 0} onClick={() => onConfirm(issue.id, picked)}>以有权者身份确认方案</button>
                <button className="no" onClick={() => onReject(issue.id)}>驳回并升级</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

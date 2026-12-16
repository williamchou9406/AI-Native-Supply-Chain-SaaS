import { useState, useEffect } from 'react'
import { useUIStore } from '../store/ui'
import Win from '../components/Win'
import AiChatPanel from '../features/home/AiChatPanel'
import IssueCards from '../features/home/IssueCard'
import ConfirmFlow from '../features/home/ConfirmFlow'
import Guide from '../features/home/Guide'
import { useIssues, loadSolutions, USE_API } from '../api/useIssues'
import { api } from '../api/client'
import type { Issue } from '../types'

export default function HomePage() {
  const { issues, error } = useIssues()
  const [localIssues, setLocalIssues] = useState<Issue[]>(issues)
  const [selected, setSelected] = useState(0)
  const [confirmed, setConfirmed] = useState<Record<number, boolean>>({})
  const [showGuide, setShowGuide] = useState(false)
  const currentUser = useUIStore((s) => s.currentUser)
  const setScreen = useUIStore((s) => s.setScreen)

  useEffect(() => {
    setLocalIssues(issues)
    setSelected(0)
  }, [issues])

  const currentIssue = localIssues[selected] || localIssues[0]

  // API 模式：为选中预警加载真实方案
  const currentApiId = currentIssue?.apiId
  const currentLocalId = currentIssue?.id
  const hasSolutions = (currentIssue?.sols?.length ?? 0) > 0
  useEffect(() => {
    if (!USE_API || !currentApiId || hasSolutions) return
    loadSolutions(currentApiId).then((sols) => {
      if (sols?.length) {
        setLocalIssues((prev) => prev.map((x) => x.id === currentLocalId ? { ...x, sols } : x))
      }
    })
  }, [currentApiId, currentLocalId, hasSolutions])

  const speak = (text: string) => {
    const issue = currentIssue
    window.alert(`🔊 AI 主动播报：\n「${text} 我已备好 ${issue?.sols.length || 0} 个方案，推荐「${issue?.sols[0]?.[1] || '—'}」，正在等有权者确认。」`)
  }

  const handleConfirm = async (id: number, picked: number, action: 'confirm' | 'reject') => {
    const issue = localIssues.find((x) => x.id === id)
    if (USE_API && issue?.apiId) {
      try {
        const sols = await api<{ id: string; kind: string }[]>(`/api/issues/${issue.apiId}/solutions`)
        if (!Array.isArray(sols)) throw new Error('方案数据格式异常')
        // 使用用户实际点选的方案索引（picked），回退到推荐项
        const solution = sols[picked] || sols.find((s) => s.kind === 'recommended') || sols[0]
        if (!solution) throw new Error('无可用方案')
        await api(`/api/issues/${issue.apiId}/confirm`, { method: 'POST', body: { solutionId: solution.id, action } })
        window.alert(action === 'confirm'
          ? '✅ 后端已确认：调拨任务已生成，AI 将持续推送物流进度。'
          : '已驳回，诊断记录已保留并升级给上级。')
      } catch (e) {
        console.error('确认失败', e)
        window.alert(`操作失败：${e instanceof Error ? e.message : '未知错误'}。跨店调货需城市经理及以上权限。`)
        return
      }
    } else {
      window.alert(action === 'confirm' ? '已确认，任务已生成。' : '已驳回，诊断记录已保留。')
    }
    setConfirmed((c) => ({ ...c, [id]: action === 'confirm' }))
  }

  if (!currentIssue) return <div className="card">加载中…</div>

  return (
    <>
      <div className="section-head">
        <div>
          <div className="kicker">Home · 工作台</div>
          <div className="h1">你好，<span className="grad">今天从一句话开始</span></div>
        </div>
        <div className="home-toolbar">
          <button className="chip ai" onClick={() => setShowGuide(true)} style={{ cursor: 'pointer', border: 0 }}>▶ 重播使用引导</button>
        </div>
      </div>

      {error && <div className="vision" style={{ marginBottom: 14, color: 'var(--warn)' }}><b>⚠ {error}</b></div>}

      <Win url="app.supply-ai.cn / home · AI Native 工作台">
        <div className="home-body">
          <div className="home-content">
            <div className="greeting">你好，{currentUser?.name ?? '用户'} 👋</div>
            <div className="home-sub">当前身份：{currentUser?.role} · {currentUser?.scope ?? '全局'}｜AI 严格继承你的权限</div>
            <AiChatPanel />
            <IssueCards issues={localIssues} selected={selected} confirmed={confirmed} onSelect={setSelected} onSpeak={speak} />
            <ConfirmFlow
              issue={currentIssue}
              confirmed={!!confirmed[currentIssue.id]}
              onConfirm={(id, picked) => handleConfirm(id, picked, 'confirm')}
              onReject={(id) => handleConfirm(id, 0, 'reject')}
            />
          </div>
          <Guide show={showGuide} onClose={() => setShowGuide(false)} />
        </div>
      </Win>
      <div className="foot">AI 助手仅提供分析与建议，所有业务操作均需授权人员确认后执行。数据来源与规则版本可在各卡片详情中查看。</div>
      <button style={{ display: 'none' }} onClick={() => setScreen('home')} />
    </>
  )
}

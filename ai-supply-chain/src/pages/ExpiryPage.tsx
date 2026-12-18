import { useCallback, useEffect, useState } from 'react'
import Win, { SectionHead, Kpi } from '../components/Win'
import { api } from '../api/client'
import { EmptyState, ErrorState, LoadingState, Notice } from '../components/ui'
import { useAgentStore } from '../store/agent'
import { categoryLabel, localizeVisible, unitLabel } from '../utils/labels'

interface ExpiryItem {
  batchCode: string; expiryAt: string; daysLeft: number; expired: boolean
  skuCode: string; skuName: string; category: string; unit: string
  locationId: string; locationName: string; locationType: string
  available: number; binLocation: string; source: string; synthetic: boolean
}
interface ExpiryResponse { days: number; generatedAt: string; items: ExpiryItem[] }

export default function ExpiryPage() {
  const openWithPrompt = useAgentStore((s) => s.openWithPrompt)
  const [days, setDays] = useState(7)
  const [input, setInput] = useState('7')
  const [items, setItems] = useState<ExpiryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const load = useCallback(() => {
    setLoading(true)
    api<ExpiryResponse>(`/api/reports/expiry?days=${days}`)
      .then((res) => { setItems(Array.isArray(res.items) ? res.items : []); setError('') })
      .catch((e) => setError(e instanceof Error ? e.message : '临期数据加载失败'))
      .finally(() => setLoading(false))
  }, [days])

  useEffect(() => { load() }, [load, reloadKey])

  const applyFilter = () => {
    const parsed = Number(input)
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 90) {
      setError('到期窗口请输入 1–90 之间的天数')
      return
    }
    setError('')
    setDays(Math.round(parsed))
  }

  const expiredCount = items.filter((item) => item.expired).length
  const availableTotal = items.reduce((sum, item) => sum + item.available, 0)
  const nearest = items.length ? Math.min(...items.map((item) => item.daysLeft)) : null

  return (
    <>
      <SectionHead kicker="智能助理· 效期与库位" title={<>临期货品<span className="grad">先处置</span></>} desc="基于批次效期、库存快照与权限范围，列出临期批次并可让智能助理生成促销、捆绑与调拨建议。" extra="✦ 权限内批次" />
      <Win url="app.supply-ai.cn / expiry">
        <div className="agent-page-stack">
          <div className="card filter-row">
            <label htmlFor="expiry-days">到期窗口（天）</label>
            <input id="expiry-days" type="number" min={1} max={90} value={input} onChange={(e) => setInput(e.target.value)} aria-label="到期窗口天数" style={{ width: 84 }} />
            <button type="button" className="chip ai" onClick={applyFilter}>查询</button>
            <button type="button" className="chip ai" onClick={() => openWithPrompt(`分析 ${days} 天内临期批次并给出方案`, '生成效期方案')}>让智能助理分析</button>
          </div>

          {loading && <div className="card"><LoadingState label="正在加载权限内临期批次…" /></div>}
          {!loading && error && (
            <div className="card"><ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} /></div>
          )}
          {!loading && !error && items.length === 0 && (
            <div className="card">
              <EmptyState
                title={`当前权限范围内 ${days} 天内没有临期批次`}
                desc="可调整到期窗口，或先通过数据录入/电子表格导入批次与效期信息。"
                action={<button type="button" className="chip ai" onClick={() => openWithPrompt('临期批次有哪些', '查看临期批次')}>让智能助理核查</button>}
              />
            </div>
          )}
          {!loading && !error && items.length > 0 && (
            <>
              <div className="kpi-band">
                <Kpi label="临期批次" value={`${items.length} 批`} desc={`${days} 天窗口 · 权限内`} color="var(--warn)" />
                <Kpi label="涉及可用库存" value={`${availableTotal} 件`} desc="可售库存合计" color="var(--huo)" />
                <Kpi label="最快到期" value={nearest === null ? '—' : `${nearest} 天`} desc="按批次效期排序" color="var(--bad)" />
                <Kpi label="已过期批次" value={`${expiredCount} 批`} desc="需隔离/复核，不作为正常可售" color="var(--bad)" />
              </div>
              <div className="card">
                <h3>临期批次清单（{items.length}）</h3>
                {items.some((item) => item.synthetic) && (
                  <div style={{ marginBottom: 10 }}><Notice kind="info">清单包含模拟演示批次，仅用于开发阶段验证，不伪装真实业务事实。</Notice></div>
                )}
                <div className="scroll ui-table-scroll" role="region" aria-label="临期批次清单" tabIndex={0}>
                  <table className="tbl">
                    <thead><tr><th>批次</th><th>商品编码</th><th>品名</th><th>品类</th><th>场地</th><th>库位</th><th>可用</th><th>到期日</th><th>剩余</th><th>状态</th></tr></thead>
                    <tbody>
                      {items.map((item) => (
                        <tr key={`${item.locationId}-${item.skuCode}-${item.batchCode}`}>
                          <td><b>{item.batchCode}</b></td>
                          <td>{item.skuCode}</td>
                          <td>{localizeVisible(item.skuName)}</td>
                          <td>{categoryLabel(item.category)}</td>
                          <td>{item.locationName}</td>
                          <td>{item.binLocation || '—'}</td>
                          <td>{item.available}{unitLabel(item.unit)}</td>
                          <td>{item.expiryAt.slice(0, 10)}</td>
                          <td>{item.daysLeft <= 0 ? '已过期' : `${item.daysLeft} 天`}</td>
                          <td><span className={`st ${item.expired ? 'bad' : item.daysLeft <= 2 ? 'warn' : 'info'}`}>{item.expired ? '已过期' : item.daysLeft <= 2 ? '紧急临期' : '临期'}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="side-note">数据来源：权限内批次效期与库存快照（位置 + 品类范围过滤）；智能助理仅生成促销/捆绑/调拨建议，执行需人工确认。</div>
              </div>
            </>
          )}
        </div>
      </Win>
    </>
  )
}

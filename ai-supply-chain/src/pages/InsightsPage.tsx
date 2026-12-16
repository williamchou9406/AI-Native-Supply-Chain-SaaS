import { useEffect, useState } from 'react'
import Win, { SectionHead } from '../components/Win'
import { useUIStore } from '../store/ui'
import { getFinanceSummary } from '../api/client'

interface Finance { period: string; current: { amount: number; quantity: number }; yoy: number; mom: number; synthetic: boolean }

export default function InsightsPage() {
  const user = useUIStore((s) => s.currentUser)
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day')
  const [finance, setFinance] = useState<Finance | null>(null)
  useEffect(() => {
    if (!user?.amountPermission) return
    getFinanceSummary<Finance>(period).then(setFinance).catch((e) => console.error('加载财务数据失败', e))
  }, [period, user?.amountPermission])

  return (
    <>
      <SectionHead kicker="经营 · 数据洞察" title={<>人场货变化<span className="grad">一目了然</span></>} desc="定时全盘分析、同比环比与演示财务数据。" />
      <Win url="app.supply-ai.cn / insights">
        <div className="agent-page-stack">
          <div className="card filter-row">
            <button className="chip" onClick={() => setPeriod('day')}>日</button>
            <button className="chip" onClick={() => setPeriod('week')}>周</button>
            <button className="chip" onClick={() => setPeriod('month')}>月</button>
          </div>
          {user?.amountPermission ? (
            <div className="card metric-card">
              <span className="kicker">{period === 'week' ? '本周' : period === 'month' ? '本月' : '当日'}经营概览</span>
              <h2>￥{finance?.current?.amount ?? 0}</h2>
              <p>同比 {((finance?.yoy ?? 0) * 100).toFixed(1)}% · 环比 {((finance?.mom ?? 0) * 100).toFixed(1)}%</p>
            </div>
          ) : <div className="card">当前角色无金额权限，仅展示非金额人场货分析。</div>}
        </div>
      </Win>
    </>
  )
}

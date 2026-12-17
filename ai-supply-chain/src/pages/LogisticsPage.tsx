import { useState } from 'react'
import Win, { SectionHead, Kpi } from '../components/Win'
import { useCatalog } from '../api/useCatalog'
import type { CatalogShipment } from '../api/catalog'

function statusClass(status: string) {
  if (status.includes('温控')) return 'bad'
  if (status.includes('即将')) return 'ok'
  if (status.includes('延误')) return 'warn'
  return 'info'
}

function shipmentRows(shipment: CatalogShipment): [string, string, string][] {
  return shipment.checkpoints.map((item) => {
    const checkpoint = item as { label?: string; time?: string; state?: string }
    return [checkpoint.label || '节点', checkpoint.time || '—', checkpoint.state || 'info']
  })
}

export default function LogisticsPage() {
  const { data, error, loading } = useCatalog()
  const [chainIdx, setChainIdx] = useState(4)
  const [shipCode, setShipCode] = useState('')

  if (loading) return <div className="card">正在加载权限内物流数据…</div>
  if (error || !data) return <div className="card">物流数据加载失败：{error || '未知错误'}</div>

  const shipments = data.shipments
  const activeCode = shipCode && shipments.some((s) => s.code === shipCode) ? shipCode : shipments[0]?.code || ''
  const current = shipments.find((s) => s.code === activeCode)
  const c = data.chain[chainIdx] || data.chain[0]
  const exceptions = shipments.filter((s) => /温控|延误/.test(s.status)).length
  const avgProgress = shipments.length
    ? Math.round(shipments.reduce((sum, s) => sum + s.progress, 0) / shipments.length)
    : 0

  return (
    <>
      <SectionHead kicker="物流 · 全链路闭环" title={<>从<span className="grad">入库到销售</span>，一单到底</>} desc="采购入库 → 仓库收货 → 批次先进先出 → 物流在途 → 门店签收 → 上架销售 → 智能纠偏复盘" extra="✦ 权限内运单 · 回执口径" />
      <Win url="app.supply-ai.cn / logistics">
        <div style={{ padding: 22 }}>
          <div className="peak-bar"><b>⚡ 物流运行看板</b><span>权限内运单 {shipments.length} 单 · 异常 {exceptions} 单 · 平均进度 {avgProgress}%</span><span className="spacer" /><span>数据源：{data.source}</span><span className="lv">L4</span></div>
          <div className="kpi-band">
            <Kpi label="在途运单" value={String(shipments.length)} desc="按当前数据边界过滤" color="var(--accent)" />
            <Kpi label="异常运单" value={String(exceptions)} desc="延误 / 温控超限" color="var(--warn)" />
            <Kpi label="平均运输进度" value={`${avgProgress}%`} desc="来自运单回执快照" />
            <Kpi label="冷链温控" value={shipments.some((s) => s.temperature !== null) ? `${shipments.find((s) => s.temperature !== null)?.temperature}℃` : '—'} desc="超限自动隔离待审" color="var(--good)" />
          </div>
          <div className="card" style={{ marginBottom: 16 }}>
            <h3><span className="tag chang-bg">🔗</span>货的全链路闭环（点击环节看数据口径）</h3>
            <div className="flowline">
              {data.chain.map((item, i) => <div key={item[0]} className={`step ${i < 5 ? 'done' : i === 5 ? 'active' : ''}`} onClick={() => setChainIdx(i)}
                role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChainIdx(i) } }}><span className="arrow">→</span><div className="si">{item[0]}</div><div className="sn">{item[1]}</div><div className="sd">{item[2]}</div></div>)}
            </div>
            <div className="step-detail"><b>第 {c[0]} 环 · {c[1]}</b>：{c[2]}<br />回执系统：{c[3]}。每一环都有系统回执，AI 只做感知、诊断与建议，关键动作由有权者确认后写回。</div>
          </div>
          <div className="grid-2">
            <div className="card"><h3><span className="tag chang-bg">🚚</span>在途运单（点击追踪）</h3>
              {shipments.length === 0 ? <div className="side-note">当前权限范围内没有运单。</div> : (
                <div className="scroll"><table className="tbl"><thead><tr><th>运单</th><th>线路</th><th>货品 / 数量</th><th>ETA</th><th>状态</th></tr></thead><tbody>
                  {shipments.map((s) => <tr key={s.id} className="click" onClick={() => setShipCode(s.code)}
                    tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShipCode(s.code) } }}><td><b>{s.code}</b></td><td><div className="route">{s.from} <i>→</i> {s.to}</div></td><td>{s.sku} · {s.quantity}</td><td>{s.eta}</td><td><span className={`st ${statusClass(s.status)}`}>{s.status}</span><div className="track"><i style={{ width: `${s.progress}%` }} /></div></td></tr>)}
                </tbody></table></div>
              )}
            </div>
            <div className="card"><h3><span className="tag huo-bg">📍</span>运单追踪详情 <span className="pill">{activeCode || '—'}</span></h3>
              {current ? (
                <>
                  <div className="drill"><div className="crumb">{current.from} → {current.to}</div>
                    {shipmentRows(current).map((r, index) => <div key={`${r[0]}-${index}`} className="drill-item"><div className="n">{r[0]} <span className={`st ${r[2]}`}>{r[2]}</span></div><div className="s">{r[1]}</div></div>)}
                  </div>
                  <div className="vision" style={{ marginTop: 14 }}><b>✦ AI 物流调度</b>：{current.note}</div>
                </>
              ) : <div className="side-note">请选择一条运单查看详情。</div>}
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <h3><span className="tag ren-bg">🧾</span>闭环对账（账实一致与回执）</h3>
            <div className="scroll"><table className="tbl"><thead><tr><th>环节</th><th>系统</th><th>关键回执</th><th>数量校验</th><th>状态</th></tr></thead><tbody>
              {data.reconRows.map((r) => <tr key={r[0]}><td>{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td><td>{r[3]}</td><td><span className={`st ${r[5]}`}>{r[4]}</span></td></tr>)}
            </tbody></table></div>
          </div>
        </div>
      </Win>
    </>
  )
}

import { useState } from 'react'
import Win, { SectionHead, Kpi } from '../components/Win'
import { useCatalog } from '../api/useCatalog'
import { useUIStore } from '../store/ui'

export default function VenuePage() {
  const { data, error, loading } = useCatalog()
  const [venueId, setVenueId] = useState('')
  const [drillIdx, setDrillIdx] = useState(0)
  const setScreen = useUIStore((s) => s.setScreen)

  if (loading) return <div className="card">正在加载场地数据…</div>
  if (error || !data) return <div className="card">场地数据加载失败：{error || '未知错误'}</div>
  if (!data.venues.length) return <div className="card">当前权限范围内没有场地数据。</div>

  const d = data.venues.find((v) => v.id === venueId) || data.venues[0]
  const shelfQty = d.shelf[Math.min(drillIdx, d.shelf.length - 1)] ?? 0
  const drillItems = [
    { n: '货架可售量', b: `${shelfQty} 件`, s: '基于权限内库存快照 · 先进先出口径', p: 100 },
    { n: '可用库存', b: `${d.available} 件`, s: `场地在库合计 ${d.total} 件`, p: Math.min(100, d.total) },
    { n: '关联商品', b: `${d.batches} 项`, s: '来源：库存快照', p: 35 },
    { n: '关联运单', b: `${d.trucks} 单`, s: '来自权限内运单列表', p: 42 },
  ]
  const relatedGoods = data.goods.filter((g) => g.locationId === d.id)
  const relatedShipments = data.shipments.filter((s) => s.from === d.name || s.to === d.name)

  return (
    <>
      <SectionHead kicker="功能 · 场地管理" title={<>场地管理 <span className="grad">· 空间、批次与先进先出</span></>} desc="门店 / 仓库 / 前置仓三维库位、批次效期、先进先出与物流系统对接" swatches active="chang" extra="✦ 权限内场地" />
      <Win url={`app.supply-ai.cn / venues/${encodeURIComponent(d.name)}`}>
        <div style={{ padding: 22 }}>
          <div className="peak-bar"><b>⚡ 场地运行看板</b><span>可见场地 {data.locations.length} 个 · 在库快照 {data.goods.length} 条 · 关联运单 {data.shipments.length} 单</span><span className="spacer" /><span>数据源：{data.source}</span><span className="lv">L4</span></div>
          <div className="seg2">
            {data.venues.map((v) => <button key={v.id} className={d.id === v.id ? 'active' : ''} onClick={() => { setVenueId(v.id); setDrillIdx(0) }}>{v.type === 'front' ? v.name : `${v.type === 'warehouse' ? '仓库' : '门店'} · ${v.name}`}</button>)}
          </div>
          <div className="kpi-band">
            <Kpi label="库位占用率" value={d.occupancy} desc="按权限内在库量估算" color="var(--chang)" />
            <Kpi label="在库快照" value={d.batches} desc="SKU × 场地快照" />
            <Kpi label="待处理 / 总快照" value={d.pending} desc="来自当前场地库存口径" color="var(--warn)" />
            <Kpi label="关联运单" value={`${d.trucks} 车`} desc="来自权限内运单" />
          </div>
          <div className="floor-wrap">
            <div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                <span className="chip" style={{ background: 'var(--chang)', color: '#fff' }}>{d.name}</span>
                <span className="chip">常温区</span><span className="chip">冷藏区</span><span className="chip">冷冻区</span>
                <span className="chip ai">✦ 库位热力来自库存快照</span>
              </div>
              <div className="floor"><div className="floor-grid">
                {d.shelf.map((quan, i) => <div key={i} className={`shelf ${quan < 25 ? 'bad' : quan < 60 ? 'warn' : ''}`} data-q={quan} style={{ outline: i === drillIdx ? '2px solid var(--text)' : 'none' }} onClick={() => setDrillIdx(i)}
                  role="button" tabIndex={0} aria-label={`库位 ${i + 1}，库存 ${quan}`} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDrillIdx(i) } }} />)}
              </div></div>
              <div className="floor-legend">
                <span><i style={{ background: 'var(--chang)' }} />正常</span>
                <span><i style={{ background: 'var(--warn)' }} />低库存/临期</span>
                <span><i style={{ background: 'var(--bad)' }} />缺货</span>
                <span><i style={{ background: 'var(--accent)' }} />FIFO 优先出库位</span>
                <span>点击库位下钻 →</span>
              </div>
            </div>
            <div className="card">
              <h3><span className="tag chang-bg">▦</span>库位下钻（总-分-批次）</h3>
              <div className="crumb">{d.name} / {d.zones[Math.floor(drillIdx / 4)]} / 库位 {(drillIdx % 4) + 1}</div>
              <div className="drill">
                {drillItems.map((x) => <div key={x.n} className="drill-item"><div className="n">{x.n} <b>{x.b}</b></div><div className="s">{x.s}</div><div className="bar"><i style={{ width: `${x.p}%` }} /></div></div>)}
              </div>
              <div className="vision" style={{ marginTop: 14 }}><b>✦ 批次与 FIFO</b>：批次细则需 WMS 接入后下钻；当前展示库存快照与库位热力，不伪造实时批次回执。</div>
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <h3><span className="tag chang-bg">📦</span>库存快照（权限内）</h3>
            <div className="scroll"><table className="tbl"><thead><tr><th>SKU</th><th>品名</th><th>场地</th><th>在库</th><th>可用</th><th>锁定</th><th>在途</th><th>来源</th></tr></thead><tbody>
              {relatedGoods.length === 0 && <tr><td colSpan={8}>当前场地没有库存快照。</td></tr>}
              {relatedGoods.map((g) => <tr key={g.id}><td><b>{g.skuCode}</b></td><td>{g.skuName}</td><td>{g.locationName}</td><td>{g.quantity}</td><td>{g.available}</td><td>{g.locked}</td><td>{g.inTransit}</td><td>{g.source}</td></tr>)}
            </tbody></table></div>
            <div className="side-note">库存快照由人工表单 / Excel 导入，批次与库位细项需 WMS 接入后补充。</div>
          </div>
          <div className="grid-2" style={{ marginTop: 16 }}>
            <div className="card"><h3><span className="tag chang-bg">🔌</span>场地与物流系统对接</h3>
              {[['W', 'WMS 仓储系统', '库位 / 批次 / 上架与出库指令双向同步'], ['E', 'ERP', '采购入库单 / 库存账实核对'], ['L', '物流系统 / TMS', '到货预约 ASN / 月台排队 / ETA'], ['AI', 'AI 视觉结构化', '货架实拍 → 数量/库位/效期识别']].map((x) => <div key={x[0]} className="connector" style={{ marginBottom: 9 }}><div className="ci">{x[0]}</div><div><div className="cn">{x[1]}</div><div className="cd">{x[2]}</div></div><div className="spacer" /><span className="status off">待接入</span></div>)}
            </div>
            <div className="card"><h3><span className="tag chang-bg">🚚</span>关联运单</h3>
              {relatedShipments.length === 0 && <div className="side-note">当前场地没有关联运单。</div>}
              {relatedShipments.map((s) => <div key={s.id} className="row"><span className="k">{s.from} → {s.to}</span><span className="v">{s.sku} · {s.quantity} 件 <span className="st info">{s.status}</span></span></div>)}
              <button className="chip ai" style={{ cursor: 'pointer', border: 0, marginTop: 12, width: '100%' }} onClick={() => setScreen('logi')}>🚚 查看物流管理与全链路闭环 →</button>
            </div>
          </div>
        </div>
      </Win>
    </>
  )
}

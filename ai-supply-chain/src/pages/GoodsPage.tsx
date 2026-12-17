import { useState } from 'react'
import Win, { SectionHead, Kpi } from '../components/Win'
import { useCatalog } from '../api/useCatalog'
import { useUIStore } from '../store/ui'
import type { CatalogGood, CatalogShipment } from '../api/catalog'

type SideKey = 'store' | 'warehouse' | 'logistics'
const sideKeys: SideKey[] = ['store', 'warehouse', 'logistics']
const sideUrls: Record<SideKey, string> = { store: '门店侧', warehouse: '仓库侧', logistics: '物流侧' }

function iconFor(sku: string) {
  if (/乳|奶/.test(sku)) return '🥛'
  if (/酪|奶/.test(sku)) return '🧀'
  if (/包/.test(sku)) return '🍞'
  if (/牛/.test(sku)) return '🥩'
  return '📦'
}

function statusFor(quantity: number, available: number) {
  if (quantity <= 0) return ['缺货', 'bad']
  if (available < quantity * 0.2) return ['低库存', 'warn']
  return ['正常', 'good']
}

function goodsItem(row: CatalogGood) {
  const [stat, cl] = statusFor(row.quantity, row.available)
  return {
    icon: iconFor(row.skuName), name: row.skuName, sku: row.skuCode,
    a: `在库 ${row.quantity} 件`, b: `可用 ${row.available} 件`,
    c: `锁定 ${row.locked} · 在途 ${row.inTransit}`, d: row.locationName,
    stat, cl,
  }
}

function shipmentItem(row: CatalogShipment) {
  const cl = /温控|延误/.test(row.status) ? 'bad' : row.progress > 80 ? 'ok' : 'info'
  return {
    icon: /温控/.test(row.status) ? '🌡' : '🚚', name: `${row.from} → ${row.to}`, sku: `${row.code} · ${row.sku}`,
    a: `在途 ${row.quantity} 件`, b: `已完成 ${row.progress}%`,
    c: `ETA ${row.eta}${row.temperature !== null ? ` · ${row.temperature}℃` : ''}`, d: row.note,
    stat: row.status, cl,
  }
}

export default function GoodsPage() {
  const { data, error, loading } = useCatalog()
  const [side, setSide] = useState<SideKey>('store')
  const [flowIdx, setFlowIdx] = useState(0)
  const setScreen = useUIStore((s) => s.setScreen)

  if (loading) return <div className="card">正在加载商品数据…</div>
  if (error || !data) return <div className="card">商品数据加载失败：{error || '未知错误'}</div>

  const rows = side === 'store'
    ? data.goods.filter((g) => g.locationType === 'store')
    : side === 'warehouse'
      ? data.goods.filter((g) => g.locationType === 'warehouse' || g.locationType === 'front')
      : []
  const items = side === 'logistics' ? data.shipments.map(shipmentItem) : rows.map(goodsItem)
  const totalQty = rows.reduce((sum, g) => sum + g.quantity, 0)
  const availableQty = rows.reduce((sum, g) => sum + g.available, 0)
  const lockedQty = rows.reduce((sum, g) => sum + g.locked, 0)
  const inTransitQty = rows.reduce((sum, g) => sum + g.inTransit, 0)
  const kpi: [string, string, string, string][] = side === 'logistics'
    ? [
      ['在途运单', `${data.shipments.length} 单`, '权限内运单', 'var(--accent)'],
      ['在途件数', `${data.shipments.reduce((sum, s) => sum + s.quantity, 0)} 件`, '来自运单快照', 'var(--chang)'],
      ['异常运单', `${data.shipments.filter((s) => /温控|延误/.test(s.status)).length} 单`, '延误 / 温控', 'var(--bad)'],
      ['平均进度', `${data.shipments.length ? Math.round(data.shipments.reduce((sum, s) => sum + s.progress, 0) / data.shipments.length) : 0}%`, '回执快照', 'var(--good)'],
    ]
    : [
      ['在库总量', `${totalQty} 件`, `${rows.length} 条库存快照`, 'var(--huo)'],
      ['可售库存', `${availableQty} 件`, '按可用量口径', 'var(--good)'],
      ['锁定库存', `${lockedQty} 件`, '质量 / 订单锁定', 'var(--warn)'],
      ['在途库存', `${inTransitQty} 件`, '来自库存快照', 'var(--accent)'],
    ]
  const flow = data.goodsFlow[flowIdx] || data.goodsFlow[0]

  return (
    <>
      <SectionHead kicker="功能 · 商品管理" title={<>商品管理 <span className="grad">· 门店 / 仓库 / 物流三侧动态</span></>} desc="同一商品在三侧的数量、批次、在途与销售联动；数据来自权限内库存与运单快照" swatches active="huo" extra="✦ 权限内数据" />
      <Win url={`app.supply-ai.cn / goods · ${sideUrls[side]}`}>
        <div style={{ padding: 22 }}>
          <div className="peak-bar"><b>⚡ 库存运行看板</b><span>库存快照 {data.goods.length} 条 · 运单 {data.shipments.length} 单</span><span className="spacer" /><span>数据源：{data.source}</span><span className="lv">L4</span></div>
          <div className="seg2">
            {sideKeys.map((k) => <button key={k} className={side === k ? 'active' : ''} onClick={() => setSide(k)}>{sideUrls[k]}</button>)}
          </div>
          <div className="kpi-band">
            {kpi.map((k) => <Kpi key={k[0]} label={k[0]} value={k[1]} desc={k[2]} color={k[3]} />)}
          </div>
          <div className="grid-3">
            {items.length === 0 && <div className="card side-note">当前权限范围内没有 {sideUrls[side]} 数据。</div>}
            {items.map((g) => (
              <div key={g.sku} className="card goods-card" onClick={() => setScreen('logi')}
                role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setScreen('logi') } }}>
                <div className="goods-top"><div className="goods-img">{g.icon}</div><div><div className="goods-name">{g.name}</div><div className="goods-sku">{g.sku}</div></div><div className="spacer" /><span className={`st ${g.cl}`}>{g.stat}</span></div>
                <div className="metric"><span className="k">{side === 'store' ? '在库 / 可用' : side === 'warehouse' ? '在库 / 可用' : '在途 / 进度'}</span><span className="v huo">{g.a} · {g.b}</span></div>
                <div className="metric"><span className="k">{side === 'logistics' ? 'ETA / 温控' : '锁定 / 在途'}</span><span className={`v ${g.cl}`}>{g.c}</span></div>
                <div className="vision"><b>✦ 数据口径：{g.d}</b><br />来自权限内库存与运单快照 · 点击查看全链路</div>
              </div>
            ))}
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <h3><span className="tag huo-bg">🔄</span>全链路库存口径（同一 SKU 三侧如何动态变化）</h3>
            <div className="flowline">
              {data.goodsFlow.map((f, i) => <div key={f[1]} className={`step ${f[4]}`} onClick={() => setFlowIdx(i)}
                role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFlowIdx(i) } }}><span className="arrow">→</span><div className="si">{f[0]}</div><div className="sn">{f[1]}</div><div className="sd">{f[2]}</div></div>)}
            </div>
            <div className="step-detail"><b>{flow[1]}</b> · {flow[2]}<br />系统动作：{flow[3]}。AI 在该环节负责感知、诊断与起草，不自动写回业务系统。</div>
            <div className="side-note">门店侧 = 货架可售 + 后仓；仓库侧 = 在库批次 + 锁定；物流侧 = 在途 + 已签收未上架。实时 ERP / WMS / TMS 回传待接入。</div>
          </div>
        </div>
      </Win>
    </>
  )
}

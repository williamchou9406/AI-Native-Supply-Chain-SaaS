import { useEffect, useRef, useState } from 'react'
import { Layers, Package, RefreshCw, Truck } from 'lucide-react'
import Win, { SectionHead, Kpi } from '../components/Win'
import { useCatalog } from '../api/useCatalog'
import { useUIStore } from '../store/ui'
import { Dialog, EmptyState, ErrorState, LoadingState, Pagination, SearchInput, SectionCard } from '../components/ui'
import VenueSwitcher from '../features/venue/VenueSwitcher'
import VenueFloorMap, { type VenueSelection } from '../features/venue/VenueFloorMap'
import type { CatalogGood, CatalogShipment, CatalogVenue, VenueShelf, VenueZone } from '../api/catalog'
import { categoryLabel, localizeVisible, sourceLabel, tempZoneColor, unitLabel, venueTypeLabel } from '../utils/labels'

type DialogKind = 'pending' | 'shipments' | null
const STATUS_LABEL: Record<string, string> = { normal: '正常', low: '偏低', out: '缺货' }

function goodsStatus(good: CatalogGood) {
  if (good.quantity <= 0) return ['缺货', 'bad']
  if (good.available <= 0) return ['无可用', 'bad']
  if (good.locked > 0) return ['有锁定', 'warn']
  if (good.available <= Math.max(5, good.quantity * 0.3)) return ['低库存', 'warn']
  if (good.expiryAt) {
    const days = Math.round((Date.parse(`${good.expiryAt.slice(0, 10)}T00:00:00Z`) - Date.now()) / 86_400_000)
    if (days >= 0 && days <= 7) return ['临期', 'warn']
  }
  return ['正常', 'ok']
}

export default function VenuePage() {
  const { data, error, loading, refetch } = useCatalog()
  const [venueId, setVenueId] = useState('')
  const [selection, setSelection] = useState<VenueSelection>({ type: 'venue' })
  const [dialog, setDialog] = useState<DialogKind>(null)
  const [snapshotKeyword, setSnapshotKeyword] = useState('')
  const [snapshotPage, setSnapshotPage] = useState(1)
  const [snapshotPageSize, setSnapshotPageSize] = useState(10)
  const floorRef = useRef<HTMLDivElement>(null)
  const snapshotRef = useRef<HTMLDivElement>(null)
  const setScreen = useUIStore((s) => s.setScreen)

  useEffect(() => { setSelection({ type: 'venue' }); setSnapshotPage(1); setDialog(null) }, [venueId])
  useEffect(() => { setSnapshotPage(1) }, [snapshotKeyword])

  const scrollTo = (ref: React.RefObject<HTMLDivElement | null>) => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  const goIntegrationDocs = () => {
    try { window.sessionStorage.setItem('supply_scroll_target', 'settings-integrations') } catch { /* ignore */ }
    setScreen('settings')
  }

  if (loading) return <div className="page-state"><LoadingState label="正在加载场地数据…" /></div>
  if (error || !data) return <div className="page-state"><ErrorState message={error || '未知错误'} onRetry={refetch} /></div>
  if (!data.venues.length) return <div className="page-state"><EmptyState title="当前权限范围内没有场地数据" desc="请确认账号的数据范围配置，或先在数据录入中导入场地与库存。" /></div>

  const industryNames = Object.fromEntries((data.industries || []).map((item) => [item.id, item.name]))
  const venue: CatalogVenue = data.venues.find((item) => item.id === venueId) || data.venues[0]
  const zones: VenueZone[] = venue.zones || []
  const selectedShelf: VenueShelf | undefined = selection.type === 'shelf'
    ? zones.flatMap((zone) => zone.shelves).find((shelf) => shelf.id === selection.shelfId)
    : undefined
  const selectedZone: VenueZone | undefined = selection.type === 'zone'
    ? zones.find((zone) => zone.id === selection.zoneId)
    : selection.type === 'shelf'
      ? zones.find((zone) => zone.shelves.some((shelf) => shelf.id === selection.shelfId))
      : undefined

  const relatedGoods = data.goods.filter((good) => good.locationId === venue.id)
  const relatedShipments = data.shipments.filter((shipment) => shipment.from === venue.name || shipment.to === venue.name)

  const scopeStats = (() => {
    const venues = data.venues
    const allGoods = data.goods
    const allShipments = data.shipments
    const avgOccupancy = venues.length ? Math.round(venues.reduce((sum, item) => sum + item.occupancyPct, 0) / venues.length) : 0
    const snapshotTotal = venues.reduce((sum, item) => sum + item.snapshotCount, 0)
    const pendingTotal = venues.reduce((sum, item) => sum + item.pendingRows, 0)
    const lowTotal = venues.reduce((sum, item) => sum + item.lowStockCount, 0)
    const outTotal = venues.reduce((sum, item) => sum + item.outOfStockCount + item.expiringCount, 0)
    const problemVenues = venues.filter((item) => item.lowStockCount > 0 || item.outOfStockCount > 0 || item.expiringCount > 0 || item.pendingRows > 0)
    return {
      avgOccupancy, snapshotTotal, pendingTotal, lowTotal, outTotal, problemVenues,
      storeCount: venues.filter((item) => item.type === 'store').length,
      warehouseCount: venues.filter((item) => item.type === 'warehouse').length,
      frontCount: venues.filter((item) => item.type === 'front').length,
      totalGoods: allGoods.length,
      totalShipments: allShipments.length,
    }
  })()

  const shelfById = selectedShelf
  const drillRows = selection.type === 'shelf' && shelfById
    ? shelfById.skus
    : selection.type === 'zone' && selectedZone
      ? selectedZone.shelves.flatMap((shelf) => shelf.skus.map((row) => ({ ...row, shelfCode: shelf.code })))
      : zones.flatMap((zone) => zone.shelves.flatMap((shelf) => shelf.skus.map((row) => ({ ...row, shelfCode: shelf.code, zoneName: zone.name }))))

  const drillQuantity = selection.type === 'shelf' && shelfById ? shelfById.quantity : selection.type === 'zone' && selectedZone ? selectedZone.quantity : venue.total
  const drillAvailable = selection.type === 'shelf' && shelfById ? shelfById.available : selection.type === 'zone' && selectedZone ? selectedZone.available : venue.available
  const drillCapacity = selection.type === 'shelf' && shelfById ? shelfById.capacity : selection.type === 'zone' && selectedZone ? selectedZone.capacity : venue.capacity
  const drillSkuCount = new Set(drillRows.map((row) => row.skuCode)).size
  const drillTitle = selection.type === 'shelf' && shelfById
    ? `货架 ${shelfById.code}`
    : selection.type === 'zone' && selectedZone
      ? selectedZone.name
      : '全场'

  const filteredSnapshots = relatedGoods.filter((good) => {
    const key = snapshotKeyword.trim().toLowerCase()
    if (!key) return true
    return `${good.skuCode} ${good.skuName} ${good.category} ${good.batchCode || ''}`.toLowerCase().includes(key)
  })
  const pagedSnapshots = filteredSnapshots.slice((Math.min(snapshotPage, Math.max(1, Math.ceil(filteredSnapshots.length / snapshotPageSize))) - 1) * snapshotPageSize, Math.min(snapshotPage, Math.max(1, Math.ceil(filteredSnapshots.length / snapshotPageSize))) * snapshotPageSize)

  const dashboard = [
    { key: 'venues', label: '权限内场地', value: `${data.venues.length} 个`, desc: `门店 ${scopeStats.storeCount} · 仓库 ${scopeStats.warehouseCount} · 前置仓 ${scopeStats.frontCount}`, tone: 'var(--chang)' },
    { key: 'occupancy', label: '平均库位占用率', value: `${scopeStats.avgOccupancy}%`, desc: `当前场地 ${venue.occupancyPct}%`, tone: 'var(--accent)', onClick: () => scrollTo(floorRef) },
    { key: 'snapshots', label: '在库快照', value: `${scopeStats.snapshotTotal} 条`, desc: `当前场地 ${venue.snapshotCount} 条`, onClick: () => scrollTo(snapshotRef) },
    { key: 'pending', label: '待处理快照', value: `${scopeStats.pendingTotal} 条`, desc: '锁定 / 临期 / 非可售等', tone: 'var(--warn)', onClick: () => setDialog('pending') },
    { key: 'low', label: '低库存 / 缺货条目', value: `${scopeStats.lowTotal + scopeStats.outTotal} 项`, desc: `低库存 ${scopeStats.lowTotal} · 缺货/临期 ${scopeStats.outTotal}`, tone: scopeStats.lowTotal + scopeStats.outTotal > 0 ? 'var(--bad)' : 'var(--good)' },
    { key: 'problem', label: '异常场地', value: `${scopeStats.problemVenues.length} 个`, desc: '存在待处理或库存问题', onClick: () => { setSnapshotKeyword(''); scrollTo(floorRef) } },
    { key: 'shipments', label: '关联运单', value: `${scopeStats.totalShipments} 单`, desc: `当前场地 ${venue.shipmentCount} 单`, onClick: () => setDialog('shipments') },
  ]

  return (
    <>
      <SectionHead kicker="功能 · 场地管理" title={<>场地管理 <span className="grad">· 空间、批次与先进先出</span></>} swatches active="chang" extra="✦ 权限内场地" />
      <Win url={`app.supply-ai.cn / venues/${venue.id}`}>
        <div className="venue-page-pad">
          <div className="peak-bar">
            <b>⚡ 场地运行看板</b>
            <span>数据源：{sourceLabel(data.source)} · 更新于 {new Date(data.generatedAt).toLocaleString('zh-CN')}</span>
            <span className="spacer" />
            <span>权限内 {data.venues.length} 个场地 · {scopeStats.snapshotTotal} 条快照 · {scopeStats.totalShipments} 单运单</span>
          </div>

          <div className="ui-board" aria-label="场地运行看板指标">
            {dashboard.map((metric) => metric.onClick ? (
              <button type="button" key={metric.key} className="ui-board-metric clickable" onClick={metric.onClick}>
                <span className="ui-board-label">{metric.label}</span>
                <strong className="ui-board-value" style={metric.tone ? { color: metric.tone } : undefined}>{metric.value}</strong>
                <span className="ui-board-desc">{metric.desc}</span>
              </button>
            ) : (
              <div key={metric.key} className="ui-board-metric">
                <span className="ui-board-label">{metric.label}</span>
                <strong className="ui-board-value" style={metric.tone ? { color: metric.tone } : undefined}>{metric.value}</strong>
                <span className="ui-board-desc">{metric.desc}</span>
              </div>
            ))}
          </div>

          <VenueSwitcher venues={data.venues} value={venue.id} industryNames={industryNames} onChange={setVenueId} />

          <div className="kpi-band venue-kpi-row">
            <Kpi label="库位占用率" value={`${venue.occupancyPct}%`} desc={`${venue.total} / ${venue.capacity} 件 · 点击查看布局图`} color="var(--chang)" onClick={() => scrollTo(floorRef)} hint="跳转到场地布局图与库位下钻" />
            <Kpi label="在库快照" value={`${venue.snapshotCount} 条`} desc="当前场地库存快照记录数 · 点击查看列表" onClick={() => scrollTo(snapshotRef)} hint="跳转到库存快照列表" />
            <Kpi label="待处理 / 总快照" value={`${venue.pendingRows} / ${venue.snapshotCount}`} desc="锁定 / 临期 / 非可售记录 · 点击查看明细" color="var(--warn)" onClick={() => setDialog('pending')} hint="打开待处理快照明细" />
            <Kpi label="关联运单" value={`${venue.shipmentCount} 单`} desc="该场地发出或到达的运单 · 点击查看列表" onClick={() => setDialog('shipments')} hint="打开关联运单列表" />
          </div>

          <div className="venue-floor-wrap" ref={floorRef} id="venue-floor-anchor">
            <SectionCard className="venue-floor-card" title={<><Layers size={15} aria-hidden="true" />场地布局图（{venue.name}）</>}
              subtitle={`${venueTypeLabel(venue.type)} · ${venue.code || '无编码'} · ${venue.area || 0}㎡ · 温区 ${venue.tempZones.join(' / ')}`}
              actions={<span className="venue-source-tag">数据源：{sourceLabel(data.source)}</span>}>
              <VenueFloorMap zones={zones} selection={selection} onSelect={setSelection} />
            </SectionCard>

            <SectionCard className="venue-drill-card" title={<><Package size={15} aria-hidden="true" />库位下钻（总-分-批次）</>}
              subtitle="全场 / 分区 / 货架三级联动，数量与商品明细随左侧布局图同步"
              actions={selection.type !== 'venue' && <button type="button" className="venue-reset-btn" onClick={() => setSelection({ type: 'venue' })}>查看全场</button>}>
              <div className="venue-drill-breadcrumb" aria-label="当前位置">
                <button type="button" onClick={() => setSelection({ type: 'venue' })}>{venue.name}</button>
                {(selection.type === 'zone' || selection.type === 'shelf') && selectedZone && (
                  <><span>/</span><button type="button" onClick={() => setSelection({ type: 'zone', zoneId: selectedZone.id })}>{selectedZone.name}</button></>
                )}
                {selection.type === 'shelf' && selectedShelf && <><span>/</span><span>货架 {selectedShelf.code}（{STATUS_LABEL[selectedShelf.status]}）</span></>}
              </div>
              <div className="venue-drill-summary">
                <div className="venue-drill-stat"><span>库存数量</span><b>{drillQuantity} 件</b></div>
                <div className="venue-drill-stat"><span>可用数量</span><b>{drillAvailable} 件</b></div>
                <div className="venue-drill-stat"><span>商品种类</span><b>{drillSkuCount} 种</b></div>
                <div className="venue-drill-stat"><span>库容占用</span><b>{drillCapacity > 0 ? Math.round((drillQuantity / drillCapacity) * 100) : 0}%</b></div>
              </div>
              <div className="side-note" style={{ marginTop: 0, marginBottom: 9, paddingTop: 0, borderTop: 0 }}>
                {selection.type === 'venue' ? '当前展示全场总量；点击左侧分区或货架后，此处只显示对应范围的数量与商品明细。' : `当前仅展示「${drillTitle}」范围内的数量与商品信息。`}
              </div>
              {selection.type === 'shelf' && selectedShelf?.fifo && <div className="vision" style={{ marginTop: 0, marginBottom: 9 }}><b>✦ 先进先出优先</b>：该货架包含最早到期批次，出库时优先分配。</div>}
              {selection.type === 'venue' && zones.length > 0 && (
                <div className="venue-drill-list" style={{ marginBottom: 9 }}>
                  {zones.map((zone) => (
                    <button type="button" key={zone.id} className="drill-item" style={{ textAlign: 'left', fontFamily: 'inherit', color: 'inherit' }} onClick={() => setSelection({ type: 'zone', zoneId: zone.id })}>
                      <div className="n"><span><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 3, background: tempZoneColor(zone.tempZone), marginRight: 5 }} />{zone.name}</span><b>{zone.quantity} 件</b></div>
                      <div className="s">{zone.shelves.length} 个货架 · 可用 {zone.available} 件 · 占用 {zone.capacity > 0 ? Math.round((zone.quantity / zone.capacity) * 100) : 0}%</div>
                    </button>
                  ))}
                </div>
              )}
              <div className="venue-drill-list" role="region" aria-label={`${drillTitle}商品明细`} tabIndex={0}>
                {drillRows.length === 0 && <div className="side-note" style={{ marginTop: 0 }}>该范围内暂无库存快照。</div>}
                {drillRows.map((row, index) => (
                  <div key={`${row.skuCode}-${index}`} className="venue-drill-item">
                    <div className="venue-drill-item-head">
                      <b>{localizeVisible(row.skuName)}</b>
                      <span>{row.quantity}{unitLabel(row.unit)} · 可用 {row.available}</span>
                    </div>
                    <small>
                      {'shelfCode' in row ? `货架 ${row.shelfCode} · ` : ''}{row.skuCode}{row.category ? ` · ${categoryLabel(row.category)}` : ''}
                      {row.batchCode ? ` · 批次 ${row.batchCode}` : ''}{row.expiryAt ? ` · 效期 ${row.expiryAt.slice(0, 10)}` : ''}
                    </small>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>

          <div style={{ marginTop: 14 }} ref={snapshotRef} id="venue-snapshot-anchor">
            <SectionCard title={<><Package size={15} aria-hidden="true" />库存快照（{venue.name}）</>}
              subtitle={`当前场地共 ${relatedGoods.length} 条快照记录 · 来源：${sourceLabel(data.source)}`}
              actions={<SearchInput value={snapshotKeyword} onChange={setSnapshotKeyword} placeholder="搜索商品编码 / 品名 / 品类 / 批次" ariaLabel="搜索当前场地库存快照" />}>
              <div className="scroll ui-table-scroll" role="region" aria-label="库存快照表" tabIndex={0}>
                <table className="tbl venue-snapshot-table">
                  <thead><tr><th>商品编码</th><th>品名</th><th>品类</th><th>温区</th><th>批次</th><th>效期</th><th>在库</th><th>可用</th><th>锁定</th><th>在途</th><th>状态</th><th>来源</th></tr></thead>
                  <tbody>
                    {pagedSnapshots.length === 0 && <tr><td colSpan={12}>当前场地没有符合条件的库存快照。</td></tr>}
                    {pagedSnapshots.map((good) => {
                      const [statusText, statusClass] = goodsStatus(good)
                      return (
                        <tr key={good.id}>
                          <td><b>{good.skuCode}</b></td><td>{localizeVisible(good.skuName)}</td><td>{categoryLabel(good.category)}</td>
                          <td><span className="venue-source-tag">{good.tempZone || '常温'}</span></td>
                          <td>{good.batchCode || '—'}</td><td>{good.expiryAt ? good.expiryAt.slice(0, 10) : '—'}</td>
                          <td>{good.quantity}</td><td>{good.available}</td><td>{good.locked}</td><td>{good.inTransit}</td>
                          <td><span className={`st ${statusClass}`}>{statusText}</span></td>
                          <td>{sourceLabel(good.source)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={snapshotPage} pageSize={snapshotPageSize} total={filteredSnapshots.length}
                onPageChange={setSnapshotPage} pageSizeOptions={[10, 20, 50]} onPageSizeChange={setSnapshotPageSize} unit="条" />
            </SectionCard>
          </div>

          <div className="settings-subgrid" style={{ marginTop: 14 }}>
            <SectionCard title={<><RefreshCw size={15} aria-hidden="true" />系统对接状态</>} subtitle="完整对接说明与接入配置统一维护在系统设置 - 第三方系统对接">
              {[
                ['仓', '仓储管理系统'], ['企', '企业资源系统'], ['运', '运输管理系统'], ['视', '智能视觉识别'],
              ].map(([code, name]) => (
                <div key={code} className="venue-integration-row">
                  <span className="venue-integration-icon">{code}</span>
                  <div style={{ flex: 1, minWidth: 0 }}><b>{name}</b><small>最近同步：尚未同步</small></div>
                  <span className="status off">待接入</span>
                </div>
              ))}
              <button type="button" className="goods-link-btn" style={{ marginTop: 9 }} onClick={goIntegrationDocs}>查看对接说明 →</button>
            </SectionCard>

            <SectionCard title={<><Truck size={15} aria-hidden="true" />关联运单（{relatedShipments.length} 单）</>}
              actions={<button type="button" className="goods-link-btn" onClick={() => setScreen('logi')}>前往物流管理 →</button>}>
              {relatedShipments.length === 0 && <div className="side-note" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>当前场地没有关联运单。</div>}
              <div className="venue-related-list">
                {relatedShipments.slice(0, 5).map((shipment) => (
                  <div key={shipment.id} className="venue-related-row">
                    <b>{shipment.code}</b>
                    <span>{shipment.from} → {shipment.to}</span>
                    <span className="spacer" />
                    <span>{shipment.itemCount > 1 ? `${shipment.itemCount} 种商品 · ${shipment.totalQuantity} 件` : `${localizeVisible(shipment.sku)} · ${shipment.quantity} 件`}</span>
                    <span className="st info">{shipment.status}</span>
                  </div>
                ))}
              </div>
              {relatedShipments.length > 5 && <div className="side-note">仅展示前 5 单，查看全部请进入物流管理。</div>}
            </SectionCard>
          </div>
        </div>
      </Win>

      <Dialog open={dialog === 'pending'} onClose={() => setDialog(null)} title={`待处理库存快照 · ${venue.name}`} className="venue-detail-dialog">
        <div className="ui-dialog-head">
          <div><h3>待处理库存快照</h3><p>{venue.name} · 共 {venue.pendingRows} 条（锁定 / 临期 / 非可售）</p></div>
          <button type="button" className="ui-dialog-close" onClick={() => setDialog(null)}>关闭</button>
        </div>
        {venue.pendingDetail.length === 0 ? <div className="scene-month-empty">当前场地没有待处理快照。</div> : (
          <div className="ui-dialog-scroll">
            <table className="venue-mini-table">
              <thead><tr><th>商品编码</th><th>品名</th><th>在库</th><th>可用</th><th>锁定</th><th>效期</th></tr></thead>
              <tbody>
                {venue.pendingDetail.map((row, index) => (
                  <tr key={`${row.skuCode}-${index}`}><td><b>{row.skuCode}</b></td><td>{localizeVisible(row.skuName)}</td><td>{row.quantity}</td><td>{row.available}</td><td>{row.locked}</td><td>{row.expiryAt ? row.expiryAt.slice(0, 10) : '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Dialog>

      <Dialog open={dialog === 'shipments'} onClose={() => setDialog(null)} title={`关联运单 · ${venue.name}`} className="venue-detail-dialog">
        <div className="ui-dialog-head">
          <div><h3>关联运单</h3><p>{venue.name} · 共 {relatedShipments.length} 单</p></div>
          <button type="button" className="ui-dialog-close" onClick={() => setDialog(null)}>关闭</button>
        </div>
        {relatedShipments.length === 0 ? <div className="scene-month-empty">当前场地没有关联运单。</div> : (
          <>
            <div className="ui-dialog-scroll">
              <table className="venue-mini-table">
                <thead><tr><th>运单号</th><th>线路</th><th>商品摘要</th><th>预计到达</th><th>状态</th></tr></thead>
                <tbody>
                  {relatedShipments.map((shipment: CatalogShipment) => (
                    <tr key={shipment.id}>
                      <td><b>{shipment.code}</b></td><td>{shipment.from} → {shipment.to}</td>
                      <td>{shipment.itemCount > 1 ? `${shipment.itemCount} 种商品 · ${shipment.totalQuantity} 件` : `${localizeVisible(shipment.sku)} · ${shipment.quantity} 件`}</td>
                      <td>{localizeVisible(shipment.eta)}</td><td><span className="st info">{shipment.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ marginTop: 10 }}><button type="button" className="goods-link-btn" onClick={() => { setDialog(null); setScreen('logi') }}>在物流管理中查看全部 →</button></div>
          </>
        )}
      </Dialog>
    </>
  )
}

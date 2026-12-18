import { useEffect, useState } from 'react'
import { ArrowRight, LayoutGrid, List, PackageSearch, Truck } from 'lucide-react'
import Win, { SectionHead } from '../components/Win'
import { useCatalog } from '../api/useCatalog'
import { useUIStore } from '../store/ui'
import { ErrorState, LoadingState, MultiSelect, Pagination, SearchInput, SectionCard, SegmentedTabs, Toolbar } from '../components/ui'
import type { CatalogGood, CatalogShipment } from '../api/catalog'
import { categoryLabel, localizeVisible, sourceLabel, unitLabel } from '../utils/labels'

type SideKey = 'store' | 'warehouse' | 'logistics'
type ViewMode = 'card' | 'list'
const sideKeys: SideKey[] = ['store', 'warehouse', 'logistics']
const sideUrls: Record<SideKey, string> = { store: '门店侧', warehouse: '仓库侧', logistics: '物流侧' }
const STATUS_FILTERS = ['全部状态', '正常', '低库存', '缺货'] as const

function iconFor(name: string) {
  if (/乳|奶/.test(name)) return '🥛'
  if (/酪/.test(name)) return '🧀'
  if (/包/.test(name)) return '🍞'
  if (/牛|肉/.test(name)) return '🥩'
  if (/菜|果|蔬/.test(name)) return '🥬'
  return '📦'
}

function statusFor(quantity: number, available: number) {
  if (quantity <= 0) return ['缺货', 'bad'] as const
  if (available < quantity * 0.2 || available <= 0) return ['低库存', 'warn'] as const
  return ['正常', 'ok'] as const
}

function isAbnormalShipment(shipment: CatalogShipment) {
  return /温控|延误/.test(shipment.status)
}

function shipmentStatusClass(status: string) {
  if (/温控/.test(status)) return 'bad'
  if (/延误/.test(status)) return 'warn'
  if (/即将|送达|签收/.test(status)) return 'ok'
  return 'info'
}

function itemsSummary(shipment: CatalogShipment) {
  if (shipment.items?.length) {
    const preview = shipment.items.slice(0, 2).map((item) => localizeVisible(item.skuName)).join('、')
    return shipment.items.length > 2 ? `${preview} 等 ${shipment.items.length} 种` : preview
  }
  return localizeVisible(shipment.sku)
}

function isColdShipment(shipment: CatalogShipment) {
  return shipment.temperature !== null || /温控/.test(shipment.status) ||
    (shipment.items || []).some((item) => item.temperature !== null || /冷藏|冷冻/.test(item.tempZone))
}

export default function GoodsPage() {
  const { data, error, loading, refetch } = useCatalog()
  const [side, setSide] = useState<SideKey>('store')
  const [view, setView] = useState<ViewMode>('card')
  const [categoryFilter, setCategoryFilter] = useState<string[]>([])
  const [locationFilter, setLocationFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('全部状态')
  const [logiStatus, setLogiStatus] = useState('全部状态')
  const [tempFilter, setTempFilter] = useState<'all' | 'cold' | 'normal'>('all')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const setScreen = useUIStore((s) => s.setScreen)

  useEffect(() => { setPage(1) }, [side, view, categoryFilter, locationFilter, statusFilter, logiStatus, tempFilter, keyword, pageSize])

  if (loading) return <div className="page-state"><LoadingState label="正在加载商品数据…" /></div>
  if (error || !data) return <div className="page-state"><ErrorState message={error || '未知错误'} onRetry={refetch} /></div>

  const goods = data.goods
  const shipments = data.shipments
  const allCategories = [...new Set(goods.map((item) => item.category).filter(Boolean))].sort()
  const uniqueSku = new Set(goods.map((item) => item.skuCode)).size
  const totalQty = goods.reduce((sum, item) => sum + item.quantity, 0)
  const availableQty = goods.reduce((sum, item) => sum + item.available, 0)
  const lockedQty = goods.reduce((sum, item) => sum + item.locked, 0)
  const inTransitQty = goods.reduce((sum, item) => sum + item.inTransit, 0)
  const lowCount = goods.filter((item) => statusFor(item.quantity, item.available)[0] === '低库存').length
  const outCount = goods.filter((item) => statusFor(item.quantity, item.available)[0] === '缺货').length
  const abnormalShipments = shipments.filter(isAbnormalShipment).length
  const avgProgress = shipments.length ? Math.round(shipments.reduce((sum, item) => sum + item.progress, 0) / shipments.length) : 0
  const storeCount = goods.filter((item) => item.locationType === 'store').length
  const warehouseCount = goods.length - storeCount
  const skuKinds = new Set(shipments.flatMap((item) => (item.items?.length ? item.items.map((row) => row.skuCode || row.skuName) : [item.sku]))).size
  const riskCount = lowCount + outCount

  const sideGoods = side === 'store'
    ? goods.filter((item) => item.locationType === 'store')
    : goods.filter((item) => item.locationType !== 'store')
  const locationOptions = [...new Set(sideGoods.map((item) => item.locationName))].sort()
  const categoryOptions = [...new Set(sideGoods.map((item) => item.category).filter(Boolean))].sort()
  const statusOptions = [...new Set(shipments.map((item) => item.status))]

  const filteredGoods = sideGoods.filter((good) => {
    if (categoryFilter.length && !categoryFilter.includes(good.category)) return false
    if (locationFilter && good.locationName !== locationFilter) return false
    const [status] = statusFor(good.quantity, good.available)
    if (statusFilter !== '全部状态' && status !== statusFilter) return false
    if (keyword.trim()) {
      const key = keyword.trim().toLowerCase()
      if (!`${good.skuCode} ${good.skuName} ${good.category} ${good.locationName} ${good.batchCode}`.toLowerCase().includes(key)) return false
    }
    return true
  })

  const filteredShipments = shipments.filter((shipment) => {
    if (logiStatus === '__abnormal') { if (!isAbnormalShipment(shipment)) return false }
    else if (logiStatus !== '全部状态' && shipment.status !== logiStatus) return false
    if (tempFilter === 'cold' && !isColdShipment(shipment)) return false
    if (tempFilter === 'normal' && isColdShipment(shipment)) return false
    if (keyword.trim()) {
      const key = keyword.trim().toLowerCase()
      const itemText = (shipment.items || []).slice(0, 30).map((item) => `${item.skuCode} ${item.skuName}`).join(' ')
      if (!`${shipment.code} ${shipment.from} ${shipment.to} ${shipment.sku} ${itemText}`.toLowerCase().includes(key)) return false
    }
    return true
  })

  const total = side === 'logistics' ? filteredShipments.length : filteredGoods.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * pageSize
  const pagedGoods = filteredGoods.slice(start, start + pageSize)
  const pagedShipments = filteredShipments.slice(start, start + pageSize)
  const hasFilters = side === 'logistics'
    ? Boolean(keyword || logiStatus !== '全部状态' || tempFilter !== 'all')
    : Boolean(keyword || categoryFilter.length || locationFilter || statusFilter !== '全部状态')

  const clearFilters = () => {
    setKeyword(''); setCategoryFilter([]); setLocationFilter(''); setStatusFilter('全部状态'); setLogiStatus('全部状态'); setTempFilter('all')
  }
  const pickInventorySide = () => { if (side === 'logistics') setSide('store') }

  const dashboard = [
    { key: 'goods', label: '库存快照', value: `${goods.length} 条`, desc: `门店侧 ${storeCount} · 仓库侧 ${warehouseCount}`, onClick: () => { setSide('store'); clearFilters() } },
    { key: 'qty', label: '在库总量', value: `${totalQty} 件`, desc: `可用 ${availableQty} · 锁定 ${lockedQty}`, tone: 'var(--huo)', onClick: pickInventorySide },
    { key: 'available', label: '可用库存', value: `${availableQty} 件`, desc: `${uniqueSku} 个商品 · ${allCategories.length} 个品类`, tone: 'var(--good)', onClick: pickInventorySide },
    { key: 'transit', label: '在途库存', value: `${inTransitQty} 件`, desc: '来自库存快照', tone: 'var(--accent)', onClick: pickInventorySide },
    { key: 'risk', label: '库存风险', value: `${riskCount} 条`, desc: `低库存 ${lowCount} · 缺货 ${outCount}`, tone: riskCount ? 'var(--bad)' : 'var(--good)', onClick: () => { setSide('store'); setStatusFilter(lowCount > 0 ? '低库存' : outCount > 0 ? '缺货' : '全部状态'); setKeyword(''); setCategoryFilter([]); setLocationFilter('') } },
    { key: 'shipments', label: '运单', value: `${shipments.length} 单`, desc: `${skuKinds} 种商品 · 平均进度 ${avgProgress}%`, onClick: () => { setSide('logistics'); clearFilters() } },
    { key: 'abnormal', label: '异常运单', value: `${abnormalShipments} 单`, desc: '延误 / 温控超限', tone: abnormalShipments ? 'var(--bad)' : 'var(--good)', onClick: () => { setSide('logistics'); setLogiStatus('__abnormal'); setTempFilter('all'); setKeyword('') } },
  ]

  return (
    <>
      <SectionHead kicker="功能 · 商品管理" title={<>商品管理 <span className="grad">· 门店 / 仓库 / 物流三侧动态</span></>} swatches active="huo" extra="✦ 权限内数据" />
      <Win url={`app.supply-ai.cn / goods · ${sideUrls[side]}`}>
        <div className="page-pad">
          <div className="peak-bar">
            <b>⚡ 库存运行看板</b>
            <span>权限内 {goods.length} 条库存快照 · {shipments.length} 单运单 · 数据源：{sourceLabel(data.source)}</span>
            <span className="spacer" />
            <span>更新于 {new Date(data.generatedAt).toLocaleString('zh-CN')}</span>
          </div>

          <div className="ui-board goods-board" aria-label="库存运行看板指标">
            {dashboard.map((metric) => (
              <button type="button" key={metric.key} className="ui-board-metric clickable" onClick={metric.onClick}>
                <span className="ui-board-label">{metric.label}</span>
                <strong className="ui-board-value" style={metric.tone ? { color: metric.tone } : undefined}>{metric.value}</strong>
                <span className="ui-board-desc">{metric.desc}</span>
              </button>
            ))}
          </div>

          <SegmentedTabs ariaLabel="商品视角切换" value={side} onChange={setSide}
            options={sideKeys.map((key) => ({ value: key, label: `${sideUrls[key]}${key === 'logistics' ? `（${shipments.length}）` : `（${key === 'store' ? storeCount : warehouseCount}）`}` }))} />

          {side !== 'logistics' && (
            <Toolbar right={
              <>
                <span className="ui-filter-summary">命中 {filteredGoods.length} 条{hasFilters && <button type="button" className="ui-filter-clear" onClick={clearFilters}>清空筛选</button>}</span>
                <div className="ui-view-toggle" role="group" aria-label="展示方式">
                  <button type="button" className={view === 'card' ? 'on' : ''} aria-pressed={view === 'card'} onClick={() => setView('card')}><LayoutGrid size={12} aria-hidden="true" /><span>卡片</span></button>
                  <button type="button" className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={12} aria-hidden="true" /><span>列表</span></button>
                </div>
              </>
            }>
              <MultiSelect label="品类" options={categoryOptions} selected={categoryFilter} onChange={setCategoryFilter} />
              <select className="ui-tool-btn" value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)} aria-label="按场地筛选">
                <option value="">全部场地</option>
                {locationOptions.map((location) => <option key={location} value={location}>{location}</option>)}
              </select>
              <select className="ui-tool-btn" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="按库存状态筛选">
                {STATUS_FILTERS.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
              <SearchInput value={keyword} onChange={setKeyword} placeholder="搜索商品编码 / 品名 / 场地 / 批次" ariaLabel="搜索商品" />
            </Toolbar>
          )}

          {side === 'logistics' && (
            <Toolbar right={
              <>
                <span className="ui-filter-summary">命中 {filteredShipments.length} 单{hasFilters && <button type="button" className="ui-filter-clear" onClick={clearFilters}>清空筛选</button>}</span>
                <div className="ui-view-toggle" role="group" aria-label="展示方式">
                  <button type="button" className={view === 'card' ? 'on' : ''} aria-pressed={view === 'card'} onClick={() => setView('card')}><LayoutGrid size={12} aria-hidden="true" /><span>卡片</span></button>
                  <button type="button" className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={12} aria-hidden="true" /><span>列表</span></button>
                </div>
              </>
            }>
              <MultiSelect label="温控" options={['冷链温控', '常温运输']} selected={tempFilter === 'cold' ? ['冷链温控'] : tempFilter === 'normal' ? ['常温运输'] : []}
                onChange={(next) => setTempFilter(next.includes('冷链温控') ? 'cold' : next.includes('常温运输') ? 'normal' : 'all')} />
              <select className="ui-tool-btn" value={logiStatus} onChange={(event) => setLogiStatus(event.target.value)} aria-label="按运单状态筛选">
                <option value="全部状态">全部状态</option>
                <option value="__abnormal">异常运单（延误 / 温控）</option>
                {statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
              <SearchInput value={keyword} onChange={setKeyword} placeholder="搜索运单号 / 线路 / 商品" ariaLabel="搜索运单" />
            </Toolbar>
          )}

          {side !== 'logistics' && view === 'card' && (
            <div className="goods-grid-wide">
              {pagedGoods.length === 0 && <div className="ui-card"><div className="ui-card-body side-note" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>当前筛选条件下没有 {sideUrls[side]} 商品数据。</div></div>}
              {pagedGoods.map((good: CatalogGood) => {
                const [status, statusClass] = statusFor(good.quantity, good.available)
                return (
                  <article key={good.id} className="goods-card-v2">
                    <div className="goods-top">
                      <div className="goods-img">{iconFor(good.skuName)}</div>
                      <div style={{ minWidth: 0 }}><div className="goods-name">{localizeVisible(good.skuName)}</div><div className="goods-sku">{good.skuCode}</div></div>
                      <span className="spacer" /><span className={`st ${statusClass}`}>{status}</span>
                    </div>
                    <div className="goods-card-meta">
                      <span>{categoryLabel(good.category) || '未分类'}</span><span>{good.locationName}</span><span>{good.tempZone || '常温'}</span>
                    </div>
                    <div className="metric"><span className="k">在库 / 可用</span><span className="v huo">{good.quantity}{unitLabel(good.unit)} · {good.available}</span></div>
                    <div className="metric"><span className="k">锁定 / 在途</span><span className="v">{good.locked} · {good.inTransit}</span></div>
                    <div className="goods-card-actions">
                      <span>{good.batchCode ? `批次 ${good.batchCode}` : sourceLabel(good.source)}</span>
                      <button type="button" className="goods-link-btn" onClick={() => setScreen('logi')}>查看全链路 <ArrowRight size={11} aria-hidden="true" /></button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}

          {side !== 'logistics' && view === 'list' && (
            <SectionCard title={<><PackageSearch size={15} aria-hidden="true" />{sideUrls[side]}商品列表</>} subtitle={`共 ${filteredGoods.length} 条 · 当前第 ${safePage}/${totalPages} 页`}>
              <div className="scroll ui-table-scroll" role="region" aria-label="商品列表" tabIndex={0}>
                <table className="tbl goods-list-table">
                  <thead><tr><th>商品编码</th><th>品名</th><th>品类</th><th>场地</th><th>在库</th><th>可用</th><th>锁定</th><th>在途</th><th>状态</th><th>操作</th></tr></thead>
                  <tbody>
                    {pagedGoods.length === 0 && <tr><td colSpan={10}>当前筛选条件下没有商品数据。</td></tr>}
                    {pagedGoods.map((good) => {
                      const [status, statusClass] = statusFor(good.quantity, good.available)
                      return (
                        <tr key={good.id}>
                          <td><b>{good.skuCode}</b></td><td>{localizeVisible(good.skuName)}</td><td>{categoryLabel(good.category) || '—'}</td><td>{good.locationName}</td>
                          <td>{good.quantity}{unitLabel(good.unit)}</td><td>{good.available}</td><td>{good.locked}</td><td>{good.inTransit}</td>
                          <td><span className={`st ${statusClass}`}>{status}</span></td>
                          <td><div className="goods-list-actions"><button type="button" className="goods-link-btn" onClick={() => setScreen('logi')}>查看全链路 <ArrowRight size={11} aria-hidden="true" /></button></div></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {side === 'logistics' && view === 'card' && (
            <div className="goods-grid-wide">
              {pagedShipments.length === 0 && <div className="ui-card"><div className="ui-card-body side-note" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>当前筛选条件下没有物流侧运单。</div></div>}
              {pagedShipments.map((shipment) => (
                <article key={shipment.id} className="goods-card-v2">
                  <div className="goods-top">
                    <div className="goods-img">{isColdShipment(shipment) ? '🌡' : '🚚'}</div>
                    <div style={{ minWidth: 0 }}><div className="goods-name">{shipment.from} → {shipment.to}</div><div className="goods-sku">{shipment.code}</div></div>
                    <span className="spacer" /><span className={`st ${shipmentStatusClass(shipment.status)}`}>{shipment.status}</span>
                  </div>
                  <div className="goods-card-meta">
                    <span>{shipment.itemCount || 1} 种商品</span><span>合计 {shipment.totalQuantity || shipment.quantity} 件</span>
                    {shipment.temperature !== null && <span>{shipment.temperature}℃</span>}
                  </div>
                  <div className="metric"><span className="k">商品摘要</span><span className="v huo">{itemsSummary(shipment)}</span></div>
                  <div className="metric"><span className="k">预计到达 / 进度</span><span className="v">{localizeVisible(shipment.eta)} · {shipment.progress}%</span></div>
                  <div className="goods-card-actions">
                    <span>{shipment.note}</span>
                    <button type="button" className="goods-link-btn" onClick={() => setScreen('logi')}>查看物流 <ArrowRight size={11} aria-hidden="true" /></button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {side === 'logistics' && view === 'list' && (
            <SectionCard title={<><Truck size={15} aria-hidden="true" />物流侧运单列表</>} subtitle={`共 ${filteredShipments.length} 单 · 当前第 ${safePage}/${totalPages} 页`}>
              <div className="scroll ui-table-scroll" role="region" aria-label="物流侧运单列表" tabIndex={0}>
                <table className="tbl goods-list-table shipment-list-table">
                  <thead><tr><th>运单号</th><th>线路</th><th>商品摘要</th><th>数量</th><th>预计到达</th><th>进度</th><th>温控</th><th>状态</th><th>操作</th></tr></thead>
                  <tbody>
                    {pagedShipments.length === 0 && <tr><td colSpan={9}>当前筛选条件下没有运单。</td></tr>}
                    {pagedShipments.map((shipment) => (
                      <tr key={shipment.id}>
                        <td><b>{shipment.code}</b></td><td>{shipment.from} → {shipment.to}</td>
                        <td>{shipment.itemCount > 1 ? `${shipment.itemCount} 种商品 · ${shipment.totalQuantity} 件` : localizeVisible(shipment.sku)}</td>
                        <td>{shipment.totalQuantity || shipment.quantity} 件</td><td>{localizeVisible(shipment.eta)}</td><td>{shipment.progress}%</td>
                        <td>{shipment.temperature !== null ? `${shipment.temperature}℃` : isColdShipment(shipment) ? '冷链' : '常温'}</td>
                        <td><span className={`st ${shipmentStatusClass(shipment.status)}`}>{shipment.status}</span></td>
                        <td><div className="goods-list-actions"><button type="button" className="goods-link-btn" onClick={() => setScreen('logi')}>查看物流 <ArrowRight size={11} aria-hidden="true" /></button></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          <Pagination page={safePage} pageSize={pageSize} total={total} onPageChange={setPage}
            pageSizeOptions={[10, 20, 50]} onPageSizeChange={setPageSize} unit={side === 'logistics' ? '单' : '条'} />
        </div>
      </Win>
    </>
  )
}

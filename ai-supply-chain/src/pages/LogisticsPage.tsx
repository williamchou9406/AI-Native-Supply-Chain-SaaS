import { useEffect, useRef, useState } from 'react'
import { Link2, MapPin, ReceiptText, Truck } from 'lucide-react'
import Win, { SectionHead } from '../components/Win'
import { useCatalog } from '../api/useCatalog'
import { ErrorState, LoadingState, Pagination, SearchInput, SectionCard } from '../components/ui'
import type { CatalogShipment } from '../api/catalog'
import { checkpointStateClass, checkpointStateLabel, localizeVisible, sourceLabel } from '../utils/labels'
import ShipmentItemsDialog from '../features/logistics/ShipmentItemsDialog'
import { etaNear, tempZoneLabel } from '../features/logistics/logisticsLabels'

type ShipFilter = 'all' | 'abnormal' | 'temp'

function statusClass(status: string) {
  if (status.includes('温控')) return 'bad'
  if (status.includes('延误')) return 'warn'
  if (status.includes('即将')) return 'ok'
  return 'info'
}

function isAbnormal(shipment: CatalogShipment) {
  return /温控|延误/.test(shipment.status)
}

function isTempAlert(shipment: CatalogShipment) {
  return /温控/.test(shipment.status) || (shipment.temperature !== null && shipment.temperature > 8)
}

function shipmentItemSummary(shipment: CatalogShipment) {
  const items = shipment.items || []
  const name = localizeVisible(shipment.sku)
  if (!items.length) return { count: 1, total: shipment.quantity, preview: name, detail: name }
  const preview = items.slice(0, 2).map((item) => localizeVisible(item.skuName)).join('、')
  return {
    count: items.length,
    total: shipment.totalQuantity ?? items.reduce((sum, item) => sum + item.quantity, 0),
    preview: items.length > 2 ? `${preview} 等 ${items.length} 种` : preview,
    detail: `${items.length} 种商品 · 合计 ${shipment.totalQuantity ?? items.reduce((sum, item) => sum + item.quantity, 0)} 件`,
  }
}

function shipmentColdSummary(shipment: CatalogShipment) {
  const items = shipment.items || []
  const zones = [...new Set(items.map((item) => tempZoneLabel(item.tempZone)))]
  if (shipment.temperature !== null) return `温控 ${shipment.temperature}℃`
  if (zones.some((zone) => zone !== '常温')) return `${zones.join(' / ')} 温控`
  return '常温运输'
}

export default function LogisticsPage() {
  const { data, error, loading, refetch } = useCatalog()
  const [chainIdx, setChainIdx] = useState<number | null>(null)
  const [activeCode, setActiveCode] = useState('')
  const [filter, setFilter] = useState<ShipFilter>('all')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [itemsShipment, setItemsShipment] = useState<CatalogShipment | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => { setPage(1) }, [filter, keyword, pageSize])

  if (loading) return <div className="page-state"><LoadingState label="正在加载权限内物流数据…" /></div>
  if (error || !data) return <div className="page-state"><ErrorState message={error || '未知错误'} onRetry={refetch} /></div>

  const shipments = data.shipments
  const totalQuantity = shipments.reduce((sum, item) => sum + (item.totalQuantity ?? item.quantity), 0)
  const skuKinds = new Set(shipments.flatMap((item) => (item.items?.length ? item.items.map((row) => row.skuCode || row.skuName) : [item.sku]))).size
  const exceptions = shipments.filter(isAbnormal).length
  const tempAlerts = shipments.filter(isTempAlert).length
  const nearCount = shipments.filter((item) => etaNear(item.eta)).length
  const avgProgress = shipments.length ? Math.round(shipments.reduce((sum, item) => sum + item.progress, 0) / shipments.length) : 0
  const multiItemCount = shipments.filter((item) => (item.items?.length || 0) > 1).length

  const filteredShipments = shipments.filter((shipment) => {
      if (filter === 'abnormal' && !isAbnormal(shipment)) return false
      if (filter === 'temp' && !isTempAlert(shipment)) return false
      if (keyword.trim()) {
        const key = keyword.trim().toLowerCase()
        const itemText = (shipment.items || []).slice(0, 40).map((item) => `${item.skuCode} ${item.skuName}`).join(' ')
        if (!`${shipment.code} ${shipment.from} ${shipment.to} ${shipment.sku} ${itemText}`.toLowerCase().includes(key)) return false
      }
      return true
    })

  const totalPages = Math.max(1, Math.ceil(filteredShipments.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * pageSize
  const pageShipments = filteredShipments.slice(start, start + pageSize)

  const activeShipment = filteredShipments.find((shipment) => shipment.code === activeCode)
    || filteredShipments[0]
    || shipments.find((shipment) => shipment.code === activeCode)
    || shipments[0]

  const jumpFilter = (next: ShipFilter) => {
    setFilter(next); setKeyword(''); setActiveCode('')
    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const dashboard = [
    { key: 'all', label: '权限内运单', value: `${shipments.length} 单`, desc: `多商品运单 ${multiItemCount} 单`, tone: 'var(--accent)', onClick: () => jumpFilter('all') },
    { key: 'qty', label: '在途商品件数', value: `${totalQuantity} 件`, desc: `商品种类 ${skuKinds} 种`, tone: 'var(--chang)' },
    { key: 'skus', label: '商品种类', value: `${skuKinds} 种`, desc: `覆盖 ${shipments.length} 单运单` },
    { key: 'abnormal', label: '异常运单', value: `${exceptions} 单`, desc: '延误 / 温控超限', tone: exceptions ? 'var(--bad)' : 'var(--good)', onClick: () => jumpFilter('abnormal') },
    { key: 'temp', label: '温控异常', value: `${tempAlerts} 单`, desc: '温度超限或状态预警', tone: tempAlerts ? 'var(--bad)' : 'var(--good)', onClick: () => jumpFilter('temp') },
    { key: 'near', label: '临近预计到达', value: `${nearCount} 单`, desc: '2 小时内到达' },
    { key: 'progress', label: '平均运输进度', value: `${avgProgress}%`, desc: '来自运单回执快照', tone: 'var(--good)' },
  ]

  const filteredByChain = chainIdx !== null ? data.chain[chainIdx] : null

  return (
    <>
      <SectionHead kicker="物流 · 全链路闭环" title={<>从<span className="grad">入库到销售</span>，一单到底</>} extra="✦ 权限内运单 · 回执口径" />
      <Win url="app.supply-ai.cn / logistics">
        <div className="page-pad">
          <div className="peak-bar">
            <b>⚡ 物流运行看板</b>
            <span>权限内 {shipments.length} 单 · 在途 {totalQuantity} 件 · 异常 {exceptions} 单 · 平均进度 {avgProgress}%</span>
            <span className="spacer" />
            <span>数据源：{sourceLabel(data.source)}</span>
          </div>

          <div className="ui-board" aria-label="物流运行看板指标">
            {dashboard.map((metric) => metric.onClick ? (
              <button type="button" key={metric.key} className={`ui-board-metric clickable ${filter === metric.key ? 'active' : ''}`} onClick={metric.onClick}>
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

          <SectionCard title={<><Link2 size={15} aria-hidden="true" />货的全链路闭环</>}
            subtitle="全链路口径统一在物流管理展示；点击任一环节查看数据口径与回执详情"
            >
            <div className="flowline logi-chain">
              {data.chain.map((item, index) => (
                <button key={item[1]} type="button" className={`step ${chainIdx === index ? 'selected' : ''}`}
                  style={{ fontFamily: 'inherit', textAlign: 'left', color: 'inherit' }}
                  aria-pressed={chainIdx === index} onClick={() => setChainIdx(chainIdx === index ? null : index)}>
                  <span className="arrow" aria-hidden="true">→</span>
                  <div className="si">{item[0]}</div>
                  <div className="sn">{localizeVisible(item[1])}</div>
                  <div className="sd">{localizeVisible(item[2])}</div>
                </button>
              ))}
            </div>
            {filteredByChain ? (
              <div className="step-detail">
                <b>第 {filteredByChain[0]} 环 · {localizeVisible(filteredByChain[1])}</b>：{localizeVisible(filteredByChain[2])}<br />
                回执系统：{localizeVisible(filteredByChain[3])}。每一环都有系统回执，智能助手只做感知、诊断与建议，关键动作由有权者确认后写回。
              </div>
            ) : (
              <div className="logi-chain-none">默认不突出任一环节；点击上方任一环节后，这里会展示该环节的数据口径与回执详情。</div>
            )}
          </SectionCard>

          <div className="logi-grid" style={{ marginTop: 14 }} ref={listRef} id="logistics-shipments-anchor">
            <SectionCard title={<><Truck size={15} aria-hidden="true" />在途运单</>}
              subtitle={`共 ${filteredShipments.length} 单 · 当前第 ${safePage}/${totalPages} 页`}>
              <div className="ui-toolbar" style={{ marginBottom: 9 }}>
                <div className="ui-toolbar-main">
                  <select className="ui-tool-btn" value={filter} onChange={(event) => { setFilter(event.target.value as ShipFilter); setActiveCode('') }} aria-label="筛选运单">
                    <option value="all">全部运单</option>
                    <option value="abnormal">异常运单（延误 / 温控）</option>
                    <option value="temp">温控异常</option>
                  </select>
                  <SearchInput value={keyword} onChange={setKeyword} placeholder="搜索运单号 / 线路 / 商品" ariaLabel="搜索在途运单" />
                </div>
                {(filter !== 'all' || keyword) && (
                  <div className="ui-toolbar-right">
                    <button type="button" className="ui-filter-clear" onClick={() => { setFilter('all'); setKeyword(''); setActiveCode('') }}>清空筛选</button>
                  </div>
                )}
              </div>
              {shipments.length === 0 ? <div className="side-note" style={{ marginTop: 0 }}>当前权限范围内没有运单。</div> : filteredShipments.length === 0 ? (
                <div className="side-note" style={{ marginTop: 0 }}>当前筛选条件下没有运单。</div>
              ) : (
                <>
                  <div className="scroll ui-table-scroll logi-list-scroll" role="region" aria-label="在途运单列表" tabIndex={0}>
                    <table className="tbl">
                      <thead><tr><th>运单</th><th>线路</th><th>商品摘要</th><th>预计到达</th><th>状态 / 进度</th></tr></thead>
                      <tbody>
                        {pageShipments.map((shipment) => {
                          const summary = shipmentItemSummary(shipment)
                          const selected = activeShipment?.code === shipment.code
                          return (
                            <tr key={shipment.id} className="click" onClick={() => setActiveCode(shipment.code)}
                              style={selected ? { background: 'var(--accent-soft)' } : undefined}
                              tabIndex={0} aria-selected={selected} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setActiveCode(shipment.code) } }}>
                              <td><b>{shipment.code}</b></td>
                              <td><div className="route">{shipment.from} <i>→</i> {shipment.to}</div></td>
                              <td>
                                <div className="ship-summary">
                                  <b>{summary.count} 种商品 · {summary.total} 件</b>
                                  <span title={summary.preview}>{summary.preview}</span>
                                </div>
                                <button type="button" className="ship-items-btn" style={{ marginTop: 4 }}
                                  onClick={(event) => { event.stopPropagation(); setItemsShipment(shipment) }}>
                                  商品明细
                                </button>
                              </td>
                              <td>{localizeVisible(shipment.eta)}</td>
                              <td>
                                <span className={`st ${statusClass(shipment.status)}`}>{shipment.status}</span>
                                <div className="track"><i style={{ width: `${shipment.progress}%` }} /></div>
                                <small style={{ fontSize: 9.5, color: 'var(--text3)' }}>{shipment.progress}%</small>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="logi-pagination">
                    <Pagination page={safePage} pageSize={pageSize} total={filteredShipments.length} onPageChange={setPage}
                      pageSizeOptions={[5, 10, 20]} onPageSizeChange={setPageSize} unit="单" />
                  </div>
                </>
              )}
            </SectionCard>

            <SectionCard title={<><MapPin size={15} aria-hidden="true" />运单追踪详情</>}
              subtitle={activeShipment ? `当前查看：${activeShipment.code}` : '请选择一条运单'}
              actions={activeShipment && <span className={`st ${statusClass(activeShipment.status)}`}>{activeShipment.status}</span>}>
              {activeShipment ? (
                <>
                  <div className="route" style={{ fontSize: 12, marginBottom: 7 }}>
                    <b>{activeShipment.code}</b> · {activeShipment.from} <i>→</i> {activeShipment.to}
                  </div>
                  <div className="ship-items-summary" style={{ marginBottom: 9 }}>
                    <span>{shipmentItemSummary(activeShipment).detail}</span>
                    <span>{shipmentColdSummary(activeShipment)}</span>
                    <span>预计到达 {localizeVisible(activeShipment.eta)}</span>
                    <span>进度 {activeShipment.progress}%</span>
                    <button type="button" className="ship-items-btn" onClick={() => setItemsShipment(activeShipment)}>
                      查看商品明细（{activeShipment.itemCount || 1} 种）
                    </button>
                  </div>
                  <div className="logi-detail-scroll">
                    {activeShipment.checkpoints.map((item, index) => {
                      const checkpoint = item as { label?: string; time?: string; state?: string }
                      const stateLabel = checkpointStateLabel(checkpoint.state)
                      const stateClass = checkpointStateClass(checkpoint.state)
                      return (
                        <div key={`${checkpoint.label || '节点'}-${index}`} className="drill-item" style={{ cursor: 'default' }}>
                          <div className="n">
                            <span>{localizeVisible(checkpoint.label || '节点')}</span>
                            <span className={`st ${stateClass} logi-checkpoint-state`}>{stateLabel}</span>
                          </div>
                          <div className="s">时间：{localizeVisible(checkpoint.time) || '—'}</div>
                        </div>
                      )
                    })}
                  </div>
                  <div className="vision" style={{ marginTop: 11 }}><b>✦ 智能物流调度</b>：{localizeVisible(activeShipment.note)}</div>
                </>
              ) : <div className="side-note" style={{ marginTop: 0 }}>请选择一条运单查看详情。</div>}
            </SectionCard>
          </div>

          <div style={{ marginTop: 14 }}>
            <SectionCard title={<><ReceiptText size={15} aria-hidden="true" />闭环对账（账实一致与回执）</>} subtitle="各环节关键回执与数量校验">
              <div className="scroll ui-table-scroll" role="region" aria-label="闭环对账表" tabIndex={0}>
                <table className="tbl">
                  <thead><tr><th>环节</th><th>系统</th><th>关键回执</th><th>数量校验</th><th>状态</th></tr></thead>
                  <tbody>
                    {data.reconRows.map((row) => (
                      <tr key={row[0]}>
                        <td>{localizeVisible(row[0])}</td><td>{localizeVisible(row[1])}</td>
                        <td>{localizeVisible(row[2])}</td><td>{localizeVisible(row[3])}</td>
                        <td><span className={`st ${row[5]}`}>{localizeVisible(row[4])}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          </div>
        </div>
      </Win>

      <ShipmentItemsDialog shipment={itemsShipment} onClose={() => setItemsShipment(null)} />
    </>
  )
}

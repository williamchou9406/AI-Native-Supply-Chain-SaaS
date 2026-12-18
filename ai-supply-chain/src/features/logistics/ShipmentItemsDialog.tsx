import { useEffect, useState } from 'react'
import type { CatalogShipment } from '../../api/catalog'
import { Dialog, Pagination, SearchInput } from '../../components/ui'
import { tempZoneLabel } from './logisticsLabels'
import { categoryLabel, localizeVisible, unitLabel } from '../../utils/labels'

export default function ShipmentItemsDialog({ shipment, onClose }: {
  shipment: CatalogShipment | null
  onClose: () => void
}) {
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  useEffect(() => { setKeyword(''); setPage(1) }, [shipment?.id])
  useEffect(() => { setPage(1) }, [keyword, pageSize])

  if (!shipment) return null
  const items = shipment.items || []
  const filtered = items.filter((item) => {
    if (!keyword.trim()) return true
    const key = keyword.trim().toLowerCase()
    return `${item.skuCode} ${item.skuName} ${item.category} ${item.tempZone}`.toLowerCase().includes(key)
  })
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * pageSize
  const paged = filtered.slice(start, start + pageSize)
  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0)
  const coldCount = items.filter((item) => /冷藏|冷冻/.test(item.tempZone) || item.temperature !== null).length

  return (
    <Dialog open onClose={onClose} title={`运单商品明细 · ${shipment.code}`} className="shipment-dialog">
      <div className="ui-dialog-head">
        <div>
          <h3>运单商品明细</h3>
          <p>{shipment.code} · {shipment.from} → {shipment.to} · 共 {items.length} 种商品，合计 {totalQuantity} 件{coldCount ? ` · 冷链 ${coldCount} 种` : ''}</p>
        </div>
        <button type="button" className="ui-dialog-close" onClick={onClose}>关闭</button>
      </div>
      <div style={{ marginBottom: 10 }}>
        <SearchInput value={keyword} onChange={setKeyword} placeholder="搜索商品编码 / 品名 / 品类 / 温区" ariaLabel="搜索运单商品明细" />
      </div>
      <div className="ui-table-scroll" role="region" aria-label="运单商品明细表" tabIndex={0}>
        <table className="tbl">
          <thead><tr><th>商品编码</th><th>品名</th><th>品类</th><th>温区</th><th>数量</th><th>温度</th></tr></thead>
          <tbody>
            {paged.length === 0 && <tr><td colSpan={6}>没有符合条件的商品。</td></tr>}
            {paged.map((item, index) => (
              <tr key={`${item.skuCode || item.skuName}-${start + index}`}>
                <td><b>{item.skuCode || '—'}</b></td>
                <td>{localizeVisible(item.skuName)}</td>
                <td>{categoryLabel(item.category) || '—'}</td>
                <td>{tempZoneLabel(item.tempZone)}</td>
                <td>{item.quantity} {unitLabel(item.unit) || '件'}</td>
                <td>{item.temperature !== null ? `${item.temperature}℃` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={safePage} pageSize={pageSize} total={filtered.length} onPageChange={setPage}
        pageSizeOptions={[10, 20, 50]} onPageSizeChange={setPageSize} unit="种商品" />
    </Dialog>
  )
}

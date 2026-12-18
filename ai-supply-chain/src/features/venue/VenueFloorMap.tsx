import type { VenueZone } from '../../api/catalog'
import { tempZoneColor } from '../../utils/labels'

export type VenueSelection =
  | { type: 'venue' }
  | { type: 'zone'; zoneId: string }
  | { type: 'shelf'; shelfId: string }

const STATUS_TEXT: Record<string, string> = { normal: '正常', low: '偏低', out: '缺货' }

export default function VenueFloorMap({ zones, selection, onSelect }: {
  zones: VenueZone[]
  selection: VenueSelection
  onSelect: (selection: VenueSelection) => void
}) {
  const selectedZoneId = selection.type === 'zone' ? selection.zoneId : selection.type === 'shelf'
    ? zones.find((zone) => zone.shelves.some((shelf) => shelf.id === selection.shelfId))?.id
    : null
  const selectedShelfId = selection.type === 'shelf' ? selection.shelfId : null

  return (
    <div className="venue-floor-stage">
      <div className="venue-floor-canvas" role="group" aria-label="场地布局平面图"
        onClick={(event) => { if (event.target === event.currentTarget) onSelect({ type: 'venue' }) }}>
        <div className={`venue-floor-zones ${zones.length > 4 ? 'zones-many' : `zones-${Math.max(1, zones.length)}`}`}>
          {zones.map((zone) => {
            const color = tempZoneColor(zone.tempZone)
            const zoneRatio = zone.capacity > 0 ? Math.round((zone.quantity / zone.capacity) * 100) : 0
            return (
              <section key={zone.id} className={`venue-zone ${selectedZoneId === zone.id ? 'active' : ''}`}
                style={{
                  ['--zone-color' as string]: color,
                  gridColumn: zone.position?.col ?? undefined,
                  gridRow: zone.position?.row ?? undefined,
                }}
                aria-label={`${zone.name}，库存 ${zone.quantity}，容量 ${zone.capacity}，${zone.shelves.length} 个货架`}
                onClick={(event) => { event.stopPropagation(); onSelect({ type: 'zone', zoneId: zone.id }) }}>
                <div className="venue-zone-head">
                  <button type="button" className="venue-zone-title-btn"
                    onClick={(event) => { event.stopPropagation(); onSelect({ type: 'zone', zoneId: zone.id }) }}
                    aria-pressed={selectedZoneId === zone.id}>
                    <span className="venue-zone-title"><i className="venue-zone-dot" aria-hidden="true" />{zone.name}</span>
                    <span className="venue-zone-meta">{zone.quantity} / {zone.capacity} · {zoneRatio}%</span>
                  </button>
                  <div className="venue-zone-sub">共 {zone.shelves.length} 个货架 · 可用 {zone.available} 件 · 点击分区联动下钻</div>
                </div>
                <div className="venue-shelves">
                  {zone.shelves.map((shelf) => {
                    const ratio = shelf.capacity > 0 ? Math.round((shelf.quantity / shelf.capacity) * 100) : 0
                    const skuPreview = shelf.skus.slice(0, 2).map((item) => item.skuName).join('、')
                    const label = `${shelf.code} 货架，${STATUS_TEXT[shelf.status]}，库存 ${shelf.quantity}，可用 ${shelf.available}${shelf.fifo ? '，先进先出优先' : ''}${skuPreview ? `，商品：${skuPreview}` : ''}`
                    return (
                      <button key={shelf.id} type="button" className={`venue-shelf status-${shelf.status} ${selectedShelfId === shelf.id ? 'selected' : ''}`}
                        title={label} aria-label={label} aria-pressed={selectedShelfId === shelf.id}
                        onClick={(event) => { event.stopPropagation(); onSelect({ type: 'shelf', shelfId: shelf.id }) }}>
                        <span className="venue-shelf-top">
                          <span className="venue-shelf-code">{shelf.code}</span>
                          {shelf.status !== 'normal' && <span className={`venue-shelf-flag ${shelf.status === 'out' ? 'out' : ''}`}>{STATUS_TEXT[shelf.status]}</span>}
                          {shelf.status === 'normal' && shelf.fifo && <span className="venue-shelf-flag fifo">先出</span>}
                        </span>
                        <span className="venue-shelf-qty">{shelf.quantity}</span>
                        <span className="venue-shelf-meta">{shelf.quantity} / {shelf.capacity} · 可用 {shelf.available}</span>
                        <span className="venue-shelf-fill" aria-hidden="true"><i style={{ width: `${Math.min(100, ratio)}%` }} /></span>
                        <span className="venue-shelf-skus">{shelf.skus.length > 0 ? `${skuPreview}${shelf.skus.length > 2 ? ` 等 ${shelf.skus.length} 种` : ''}` : '暂无库存商品'}</span>
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}
          {zones.length === 3 && (
            <div className="venue-floor-dock" aria-hidden="true">
              <span>收货暂存 / 出库复核区</span>
              <small>平面动线示意</small>
            </div>
          )}
        </div>
      </div>
      <div className="venue-floor-legend" aria-label="图例">
        {zones.map((zone) => (
          <span key={zone.id}><i className="zone-dot" style={{ ['--zone-color' as string]: tempZoneColor(zone.tempZone) }} />{zone.name}（{tempZoneColor(zone.tempZone).includes('huo') ? '橙色' : tempZoneColor(zone.tempZone).includes('accent') && !tempZoneColor(zone.tempZone).includes('accent2') ? '蓝紫色' : '青色'}）</span>
        ))}
        <span><i className="status-flag" />偏低角标</span>
        <span><i className="status-flag out" />缺货角标</span>
        <span><i className="status-flag fifo" />先进先出优先</span>
        <span>点击分区查看该区，点击货架精确下钻，右侧数据同步联动</span>
      </div>
    </div>
  )
}

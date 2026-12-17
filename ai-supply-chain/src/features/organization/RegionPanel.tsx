import { useState } from 'react'
import { MapPin, Plus, Trash2, ChevronDown, Eye, EyeOff, GripVertical } from 'lucide-react'
import type { RegionGroup } from '../../api/organization'
import { saveRegionGroup, deleteRegionGroup, reorderRegions, setRegionCities } from '../../api/organization'

interface Props {
  regions: RegionGroup[]
  locations: Array<{ id: string; name: string; type: string }>
  isAdmin: boolean
  focusCities: string[]
  onChanged: () => void
  onNotice: (message: string, kind?: 'error') => void
}

const HOT_CITIES = ['北京', '上海', '广州', '深圳', '杭州', '南京', '成都', '武汉', '西安', '重庆', '苏州', '青岛']
/** 只有城市级场地可归入大区；门店、仓库、前置仓等非城市信息需排除。 */
const CITY_LOCATION_TYPES = new Set(['city', 'district', '区域', '城市'])

export default function RegionPanel({ regions, locations, isAdmin, focusCities, onChanged, onNotice }: Props) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [cityDrafts, setCityDrafts] = useState<Record<string, string>>({})
  const cityDraftFor = (id: string) => cityDrafts[id] || ''

  const locationCities = locations.filter((l) => CITY_LOCATION_TYPES.has(l.type)).map((l) => l.name)
  const cityOptions = [...new Set([...HOT_CITIES, ...locationCities, ...regions.flatMap((r) => r.cities)])]
  const matchedRegions = regions.filter((r) => r.cities.some((c) => focusCities.includes(c)))

  const addRegion = () => {
    if (!newName.trim()) { onNotice('请填写大区名称', 'error'); return }
    saveRegionGroup({ name: newName.trim() }).then(() => { setNewName(''); onChanged() }).catch((e) => onNotice(e.message, 'error'))
  }
  const hideRegion = (region: RegionGroup) => {
    reorderRegions(regions.map((r) => ({ id: r.id, order: r.order, hidden: r.id === region.id ? !r.hidden : Boolean(r.hidden) })))
      .then(onChanged).catch((e) => onNotice(e.message, 'error'))
  }
  const addCity = (region: RegionGroup) => {
    const city = cityDraftFor(region.id).trim()
    if (!city) return
    setRegionCities(region.id, [...region.cities, city]).then(() => {
      setCityDrafts((prev) => ({ ...prev, [region.id]: '' })); onChanged()
    }).catch((e) => onNotice(e.message, 'error'))
  }
  const removeCity = (region: RegionGroup, city: string) => {
    setRegionCities(region.id, region.cities.filter((c) => c !== city)).then(onChanged).catch((e) => onNotice(e.message, 'error'))
  }

  return (
    <div className="region-band">
      <div className="band-row region-head">
        <div className="band-label"><MapPin size={16} /><span>地区</span></div>
        <div className="band-items">
          {regions.map((region) => (
            <span key={region.id} className={`region-chip ${region.hidden ? 'muted' : ''} ${matchedRegions.some((r) => r.id === region.id) ? 'focus-on' : ''}`}>
              <GripVertical size={12} className="grip" />
              <button className="region-toggle" onClick={() => setOpenId(openId === region.id ? null : region.id)}>
                <b>{region.name}</b><em>{region.cities.length} 城</em><ChevronDown size={12} className={openId === region.id ? 'rot' : ''} />
              </button>
              {isAdmin && <>
                <button title={region.hidden ? '显示' : '隐藏'} onClick={() => hideRegion(region)}>{region.hidden ? <EyeOff size={12} /> : <Eye size={12} />}</button>
                <button title="删除" onClick={() => deleteRegionGroup(region.id).then(onChanged).catch((e) => onNotice(e.message, 'error'))}><Trash2 size={12} /></button>
              </>}
            </span>
          ))}
          {isAdmin && <span className="region-add"><input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="新大区名称" /><button onClick={addRegion}><Plus size={13} />添加</button></span>}
        </div>
      </div>
      {openId && <div className="region-cities">
        {(() => {
          const region = regions.find((r) => r.id === openId)
          if (!region) return null
          return <>
            <div className="region-city-title">{region.name} · 已归类城市（{region.cities.length}）</div>
            <div className="region-city-list">
              {region.cities.map((city) => <span key={city} className={`city-pill ${focusCities.includes(city) ? 'hit' : ''}`} draggable={isAdmin}
                onDragStart={(e) => e.dataTransfer.setData('text/city', city)}>
                {city}{isAdmin && <button onClick={() => removeCity(region, city)}>×</button>}
              </span>)}
              {!region.cities.length && <em className="muted">暂无城市，可从下方选择加入</em>}
            </div>
            {isAdmin && <div className="region-city-add">
              <select value={cityDraftFor(region.id)} onChange={(e) => setCityDrafts((prev) => ({ ...prev, [region.id]: e.target.value }))}>
                <option value="">选择热门城市</option>
                {cityOptions.filter((c) => !region.cities.includes(c)).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <button className="org-btn mini" onClick={() => addCity(region)}>加入大区</button>
            </div>}
          </>
        })()}
      </div>}
    </div>
  )
}

import { useEffect, useState } from 'react'
import { getPortalBranding, DEFAULT_BRANDING, type PortalBranding } from '../../api/portal'

let cacheKey = ''
let cachePromise: Promise<PortalBranding> | null = null
const cache: Record<string, PortalBranding> = {}

function currentPortalQuery(): { portal?: string; from?: string } {
  try {
    const params = new URLSearchParams(window.location.search)
    return {
      portal: params.get('portal') || undefined,
      from: params.get('from') || undefined,
    }
  } catch { return {} }
}

export function invalidatePortalBranding() {
  Object.keys(cache).forEach((key) => { delete cache[key] })
  cachePromise = null
  cacheKey = ''
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('portal:branding-updated'))
}

/** 读取公开品牌：模块级缓存避免页面切换重复请求；支持 ?portal=&from=oss 专属入口。 */
export function usePortalBranding(override?: { portal?: string; from?: string }): PortalBranding {
  const query = override || currentPortalQuery()
  const key = `${query.portal || ''}|${query.from || ''}`
  const [branding, setBranding] = useState<PortalBranding>(() => cache[key] || DEFAULT_BRANDING)

  useEffect(() => {
    let alive = true
    const load = () => {
      if (cache[key]) { setBranding(cache[key]); return }
      if (!cachePromise || cacheKey !== key) {
        cacheKey = key
        cachePromise = getPortalBranding(query).then((data) => {
          const safe: PortalBranding = data && typeof data.brandName === 'string'
            ? data
            : { ...DEFAULT_BRANDING, portalSlug: query.portal || DEFAULT_BRANDING.portalSlug, fromOss: query.from === 'oss' }
          cache[key] = safe
          return safe
        }).catch((error) => {
          console.error('加载品牌门户失败', error)
          return { ...DEFAULT_BRANDING, portalSlug: query.portal || DEFAULT_BRANDING.portalSlug, fromOss: query.from === 'oss' }
        })
      }
      void cachePromise.then((data) => {
        if (!alive) return
        if (cache[key]) setBranding(cache[key])
        else setBranding(data)
      })
    }
    load()
    window.addEventListener('portal:branding-updated', load)
    return () => {
      alive = false
      window.removeEventListener('portal:branding-updated', load)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return branding
}

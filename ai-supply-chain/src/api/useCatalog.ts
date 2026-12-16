import { useEffect, useState } from 'react'
import { getCatalog, type CatalogBundle } from './catalog'

export function useCatalog() {
  const [data, setData] = useState<CatalogBundle | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    getCatalog()
      .then((result) => {
        if (!active) return
        if (!result || typeof result !== 'object' || !('locations' in result) || !('sceneInfo' in result)) {
          throw new Error('数据源格式无效')
        }
        setData(result)
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : '数据源加载失败')
      })
    return () => { active = false }
  }, [])

  return { data, error, loading: !data && !error }
}

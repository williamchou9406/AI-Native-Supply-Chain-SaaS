import { useQuery } from '@tanstack/react-query'
import { getCatalog, type CatalogBundle } from './catalog'
import { useUIStore } from '../store/ui'

/** 目录数据统一走 TanStack Query：缓存、去重、失败可重试。 */
export function useCatalog() {
  const user = useUIStore((s) => s.currentUser)
  const query = useQuery<CatalogBundle>({
    // 查询键包含账号与权限版本信息，避免退出/切换账号后复用上一账号的权限内目录与敏感字段。
    queryKey: ['catalog', user?.tenantId || '', user?.id || '', user?.role || '', (user?.permissions || []).join(',')],
    queryFn: async () => {
      const result = await getCatalog()
      if (!result || typeof result !== 'object' || !('locations' in result) || !('sceneInfo' in result)) {
        throw new Error('数据源格式无效')
      }
      return result
    },
  })
  return {
    data: query.data ?? null,
    error: query.error ? (query.error instanceof Error ? query.error.message : '数据源加载失败') : '',
    loading: query.isLoading,
    refetch: () => { void query.refetch() },
  }
}

import { QueryClient } from '@tanstack/react-query'

/** 全局查询客户端：短缓存 + 去重，避免页面切换时重复拉取 catalog/org/planning 数据。 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

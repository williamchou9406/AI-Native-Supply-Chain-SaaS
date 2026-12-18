// @vitest-environment happy-dom
import { describe, it, expect, beforeAll, vi } from 'vitest'

let queryClient: typeof import('./api/queryClient').queryClient
let useUIStore: typeof import('./store/ui').useUIStore

beforeAll(async () => {
  vi.stubGlobal('localStorage', window.localStorage)
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ code: 0, message: 'ok', data: { loggedOut: true } }) }) as Response))
  queryClient = (await import('./api/queryClient')).queryClient
  useUIStore = (await import('./store/ui')).useUIStore
})

function seedCache() {
  queryClient.setQueryData(['catalog', 't1', 'u1', '店长', 'goods.view'], {
    locations: [{ id: 'l1', name: '杭州龙翔桥店' }], sceneInfo: {},
  })
}

describe('目录缓存按账号隔离', () => {
  it('登录切换账号时清空上一账号的 catalog 查询缓存', () => {
    seedCache()
    expect(queryClient.getQueryData(['catalog', 't1', 'u1', '店长', 'goods.view'])).toBeTruthy()
    useUIStore.getState().login({
      id: 'u2', name: '王芳', role: '供应链计划', scope: '全市', tenantId: 't1', amountPermission: true,
      permissions: ['goods.view', 'finance.view'],
    })
    expect(queryClient.getQueryData(['catalog', 't1', 'u1', '店长', 'goods.view'])).toBeUndefined()
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })

  it('退出登录时清空 catalog 查询缓存', async () => {
    seedCache()
    await useUIStore.getState().logout()
    expect(queryClient.getQueryData(['catalog', 't1', 'u1', '店长', 'goods.view'])).toBeUndefined()
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })
})

// @vitest-environment happy-dom
import { describe, it, expect, beforeAll, vi } from 'vitest'

let React: typeof import('react')
let createRoot: typeof import('react-dom/client').createRoot
let act: typeof import('react').act
let App: typeof import('./App').default
let useUIStore: typeof import('./store/ui').useUIStore

beforeAll(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.scrollTo = () => {}
  // happy-dom 的 localStorage 挂到 globalThis 供 api/client 使用
  vi.stubGlobal('localStorage', window.localStorage)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    let data: unknown = { code: 0, message: 'ok', data: [] }
    if (String(url).includes('/api/auth/login')) {
      data = { code: 0, message: 'ok', data: { token: 'test-token', user: { id: '1', name: '张敏', role: '城市经理', scope: '本城' } } }
    }
    return { ok: true, status: 200, json: async () => data } as Response
  }))

  React = await import('react')
  createRoot = (await import('react-dom/client')).createRoot
  act = (React as unknown as { act: typeof import('react').act }).act
  App = (await import('./App')).default
  useUIStore = (await import('./store/ui')).useUIStore
})

describe('页面渲染冒烟测试（捕获运行时崩溃）', () => {
  it('8 个页面逐一渲染不抛异常、不触发 ErrorBoundary', async () => {
    const errors: string[] = []
    const origError = console.error
    console.error = (...args: unknown[]) => {
      const msg = args.map(String).join(' ')
      if (msg.includes('页面渲染异常') || msg.includes('Cannot read') || msg.includes('is not a function')) errors.push(msg)
      origError(...args)
    }

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => { root.render(React.createElement(App)) })
    await act(async () => {
      useUIStore.getState().login({ id: 'demo-user', name: '张敏', role: '城市经理', scope: '本城', amountPermission: true })
    })

    const screens = ['home', 'plan', 'ren', 'chang', 'huo', 'logi', 'expiry', 'insights', 'ops', 'settings', 'login'] as const
    for (const s of screens) {
      await act(async () => { useUIStore.getState().setScreen(s) })
      expect(container.innerHTML.length, `页面 ${s} 不应空白`).toBeGreaterThan(50)
      expect(container.textContent, `页面 ${s} 不应显示错误边界`).not.toContain('页面暂时无法显示')
    }
    await act(async () => { useUIStore.getState().setScreen('home') })
    expect(container.textContent).toContain('你好，张敏')
    expect(container.textContent).toContain('十大预测卡')
    await act(async () => { useUIStore.getState().setScreen('login') })
    expect(container.textContent).toContain('欢迎回来')
    console.error = origError
    expect(errors, `渲染错误:\n${errors.join('\n')}`).toEqual([])
  })
})

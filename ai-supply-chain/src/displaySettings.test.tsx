// @vitest-environment happy-dom
import { describe, it, expect, beforeAll, vi } from 'vitest'

let useUIStore: typeof import('./store/ui').useUIStore

const memory = new Map<string, string>()
const storage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => { memory.set(key, String(value)) },
  removeItem: (key: string) => { memory.delete(key) },
}

beforeAll(async () => {
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true })
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ code: 0, message: 'ok', data: {} }) }) as Response))
  useUIStore = (await import('./store/ui')).useUIStore
})

describe('页面展示（Mac 风格偏好）状态持久化', () => {
  it('外观、密度与动效切换会同步到根元素属性与本地存储', () => {
    useUIStore.getState().setAppearance('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(useUIStore.getState().appearance).toBe('dark')
    expect(storage.getItem('supply_appearance')).toBe('dark')

    useUIStore.getState().setDensity('compact')
    expect(document.documentElement.getAttribute('data-density')).toBe('compact')
    expect(storage.getItem('supply_density')).toBe('compact')

    useUIStore.getState().setMotion('reduced')
    expect(document.documentElement.getAttribute('data-motion')).toBe('reduced')
    expect(storage.getItem('supply_motion')).toBe('reduced')

    useUIStore.getState().setPalette('contrast')
    expect(document.documentElement.getAttribute('data-palette')).toBe('contrast')
    expect(storage.getItem('supply_palette')).toBe('contrast')

    useUIStore.getState().setAppearance('light')
    useUIStore.getState().setDensity('comfortable')
    useUIStore.getState().setMotion('normal')
    useUIStore.getState().setPalette('classic')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(document.documentElement.getAttribute('data-density')).toBe('comfortable')
  })
})

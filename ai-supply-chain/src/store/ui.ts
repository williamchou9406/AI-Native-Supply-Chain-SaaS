import { create } from 'zustand'
import type { ScreenId } from '../types'
import { clearToken, getCurrentUser, getToken, logoutRequest } from '../api/client'
import { useAgentStore } from './agent'
import { queryClient } from '../api/queryClient'

type Theme = 'light' | 'dark'
type Palette = 'classic' | 'soft' | 'contrast' | 'accessible'
export type UserRole = '店长' | '城市经理' | '供应链计划' | '仓库主管' | '系统管理员'

export interface CurrentUser {
  id: string
  name: string
  role: UserRole
  scope: string
  tenantId?: string
  amountPermission: boolean
  allLocations?: boolean
  allowedLocations?: string[]
  allowedLocationIds?: string[]
  permissions?: string[]
}

interface UIState {
  theme: Theme
  palette: Palette
  screen: ScreenId
  dockFolded: boolean
  currentUser: CurrentUser | null
  hydrated: boolean
  restoring: boolean
  setTheme: (t: Theme) => void
  toggleTheme: () => void
  setPalette: (p: Palette) => void
  setScreen: (s: ScreenId) => void
  toggleDock: () => void
  login: (user: CurrentUser) => void
  logout: () => Promise<void>
  restoreSession: () => Promise<void>
}

const SCREEN_KEY = 'supply_screen'
const USER_KEY = 'supply_user'
const THEME_KEY = 'supply_theme'
const PALETTE_KEY = 'supply_palette'
const SCREEN_IDS: ScreenId[] = ['login', 'home', 'plan', 'ren', 'chang', 'huo', 'logi', 'settings', 'expiry', 'insights', 'ops']
const THEMES: Theme[] = ['light', 'dark']
const PALETTES: Palette[] = ['classic', 'soft', 'contrast', 'accessible']

function isScreen(value: string): value is ScreenId { return SCREEN_IDS.includes(value as ScreenId) }
function isTheme(value: string): value is Theme { return THEMES.includes(value as Theme) }
function isPalette(value: string): value is Palette { return PALETTES.includes(value as Palette) }

function safeGet(key: string) {
  try { return window.localStorage?.getItem(key) || '' } catch { return '' }
}
function safeSet(key: string, value: string) {
  try { window.localStorage?.setItem(key, value) } catch { /* 隐私模式 */ }
}
function safeRemove(key: string) {
  try { window.localStorage?.removeItem(key) } catch { /* 隐私模式 */ }
}

function applyTheme(theme: Theme, palette: Palette) {
  const root = document.documentElement
  root.setAttribute('data-theme', theme)
  root.setAttribute('data-palette', palette)
}

const initialThemeValue = safeGet(THEME_KEY)
const initialPaletteValue = safeGet(PALETTE_KEY)
const initialTheme: Theme = isTheme(initialThemeValue) ? initialThemeValue : 'light'
const initialPalette: Palette = isPalette(initialPaletteValue) ? initialPaletteValue : 'classic'
if (typeof document !== 'undefined') applyTheme(initialTheme, initialPalette)

export const useUIStore = create<UIState>((set, get) => ({
  theme: initialTheme,
  palette: initialPalette,
  screen: 'login',
  dockFolded: false,
  currentUser: null,
  hydrated: false,
  restoring: false,
  login: (user) => {
    queryClient.clear()
    if (get().currentUser?.id !== user.id) useAgentStore.getState().reset()
    const cached = safeGet(SCREEN_KEY)
    const screen: ScreenId = isScreen(cached) ? cached : 'home'
    const target: ScreenId = screen === 'login' ? 'home' : screen
    safeSet(USER_KEY, JSON.stringify(user))
    safeSet(SCREEN_KEY, target)
    set({ currentUser: user, screen: target, hydrated: true })
  },
  logout: async () => {
    // 先带 token 请求服务端撤销 jti，再清本地凭证；否则无 Authorization 的请求会被 401，令牌无法撤销。
    try { await logoutRequest() } catch { /* 网络失败时仍清理本地会话 */ }
    clearToken()
    safeRemove(USER_KEY)
    safeRemove(SCREEN_KEY)
    queryClient.clear()
    useAgentStore.getState().reset()
    set({ currentUser: null, screen: 'login', hydrated: true })
  },
  restoreSession: async () => {
    if (get().hydrated || get().restoring) return
    if (!getToken()) { set({ hydrated: true, screen: 'login' }); return }
    set({ restoring: true })
    try {
      const me = await getCurrentUser<CurrentUser>()
      const cachedScreen = safeGet(SCREEN_KEY)
      const screen: ScreenId = isScreen(cachedScreen) && cachedScreen !== 'login' ? cachedScreen : 'home'
      safeSet(USER_KEY, JSON.stringify(me))
      safeSet(SCREEN_KEY, screen)
      set({ currentUser: me, screen, hydrated: true, restoring: false })
    } catch (e) {
      console.error('会话恢复失败', e)
      clearToken()
      safeRemove(USER_KEY)
      safeRemove(SCREEN_KEY)
      set({ currentUser: null, screen: 'login', hydrated: true, restoring: false })
    }
  },
  setTheme: (theme) => {
    applyTheme(theme, get().palette)
    safeSet(THEME_KEY, theme)
    set({ theme })
  },
  toggleTheme: () => {
    const theme = get().theme === 'dark' ? 'light' : 'dark'
    applyTheme(theme, get().palette)
    safeSet(THEME_KEY, theme)
    set({ theme })
  },
  setPalette: (palette) => {
    applyTheme(get().theme, palette)
    safeSet(PALETTE_KEY, palette)
    set({ palette })
  },
  setScreen: (screen) => {
    if (!isScreen(screen)) return
    safeSet(SCREEN_KEY, screen)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    set({ screen })
  },
  toggleDock: () => set((s) => ({ dockFolded: !s.dockFolded })),
}))

if (typeof window !== 'undefined') {
  window.addEventListener('auth:unauthorized', () => useUIStore.getState().logout())
}

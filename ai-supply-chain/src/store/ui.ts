import { create } from 'zustand'
import type { ScreenId } from '../types'
import { clearToken, getCurrentUser, getToken, logoutRequest } from '../api/client'
import { useAgentStore } from './agent'
import { queryClient } from '../api/queryClient'

type Theme = 'light' | 'dark'
export type Appearance = 'light' | 'dark' | 'system'
export type Density = 'comfortable' | 'compact'
export type MotionPreference = 'normal' | 'reduced'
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
  appearance: Appearance
  density: Density
  motion: MotionPreference
  palette: Palette
  screen: ScreenId
  dockFolded: boolean
  currentUser: CurrentUser | null
  hydrated: boolean
  restoring: boolean
  setTheme: (t: Theme) => void
  toggleTheme: () => void
  setAppearance: (a: Appearance) => void
  setDensity: (d: Density) => void
  setMotion: (m: MotionPreference) => void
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
const APPEARANCE_KEY = 'supply_appearance'
const DENSITY_KEY = 'supply_density'
const MOTION_KEY = 'supply_motion'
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

function systemTheme(): Theme {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch { return 'light' }
}
function resolveTheme(appearance: Appearance): Theme {
  return appearance === 'system' ? systemTheme() : appearance
}
function applyTheme(theme: Theme, palette: Palette, density?: Density, motion?: MotionPreference) {
  const root = document.documentElement
  root.setAttribute('data-theme', theme)
  root.setAttribute('data-palette', palette)
  const d = density || initialDensity
  const m = motion || initialMotion
  if (d) root.setAttribute('data-density', d)
  if (m) root.setAttribute('data-motion', m)
}

const initialThemeValue = safeGet(THEME_KEY)
const initialPaletteValue = safeGet(PALETTE_KEY)
const initialAppearanceValue = safeGet(APPEARANCE_KEY)
const initialDensityValue = safeGet(DENSITY_KEY)
const initialMotionValue = safeGet(MOTION_KEY)
const initialDensity: Density = initialDensityValue === 'compact' ? 'compact' : 'comfortable'
const initialMotion: MotionPreference = initialMotionValue === 'reduced' ? 'reduced' : 'normal'
const initialAppearance: Appearance = ['light', 'dark', 'system'].includes(initialAppearanceValue)
  ? initialAppearanceValue as Appearance
  : isTheme(initialThemeValue) ? initialThemeValue : 'light'
const initialTheme: Theme = resolveTheme(initialAppearance)
const initialPalette: Palette = isPalette(initialPaletteValue) ? initialPaletteValue : 'classic'
if (typeof document !== 'undefined') applyTheme(initialTheme, initialPalette, initialDensity, initialMotion)

export const useUIStore = create<UIState>((set, get) => ({
  theme: initialTheme,
  appearance: initialAppearance,
  density: initialDensity,
  motion: initialMotion,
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
    applyTheme(theme, get().palette, get().density, get().motion)
    safeSet(THEME_KEY, theme)
    safeSet(APPEARANCE_KEY, theme)
    set({ theme, appearance: theme })
  },
  toggleTheme: () => {
    const theme = get().theme === 'dark' ? 'light' : 'dark'
    applyTheme(theme, get().palette, get().density, get().motion)
    safeSet(THEME_KEY, theme)
    safeSet(APPEARANCE_KEY, theme)
    set({ theme, appearance: theme })
  },
  setAppearance: (appearance) => {
    const theme = resolveTheme(appearance)
    applyTheme(theme, get().palette, get().density, get().motion)
    safeSet(APPEARANCE_KEY, appearance)
    safeSet(THEME_KEY, theme)
    set({ appearance, theme })
  },
  setDensity: (density) => {
    applyTheme(get().theme, get().palette, density, get().motion)
    safeSet(DENSITY_KEY, density)
    set({ density })
  },
  setMotion: (motion) => {
    applyTheme(get().theme, get().palette, get().density, motion)
    safeSet(MOTION_KEY, motion)
    set({ motion })
  },
  setPalette: (palette) => {
    applyTheme(get().theme, palette, get().density, get().motion)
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
  try {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    media?.addEventListener?.('change', () => {
      const state = useUIStore.getState()
      if (state.appearance !== 'system') return
      const theme = systemTheme()
      applyTheme(theme, state.palette, state.density, state.motion)
      safeSet(THEME_KEY, theme)
      useUIStore.setState({ theme })
    })
  } catch { /* 环境不支持 matchMedia */ }
}

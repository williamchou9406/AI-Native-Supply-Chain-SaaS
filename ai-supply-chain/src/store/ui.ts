import { create } from 'zustand'
import type { ScreenId } from '../types'

type Theme = 'light' | 'dark'
type Palette = 'classic' | 'soft' | 'contrast' | 'accessible'
export type UserRole = '店长' | '城市经理' | '供应链计划' | '仓库主管' | '系统管理员'

export interface CurrentUser {
  name: string
  role: UserRole
  scope: string
}

interface UIState {
  theme: Theme
  palette: Palette
  screen: ScreenId
  dockFolded: boolean
  currentUser: CurrentUser | null
  setTheme: (t: Theme) => void
  toggleTheme: () => void
  setPalette: (p: Palette) => void
  setScreen: (s: ScreenId) => void
  toggleDock: () => void
  login: (user: CurrentUser) => void
  logout: () => void
}

function applyTheme(theme: Theme, palette: Palette) {
  const root = document.documentElement
  root.setAttribute('data-theme', theme)
  root.setAttribute('data-palette', palette)
}

export const useUIStore = create<UIState>((set, get) => ({
  theme: 'light',
  palette: 'classic',
  screen: 'login',
  dockFolded: false,
  currentUser: null,
  login: (user) => set({ currentUser: user, screen: 'home' }),
  logout: () => set({ currentUser: null, screen: 'login' }),
  setTheme: (theme) => {
    applyTheme(theme, get().palette)
    set({ theme })
  },
  toggleTheme: () => {
    const theme = get().theme === 'dark' ? 'light' : 'dark'
    applyTheme(theme, get().palette)
    set({ theme })
  },
  setPalette: (palette) => {
    applyTheme(get().theme, palette)
    set({ palette })
  },
  setScreen: (screen) => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
    set({ screen })
  },
  toggleDock: () => set((s) => ({ dockFolded: !s.dockFolded })),
}))

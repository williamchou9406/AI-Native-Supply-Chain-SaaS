import { lazy, Suspense, useEffect } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './api/queryClient'
import { useUIStore } from './store/ui'
import { useAgentStore } from './store/agent'
import TopBar from './components/TopBar'
import FloatingAgentHost from './components/FloatingAgentHost'
import SideDock from './components/SideDock'
import { LoadingState } from './components/ui'
import LoginPage from './pages/LoginPage'
import HomePage from './pages/HomePage'

// 首屏仅加载登录页与首页，其余页面按路由懒加载，降低初始 JS 体积。
const PlaybookPage = lazy(() => import('./pages/PlaybookPage'))
const OrganizationPage = lazy(() => import('./pages/OrganizationPage'))
const VenuePage = lazy(() => import('./pages/VenuePage'))
const GoodsPage = lazy(() => import('./pages/GoodsPage'))
const LogisticsPage = lazy(() => import('./pages/LogisticsPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const ExpiryPage = lazy(() => import('./pages/ExpiryPage'))
const InsightsPage = lazy(() => import('./pages/InsightsPage'))
const AgentOpsPage = lazy(() => import('./pages/AgentOpsPage'))

const pages = {
  login: LoginPage,
  home: HomePage,
  plan: PlaybookPage,
  ren: OrganizationPage,
  chang: VenuePage,
  huo: GoodsPage,
  logi: LogisticsPage,
  settings: SettingsPage,
  expiry: ExpiryPage,
  insights: InsightsPage,
  ops:AgentOpsPage,
}

function AppShell() {
  const screen = useUIStore((s) => s.screen)
  const hydrated = useUIStore((s) => s.hydrated)
  const restoreSession = useUIStore((s) => s.restoreSession)

  useEffect(() => { restoreSession() }, [restoreSession])

  // Agent 主动汇报在应用顶层初始化：刷新后停留在任意页面都能收到晨报/洞察，
  // 不再依赖必须先进入首页。bootstrap 内部幂等，重复调用无害。
  const currentUser = useUIStore((s) => s.currentUser)
  const bootstrapAgent = useAgentStore((s) => s.bootstrap)
  useEffect(() => {
    if (hydrated && currentUser) bootstrapAgent(currentUser.id, currentUser.name)
  }, [hydrated, currentUser, bootstrapAgent])

  if (!hydrated) return <div className="session-restoring" role="status" aria-live="polite">正在恢复你的工作会话…</div>

  // 登录页为独立全屏网页，无顶栏、无功能坞
  if (screen === 'login') return <LoginPage />

  const Page = pages[screen]
  return (
    <>
      <TopBar />
      <main className="stage">
        <div className={`screen${screen === 'home' ? '' : ' content-screen'}`} key={screen} data-screen={screen}>
          <Suspense fallback={<div className="page-loading"><LoadingState label="正在加载页面…" /></div>}>
            <Page />
          </Suspense>
        </div>
      </main>
      <SideDock />
      <FloatingAgentHost />
    </>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppShell />
    </QueryClientProvider>
  )
}

import { useEffect } from 'react'
import { useUIStore } from './store/ui'
import TopBar from './components/TopBar'
import FloatingAgentHost from './components/FloatingAgentHost'
import SideDock from './components/SideDock'
import LoginPage from './pages/LoginPage'
import HomePage from './pages/HomePage'
import PlaybookPage from './pages/PlaybookPage'
import OrganizationPage from './pages/OrganizationPage'
import VenuePage from './pages/VenuePage'
import GoodsPage from './pages/GoodsPage'
import LogisticsPage from './pages/LogisticsPage'
import SettingsPage from './pages/SettingsPage'
import ExpiryPage from './pages/ExpiryPage'
import InsightsPage from './pages/InsightsPage'
import AgentOpsPage from './pages/AgentOpsPage'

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
  ops: AgentOpsPage,
}

export default function App() {
  const screen = useUIStore((s) => s.screen)
  const hydrated = useUIStore((s) => s.hydrated)
  const restoreSession = useUIStore((s) => s.restoreSession)

  useEffect(() => { restoreSession() }, [restoreSession])

  if (!hydrated) return <div className="session-restoring">正在恢复你的工作会话…</div>

  // 登录页为独立全屏网页，无顶栏、无功能坞
  if (screen === 'login') return <LoginPage />

  const Page = pages[screen]
  return (
    <>
      <TopBar />
      <main className="stage">
        <div className="screen" key={screen}>
          <Page />
        </div>
      </main>
      <SideDock />
      <FloatingAgentHost />
    </>
  )
}

import { useUIStore } from './store/ui'
import TopBar from './components/TopBar'
import SideDock from './components/SideDock'
import LoginPage from './pages/LoginPage'
import HomePage from './pages/HomePage'
import PlaybookPage from './pages/PlaybookPage'
import OrganizationPage from './pages/OrganizationPage'
import VenuePage from './pages/VenuePage'
import GoodsPage from './pages/GoodsPage'
import LogisticsPage from './pages/LogisticsPage'
import SettingsPage from './pages/SettingsPage'

const pages = {
  login: LoginPage,
  home: HomePage,
  plan: PlaybookPage,
  ren: OrganizationPage,
  chang: VenuePage,
  huo: GoodsPage,
  logi: LogisticsPage,
  settings: SettingsPage,
}

export default function App() {
  const screen = useUIStore((s) => s.screen)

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
    </>
  )
}

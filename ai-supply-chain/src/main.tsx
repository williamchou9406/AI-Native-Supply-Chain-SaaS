import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/features.css'
import './styles/pages.css'
import './styles/orgWorkbench.css'
import './styles/agent.css'
import './styles/ui.css'
import './styles/content-layout.css'
import './styles/redesign.css'
import './styles/settings-v2.css'
import App from './App.tsx'
import ErrorBoundary from './components/ErrorBoundary'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary><App /></ErrorBoundary>
  </StrictMode>,
)

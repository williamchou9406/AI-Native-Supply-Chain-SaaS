import { Component, type ReactNode } from 'react'

interface Props { children: ReactNode }
interface State { error: Error | null }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: unknown) {
    console.error('页面渲染异常:', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="wrap" style={{ padding: '80px 30px', textAlign: 'center' }}>
          <div className="h1" style={{ marginBottom: 12 }}>页面暂时无法显示</div>
          <p className="muted" style={{ marginBottom: 24 }}>我们已记录该问题。你可以返回首页或刷新页面重试。</p>
          <button className="btn" style={{ width: 'auto', padding: '0 28px' }} onClick={() => window.location.reload()}>刷新页面</button>
          {import.meta.env.DEV && (
            <p style={{ marginTop: 24, fontSize: 11, color: 'var(--text3)', fontFamily: 'monospace' }}>
              {this.state.error.message}
            </p>
          )}
        </div>
      )
    }
    return this.props.children
  }
}

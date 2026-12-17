import { useState } from 'react'
import type { OaConnector, OaProvider, Orgguide } from '../../api/organization'
import { startConnectorAuthorization, callbackConnector, resetConnector } from '../../api/organization'
import { SectionBlock } from './DashboardDetailDrawer'

const PROVIDER_ICON: Record<OaProvider, string> = { feishu: '飞', dingtalk: '钉', wecom: '企', oss: 'O' }
const STATUS_LABEL: Record<string, string> = {
  disconnected: '待接入', authorizing: '授权中', connected: '已连接', expired: '已过期',
}

export default function OaConnectorPanel({
  connectors, guides, onChanged,
}: {
  connectors: OaConnector[]
  guides: Record<OaProvider, Orgguide>
  onChanged: () => void
}) {
  const [active, setActive] = useState<OaProvider | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const guide = active ? guides[active] : null
  const connector = active ? connectors.find((c) => c.provider === active) : null

  const begin = async (provider: OaProvider) => {
    setBusy(true); setNote('')
    try {
      const result = await startConnectorAuthorization(provider)
      setActive(provider)
      setNote(result.status === 'authorizing' ? '已进入授权中，请在下方模拟回调或重试。' : '授权流程已发起。')
      onChanged()
    } catch (e) {
      console.error('发起授权失败', e); setNote('发起授权失败，请重试。')
    } finally { setBusy(false) }
  }

  const confirm = async (provider: OaProvider, simulateError = false) => {
    setBusy(true)
    try {
      const result = await callbackConnector(provider, simulateError)
      setNote(result.connected ? '授权成功，组织数据可手动同步。' : (result.status === 'authorizing' ? '回调失败，授权仍在进行，可重试。' : '授权状态已更新。'))
      onChanged()
    } catch (e) {
      console.error('授权回调失败', e); setNote('回调处理失败，请重试。')
    } finally { setBusy(false) }
  }

  const reset = async (provider: OaProvider) => {
    setBusy(true)
    try { await resetConnector(provider); setActive(null); setNote('连接已重置。'); onChanged() }
    catch (e) { console.error('重置连接失败', e); setNote('重置失败，请重试。') }
    finally { setBusy(false) }
  }

  return (
    <SectionBlock title="第三方 OA 授权中心" icon="🔗"
      extra={<span className="st info">演示授权 · 不调用真实 API</span>}>
      <div className="org-connector-grid">
        {connectors.map((c) => (
          <div className="org-connector" key={c.provider}>
            <div className="org-connector-head">
              <span className="org-connector-icon">{PROVIDER_ICON[c.provider]}</span>
              <div><div className="cn">{guides[c.provider]?.label || c.provider}</div>
                <div className="cd">身份 + 组织 + 审批打通</div></div>
              <span className={`status ${c.status === 'connected' ? 'on' : 'off'}`}>{STATUS_LABEL[c.status] || c.status}</span>
            </div>
            {c.lastSyncAt && <div className="org-connector-sync">最近同步：{new Date(c.lastSyncAt).toLocaleString('zh-CN')}</div>}
            {c.error && <div className="org-connector-error">{c.error}</div>}
            <div className="org-connector-actions">
              <button className="org-btn primary" disabled={busy} onClick={() => begin(c.provider)}>
                {c.status === 'connected' ? '重新授权' : c.status === 'authorizing' ? '继续授权' : '发起授权'}
              </button>
              <button className="org-btn" disabled={busy} onClick={() => setActive(c.provider)}>查看接入说明</button>
              {c.status !== 'disconnected' && <button className="org-btn" disabled={busy} onClick={() => reset(c.provider)}>重置</button>}
            </div>
          </div>
        ))}
      </div>

      {active && guide && (
        <div className="org-guide">
          <div className="org-guide-head"><b>{guide.label} 官方 OAuth2 接入</b>
            <button className="org-drawer-close" onClick={() => setActive(null)} aria-label="关闭说明">✕</button></div>
          <div className="org-guide-grid">
            <div><div className="org-guide-title">所需凭据（仅存服务端引用）</div>
              {guide.credentials.map((c) => <div className="org-guide-line" key={c}>• {c}</div>)}
              <div className="org-guide-title">回调路径</div><code>{guide.callback}</code>
              <div className="org-guide-title">授权端点</div><code>{guide.authUrl}</code>
            </div>
            <div><div className="org-guide-title">授权步骤</div>
              {guide.steps.map((s, i) => <div className="org-guide-line" key={i}>{i + 1}. {s}</div>)}
              <div className="org-guide-note">{guide.note}</div>
            </div>
          </div>
          <div className="org-connector-actions">
            <button className="org-btn primary" disabled={busy} onClick={() => confirm(active)}>模拟授权成功</button>
            <button className="org-btn" disabled={busy} onClick={() => confirm(active, true)}>模拟回调失败</button>
            {connector?.status === 'authorizing' && <span className="st warn">授权中 · 可重试</span>}
          </div>
          {note && <div className="org-guide-note">{note}</div>}
        </div>
      )}
    </SectionBlock>
  )
}

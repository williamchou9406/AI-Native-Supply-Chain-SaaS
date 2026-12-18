import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Circle, ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import type { OaConnector, OaProvider, Orgguide, ConnectorStatus } from '../../api/organization'
import { startConnectorAuthorization, callbackConnector, resetConnector } from '../../api/organization'
import { SectionBlock } from './DashboardDetailDrawer'
import { Notice } from '../../components/ui'
import { useDialogA11y } from '../../hooks/useDialogA11y'

const PROVIDER_ORDER: OaProvider[] = ['feishu', 'dingtalk', 'wecom', 'oss']
const PROVIDER_ICON: Record<OaProvider, string> = { feishu: '飞', dingtalk: '钉', wecom: '企', oss: '办' }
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
  const [overlayHost, setOverlayHost] = useState<HTMLElement | null>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; kind: 'success' | 'error' | 'info' } | null>(null)
  const [statusMap, setStatusMap] = useState<Partial<Record<OaProvider, ConnectorStatus>>>({})
  const [errorMap, setErrorMap] = useState<Partial<Record<OaProvider, string>>>({})
  const guide = active ? guides[active] : null
  const flowRef = useDialogA11y(Boolean(active && guide), () => { setActive(null); setBusy(false); setNote(null) })
  useEffect(() => {
    setOverlayHost(shellRef.current?.closest('.secondary-panel') as HTMLElement | null)
  }, [])
  useEffect(() => {
    if (!overlayHost) return
    overlayHost.classList.toggle('oa-overlay-open', Boolean(active && guide))
    return () => { overlayHost.classList.remove('oa-overlay-open') }
  }, [overlayHost, active, guide])
  const connector = active ? connectors.find((c) => c.provider === active) : null
  const ordered = [...connectors].sort((a, b) => PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider))

  const effectiveStatus = (provider: OaProvider, fallback?: ConnectorStatus): ConnectorStatus =>
    statusMap[provider] || connector?.status || fallback || 'disconnected'

  const begin = async (provider: OaProvider) => {
    setActive(provider); setBusy(true); setNote(null)
    try {
      const result = await startConnectorAuthorization(provider)
      setStatusMap((prev) => ({ ...prev, [provider]: result.status }))
      setErrorMap((prev) => ({ ...prev, [provider]: '' }))
      onChanged()
    } catch (e) {
      console.error('发起授权失败', e)
      setNote({ kind: 'error', text: '发起授权失败，请稍后重试或检查登录状态。' })
    } finally { setBusy(false) }
  }

  const confirm = async (provider: OaProvider, simulateError = false) => {
    setBusy(true); setNote(null)
    try {
      const result = await callbackConnector(provider, simulateError)
      if (result.connected) {
        setStatusMap((prev) => ({ ...prev, [provider]: 'connected' }))
        setErrorMap((prev) => ({ ...prev, [provider]: '' }))
        setNote(null)
      } else {
        setStatusMap((prev) => ({ ...prev, [provider]: result.status }))
        setErrorMap((prev) => ({ ...prev, [provider]: '授权回调模拟失败，请重试。' }))
        setNote({ kind: 'error', text: '回调失败，仍停留在「授权中」。可直接再次点击「模拟授权成功」重试。' })
      }
      onChanged()
    } catch (e) {
      console.error('授权回调失败', e)
      setNote({ kind: 'error', text: '回调处理失败，请重试。' })
    } finally { setBusy(false) }
  }

  const reset = async (provider: OaProvider) => {
    setBusy(true); setNote(null)
    try {
      await resetConnector(provider)
      setStatusMap((prev) => ({ ...prev, [provider]: 'disconnected' }))
      setErrorMap((prev) => ({ ...prev, [provider]: '' }))
      setNote({ kind: 'info', text: '连接已重置。可随时重新点击「发起授权」。' })
      onChanged()
    } catch (e) {
      console.error('重置连接失败', e)
      setNote({ kind: 'error', text: '重置失败，请重试。' })
    } finally { setBusy(false) }
  }

  const close = () => { setActive(null); setBusy(false); setNote(null) }

  const activeStatus = active ? effectiveStatus(active) : 'disconnected'
  const stepOneDone = activeStatus === 'authorizing' || activeStatus === 'connected'
  const stepTwoDone = activeStatus === 'connected'
  const stepTwoCurrent = activeStatus === 'authorizing'
  const activeError = active ? (errorMap[active] || connector?.error || '') : ''

  return (
    <SectionBlock title="第三方办公系统授权中心" icon="🔗"
      extra={<span className="st info">演示授权 · 不调用真实接口</span>}>
      <div className="oa-card-shell" ref={shellRef}>
      <div className="org-connector-grid">
        {ordered.map((c) => {
          const status = effectiveStatus(c.provider, c.status)
          const error = errorMap[c.provider] || c.error
          const label = guides[c.provider]?.label || c.provider
          return (
            <div className="org-connector" key={c.provider}>
              <div className="org-connector-head">
                <span className="org-connector-icon">{PROVIDER_ICON[c.provider]}</span>
                <div><div className="cn">{label}</div>
                  <div className="cd">身份 + 组织 + 审批打通</div></div>
                <span className={`status ${status === 'connected' ? 'on' : 'off'}`}>{STATUS_LABEL[status] || status}</span>
              </div>
              {c.lastSyncAt && <div className="org-connector-sync">最近同步：{new Date(c.lastSyncAt).toLocaleString('zh-CN')}</div>}
              {error && <div className="org-connector-error">{error}</div>}
              <div className="org-connector-actions">
                <button
                  type="button"
                  className="org-btn primary"
                  disabled={busy}
                  onClick={() => status === 'disconnected' || status === 'expired' ? void begin(c.provider) : setActive(c.provider)}
                >
                  {status === 'connected' ? '查看授权' : status === 'authorizing' ? '继续授权' : '发起授权'}
                </button>
                <button type="button" className="org-btn" disabled={busy} onClick={() => { setNote(null); setActive(c.provider) }}>接入说明</button>
                {status !== 'disconnected' && <button type="button" className="org-btn" disabled={busy} onClick={() => void reset(c.provider)}>重置</button>}
              </div>
            </div>
          )
        })}
      </div>

      {overlayHost && active && guide ? createPortal(
        <div className="oa-inline-overlay" onClick={(event) => { if (event.target === event.currentTarget) close() }}>
          <div ref={flowRef} className="oa-inline-panel" role="dialog" aria-modal="false" aria-label={`${guide.label} · 授权流程`}>
          <div className="oa-flow">
            <div className="oa-flow-head">
              <div>
                <h3>{guide.label} · 授权流程</h3>
                <p>当前状态：{STATUS_LABEL[activeStatus] || activeStatus} · 演示环境仅模拟授权回调，不调用真实第三方接口</p>
              </div>
              <span className={`status ${activeStatus === 'connected' ? 'on' : 'off'}`}>{STATUS_LABEL[activeStatus] || activeStatus}</span>
            </div>

            <ol className="oa-stepper" aria-label="授权进度">
              <li className={stepOneDone ? 'done' : 'current'}>
                {stepOneDone ? <CheckCircle2 size={15} aria-hidden="true" /> : <Circle size={15} aria-hidden="true" />}
                <span>1. 发起授权</span>
              </li>
              <li className={stepTwoDone ? 'done' : stepTwoCurrent ? 'current' : ''}>
                {stepTwoDone ? <CheckCircle2 size={15} aria-hidden="true" /> : stepTwoCurrent ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <Circle size={15} aria-hidden="true" />}
                <span>2. 服务商确认（回调）</span>
              </li>
              <li className={stepTwoDone ? 'done' : ''}>
                {stepTwoDone ? <CheckCircle2 size={15} aria-hidden="true" /> : <Circle size={15} aria-hidden="true" />}
                <span>3. 连接完成</span>
              </li>
            </ol>

            {activeStatus === 'connected' ? (
              <Notice kind="success">已完成授权。下一步：关闭本窗口，在「组织同步」中选择「{guide.label}」并点击「手动同步」；如仅使用标准组织架构，可继续用组织树编辑或批量导入。</Notice>
            ) : (
              <Notice kind="info">
                {activeStatus === 'authorizing'
                  ? '授权进行中：请在真实环境中按下方步骤在服务商后台完成确认；当前演示环境请直接点击底部「模拟授权成功」完成回调。'
                  : '尚未发起授权：点击底部「发起授权」开始；演示环境不会真实跳转，发起后可模拟回调结果。'}
              </Notice>
            )}

            {activeError && <Notice kind="error">{activeError}</Notice>}

            <div className="oa-guide-grid">
              <div>
                <div className="org-guide-title">所需凭据（仅存服务端引用）</div>
                <ul className="oa-list">{guide.credentials.map((c) => <li key={c}>{c}</li>)}</ul>
                <div className="org-guide-title">回调地址</div>
                <span className="org-guide-line">系统内置回调地址，接入时自动生成，无需手工填写。</span>
                <div className="org-guide-title">授权地址</div>
                <span className="org-guide-line">由服务商开放平台提供，接入时在服务端配置。</span>
              </div>
              <div>
                <div className="org-guide-title">真实环境接入步骤</div>
                <ol className="oa-steps-list">{guide.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
                <div className="org-guide-note">{guide.note}</div>
              </div>
            </div>

            {note && <Notice kind={note.kind === 'error' ? 'error' : note.kind === 'success' ? 'success' : 'info'}>{note.text}</Notice>}

            <div className="oa-flow-actions">
              {activeStatus === 'disconnected' || activeStatus === 'expired' ? (
                <button type="button" className="org-btn primary" disabled={busy} onClick={() => void begin(active)}>
                  {busy ? '正在发起…' : '发起授权'}
                </button>
              ) : activeStatus === 'authorizing' ? (
                <>
                  <button type="button" className="org-btn primary" disabled={busy} onClick={() => void confirm(active)}>
                    {busy ? '处理中…' : '模拟授权成功'}
                  </button>
                  <button type="button" className="org-btn" disabled={busy} onClick={() => void confirm(active, true)}>模拟回调失败</button>
                </>
              ) : (
                <>
                  <button type="button" className="org-btn" disabled={busy} onClick={() => void begin(active)}>
                    <RefreshCw size={12} aria-hidden="true" /> 重新授权
                  </button>
                  <button type="button" className="org-btn" disabled={busy} onClick={() => void reset(active)}>重置连接</button>
                </>
              )}
              <span className="spacer" />
              <button type="button" className="org-btn" onClick={close}>关闭</button>
            </div>
            {activeStatus === 'connected' && (
              <div className="org-guide-note"><ExternalLink size={11} aria-hidden="true" /> 凭据仅保存服务端引用位；页面与日志都不会出现应用密钥。</div>
            )}
          </div>
          </div>
        </div>,
        overlayHost,
      ) : null}
      </div>

    </SectionBlock>
  )
}

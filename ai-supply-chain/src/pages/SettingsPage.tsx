import { useEffect, useRef, useState } from 'react'
import { Bot, Sparkles } from 'lucide-react'
import Win, { SectionHead } from '../components/Win'
import { useAgentStore } from '../store/agent'
import { useAvatarStore } from '../store/avatar'
import { AvatarCanvas } from '../features/avatar/AvatarCanvas'
import { personaOptions } from '../utils/personaCopy'
import { SectionCard } from '../components/ui'
import BrandPortalPanel from '../features/settings/BrandPortalPanel'
import IntegrationPanel from '../features/settings/IntegrationPanel'
import FirstBatchCard from '../features/settings/FirstBatchCard'
import VerificationPanel from '../features/settings/VerificationPanel'
import DisplaySettingsPanel from '../features/settings/DisplaySettingsPanel'
import { usePortalBranding } from '../features/settings/usePortalBranding'

export default function SettingsPage() {
  const setConfigOpen = useAgentStore((s) => s.setConfigOpen)
  const refreshGreeting = useAgentStore((s) => s.refreshGreeting)
  const config = useAvatarStore((s) => s.config)
  const setConfig = useAvatarStore((s) => s.setConfig)
  const saveAvatar = useAvatarStore((s) => s.save)
  const humanState = useAgentStore((s) => s.humanState)
  const branding = usePortalBranding()
  const integrationsRef = useRef<HTMLElement>(null)
  const [verifyConnectorId, setVerifyConnectorId] = useState<string | undefined>(undefined)

  useEffect(() => {
    let target = ''
    try { target = window.sessionStorage.getItem('supply_scroll_target') || '' } catch { /* ignore */ }
    if (target !== 'settings-integrations') return
    try { window.sessionStorage.removeItem('supply_scroll_target') } catch { /* ignore */ }
    const timer = window.setTimeout(() => {
      const node = integrationsRef.current || document.getElementById('settings-integrations')
      if (!node) return
      node.scrollIntoView({ behavior: 'smooth', block: 'start' })
      node.classList.add('settings-anchor-flash')
      window.setTimeout(() => node.classList.remove('settings-anchor-flash'), 1700)
    }, 80)
    return () => window.clearTimeout(timer)
  }, [])

  const openVerify = (connectorId: string) => {
    setVerifyConnectorId(connectorId)
    window.setTimeout(() => {
      document.getElementById('settings-foundation')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 40)
  }

  const moduleTitle = branding.moduleTitle || '品牌与专属门户'
  const presetLabel = config.presetId === 'navigator' ? '星际领航员' : config.presetId === 'guardian' ? '森林守护者' : config.presetId === 'amberManager' ? '琥珀店长' : config.presetId
  const assetLabel = config.assetType === 'glb' ? '三维模型' : '虚拟形象模型'
  const accessoryLabel = config.accessory === 'glowRing' ? '光环' : config.accessory === 'headset' ? '耳机' : config.accessory === 'badge' ? '徽章' : '无'
  const personaLabel = personaOptions.find((p) => p.id === config.persona)?.label || '俏皮轻快'

  return (
    <>
      <SectionHead kicker="设置 · 系统设置" title={<>按你的方式<span className="grad">定义一切</span></>} />
      <Win url="app.supply-ai.cn / settings">
        <div className="page-pad settings-stack">

          {/* 1. 数字人助理 */}
          <section className="settings-layer" aria-labelledby="settings-layer-avatar">
            <div className="settings-layer-head">
              <span className="settings-layer-no">01</span>
              <h2 id="settings-layer-avatar">数字人助理</h2>
              <p>形象、名字、主色、配饰与对话语气；设置会同步到全局悬浮入口。</p>
            </div>
            <SectionCard id="settings-avatar" title={<>数字人助理 · {config.name}</>} icon={<Bot size={15} />}
              subtitle="编辑形象、名字、主色、配饰与语音偏好，并选择智能体对话风格；设置会同步到全局悬浮入口"
              actions={<button className="btn primary" style={{ width: 'auto', height: 34, padding: '0 14px', fontSize: 12 }} onClick={() => setConfigOpen(true)}>编辑数字人</button>}>
              <div className="agent-merged-card">
                <div className="settings-avatar-row">
                  <div className="agent-settings-preview"><AvatarCanvas config={config} state={humanState} height={84} /></div>
                  <div className="agent-settings-copy">
                    <div className="agent-settings-meta" style={{ marginTop: 0 }}>
                      <span>预设：{presetLabel}</span>
                      <span>资产：{assetLabel}</span>
                      <span>配饰：{accessoryLabel}</span>
                      <span>语音：{config.voiceEnabled ? '开启' : '关闭'}</span>
                      <span>风格：{personaLabel}</span>
                    </div>
                  </div>
                </div>
                <div className="agent-style-section">
                  <div className="agent-style-head">
                    <b><Sparkles size={14} aria-hidden="true" /> 智能体对话风格</b>
                    <small>决定登录问候、任务卡说明与执行回执的语气。切换后下次登录即可感受到变化。</small>
                  </div>
                  <div className="persona-row">
                    {personaOptions.map((persona) => (
                      <button
                        key={persona.id}
                        type="button"
                        className={`persona-chip ${(config.persona || 'playful') === persona.id ? 'active' : ''}`}
                        aria-pressed={(config.persona || 'playful') === persona.id}
                        onClick={() => { setConfig({ ...config, persona: persona.id }); saveAvatar(); refreshGreeting() }}
                      >
                        <b>{persona.label}</b>
                        <small>{persona.desc}</small>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </SectionCard>
          </section>

          {/* 2. 品牌与专属门户（模块标题可配置） */}
          <section className="settings-layer" aria-labelledby="settings-layer-pages">
            <div className="settings-layer-head">
              <span className="settings-layer-no">02</span>
              <h2 id="settings-layer-pages">{moduleTitle}</h2>
              <p>支持自定义品牌、Logo、页面风格、专属网址与企业 OSS / 门户跳转入口。</p>
            </div>
            <div id="settings-portal" className="settings-layer-inner">
              <BrandPortalPanel />
            </div>
          </section>

          {/* 3. 第三方系统对接 */}
          <section className="settings-layer" aria-labelledby="settings-layer-integrations">
            <div className="settings-layer-head">
              <span className="settings-layer-no">03</span>
              <h2 id="settings-layer-integrations">第三方系统对接</h2>
            </div>
            <div ref={integrationsRef as React.RefObject<HTMLDivElement>} className="settings-layer-inner">
              <IntegrationPanel onOpenVerify={openVerify} />
            </div>
          </section>

          {/* 4. 数据底座 · 对接验收 */}
          <section className="settings-layer" aria-labelledby="settings-layer-data">
            <div className="settings-layer-head">
              <span className="settings-layer-no">04</span>
              <h2 id="settings-layer-data">数据底座 · 对接验收</h2>
            </div>
            <div id="settings-data" className="settings-layer-inner">
              <div id="settings-foundation" className="settings-foundation-stack">
                <FirstBatchCard />
                <VerificationPanel focusedConnectorId={verifyConnectorId} />
              </div>
            </div>
          </section>

          {/* 5. 页面展示（Mac 风格参数） */}
          <section className="settings-layer" aria-labelledby="settings-layer-display">
            <div className="settings-layer-head">
              <span className="settings-layer-no">05</span>
              <h2 id="settings-layer-display">页面展示</h2>
            </div>
            <div id="settings-display" className="settings-layer-inner">
              <DisplaySettingsPanel />
            </div>
          </section>
        </div>
      </Win>
    </>
  )
}

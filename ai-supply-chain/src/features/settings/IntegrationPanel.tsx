import { useCallback, useEffect, useState } from 'react'
import type { ConnectorView } from '../../api/connectors'
import { listConnectors } from '../../api/connectors'
import { Notice, SectionCard } from '../../components/ui'
import { useUIStore } from '../../store/ui'
import IntegrationWizardModal, { type WizardPrefill } from './IntegrationWizardModal'
import { DOMAIN_LABEL, INTERFACE_CATALOG, PROTOCOL_LABEL, connectorVerificationState, type CatalogItem } from './integrationCatalog'

export default function IntegrationPanel({ onOpenVerify }: { onOpenVerify?: (connectorId: string) => void }) {
  const role = useUIStore((state) => state.currentUser?.role)
  const isAdmin = role === '系统管理员'
  const [connectors, setConnectors] = useState<ConnectorView[]>([])
  const [wizard, setWizard] = useState<{
    open: boolean; connector: ConnectorView | null; prefill?: WizardPrefill; initialStep?: 'doc' | 'mapping' | 'verify'
  }>({ open: false, connector: null })

  const refresh = useCallback(async () => {
    if (!isAdmin) { setConnectors([]); return }
    try { setConnectors(await listConnectors()) } catch (error) { console.error('加载连接器失败', error) }
  }, [isAdmin])

  useEffect(() => {
    void refresh()
    const onUpdated = () => { void refresh() }
    window.addEventListener('connectors:updated', onUpdated)
    return () => window.removeEventListener('connectors:updated', onUpdated)
  }, [refresh])

  const openWizard = (connector: ConnectorView | null, input?: { prefill?: WizardPrefill; initialStep?: 'doc' | 'mapping' | 'verify' }) => {
    if (!isAdmin) return
    setWizard({
      open: true, connector,
      prefill: input?.prefill,
      initialStep: input?.initialStep || (connector ? 'mapping' : 'doc'),
    })
  }

  const notifyChanged = () => {
    window.dispatchEvent(new CustomEvent('connectors:updated'))
  }

  const connectorForItem = (item: CatalogItem) => {
    if (item.domain !== 'device') return connectors.find((connector) => connector.domain === item.domain) || null
    const byKey = connectors.find((connector) => (connector.config as { catalogKey?: string } | undefined)?.catalogKey === item.key)
    if (byKey) return byKey
    return connectors.find((connector) => connector.domain === 'device' && connector.name.includes(item.name)) || null
  }

  return (
    <div className="integration-panel">
      <SectionCard
        id="settings-integrations"
        title="系统对接总览"
        icon={<span aria-hidden="true">⇄</span>}
        subtitle="通过模型上下文协议（MCP）、标准接口（API）、开发包（SDK）等方式接入业务系统与场地设备；AI 读取接口文档，可视化完成字段对接与沙箱验收"
        actions={isAdmin ? <button type="button" className="btn primary integration-new-btn" onClick={() => openWizard(null, { prefill: { domain: 'wms', protocol: 'api' } })}>新增对接系统</button> : <span className="chip">只读 · 管理员可配置</span>}
      >
        {!isAdmin && <Notice kind="info">当前角色仅可查看系统对接目录；新增对接、字段配置与沙箱验收需由系统管理员操作。</Notice>}
        <div className="integration-hero integration-hero-clean">
          <div className="integration-hero-copy">
            <h3>把第三方系统接到同一套标准数据底座</h3>
            <p>选择下方系统开始对接：上传或粘贴第三方接口文档，AI 会转换为你读得懂的字段名称；在可视化窗口里左右拖拽完成对接，沙箱验收通过后即可持续同步。</p>
          </div>
          <div className="integration-protocols">
            {Object.entries(PROTOCOL_LABEL).filter(([key]) => key !== 'file').map(([key, label]) => (
              <span key={key}>{label}</span>
            ))}
          </div>
        </div>
      </SectionCard>

      {INTERFACE_CATALOG.map((group) => (
        <SectionCard
          key={group.key}
          title={group.title}
          icon={<span aria-hidden="true">{group.key === 'business' ? '🏢' : '📡'}</span>}
          subtitle={group.desc}
        >
          <div className={`integration-category-grid group-${group.key}`}>
            {group.items.map((item) => {
              const connector = connectorForItem(item)
              const state = connector ? connectorVerificationState(connector) : null
              return (
                <div key={item.key} className={`integration-system-card ${connector ? 'connected' : ''}`} data-domain={item.domain}>
                  <div className="integration-system-head">
                    <span className="integration-system-mark" aria-hidden="true">{item.mark}</span>
                    <div className="integration-system-title">
                      <b>{item.name}</b>
                      <small>{DOMAIN_LABEL[item.domain] || '第三方系统'} · 支持 {item.protocols.map((p) => p.toUpperCase()).join(' / ')}</small>
                    </div>
                    <span className={`status integration-status ${state ? state.tone : 'idle'}`}>{state ? state.label : isAdmin ? '未对接' : '需管理员配置'}</span>
                  </div>
                  <p>{item.desc}</p>
                  <div className="integration-system-proto">
                    {item.protocols.map((protocol) => <span key={protocol} className="chip">{PROTOCOL_LABEL[protocol]}</span>)}
                  </div>
                  {connector && (
                    <div className="integration-system-meta">
                      <span>连接器：{connector.name}</span>
                      <span>接入方式：{PROTOCOL_LABEL[connector.protocol] || connector.protocol.toUpperCase()} · {connector.environment === 'sandbox' ? '沙箱' : '生产'}</span>
                      {connector.lastSyncAt && <span>最近同步：{new Date(connector.lastSyncAt).toLocaleString('zh-CN', { hour12: false })}</span>}
                      {connector.lastError && <span className="bad">最近错误：{connector.lastError}</span>}
                    </div>
                  )}
                  <div className="integration-system-actions">
                    {!isAdmin ? (
                      <span className="chip">由系统管理员配置</span>
                    ) : connector ? (
                      <>
                        <button type="button" className="btn ghost" onClick={() => openWizard(connector, { initialStep: 'mapping' })}>字段对接</button>
                        <button type="button" className="btn primary" onClick={() => openWizard(connector, { initialStep: 'verify' })}>去验收</button>
                        {onOpenVerify && (
                          <button type="button" className="btn ghost integration-verify-jump" onClick={() => onOpenVerify(connector.id)}>验收详情</button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button" className="btn primary integration-start-btn"
                        onClick={() => openWizard(null, { prefill: { domain: item.domain, protocol: item.protocols[0], name: `${item.name}（沙箱）`, catalogKey: item.key } })}
                      >
                        开始对接
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </SectionCard>
      ))}

      {wizard.open && (
        <IntegrationWizardModal
          open={wizard.open}
          connector={wizard.connector}
          prefill={wizard.prefill}
          initialStep={wizard.initialStep}
          onClose={() => setWizard({ open: false, connector: null })}
          onChanged={notifyChanged}
        />
      )}
    </div>
  )
}

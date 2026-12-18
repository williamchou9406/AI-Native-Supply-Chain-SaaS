import { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentVerifyResult, ConnectorView, RawRecord, VerifyIssue, VerifyResult } from '../../api/connectors'
import {
  agentVerifyConnector, getConnectorRaw, listConnectors, verifyConnector,
} from '../../api/connectors'
import { api } from '../../api/client'
import { useUIStore } from '../../store/ui'
import { Notice, SectionCard } from '../../components/ui'
import VerifyResultView from './VerifyResultView'
import IntegrationWizardModal from './IntegrationWizardModal'
import { connectorVerificationState } from './integrationCatalog'

interface RecheckDiff {
  id: string; objectType: string; objectKey: string; diffType: string; status: string
  before: Record<string, unknown> | null; after: Record<string, unknown> | null
  createdAt: string; resolvedBy: string
}
interface ReceiptException {
  id: string; receiptId: string; receiptNo: string; locationId: string; locationName: string
  skuId: string; skuCode: string; skuName: string; diffType: string
  expectedQty: number; receivedQty: number; status: string; resolvedBy: string; resolvedAt: string; note: string; createdAt: string
}
const DIFF_LABEL: Record<string, string> = { added: '新增', changed: '变更', missing: '遗漏' }
const OBJECT_LABEL: Record<string, string> = { inventory: '库存', sales: '销售', inbound: '入库单', product: '商品', location: '位置', receipt: '收货' }
const EXCEPTION_ROLES = ['系统管理员', '城市经理', '仓库主管', '供应链计划']

export default function VerificationPanel({ focusedConnectorId }: { focusedConnectorId?: string }) {
  const role = useUIStore((state) => state.currentUser?.role)
  const isAdmin = role === '系统管理员'
  const canRecheck = isAdmin || role === '城市经理' || role === '供应链计划'
  const canAccess = canRecheck || role === '仓库主管'
  const canReviewExceptions = EXCEPTION_ROLES.includes(String(role))
  const [connectors, setConnectors] = useState<ConnectorView[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [result, setResult] = useState<VerifyResult | null>(null)
  const [agentResult, setAgentResult] = useState<AgentVerifyResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [raw, setRaw] = useState<RawRecord[]>([])
  const [diffs, setDiffs] = useState<RecheckDiff[]>([])
  const [exceptions, setExceptions] = useState<ReceiptException[]>([])
  const [wizard, setWizard] = useState<{ open: boolean; initialStep: 'doc' | 'mapping' | 'verify' }>({ open: false, initialStep: 'mapping' })
  const autoLoadedRef = useRef('')
  const rawDetailsRef = useRef<HTMLDetailsElement>(null)
  const requestSeqRef = useRef(0)
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId

  const refreshConnectors = useCallback(async () => {
    if (!isAdmin) return []
    try {
      const list = await listConnectors()
      setConnectors(list)
      setSelectedId((current) => current || list[0]?.id || '')
      return list
    } catch (error) { console.error('加载连接器失败', error); return [] }
  }, [isAdmin])

  const refreshDiffs = useCallback(async () => {
    if (!canRecheck) return
    try { setDiffs(await api<RecheckDiff[]>('/api/recheck/diffs?status=pending')) } catch (error) { console.error('加载复核差异失败', error) }
  }, [canRecheck])

  const refreshExceptions = useCallback(async () => {
    if (!canAccess) return
    try { setExceptions(await api<ReceiptException[]>('/api/receipt-exceptions?status=待复核')) } catch (error) { console.error('加载收货差异失败', error) }
  }, [canAccess])

  useEffect(() => {
    void refreshConnectors()
    void refreshDiffs()
    void refreshExceptions()
    const onUpdated = () => { void refreshConnectors(); void refreshDiffs(); void refreshExceptions() }
    const onScrollRecheck = () => scrollToElement('settings-recheck', 150)
    window.addEventListener('connectors:updated', onUpdated)
    window.addEventListener('foundation:scroll-recheck', onScrollRecheck)
    return () => {
      window.removeEventListener('connectors:updated', onUpdated)
      window.removeEventListener('foundation:scroll-recheck', onScrollRecheck)
    }
  }, [refreshConnectors, refreshDiffs, refreshExceptions])

  const selectedConnector = connectors.find((connector) => connector.id === selectedId) || null

  const runVerify = useCallback(async (connectorId: string, silent = false) => {
    if (!connectorId) return
    const requestId = ++requestSeqRef.current
    setBusy(true)
    if (!silent) setNotice('')
    try {
      const next = await verifyConnector(connectorId)
      if (requestId !== requestSeqRef.current || connectorId !== selectedIdRef.current) return
      setResult(next)
      setAgentResult(null)
      void refreshConnectors()
      void refreshDiffs()
      void refreshExceptions()
    } catch (error) {
      if (requestId === requestSeqRef.current && connectorId === selectedIdRef.current) {
        setNotice(`✗ 验收失败：${error instanceof Error ? error.message : '未知错误'}`)
      }
    } finally {
      if (requestId === requestSeqRef.current) setBusy(false)
    }
  }, [refreshConnectors, refreshDiffs, refreshExceptions])

  useEffect(() => {
    if (!selectedId) return
    const key = `${selectedId}`
    if (autoLoadedRef.current === key) return
    autoLoadedRef.current = key
    setResult(null)
    setAgentResult(null)
    setRaw([])
    void runVerify(selectedId, true)
  }, [selectedId, runVerify])

  useEffect(() => {
    if (!focusedConnectorId) return
    setSelectedId(focusedConnectorId)
  }, [focusedConnectorId])

  const runAgentVerify = async () => {
    const connectorId = selectedIdRef.current
    if (!connectorId) return
    const requestId = ++requestSeqRef.current
    setBusy(true)
    setNotice('')
    try {
      const next = await agentVerifyConnector(connectorId)
      if (requestId !== requestSeqRef.current || connectorId !== selectedIdRef.current) return
      setAgentResult(next)
      setResult(next.result)
      void refreshConnectors()
      void refreshDiffs()
      void refreshExceptions()
      if (next.needsHuman.length === 0) setNotice('✓ Agent 自动验收通过：无需人工处理的步骤已全部完成')
      else setNotice(`Agent 已完成 ${next.autoDone.length} 项自动处理，仍有 ${next.needsHuman.length} 项需要人工确认`)
    } catch (error) {
      if (requestId === requestSeqRef.current && connectorId === selectedIdRef.current) {
        setNotice(`✗ Agent 自动验收失败：${error instanceof Error ? error.message : '未知错误'}`)
      }
    } finally {
      if (requestId === requestSeqRef.current) setBusy(false)
    }
  }

  const scrollToElement = (id: string, offset = 110) => {
    window.setTimeout(() => {
      const node = document.getElementById(id)
      if (!node) return
      const top = node.getBoundingClientRect().top + window.scrollY - offset
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
    }, 80)
  }

  const loadRaw = async () => {
    const connectorId = selectedIdRef.current
    if (!connectorId) return
    try {
      const records = await getConnectorRaw(connectorId)
      if (connectorId !== selectedIdRef.current) return
      setRaw(records)
      window.setTimeout(() => {
        if (connectorId !== selectedIdRef.current) return
        if (rawDetailsRef.current) rawDetailsRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
        else scrollToElement('settings-recheck', 140)
      }, 120)
    } catch (error) {
      if (connectorId === selectedIdRef.current) setNotice(`✗ 加载原始记录失败：${error instanceof Error ? error.message : '未知错误'}`)
    }
  }

  const resolveException = async (id: string, decision: 'confirm' | 'reject') => {
    try {
      await api(`/api/receipt-exceptions/${encodeURIComponent(id)}/review`, { method: 'POST', body: { decision, note: '' } })
      void refreshExceptions()
      setNotice(`✓ 收货差异已${decision === 'confirm' ? '确认复核' : '驳回'}`)
    } catch (error) { setNotice(`✗ 复核失败：${error instanceof Error ? error.message : '未知错误'}`) }
  }

  const resolveDiff = async (id: string, decision: 'confirm' | 'reject') => {
    try {
      await api(`/api/recheck/diffs/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: { decision, note: '' } })
      void refreshDiffs()
      setNotice(`✓ 差异已${decision === 'confirm' ? '确认' : '驳回'}`)
    } catch (error) { setNotice(`✗ 处理失败：${error instanceof Error ? error.message : '未知错误'}`) }
  }

  const onFixIssue = (issue: VerifyIssue) => {
    const action = issue.fixAction?.type
    if (action === 'open-doc') { setWizard({ open: true, initialStep: 'doc' }); return }
    if (action === 'open-mapping') { setWizard({ open: true, initialStep: 'mapping' }); return }
    if (action === 'auto-sample' || action === 'resync') { void runAgentVerify(); return }
    if (action === 'open-raw') { void loadRaw(); return }
    if (action === 'open-recheck') {
      scrollToElement('settings-recheck', 150)
      return
    }
  }

  if (!canAccess) return null

  return (
    <div className="verification-panel">
      {isAdmin && (
        <SectionCard
          title="对接验收 · 沙箱连接器"
          icon={<span aria-hidden="true">✓</span>}
          subtitle="用沙箱同步与全量复核检验对接是否成功：失败会给出错误说明与修复指导，Agent 自动处理无需人确认的步骤"
          actions={
            <div className="verify-top-actions">
              <button type="button" className="btn ghost verify-raw-btn" onClick={() => void loadRaw()} disabled={!selectedId}>查看原始记录</button>
              <button type="button" className="btn ghost verify-run-btn" onClick={() => void runVerify(selectedId)} disabled={!selectedId || busy}>{busy ? '验收中…' : '重新验收'}</button>
              <button type="button" className="btn primary verify-agent-btn" onClick={() => void runAgentVerify()} disabled={!selectedId || busy}>
                {busy ? 'Agent 验收中…' : 'Agent 自动验收'}
              </button>
            </div>
          }
        >
          {connectors.length === 0 ? (
            <div className="verify-empty">暂无对接连接器。请先在「第三方系统对接」中开始一个系统对接。</div>
          ) : (
            <div className="verify-connector-list" role="tablist" aria-label="选择验收连接器">
              {connectors.map((connector) => {
                const state = connectorVerificationState(connector)
                return (
                  <button
                    key={connector.id} type="button" role="tab" aria-selected={selectedId === connector.id}
                    className={`verify-connector-tab ${selectedId === connector.id ? 'active' : ''}`}
                    onClick={() => setSelectedId(connector.id)}
                  >
                    <b>{connector.name}</b>
                    <small>{connector.protocol.toUpperCase()} · {connector.environment === 'sandbox' ? '沙箱' : '生产'}</small>
                    <span className={`status ${state.tone}`}>{state.label}</span>
                  </button>
                )
              })}
            </div>
          )}

          {selectedConnector && (
            <div className="verify-selected-meta">
              <span>当前验收：{selectedConnector.name}</span>
              <span>原始记录 {selectedConnector.rawCount} · 待处理 {selectedConnector.pendingCount} · 拒绝 {selectedConnector.rejectedCount}</span>
              {selectedConnector.lastSyncAt && <span>最近同步：{new Date(selectedConnector.lastSyncAt).toLocaleString('zh-CN', { hour12: false })}</span>}
              {selectedConnector.lastError && <span className="bad">最近错误：{selectedConnector.lastError}</span>}
            </div>
          )}

          {agentResult && (
            <div className="verify-agent-log" role="status">
              <div className="verify-agent-log-head">
                <b>Agent 自动验收记录</b>
                <span className="chip">自动完成 {agentResult.autoDone.length} 项</span>
                <span className="chip warn">待人工确认 {agentResult.needsHuman.length} 项</span>
              </div>
              {agentResult.autoDone.length > 0 ? (
                <ul>{agentResult.autoDone.map((item, index) => <li key={index}>✓ {item}</li>)}</ul>
              ) : <p>本次没有可自动完成的事项。</p>}
              {agentResult.needsHuman.length > 0 && (
                <p className="verify-agent-human">仍需人工处理：{agentResult.needsHuman.map((issue) => issue.title).join('；')}。Agent 不会替你做歧义映射、值字典确认或业务数据确认。</p>
              )}
            </div>
          )}

          <VerifyResultView result={result} busy={busy} onFix={onFixIssue} onRetry={() => void runVerify(selectedId)} />
          {notice && <div className="verify-notice"><Notice kind="info">{notice}</Notice></div>}

          {raw.length > 0 && (
            <details ref={rawDetailsRef} id="settings-raw-records" className="verify-raw-details" open>
              <summary>原始记录（{raw.length}）· 第三方原始字段仅存在于此</summary>
              <div className="verify-raw-list">
                {raw.slice(0, 30).map((record) => (
                  <div key={record.id} className="verify-raw-row">
                    <b>{OBJECT_LABEL[record.objectType] || record.objectType}</b>
                    <span>{record.eventId}</span>
                    <span className={`verify-raw-status ${record.status}`}>{record.status === 'processed' ? '已处理' : record.status === 'rejected' ? '已拒绝' : record.status === 'failed' ? '失败' : '待处理'}</span>
                    {record.error && <span className="bad">{record.error}</span>}
                    <code>{record.payload}</code>
                  </div>
                ))}
              </div>
            </details>
          )}
        </SectionCard>
      )}

      <SectionCard
        id="settings-receipt-exceptions"
        title={`收货差异待复核（${exceptions.length}）`}
        icon={<span aria-hidden="true">⚑</span>}
        subtitle="第三方系统同步产生的短收、多收、错货、破损异常，由有权限人员复核关单"
      >
        {exceptions.length === 0 ? (
          <div className="verify-empty">暂无待复核收货差异。</div>
        ) : (
          <div className="verify-diff-list">
            {exceptions.slice(0, 30).map((item) => (
              <div key={item.id} className="verify-diff-row">
                <span className="chip">{item.diffType}</span>
                <code>{item.receiptNo}</code>
                <span>{item.locationName} · {item.skuName || item.skuCode}</span>
                <span>应收 {item.expectedQty} / 实收 {item.receivedQty}</span>
                {canReviewExceptions ? (
                  <>
                    <button type="button" className="btn ghost" onClick={() => void resolveException(item.id, 'confirm')}>确认复核</button>
                    <button type="button" className="btn ghost" onClick={() => void resolveException(item.id, 'reject')}>驳回</button>
                  </>
                ) : <span className="chip">待有权限人员复核</span>}
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {canRecheck && (
      <SectionCard
        id="settings-recheck"
        title={`每日全量复核 · 待确认差异（${diffs.length}）`}
        icon={<span aria-hidden="true">⇅</span>}
        subtitle="全量复核只把差异送入人工确认队列，不自动覆盖标准对象；Agent 自动验收不会替你处理业务数据差异"
        actions={isAdmin ? (
          <button type="button" className="btn ghost verify-recheck-btn" onClick={() => void runVerify(selectedId)} disabled={!selectedId || busy}>运行验收并复核</button>
        ) : undefined}
      >
        {diffs.length === 0 ? (
          <div className="verify-empty">暂无待确认差异。每次对接验收会自动生成复核基线并列出差异供人工确认或驳回。</div>
        ) : (
          <div className="verify-diff-list">
            {diffs.slice(0, 30).map((diff) => (
              <div key={diff.id} className="verify-diff-row">
                <span className="chip">{OBJECT_LABEL[diff.objectType] || diff.objectType}</span>
                <code>{diff.objectKey}</code>
                <b>{DIFF_LABEL[diff.diffType] || diff.diffType}</b>
                <span className="verify-diff-json">{JSON.stringify(diff.after ?? diff.before ?? {})}</span>
                <button type="button" className="btn ghost" onClick={() => void resolveDiff(diff.id, 'confirm')}>确认</button>
                <button type="button" className="btn ghost" onClick={() => void resolveDiff(diff.id, 'reject')}>驳回</button>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
      )}

      {wizard.open && selectedConnector && (
        <IntegrationWizardModal
          open={wizard.open}
          connector={selectedConnector}
          initialStep={wizard.initialStep}
          onClose={() => { setWizard({ open: false, initialStep: 'mapping' }); void refreshConnectors() }}
          onChanged={() => { window.dispatchEvent(new CustomEvent('connectors:updated')) }}
        />
      )}
    </div>
  )
}

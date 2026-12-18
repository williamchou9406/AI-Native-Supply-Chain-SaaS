import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ExternalField, ParsedApiDoc, VerifyIssue, VerifyResult, AgentVerifyResult, RawRecord } from '../../api/connectors'
import {
  agentVerifyConnector, createConnector, getConnectorDoc, getConnectorMeta, getConnectorMappings, getConnectorRaw,
  parseApiDoc, saveConnectorDoc, verifyConnector, type ConnectorMeta, type ConnectorView, type MappingBundle,
} from '../../api/connectors'
import MappingCanvas from './MappingCanvas'
import VerifyResultView from './VerifyResultView'
import { DOMAIN_DEFAULT_OBJECT, DOMAIN_LABEL } from './integrationCatalog'

const DOMAIN_VENDOR: Record<string, string> = {
  wms: 'wms-a', pos: 'pos-a', tms: 'tms-a', erp: 'erp-new', device: 'device-new', payment: 'payment-new',
}

const SAMPLE_DOCS: Record<string, string> = {
  wms: `# 仓储系统开放接口文档（示例）
POST /openapi/v1/inventory/sync 库存快照同步
- snap_date  string  必填  快照日期  示例: 2026-01-01
- loc_code   string  必填  仓库编码  示例: SEED-4
- item_no    string  必填  商品编码  示例: SKU-88213
- lot        string  必填  批次号  示例: LOT-001
- mfg_date   string  选填  生产日期  示例: 2025-12-01
- exp_date   string  必填  到期日  示例: 2027-06-01
- qty_on_hand number 必填  在手数量  示例: 25
- uom        string  必填  单位  示例: 件
- state      string  必填  库存状态  示例: 可售
- bin        string  选填  库位  示例: A-01`,
  pos: `# 收银系统销售流水接口（示例）
POST /openapi/v1/sales/daily 销售日报同步
- biz_date    string  必填  销售日期  示例: 2026-01-05
- store_id    string  必填  门店编码  示例: SEED-1
- sku_code    string  必填  商品编码  示例: SKU-88213
- sold_qty    number  必填  销售数量  示例: 6
- sold_amount number  选填  销售金额  示例: 128.00
- uom         string  选填  单位  示例: 件
- doc_kind    string  必填  记录类型  示例: 销售`,
  tms: `# 运输系统运单接口（示例）
POST /openapi/v1/waybill/sync 单据同步
- waybill_no   string 必填 单据号 示例: PO-20260105-01
- order_kind   string 必填 单据类型 示例: 采购单
- from_party   string 必填 供应商或来源仓 示例: 华东食品供应商
- sku_code     string 必填 商品编码 示例: SKU-88213
- ordered_qty  number 必填 订购数量 示例: 120
- uom          string 选填 单位 示例: 件
- order_date   string 必填 下单日期 示例: 2026-01-04
- eta_date     string 必填 预计到货日 示例: 2026-01-08
- ship_status  string 必填 状态 示例: 在途`,
  device: `# 智能视觉设备识别接口（示例）
POST /device/v1/shelf/recognition 货架识别回传
- snap_date     string 必填 快照日期 示例: 2026-01-05
- loc_code      string 必填 位置编码 示例: SEED-1
- item_no       string 必填 商品编码 示例: SKU-88213
- lot           string 必填 批次号 示例: LOT-001
- exp_date      string 必填 到期日 示例: 2027-06-01
- qty_on_hand   number 必填 识别数量 示例: 12
- uom           string 必填 单位 示例: 件
- state         string 必填 库存状态 示例: 可售
- bin           string 选填 货架编码 示例: A-01`,
  erp: `# 企业资源系统商品主数据接口（示例）
POST /erp/v1/products/sync 商品主数据同步
- sku_code       string 必填 内部商品编码 示例: SKU-88213
- name           string 必填 商品名称 示例: 示例商品
- category       string 必填 品类 示例: 其他
- brand          string 选填 品牌 示例: 示例品牌
- purchase_unit  string 必填 采购单位 示例: 箱
- storage_unit   string 必填 仓储单位 示例: 件
- sales_unit     string 必填 销售单位 示例: 件
- conversion     string 必填 包装换算 示例: 1 箱=10 件
- shelf_life_days number 选填 保质期天 示例: 180
- temp_zone      string 必填 温区 示例: 常温
- supplier       string 选填 供应商 示例: 示例供应商`,
  payment: `# 支付结算对账接口（示例）
POST /payment/v1/sales/daily 交易流水同步
- biz_date    string 必填 销售日期 示例: 2026-01-05
- store_id    string 必填 门店编码 示例: SEED-1
- sku_code    string 必填 商品编码 示例: SKU-88213
- sold_qty    number 必填 销售数量 示例: 6
- sold_amount number 选填 销售金额 示例: 128.00
- uom         string 选填 单位 示例: 件
- doc_kind    string 必填 记录类型 示例: 销售`,
}

export interface WizardPrefill { domain?: string; protocol?: string; name?: string; catalogKey?: string }

export default function IntegrationWizardModal({
  open, connector, prefill, initialStep = 'doc', onClose, onChanged,
}: {
  open: boolean
  connector: ConnectorView | null
  prefill?: WizardPrefill
  initialStep?: 'doc' | 'mapping' | 'verify'
  onClose: () => void
  onChanged: () => void
}) {
  const [meta, setMeta] = useState<ConnectorMeta | null>(null)
  const [activeConnector, setActiveConnector] = useState<ConnectorView | null>(connector)
  const [step, setStep] = useState<'doc' | 'mapping' | 'verify'>(initialStep)
  const [form, setForm] = useState({
    name: prefill?.name || '', domain: prefill?.domain || 'wms',
    protocol: prefill?.protocol || 'api', environment: 'sandbox',
  })
  const [docText, setDocText] = useState('')
  const [docSourceName, setDocSourceName] = useState('')
  const [parsedDoc, setParsedDoc] = useState<ParsedApiDoc | null>(null)
  const [docSaved, setDocSaved] = useState(false)
  const [objectType, setObjectType] = useState(DOMAIN_DEFAULT_OBJECT[prefill?.domain || 'wms'] || 'inventory')
  const [bundle, setBundle] = useState<MappingBundle | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null)
  const [agentResult, setAgentResult] = useState<AgentVerifyResult | null>(null)
  const [docVersion, setDocVersion] = useState(0)
  const [rawRecords, setRawRecords] = useState<RawRecord[]>([])
  const fileRef = useRef<HTMLInputElement>(null)
  const connectorRef = useRef(connector)
  connectorRef.current = connector
  const prefillRef = useRef(prefill)
  prefillRef.current = prefill
  const initialStepRef = useRef(initialStep)
  initialStepRef.current = initialStep
  const catalogKeyRef = useRef(prefill?.catalogKey)
  const connectorId = connector?.id || ''
  const prefillDomain = prefill?.domain
  const prefillName = prefill?.name
  const prefillProtocol = prefill?.protocol
  const prefillCatalogKey = prefill?.catalogKey

  const resetFromProps = useCallback(async () => {
    // 只依赖连接器 ID：父面板刷新列表产生新对象引用时不重置向导当前步骤与验收结果。
    const currentConnector = connectorRef.current
    const currentPrefill = prefillRef.current
    const currentInitialStep = initialStepRef.current
    catalogKeyRef.current = currentPrefill?.catalogKey
    const initialDomain = currentConnector?.domain || currentPrefill?.domain || 'wms'
    setActiveConnector(currentConnector)
    setStep(currentInitialStep)
    setForm({
      name: currentConnector?.name || currentPrefill?.name || '',
      domain: initialDomain,
      protocol: currentConnector?.protocol || currentPrefill?.protocol || 'api',
      environment: currentConnector?.environment || 'sandbox',
    })
    setDocText('')
    setDocSourceName('')
    setDocSaved(false)
    setParsedDoc(null)
    setBundle(null)
    setNotice('')
    setVerifyResult(null)
    setAgentResult(null)
    setRawRecords([])
    setObjectType(DOMAIN_DEFAULT_OBJECT[initialDomain] || 'inventory')
    try { setMeta(await getConnectorMeta()) } catch (error) { console.error('加载对接元数据失败', error) }
    if (currentConnector) {
      try {
        const [docRes, mappings] = await Promise.all([getConnectorDoc(currentConnector.id), getConnectorMappings(currentConnector.id)])
        if (docRes.doc) {
          setParsedDoc(docRes.doc)
          setDocSaved(docRes.saved)
          setObjectType(docRes.doc.suggestedObjectType || DOMAIN_DEFAULT_OBJECT[initialDomain] || 'inventory')
          setDocVersion((value) => value + 1)
        }
        setBundle(mappings)
      } catch (error) {
        console.error('加载连接器文档与映射失败', error)
      }
    }
  }, [])

  useEffect(() => {
    if (!open) return
    void resetFromProps()
  }, [open, connectorId, initialStep, prefillDomain, prefillName, prefillProtocol, prefillCatalogKey, resetFromProps])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const refreshConnector = useCallback(async (id: string) => {
    try {
      const docRes = await getConnectorDoc(id)
      setBundle(await getConnectorMappings(id))
      if (docRes.doc && !parsedDoc) setParsedDoc(docRes.doc)
    } catch (error) { console.error('刷新对接数据失败', error) }
  }, [parsedDoc])

  const loadFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const text = await file.text()
      setDocText(text)
      setDocSourceName(file.name)
      setNotice(`已读取文档「${file.name}」，点击「AI 识别接口字段」即可转换为可读字段`)
    } catch { setNotice('文件读取失败，请改用粘贴文本方式') }
  }

  const parseAndMaybeSave = async (forExisting: boolean) => {
    if (!docText.trim()) { setNotice('请先粘贴接口文档内容，或点击「填入示例文档」'); return }
    setBusy(true)
    setNotice('')
    try {
      const parsed = await parseApiDoc({
        text: docText, sourceName: docSourceName || undefined,
        title: docSourceName ? docSourceName.replace(/\.[^.]+$/, '') : undefined,
      })
      let doc = parsed
      if (forExisting && activeConnector) {
        doc = await saveConnectorDoc(activeConnector.id, { ...parsed, sourceName: docSourceName || '粘贴文档' })
        setDocSaved(true)
      }
      setParsedDoc(doc)
      if (doc.suggestedObjectType) setObjectType(doc.suggestedObjectType)
      setDocVersion((value) => value + 1)
      setNotice(`✓ AI 助手已识别 ${doc.fields.length} 个字段，并转换为可读中文名称`)
    } catch (error) {
      setNotice(`✗ ${error instanceof Error ? error.message : '接口文档识别失败'}`)
    } finally {
      setBusy(false)
    }
  }

  const createAndContinue = async () => {
    if (!form.name.trim()) { setNotice('请填写对接系统名称'); return }
    setBusy(true)
    setNotice('')
    try {
      let doc = parsedDoc
      if (!doc && docText.trim()) {
        doc = await parseApiDoc({ text: docText, sourceName: docSourceName || undefined })
        setParsedDoc(doc)
        if (doc.suggestedObjectType) setObjectType(doc.suggestedObjectType)
      }
      const created = await createConnector({
        name: form.name.trim(), domain: form.domain, vendor: DOMAIN_VENDOR[form.domain] || `${form.domain}-custom`,
        protocol: form.protocol, environment: form.environment,
        config: catalogKeyRef.current ? { catalogKey: catalogKeyRef.current } : {},
      })
      if (doc) {
        const saved = await saveConnectorDoc(created.id, { ...doc, sourceName: docSourceName || '粘贴文档' })
        setDocSaved(true)
        setParsedDoc(saved)
      }
      setActiveConnector(created)
      setBundle(await getConnectorMappings(created.id))
      setDocVersion((value) => value + 1)
      onChanged()
      setStep('mapping')
    } catch (error) {
      setNotice(`✗ 创建对接失败：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      setBusy(false)
    }
  }

  const saveDoc = async () => {
    if (!activeConnector) return
    if (!parsedDoc) { setNotice('请先点击「AI 识别接口字段」'); return }
    setBusy(true)
    try {
      const saved = await saveConnectorDoc(activeConnector.id, {
        ...parsedDoc,
        title: docText.trim() ? parsedDoc.title : parsedDoc.title,
        sourceName: docSourceName || '粘贴文档',
      })
      setParsedDoc(saved)
      setDocSaved(true)
      setNotice('✓ 接口文档字段已保存')
      onChanged()
    } catch (error) {
      setNotice(`✗ 保存失败：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      setBusy(false)
    }
  }

  const runVerify = async () => {
    if (!activeConnector) return
    setBusy(true)
    setStep('verify')
    setNotice('')
    try {
      setVerifyResult(await verifyConnector(activeConnector.id))
      onChanged()
    } catch (error) {
      setNotice(`✗ 验收失败：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      setBusy(false)
    }
  }

  const runAgentVerify = async () => {
    if (!activeConnector) return
    setBusy(true)
    setStep('verify')
    setNotice('')
    try {
      const result = await agentVerifyConnector(activeConnector.id)
      setAgentResult(result)
      setVerifyResult(result.result)
      await refreshConnector(activeConnector.id)
      onChanged()
      setDocVersion((value) => value + 1)
    } catch (error) {
      setNotice(`✗ Agent 自动验收失败：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      setBusy(false)
    }
  }

  const loadRawRecords = async () => {
    if (!activeConnector) return
    try {
      setRawRecords(await getConnectorRaw(activeConnector.id))
    } catch (error) {
      setNotice(`✗ 加载原始记录失败：${error instanceof Error ? error.message : '未知错误'}`)
    }
  }

  const onFixIssue = (issue: VerifyIssue) => {
    const action = issue.fixAction?.type
    if (action === 'open-doc') { setStep('doc'); return }
    if (action === 'open-mapping') { setStep('mapping'); return }
    if (action === 'open-recheck') {
      onClose()
      window.dispatchEvent(new CustomEvent('foundation:scroll-recheck'))
      return
    }
    if (action === 'auto-sample') { void runAgentVerify(); return }
    if (action === 'resync') { void runVerify(); return }
    if (action === 'open-raw') { void loadRawRecords(); return }
  }

  const objectMeta = useMemo(() => meta?.objectTypes.find((item) => item.type === objectType) || null, [meta, objectType])
  const externalFields = useMemo<ExternalField[]>(() => {
    if (!parsedDoc) return []
    const scoped = parsedDoc.fields.filter((field) => !field.objectType || field.objectType === objectType)
    return (scoped.length ? scoped : parsedDoc.fields).map((field) => ({ ...field, objectType }))
  }, [parsedDoc, objectType])
  const initialDraft = useMemo(() => (bundle?.fieldMappings || [])
    .filter((row) => row.objectType === objectType)
    .map((row) => ({
      externalField: row.externalField, internalField: row.internalField,
      transform: row.transform || 'direct', transformConfig: row.transformConfig || {},
    })), [bundle, objectType])

  if (!open) return null

  const isNew = !activeConnector
  const stepIndex = step === 'doc' ? 0 : step === 'mapping' ? 1 : 2

  return (
    <div className="wizard-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="wizard-modal" role="dialog" aria-modal="true" aria-label="第三方系统对接向导">
        <div className="wizard-head">
          <div>
            <span className="wizard-eyebrow">第三方系统对接 · 可视化低代码</span>
            <h2>{activeConnector ? activeConnector.name : '新建系统对接'}</h2>
          </div>
          <div className="wizard-steps" aria-label="对接步骤">
            {[
              { key: 'doc', label: '① 接口文档识别' },
              { key: 'mapping', label: '② 字段可视化对接' },
              { key: 'verify', label: '③ 沙箱验收' },
            ].map((item, index) => (
              <button
                key={item.key} type="button"
                className={`wizard-step ${step === item.key ? 'active' : ''} ${index < stepIndex ? 'done' : ''}`}
                onClick={() => {
                  if (item.key === 'doc') setStep('doc')
                  else if (item.key === 'mapping' && activeConnector) setStep('mapping')
                  else if (item.key === 'verify' && activeConnector) void runVerify()
                }}
                disabled={item.key !== 'doc' && !activeConnector}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button type="button" className="wizard-close" aria-label="关闭对接向导" onClick={onClose}>×</button>
        </div>

        <div className="wizard-body">
          {step === 'doc' && (
            <div className="wizard-doc-step">
              <div className="wizard-section">
                <h3>对接系统信息</h3>
                <div className="wizard-form-grid">
                  <label>
                    <span>系统名称</span>
                    <input
                      aria-label="对接系统名称" value={form.name} disabled={!isNew}
                      placeholder="例如：仓储管理系统（沙箱）"
                      onChange={(event) => setForm({ ...form, name: event.target.value })}
                    />
                  </label>
                  <label>
                    <span>系统类别</span>
                    <select aria-label="系统类别" value={form.domain} disabled={!isNew} onChange={(event) => setForm({ ...form, domain: event.target.value })}>
                      {['wms', 'pos', 'tms', 'erp', 'device', 'payment'].map((domain) => (
                        <option key={domain} value={domain}>{DOMAIN_LABEL[domain]}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>接入方式</span>
                    <select aria-label="接入方式" value={form.protocol} disabled={!isNew} onChange={(event) => setForm({ ...form, protocol: event.target.value })}>
                      {(meta?.protocols || [{ value: 'api', label: '标准接口（API）' }]).map((protocol) => (
                        <option key={protocol.value} value={protocol.value}>{protocol.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>接入环境</span>
                    <select aria-label="接入环境" value={form.environment} disabled={!isNew} onChange={(event) => setForm({ ...form, environment: event.target.value })}>
                      <option value="sandbox">沙箱环境（推荐先验收）</option>
                      <option value="production">生产环境</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="wizard-section">
                <div className="wizard-section-head">
                  <div>
                    <h3>AI 读取第三方接口文档</h3>
                    <p>粘贴接口文档或上传文档文件，AI 会把难懂的接口字段转换为可读、可识别、可使用的字段名称。</p>
                  </div>
                  <div className="wizard-doc-actions">
                    <button type="button" className="btn ghost" onClick={() => setDocText(SAMPLE_DOCS[form.domain] || SAMPLE_DOCS.wms)}>填入示例文档</button>
                    <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()}>上传文档文件</button>
                    <input
                      ref={fileRef} type="file" accept=".json,.txt,.md,.yaml,.yml,.openapi" hidden aria-label="上传接口文档文件"
                      onChange={(event) => { void loadFile(event.target.files?.[0]); event.target.value = '' }}
                    />
                  </div>
                </div>
                <textarea
                  className="wizard-doc-textarea" aria-label="接口文档内容" rows={8}
                  placeholder="粘贴 OpenAPI / Swagger JSON、接口文档文本，或点击上方「填入示例文档」"
                  value={docText} onChange={(event) => setDocText(event.target.value)}
                />
                <div className="wizard-doc-buttons">
                  <button type="button" className="btn primary wizard-parse-btn" onClick={() => void parseAndMaybeSave(!isNew)} disabled={busy}>
                    {busy ? 'AI 识别中…' : 'AI 识别接口字段'}
                  </button>
                  {!isNew && parsedDoc && (
                    <button type="button" className="btn ghost wizard-save-doc-btn" onClick={() => void saveDoc()} disabled={busy || docSaved}>
                      {docSaved ? '文档字段已保存' : '保存接口文档字段'}
                    </button>
                  )}
                </div>
              </div>

              {parsedDoc && (
                <div className="wizard-doc-result">
                  <div className="wizard-doc-result-head">
                    <b>{parsedDoc.title}</b>
                    <span className="chip">共 {parsedDoc.fields.length} 个字段 · 建议对象：{meta?.objectTypes.find((item) => item.type === parsedDoc.suggestedObjectType)?.label || parsedDoc.suggestedObjectType}</span>
                    {docSaved && <span className="chip ok">已保存</span>}
                  </div>
                  <div className="wizard-field-grid">
                    {parsedDoc.fields.map((field) => (
                      <div key={field.rawName} className="wizard-field-card">
                        <div className="wizard-field-title">
                          <b>{field.label}</b>
                          {field.required && <span className="mapping-required">必填</span>}
                          <span className="mapping-type">{field.type}</span>
                        </div>
                        <small>接口字段：{field.rawName}</small>
                        {field.example && <small>示例值：{field.example}</small>}
                        {field.description && <p>{field.description}</p>}
                      </div>
                    ))}
                  </div>
                  {parsedDoc.endpoints.length > 0 && <div className="wizard-endpoints">接口端点：{parsedDoc.endpoints.join(' · ')}</div>}
                </div>
              )}

              {!isNew && parsedDoc && (
                <div className="wizard-next-row">
                  <button type="button" className="btn primary wizard-to-mapping-btn" onClick={() => setStep('mapping')}>下一步：字段可视化对接</button>
                </div>
              )}
            </div>
          )}

          {step === 'mapping' && activeConnector && meta && objectMeta && (
            <div className="wizard-mapping-step">
              <div className="wizard-object-tabs" role="tablist" aria-label="标准对象切换">
                {meta.objectTypes.map((item) => (
                  <button
                    key={item.type} type="button" role="tab" aria-selected={objectType === item.type}
                    className={`wizard-object-tab ${objectType === item.type ? 'active' : ''}`}
                    onClick={() => setObjectType(item.type)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {externalFields.length === 0 && (
                <div className="wizard-empty-doc">
                  还没有识别第三方接口字段。<button type="button" className="btn ghost" onClick={() => setStep('doc')}>返回识别接口文档</button>
                </div>
              )}
              <MappingCanvas
                key={`${activeConnector.id}-${objectType}-${docVersion}`}
                connector={activeConnector}
                objectType={objectType}
                objectMeta={objectMeta}
                transforms={meta.transforms}
                externalFields={externalFields}
                initialDraft={initialDraft}
                savedValueMappings={bundle?.valueMappings || []}
                bindings={bundle?.bindings || []}
                onSaved={() => { void refreshConnector(activeConnector.id); onChanged() }}
                onBindingsChanged={() => { void refreshConnector(activeConnector.id) }}
              />
              <div className="wizard-next-row">
                <button type="button" className="btn ghost" onClick={() => setStep('doc')}>上一步：接口文档</button>
                <button type="button" className="btn primary wizard-to-verify-btn" onClick={() => void runVerify()} disabled={busy}>
                  {busy ? '验收中…' : '下一步：沙箱验收'}
                </button>
              </div>
            </div>
          )}

          {step === 'verify' && activeConnector && (
            <div className="wizard-verify-step">
              <div className="wizard-verify-head">
                <div>
                  <h3>沙箱验收 · {activeConnector.name}</h3>
                  <p>通过沙箱同步与全量复核验证对接是否成功；失败项会给出错误说明与修复指导，Agent 可自动处理无需人确认的步骤。</p>
                </div>
                <div className="wizard-verify-actions">
                  <button type="button" className="btn ghost" onClick={() => setStep('mapping')}>返回字段对接</button>
                  <button type="button" className="btn ghost wizard-verify-run-btn" onClick={() => void runVerify()} disabled={busy}>重新验收</button>
                  <button type="button" className="btn primary wizard-agent-btn" onClick={() => void runAgentVerify()} disabled={busy}>
                    {busy ? 'Agent 验收中…' : 'Agent 自动验收'}
                  </button>
                </div>
              </div>
              {agentResult && (
                <div className="wizard-agent-log">
                  <b>Agent 自动完成 {agentResult.autoDone.length} 项</b>
                  {agentResult.autoDone.length > 0 && (
                    <ul>{agentResult.autoDone.map((item, index) => <li key={index}>✓ {item}</li>)}</ul>
                  )}
                  {agentResult.needsHuman.length > 0 && (
                    <p>仍需人工确认 {agentResult.needsHuman.length} 项（见下方错误与修复指导）。</p>
                  )}
                </div>
              )}
              <VerifyResultView result={verifyResult} busy={busy} onFix={onFixIssue} onRetry={() => void runVerify()} />
              {rawRecords.length > 0 && (
                <div className="verify-raw-details wizard-raw-details" role="region" aria-label="原始记录">
                  <b>原始记录（{rawRecords.length}）</b>
                  <div className="verify-raw-list">
                    {rawRecords.slice(0, 30).map((record) => (
                      <div key={record.id} className="verify-raw-row">
                        <span>{record.objectType}</span>
                        <span>{record.eventId}</span>
                        <span className={`verify-raw-status ${record.status}`}>{record.status === 'processed' ? '已处理' : record.status === 'rejected' ? '已拒绝' : record.status === 'failed' ? '失败' : '待处理'}</span>
                        {record.error && <span className="bad">{record.error}</span>}
                        <code>{record.payload}</code>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="wizard-next-row">
                <button type="button" className="btn primary" onClick={() => { onChanged(); onClose() }}>完成</button>
              </div>
            </div>
          )}

          {notice && <div className={`wizard-notice ${notice.startsWith('✗') ? 'bad' : ''}`} role="status">{notice}</div>}
        </div>

        <div className="wizard-foot">
          <div className="wizard-foot-info">
            {activeConnector ? `${DOMAIN_LABEL[activeConnector.domain] || '第三方系统'} · ${activeConnector.protocol.toUpperCase()} · ${activeConnector.environment === 'sandbox' ? '沙箱' : '生产'}` : '填写系统信息并识别接口文档后即可进入可视化字段对接'}
          </div>
          <div className="wizard-foot-actions">
            {step === 'doc' && isNew && (
              <button type="button" className="btn primary wizard-create-btn" onClick={() => void createAndContinue()} disabled={busy}>
                {busy ? '创建中…' : '创建对接并进入字段对接'}
              </button>
            )}
            {step === 'doc' && !isNew && (!parsedDoc || docSaved) && (
              <button type="button" className="btn ghost" onClick={() => setStep('mapping')}>跳过文档，直接对接字段</button>
            )}
            <button type="button" className="btn ghost" onClick={onClose}>关闭</button>
          </div>
        </div>
      </div>
    </div>
  )
}

import { useRef, useState } from 'react'
import { ChevronDown, Database, FileSpreadsheet, ScrollText, PlugZap, Upload, Download } from 'lucide-react'
import type {
  OaConnector, OaProvider, Orgguide, OrgNode, OrgImportResult, OrgImportPreview,
  PermissionImportRow, PermissionMatrixPreview, PermissionMatrixImportResult,
} from '../../api/organization'
import {
  importOrgExcel, previewOrgExcel, downloadOrgTemplate, exportOrgData,
  downloadPermissionTemplate, previewPermissionImport, applyPermissionImport,
} from '../../api/organization'
import OaConnectorPanel from './OaConnectorPanel'
import OrgSyncPanel from './OrgSyncPanel'
import { exportOrgRowsExcel, importPermissionExcel, saveBlobAsFile } from './organizationExcel'
import { Notice } from '../../components/ui'

interface Props {
  connectors: OaConnector[]
  guides: Record<OaProvider, Orgguide>
  orgNodes: OrgNode[]
  memberCount: number
  onChanged: () => void
  onNotice: (message: string, kind?: 'error') => void
}

/** 次级折叠入口：办公系统授权、组织同步、批量导入导出与审计摘要。 */
export default function OrganizationSecondaryPanel(props: Props) {
  const [open, setOpen] = useState<string | null>(null)
  const [orgFile, setOrgFile] = useState<File | null>(null)
  const [orgPreview, setOrgPreview] = useState<OrgImportPreview | null>(null)
  const [orgResult, setOrgResult] = useState<OrgImportResult | null>(null)
  const [orgBusy, setOrgBusy] = useState(false)
  const [permRows, setPermRows] = useState<PermissionImportRow[] | null>(null)
  const [permFileName, setPermFileName] = useState('')
  const [permPreview, setPermPreview] = useState<PermissionMatrixPreview | null>(null)
  const [permResult, setPermResult] = useState<PermissionMatrixImportResult | null>(null)
  const [permBusy, setPermBusy] = useState(false)
  const orgInputRef = useRef<HTMLInputElement>(null)
  const permInputRef = useRef<HTMLInputElement>(null)

  const sections = [
    { key: 'oa', icon: PlugZap, title: '办公系统授权中心', desc: '飞书 / 钉钉 / 企业微信 / 其他办公系统与对象存储授权与连接器状态' },
    { key: 'sync', icon: Database, title: '组织同步', desc: '外部办公系统组织快照手动同步' },
    { key: 'import', icon: FileSpreadsheet, title: '批量导入导出', desc: '组织与人员清单、角色权限矩阵：模板 → 校验预览 → 确认应用' },
    { key: 'audit', icon: ScrollText, title: '审计摘要', desc: '权限变更与组织操作的审计概览' },
  ]

  const resetOrg = () => {
    setOrgFile(null); setOrgPreview(null); setOrgResult(null)
    if (orgInputRef.current) orgInputRef.current.value = ''
  }

  const onPickOrg = (file: File) => {
    setOrgFile(file); setOrgPreview(null); setOrgResult(null); setOrgBusy(true)
    previewOrgExcel(file)
      .then((preview) => setOrgPreview(preview))
      .catch((e: unknown) => props.onNotice(e instanceof Error ? e.message : '表格解析失败，请使用最新模板', 'error'))
      .finally(() => setOrgBusy(false))
  }

  const applyOrg = () => {
    if (!orgFile || !orgPreview || orgPreview.errors.length > 0) return
    setOrgBusy(true)
    importOrgExcel(orgFile)
      .then((result) => {
        setOrgResult(result)
        if (result.applied === false || result.rejected > 0) {
          props.onNotice(`导入未通过校验：${result.errors.length} 行存在问题，未写入任何数据`, 'error')
        } else {
          props.onNotice(`导入成功：写入 ${result.accepted} 行组织/人员授权`)
          props.onChanged()
          setOrgPreview(null)
        }
      })
      .catch((e: unknown) => props.onNotice(e instanceof Error ? e.message : '导入失败', 'error'))
      .finally(() => setOrgBusy(false))
  }

  const resetPerm = () => {
    setPermRows(null); setPermPreview(null); setPermResult(null); setPermFileName('')
    if (permInputRef.current) permInputRef.current.value = ''
  }

  const onPickPerm = (file: File) => {
    setPermFileName(file.name); setPermPreview(null); setPermResult(null); setPermRows(null); setPermBusy(true)
    importPermissionExcel(file)
      .then((rows) => {
        if (!rows.length) throw new Error('未读取到有效角色行，请使用下载的模板填写')
        setPermRows(rows)
        return previewPermissionImport(rows)
      })
      .then((preview) => setPermPreview(preview))
      .catch((e: unknown) => props.onNotice(e instanceof Error ? e.message : '表格解析失败，请使用下载的矩阵模板', 'error'))
      .finally(() => setPermBusy(false))
  }

  const applyPerm = () => {
    if (!permRows || !permPreview || permPreview.errors.length > 0) return
    setPermBusy(true)
    applyPermissionImport(permRows)
      .then((result) => {
        setPermResult(result)
        if (!result.applied) {
          props.onNotice(`应用失败：${result.errors.length} 行存在问题，未修改任何角色权限`, 'error')
        } else {
          props.onNotice(`已应用 ${result.appliedRoles} 个角色的权限配置，相关用户凭证已失效需重新登录`)
          props.onChanged()
          setPermPreview(null)
        }
      })
      .catch((e: unknown) => props.onNotice(e instanceof Error ? e.message : '应用失败', 'error'))
      .finally(() => setPermBusy(false))
  }

  const downloadPermTemplate = () => {
    downloadPermissionTemplate().then((blob) => saveBlobAsFile(blob, '角色权限矩阵.xlsx'))
      .catch((e: unknown) => props.onNotice(e instanceof Error ? e.message : '模板下载失败', 'error'))
  }

  const downloadOrgRowTemplate = () => {
    downloadOrgTemplate().then((blob) => saveBlobAsFile(blob, '组织人员导入模板.xlsx'))
      .catch((e: unknown) => props.onNotice(e instanceof Error ? e.message : '模板下载失败', 'error'))
  }

  const exportOrg = () => {
    exportOrgData()
      .then((rows) => exportOrgRowsExcel(rows, '组织与人员清单.xlsx'))
      .catch((e: unknown) => props.onNotice(e instanceof Error ? e.message : '导出失败', 'error'))
  }

  return (
    <div className="secondary-panel">
      <div className="secondary-head" onClick={() => setOpen(open ? null : 'oa')}>
        <span><Database size={15} /><b>数据源与审计</b><small>办公系统授权 · 组织同步 · 批量导入导出 · 审计摘要</small></span>
        <ChevronDown size={16} className={open ? 'rot' : ''} />
      </div>
      {open && <div className="secondary-body">
        {sections.map((section) => {
          const Icon = section.icon
          const isOpen = open === section.key
          return <div key={section.key} className={`secondary-section ${isOpen ? 'active' : ''}`}>
            <div className="secondary-section-head" onClick={() => setOpen(isOpen ? null : section.key)}>
              <Icon size={15} /><div><b>{section.title}</b><small>{section.desc}</small></div><ChevronDown size={14} className={isOpen ? 'rot' : ''} />
            </div>
            {isOpen && <div className="secondary-section-body">
              {section.key === 'oa' && <OaConnectorPanel connectors={props.connectors} guides={props.guides} onChanged={props.onChanged} />}
              {section.key === 'sync' && <OrgSyncPanel nodes={props.orgNodes} connectors={props.connectors} onChanged={props.onChanged} />}
              {section.key === 'import' && <div className="import-workbench">
                <div className="import-tool">
                  <div className="import-tool-head">
                    <span className="import-step-badge">01</span>
                    <div>
                      <b>组织与人员清单</b>
                      <p>按行导入组织节点与人员赋权：下载模板 → 上传校验 → 确认导入。任何一行有误都会整批拦截，不会写入半截数据。</p>
                    </div>
                  </div>
                  <div className="import-step-list">
                    <div className="import-step-row">
                      <span>1. 准备表格</span>
                      <div className="import-actions">
                        <button type="button" className="org-btn mini" onClick={downloadOrgRowTemplate}><Download size={11} aria-hidden="true" /> 下载模板（含填写说明）</button>
                        <button type="button" className="org-btn mini" onClick={exportOrg}>导出当前清单（可编辑）</button>
                      </div>
                    </div>
                    <div className="import-step-row">
                      <span>2. 上传并校验</span>
                      <div className="import-actions">
                        <label className="org-btn mini file-btn">
                          <Upload size={11} aria-hidden="true" /> 选择电子表格文件
                          <input ref={orgInputRef} type="file" accept=".xlsx,.xls" disabled={orgBusy}
                            onChange={(e) => { const file = e.target.files?.[0]; if (file) onPickOrg(file) }} />
                        </label>
                        {orgFile && <span className="import-file-name">{orgFile.name}</span>}
                      </div>
                    </div>
                  </div>
                  {orgBusy && <Notice kind="info">正在解析并校验表格，请稍候…</Notice>}
                  {orgPreview && (
                    <div className="import-preview">
                      <div className="import-summary">
                        <span>共 <b>{orgPreview.totalRows}</b> 行</span>
                        <span>可导入 <b>{orgPreview.validRows}</b> 行</span>
                        <span>新增节点 <b>{orgPreview.newNodes.length}</b> 个</span>
                        <span>关联人员 <b>{orgPreview.linkedUsers}</b> 人</span>
                        {orgPreview.errors.length > 0 && <span className="import-summary-bad">问题 <b>{orgPreview.errors.length}</b> 行</span>}
                      </div>
                      {orgPreview.errors.length > 0 && (
                        <div className="import-errors" role="alert">
                          <b>发现 {orgPreview.errors.length} 处问题，已阻止导入，请修正后重新上传：</b>
                          <ul>
                            {orgPreview.errors.slice(0, 20).map((err) => <li key={`${err.row}-${err.reason}`}>第 {err.row} 行：{err.reason}</li>)}
                            {orgPreview.errors.length > 20 && <li>…另有 {orgPreview.errors.length - 20} 处问题</li>}
                          </ul>
                        </div>
                      )}
                      {orgPreview.rows.length > 0 && (
                        <div className="ui-table-scroll import-table" role="region" aria-label="组织导入预览" tabIndex={0}>
                          <table className="tbl">
                            <thead><tr><th>行</th><th>节点</th><th>类型</th><th>账号</th><th>角色</th><th>数据范围</th><th>权限点</th></tr></thead>
                            <tbody>
                              {orgPreview.rows.slice(0, 30).map((row) => (
                                <tr key={row.row}>
                                  <td>{row.row}</td>
                                  <td><b>{row.nodeName}</b>{row.isNewNode && <span className="st info" style={{ marginLeft: 5 }}>新增</span>}</td>
                                  <td>{row.nodeType}</td>
                                  <td>{row.userAccount ? `${row.userName || ''}（${row.userAccount}）` : '—'}</td>
                                  <td>{row.role}</td>
                                  <td>{row.dataScope}</td>
                                  <td>{row.permissionNames.join('、') || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {orgPreview.rows.length > 30 && <div className="side-note">仅展示前 30 行，确认后将导入全部 {orgPreview.validRows} 行。</div>}
                        </div>
                      )}
                      <div className="import-apply-row">
                        <button type="button" className="org-btn primary" disabled={orgBusy || orgPreview.errors.length > 0 || orgPreview.validRows === 0} onClick={applyOrg}>
                          {orgBusy ? '导入中…' : `确认导入（${orgPreview.validRows} 行）`}
                        </button>
                        <button type="button" className="org-btn" disabled={orgBusy} onClick={resetOrg}>清空</button>
                      </div>
                    </div>
                  )}
                  {orgResult && (
                    <Notice kind={orgResult.applied === false ? 'error' : 'success'}>
                      {orgResult.applied === false
                        ? `导入未执行：${orgResult.errors.length} 行存在问题，请修正后重试。`
                        : `✓ 导入完成：已写入 ${orgResult.accepted} 行，未写入任何错误行。`}
                    </Notice>
                  )}
                </div>

                <div className="import-tool">
                  <div className="import-tool-head">
                    <span className="import-step-badge">02</span>
                    <div>
                      <b>角色权限矩阵</b>
                      <p>下载当前矩阵（含填写说明与权限清单）→ 修改后上传 → 查看每个角色的权限差异 → 确认应用。权限点支持名称或编码。</p>
                    </div>
                  </div>
                  <div className="import-step-list">
                    <div className="import-step-row">
                      <span>1. 准备表格</span>
                      <div className="import-actions">
                        <button type="button" className="org-btn mini" onClick={downloadPermTemplate}><Download size={11} aria-hidden="true" /> 下载当前矩阵（可编辑）</button>
                      </div>
                    </div>
                    <div className="import-step-row">
                      <span>2. 上传并预览差异</span>
                      <div className="import-actions">
                        <label className="org-btn mini file-btn">
                          <Upload size={11} aria-hidden="true" /> 选择电子表格文件
                          <input ref={permInputRef} type="file" accept=".xlsx,.xls" disabled={permBusy}
                            onChange={(e) => { const file = e.target.files?.[0]; if (file) onPickPerm(file) }} />
                        </label>
                        {permFileName && <span className="import-file-name">{permFileName}</span>}
                      </div>
                    </div>
                  </div>
                  {permBusy && <Notice kind="info">正在解析并核对角色权限差异…</Notice>}
                  {permPreview && (
                    <div className="import-preview">
                      <div className="import-summary">
                        <span>共 <b>{permPreview.totalRows}</b> 个角色</span>
                        <span>可应用 <b>{permPreview.validRows}</b> 个</span>
                        <span>有变更 <b>{permPreview.rows.filter((r) => r.changed).length}</b> 个</span>
                        {permPreview.errors.length > 0 && <span className="import-summary-bad">问题 <b>{permPreview.errors.length}</b> 行</span>}
                      </div>
                      {permPreview.errors.length > 0 && (
                        <div className="import-errors" role="alert">
                          <b>发现 {permPreview.errors.length} 处问题，已阻止应用，请修正后重新上传：</b>
                          <ul>
                            {permPreview.errors.slice(0, 20).map((err) => <li key={`${err.row}-${err.reason}`}>第 {err.row} 行：{err.reason}</li>)}
                            {permPreview.errors.length > 20 && <li>…另有 {permPreview.errors.length - 20} 处问题</li>}
                          </ul>
                        </div>
                      )}
                      <div className="ui-table-scroll import-table" role="region" aria-label="角色权限导入预览" tabIndex={0}>
                        <table className="tbl">
                          <thead><tr><th>角色</th><th>数据范围</th><th>权限数</th><th>变更</th><th>校验</th><th>导入后权限点</th></tr></thead>
                          <tbody>
                            {permPreview.rows.map((row) => (
                              <tr key={row.row} className={row.valid ? '' : 'import-row-error'}>
                                <td><b>{row.role || '（未填角色）'}</b></td>
                                <td>{row.dataScopeLabel}{row.scopeNames.length ? ` · ${row.scopeNames.join('、')}` : ''}</td>
                                <td>{row.currentCount} → {row.nextCount}</td>
                                <td>{row.changed ? <span className="st warn">有变更</span> : <span className="st mute">无变更</span>}</td>
                                <td>{row.valid ? <span className="st ok">通过</span> : <span className="st bad">{row.errors.join('；')}</span>}</td>
                                <td>{row.permissionNames.join('、') || '（清空权限）'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="import-apply-row">
                        <button type="button" className="org-btn primary" disabled={permBusy || permPreview.errors.length > 0 || permPreview.validRows === 0} onClick={applyPerm}>
                          {permBusy ? '应用中…' : `确认应用（覆盖 ${permPreview.validRows} 个角色）`}
                        </button>
                        <button type="button" className="org-btn" disabled={permBusy} onClick={resetPerm}>清空</button>
                        <span className="side-note">应用后这些角色的所有用户凭证立即失效，需重新登录。</span>
                      </div>
                    </div>
                  )}
                  {permResult && (
                    <Notice kind={permResult.applied ? 'success' : 'error'}>
                      {permResult.applied
                        ? `✓ 已应用 ${permResult.appliedRoles} 个角色的权限配置。`
                        : `应用未执行：${permResult.errors.length} 行存在问题，角色权限未发生变化。`}
                    </Notice>
                  )}
                </div>
              </div>}
              {section.key === 'audit' && <div className="audit-summary">
                <div className="row"><span className="k">已连接办公系统</span><span className="v">{props.connectors.filter((c) => c.status === 'connected').length} 个</span></div>
                <div className="row"><span className="k">可见成员总数</span><span className="v">{props.memberCount} 人</span></div>
                <div className="row"><span className="k">待处理导入</span><span className="v">{orgPreview ? '组织清单待确认' : permPreview ? '权限矩阵待确认' : '无'}</span></div>
                <div className="side-note">权限变更、拖拽赋权、层级确认、大区调整、批量导入与组织同步均写入审计记录与智能助理记忆；所有跨店/跨区动作必须由具备权限的真人确认后写回业务系统。</div>
              </div>}
            </div>}
          </div>
        })}
      </div>}
    </div>
  )
}

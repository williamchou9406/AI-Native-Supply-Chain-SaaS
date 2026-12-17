import { useState } from 'react'
import { ChevronDown, Database, FileSpreadsheet, ScrollText, PlugZap } from 'lucide-react'
import type { OaConnector, OaProvider, Orgguide, OrgNode, OrgMapping, OrgImportResult } from '../../api/organization'
import { importOrgExcel, downloadOrgTemplate, exportOrgData } from '../../api/organization'
import OaConnectorPanel from './OaConnectorPanel'
import OrgSyncPanel from './OrgSyncPanel'
import { exportPermissionExcel, type PermissionExportRow } from './organizationExcel'

interface Props {
  connectors: OaConnector[]
  guides: Record<OaProvider, Orgguide>
  orgNodes: OrgNode[]
  orgMappings: OrgMapping[]
  permissionRows: PermissionExportRow[]
  memberCount: number
  onChanged: () => void
  onNotice: (message: string, kind?: 'error') => void
}

/** 次级折叠入口：OA 授权、组织同步、批量导入导出与审计摘要。 */
export default function OrganizationSecondaryPanel(props: Props) {
  const [open, setOpen] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const sections = [
    { key: 'oa', icon: PlugZap, title: 'OA 授权中心', desc: '飞书 / 钉钉 / 企微 / OSS 授权与连接器状态' },
    { key: 'sync', icon: Database, title: '组织同步', desc: '外部 OA 组织快照同步与角色映射' },
    { key: 'import', icon: FileSpreadsheet, title: '批量导入导出', desc: '组织树与人员清单、角色权限矩阵 Excel' },
    { key: 'audit', icon: ScrollText, title: '审计摘要', desc: '权限变更与组织操作的审计概览' },
  ]

  const onImport = (file: File) => {
    setImporting(true)
    importOrgExcel(file).then((result: OrgImportResult) => {
      props.onNotice(`导入完成：接受 ${result.accepted} 行，拒绝 ${result.rejected} 行`)
      if (result.errors.length) console.error('导入错误明细', result.errors)
      props.onChanged()
    }).catch((e) => props.onNotice(e.message, 'error')).finally(() => setImporting(false))
  }

  return (
    <div className="secondary-panel">
      <div className="secondary-head" onClick={() => setOpen(open ? null : 'oa')}>
        <span><Database size={15} /><b>数据源与审计</b><small>OA 授权 · 组织同步 · 批量导入导出 · 审计摘要</small></span>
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
              {section.key === 'sync' && <OrgSyncPanel nodes={props.orgNodes} mappings={props.orgMappings} connectors={props.connectors} onChanged={props.onChanged} />}
              {section.key === 'import' && <div className="import-tools">
                <div className="import-tool">
                  <b>组织与人员清单</b>
                  <p>按「上级节点 / 节点名称 / 节点类型 / 用户账号 / 角色 / 主副 / 数据范围 / 可见场地 / 权限点」批量导入组织树与人员赋权。</p>
                  <div className="import-actions">
                    <button className="org-btn mini" onClick={() => downloadOrgTemplate().then((blob) => {
                      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = '组织人员导入模板.xlsx'; a.click(); URL.revokeObjectURL(url)
                    })}>下载模板</button>
                    <label className="org-btn mini file-btn">选择文件导入<input type="file" accept=".xlsx,.xls" disabled={importing} onChange={(e) => {
                      const file = e.target.files?.[0]; if (file) onImport(file)
                    }} /></label>
                    <button className="org-btn mini" onClick={() => exportOrgData().then((rows) => {
                      const sheetRows = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)])))
                      exportPermissionExcel(sheetRows as unknown as PermissionExportRow[], '组织与人员清单.xlsx')
                    }).catch((e) => props.onNotice(e.message, 'error'))}>导出组织清单</button>
                  </div>
                </div>
                <div className="import-tool">
                  <b>角色权限矩阵</b>
                  <p>导出当前角色与权限点的矩阵明细，便于离线核对与批量调整。</p>
                  <div className="import-actions"><button className="org-btn mini" onClick={() => exportPermissionExcel(props.permissionRows)}>导出权限矩阵</button></div>
                </div>
              </div>}
              {section.key === 'audit' && <div className="audit-summary">
                <div className="row"><span className="k">已连接 OA</span><span className="v">{props.connectors.filter((c) => c.status === 'connected').length} 个</span></div>
                <div className="row"><span className="k">可见成员总数</span><span className="v">{props.memberCount} 人</span></div>
                <div className="side-note">权限变更、拖拽赋权、层级确认、大区调整与组织同步均写入审计记录与 Agent 记忆；所有跨店/跨区动作必须由具备权限的真人确认后写回业务系统。</div>
              </div>}
            </div>}
          </div>
        })}
      </div>}
    </div>
  )
}

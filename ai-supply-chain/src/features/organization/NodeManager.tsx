import { useState } from 'react'
import { X, Trash2 } from 'lucide-react'
import type { OrgTreeNode, OrgNodeKind } from '../../api/organization'
import { saveOrgNode, deleteOrgNode } from '../../api/organization'
import { useDialogA11y } from '../../hooks/useDialogA11y'

interface Props {
  nodes: OrgTreeNode[]
  target: OrgTreeNode | 'new'
  parentId: string | null
  onClose: () => void
  onChanged: () => void
  onNotice: (message: string, kind?: 'error') => void
}

const KINDS: Array<{ value: OrgNodeKind; label: string }> = [
  { value: 'decision', label: '决策层' }, { value: 'department', label: '部门' },
  { value: 'region', label: '大区' }, { value: 'city', label: '城市' }, { value: 'store', label: '门店' },
]

export default function NodeManager({ nodes, target, parentId, onClose, onChanged, onNotice }: Props) {
  const existing = target !== 'new' ? target : null
  const [name, setName] = useState(existing?.name || '')
  const [kind, setKind] = useState<OrgNodeKind>(existing?.kind || 'department')
  const [parent, setParent] = useState(existing?.parentId || parentId || '')
  const [order, setOrder] = useState(existing?.order ?? nodes.length)
  const dialogRef = useDialogA11y(true, onClose)

  const remove = () => {
    if (!existing) return
    deleteOrgNode(existing.id).then(() => { onChanged(); onClose(); onNotice(`已删除部门「${existing.name}」`) })
      .catch((e) => onNotice(e.message, 'error'))
  }

  return (
    <div className="org-modal-mask" onClick={onClose}>
      <div ref={dialogRef} className="org-modal glass" role="dialog" aria-modal="true" aria-label={existing ? `编辑部门 ${existing.name}` : '新增部门'} onClick={(e) => e.stopPropagation()}>
        <div className="org-modal-head"><h3>{existing ? `编辑部门 · ${existing.name}` : '新增部门'}</h3><button type="button" className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button></div>
        <label>部门名称<input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：华北运营部" /></label>
        <div className="org-form-grid">
          <label>层级类型<select value={kind} onChange={(e) => setKind(e.target.value as OrgNodeKind)}>{KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
          <label>上级部门<select value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">无（顶层）</option>
            {nodes.filter((n) => n.id !== existing?.id).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select></label>
        </div>
        <label>排序值<input type="number" value={order} onChange={(e) => setOrder(Number(e.target.value))} /></label>
        {existing && <div className="node-manager-note">删除部门将同时移除其下的负责人赋权，请先确认下级部门已调整。</div>}
        <div className="org-modal-actions">
          {existing && <button className="org-btn danger" onClick={remove}><Trash2 size={13} />删除</button>}
          <span className="spacer" />
          <button className="org-btn" onClick={onClose}>取消</button>
          <button className="org-btn primary" onClick={() => {
            if (!name.trim()) { onNotice('请填写部门名称', 'error'); return }
            saveOrgNode({ id: existing?.id, parentId: parent || null, kind, name: name.trim(), order })
              .then(() => { onChanged(); onClose(); onNotice(existing ? '部门已更新' : '部门已创建') })
              .catch((e) => onNotice(e.message, 'error'))
          }}>保存</button>
        </div>
      </div>
    </div>
  )
}

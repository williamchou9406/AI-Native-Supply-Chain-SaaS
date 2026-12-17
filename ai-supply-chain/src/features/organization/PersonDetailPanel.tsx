import { useEffect, useState } from 'react'
import { UserRound, Crown, MapPinned, ShieldCheck, X, Loader2 } from 'lucide-react'
import { getPersonOrgDetail, type PersonOrgDetail, type PermissionPoint, type DataScope } from '../../api/organization'

interface Props {
  userId: string | null
  points: PermissionPoint[]
  onClose: () => void
}

const SCOPE_LABEL: Record<DataScope, string> = { own: '本岗', store: '门店', city: '城市', all: '全部' }

/** 点击组织中的人员后，在上方完整展示该人员的角色、权限与管辖范围。 */
export default function PersonDetailPanel({ userId, points, onClose }: Props) {
  const [detail, setDetail] = useState<PersonOrgDetail | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!userId) { setDetail(null); return }
    setLoading(true)
    getPersonOrgDetail(userId).then(setDetail).catch(() => setDetail(null)).finally(() => setLoading(false))
  }, [userId])

  if (!userId) return null

  const allCodes = [...new Set((detail?.nodes || []).flatMap((n) => n.permissionCodes))]
  const allScopes = [...new Set((detail?.nodes || []).flatMap((n) => n.scopeNames))]
  const allRoles = [...new Set((detail?.nodes || []).map((n) => n.role))]

  return (
    <div className="person-detail-panel glass">
      <div className="person-detail-head">
        <span className="person-detail-avatar"><UserRound size={18} /></span>
        <div><b>{detail?.userName || '人员权限详情'}</b><small>当前人员在组织中的完整赋权视图</small></div>
        <span className="spacer" />
        <button className="icon-btn" onClick={onClose}><X size={16} /></button>
      </div>
      {loading ? <div className="person-detail-loading"><Loader2 size={16} className="spin" />正在汇总权限…</div> : <>
        <div className="person-detail-grid">
          <div className="detail-block">
            <div className="detail-block-title"><UserRound size={13} />角色信息</div>
            <div className="detail-tags">{allRoles.map((r) => <span key={r} className="tag ren-bg">{r}</span>)}</div>
          </div>
          <div className="detail-block">
            <div className="detail-block-title"><MapPinned size={13} />管辖范围</div>
            <div className="detail-tags">
              {(detail?.nodes || []).map((n) => <span key={n.nodeId} className="tag scope-tag">
                {n.primary && <Crown size={10} />}{n.nodeName} · {SCOPE_LABEL[n.dataScope]}
              </span>)}
              {allScopes.slice(0, 12).map((s) => <span key={s} className="tag subtle">{s}</span>)}
            </div>
          </div>
          <div className="detail-block span-2">
            <div className="detail-block-title"><ShieldCheck size={13} />全部权限（{allCodes.length}）</div>
            <div className="detail-tags">
              {allCodes.map((code) => <span key={code} className="tag point-tag">{points.find((p) => p.code === code)?.name || code}</span>)}
              {!allCodes.length && <em className="muted">尚未赋予权限点</em>}
            </div>
          </div>
        </div>
      </>}
    </div>
  )
}

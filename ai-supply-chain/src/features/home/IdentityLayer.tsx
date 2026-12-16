import { ShieldCheck, UserRound, ScanEye } from 'lucide-react'
import type { CurrentUser } from '../../store/ui'

export default function IdentityLayer({ user }: { user: CurrentUser | null }) {
  if (!user) return null
  const locations = user.allLocations ? '全租户数据' : (user.allowedLocations?.join('、') || user.scope)
  const permissions = user.permissions?.length ? user.permissions : [user.amountPermission ? '金额数据已授权' : '金额数据不可见']

  return (
    <section className="home-layer identity-layer" aria-label="身份与权限层">
      <div className="layer-head">
        <span className="layer-index">01</span>
        <div className="layer-title">
          <h3><UserRound size={15} aria-hidden="true" /> 你好，{user.name}</h3>
          <p>当前身份、角色与数据边界 · 所有展示与执行均继承此权限</p>
        </div>
        <span className="chip ai"><ShieldCheck size={13} aria-hidden="true" /> 权限内数据</span>
      </div>
      <div className="identity-grid">
        <div><small>登录身份</small><b>{user.name}</b></div>
        <div><small>角色</small><b>{user.role}</b></div>
        <div className="identity-scope"><small>可见数据范围</small><b>{locations}</b></div>
        <div><small>金额权限</small><b>{user.amountPermission ? '已授权' : '未授权'}</b></div>
      </div>
      <div className="identity-foot">
        <span className="identity-perms">{permissions.map((p) => <span key={p} className="chip">{p}</span>)}</span>
        <span><ScanEye size={13} aria-hidden="true" /> Agent 在此范围内拥有最高操作权；任何写操作都需你明确确认后执行。</span>
      </div>
    </section>
  )
}

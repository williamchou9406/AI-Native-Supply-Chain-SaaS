import Win, { SectionHead, Kpi } from '../components/Win'
import { useCatalog } from '../api/useCatalog'

const oa = [
  { ci: '飞', cn: '飞书', cd: '身份 + 组织架构 + 审批流同步', on: false },
  { ci: '企', cn: '企业微信', cd: '扫码登录 + 部门映射', on: false },
  { ci: 'ERP', cn: 'ERP / WMS', cd: '权限继承 + 调货回执写回', on: false },
  { ci: '钉', cn: '钉钉', cd: '身份打通', on: false },
]

export default function OrganizationPage() {
  const { data, error, loading } = useCatalog()

  if (loading) return <div className="card">正在加载组织与权限数据…</div>
  if (error || !data) return <div className="card">组织数据加载失败：{error || '未知错误'}</div>

  const authorizers = data.users.filter((u) => ['城市经理', '供应链计划', '系统管理员'].includes(u.role))
  const openIssues = data.issues.filter((i) => i.status === 'open').length
  const activeTasks = data.tasks.filter((t) => t.status !== 'done').length

  return (
    <>
      <SectionHead kicker="功能 · 组织管理" title={<>组织架构 <span className="grad">· 权限与战时指挥</span></>} desc="角色与数据范围权限矩阵、跨店调货授权、第三方系统对接，支撑大促战时指挥与跨区协同" swatches active="ren" extra="✦ 权限随场景自适应" />
      <Win url="app.supply-ai.cn / organization">
        <div style={{ padding: 22 }}>
          <div className="peak-bar"><b>⚡ 权限运行看板</b><span>可见成员 {data.users.length} 人 · 授权者 {authorizers.length} 人 · 预警 {openIssues} 项 · 未完成任务 {activeTasks} 项</span><span className="spacer" /><span>数据源：{data.source}</span><span className="lv">L4</span></div>
          <div className="kpi-band">
            <Kpi label="可见成员" value={`${data.users.length} 人`} desc="按当前数据边界过滤" />
            <Kpi label="跨店授权者" value={`${authorizers.length} 人`} desc="店长 / 城市经理 / 供应链计划" color="var(--ren)" />
            <Kpi label="待处理预警" value={`${openIssues} 项`} desc="来自权限内风险列表" color="var(--warn)" />
            <Kpi label="未完成任务" value={`${activeTasks} 项`} desc="来自任务执行状态" color="var(--accent)" />
          </div>
          <div className="card" style={{ marginBottom: 16 }}>
            <h3><span className="tag ren-bg">🛡</span>权限 · 数据范围矩阵（角色 × 场景）</h3>
            <div className="scroll"><table className="tbl"><thead><tr><th>角色</th><th>可见数据范围</th><th>跨店调货</th><th>审批额度</th><th>敏感字段</th><th>峰值权限</th></tr></thead><tbody>
              {data.permissionRows.map((r, i) => <tr key={r[0]}><td><b>{r[0]}</b></td><td>{r[1]}</td><td><span className={`st ${i === 0 ? 'warn' : i === 1 || i === 2 ? 'ok' : i === 5 ? 'mute' : 'info'}`}>{r[2]}</span></td><td>{r[3]}</td><td>{r[4]}</td><td>{r[5]}</td></tr>)}
            </tbody></table></div>
            <div className="side-note">AI 与页面共用同一权限策略；所有跨店/跨区动作必须由具备权限的真人确认后才写回业务系统，AI 不自动执行。</div>
          </div>
          <div className="grid-3">
            <div className="card"><h3><span className="tag ren-bg">🔑</span>账号与登录安全</h3>
              <div className="row"><span className="k">双重验证 2FA</span><span className="v">待接入</span></div>
              <div className="row"><span className="k">SSO / 飞书扫码</span><span className="v">待接入</span></div>
              <div className="row"><span className="k">密码有效期</span><span className="v">按企业策略配置</span></div>
              <div className="row"><span className="k">异地登录告警</span><span className="v">待接入</span></div>
              <div className="row"><span className="k">会话审计留存</span><span className="v">90 天</span></div>
            </div>
            <div className="card"><h3><span className="tag ren-bg">🔗</span>第三方 OA / 系统打通</h3>
              {oa.map((o) => <div key={o.cn} className="connector" style={{ marginBottom: 9 }}><div className="ci">{o.ci}</div><div><div className="cn">{o.cn}</div><div className="cd">{o.cd}</div></div><div className="spacer" /><span className={`status ${o.on ? 'on' : 'off'}`}>{o.on ? '已连接' : '待接入'}</span></div>)}
            </div>
            <div className="card"><h3><span className="tag ren-bg">⚡</span>应急协同</h3>
              <div className="row"><span className="k">预警响应</span><span className="v">{openIssues} 项待处理</span></div>
              <div className="row"><span className="k">任务执行</span><span className="v">{activeTasks} 项未完成</span></div>
              <div className="row"><span className="k">授权者</span><span className="v">{authorizers.map((u) => u.name).join('、') || '—'}</span></div>
              <div className="side-note">组织与场地来自权限内数据；第三方 OA 连接器尚未接入，不展示为已连接。</div>
            </div>
          </div>
          <div className="grid-2" style={{ marginTop: 16 }}>
            <div className="card"><h3><span className="tag ren-bg">🌳</span>组织架构（含场地归属）</h3>
              <div className="tree">
                {data.locations.length === 0 && <div className="side-note">当前权限范围内没有场地。</div>}
                {data.locations.map((location) => {
                  const owners = data.users.filter((u) => u.scope.includes(location.name))
                  return <div key={location.id} className={`node ${location.type === 'store' ? 'l3' : 'l2'}`}>
                    {location.type === 'store' ? '🏬' : '🏭'} {location.name} · {owners.length ? owners.map((u) => `${u.role} ${u.name}`).join(' / ') : '暂无明确负责人'}
                  </div>
                })}
              </div>
            </div>
            <div className="card"><h3><span className="tag ren-bg">📋</span>授权与审计</h3>
              <div className="row"><span className="k">可见成员总数</span><span className="v">{data.users.length} 人</span></div>
              <div className="row"><span className="k">跨店授权者</span><span className="v">{authorizers.length} 人</span></div>
              <div className="row"><span className="k">待处理预警</span><span className="v">{openIssues} 项</span></div>
              <div className="row"><span className="k">未完成任务</span><span className="v">{activeTasks} 项</span></div>
              <div className="row"><span className="k">审计留存</span><span className="v">90 天 · 可导出</span></div>
              <div className="side-note">大促峰值下临时授权自动收紧 review；AI 生成的方案草稿保留发起人、数据快照与规则版本，可追溯可回滚。</div>
            </div>
          </div>
        </div>
      </Win>
    </>
  )
}

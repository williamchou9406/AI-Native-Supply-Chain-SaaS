import Win, { SectionHead, Kpi } from '../components/Win'
import { permissionRows } from '../mock/playbook'

const oa = [
  { ci: '飞', cn: '飞书', cd: '身份 + 组织架构 + 审批流同步', on: true },
  { ci: '企', cn: '企业微信', cd: '扫码登录 + 部门映射', on: true },
  { ci: 'ERP', cn: 'ERP / WMS', cd: '权限继承 + 调货回执写回', on: true },
  { ci: '钉', cn: '钉钉', cd: '身份打通', on: false },
]

const teams = [
  ['缺货组','李伟 · 3 人','在岗','ok'],['调货组','张敏 · 4 人','在岗','ok'],
  ['冷链质量组','刘敏 · 2 人','处理中','warn'],['物流追踪组','陈刚 · 2 人','在岗','ok'],['现场支援组','跨店 12 人','已到位','ok'],
]

export default function OrganizationPage() {
  return (
    <>
      <SectionHead kicker="Function · 人 / Organization" title={<>组织架构 <span className="grad">· 权限与战时指挥</span></>} desc="RBAC + ABAC 权限矩阵、跨店调货授权、第三方 OA 打通，支撑大促战时指挥与跨区协同" swatches active="ren" extra="✦ 权限随场景自适应" />
      <Win url="app.supply-ai.cn / organization">
        <div style={{ padding: 22 }}>
          <div className="peak-bar"><b>⚡ 双十一 L4 战时指挥已启用</b><span>5 个应急小组在岗 · 跨店支援 12 人 · 临时授权 8 人</span><span className="spacer" /><span>核岗响应 3 分钟</span><span className="lv">L4</span></div>
          <div className="kpi-band">
            <Kpi label="在岗成员" value="128 人" desc="6 店 · 3 仓 · 1 区域总部" />
            <Kpi label="跨区跨店调货授权者" value="12 人" desc="店长 / 城市经理 / 供应链计划" color="var(--ren)" />
            <Kpi label="大促临时授权" value="8 人" desc="48h 自动到期 · 全程审计" color="var(--warn)" />
            <Kpi label="今日 AI 代调数据" value="1,204 次" desc="越权拦截 0 · 全程留痕" color="var(--accent)" />
          </div>
          <div className="card" style={{ marginBottom: 16 }}>
            <h3><span className="tag ren-bg">🛡</span>权限 · 数据范围矩阵（角色 × 场景）</h3>
            <div className="scroll"><table className="tbl"><thead><tr><th>角色</th><th>可见数据范围</th><th>跨店调货</th><th>审批额度</th><th>敏感字段</th><th>峰值权限</th></tr></thead><tbody>
              {permissionRows.map((r, i) => <tr key={r[0]}><td><b>{r[0]}</b></td><td>{r[1]}</td><td><span className={`st ${i === 0 ? 'warn' : i === 1 || i === 2 ? 'ok' : i === 5 ? 'mute' : 'info'}`}>{r[2]}</span></td><td>{r[3]}</td><td>{r[4]}</td><td>{r[5]}</td></tr>)}
            </tbody></table></div>
            <div className="side-note">AI 与页面共用同一权限策略；所有跨店/跨区动作必须由具备权限的真人确认后才写回 WMS / ERP，AI 不自动执行。</div>
          </div>
          <div className="grid-3">
            <div className="card"><h3><span className="tag ren-bg">🔑</span>账号与登录安全</h3>
              <div className="row"><span className="k">双重验证 2FA</span><span className="toggle on" /></div>
              <div className="row"><span className="k">SSO / 飞书扫码</span><span className="v" style={{ color: 'var(--good)' }}>已启用</span></div>
              <div className="row"><span className="k">密码有效期</span><span className="v">90 天</span></div>
              <div className="row"><span className="k">异地登录告警</span><span className="toggle on" /></div>
              <div className="row"><span className="k">会话审计留存</span><span className="v">90 天</span></div>
            </div>
            <div className="card"><h3><span className="tag ren-bg">🔗</span>第三方 OA / 系统打通</h3>
              {oa.map((o) => <div key={o.cn} className="connector" style={{ marginBottom: 9 }}><div className="ci">{o.ci}</div><div><div className="cn">{o.cn}</div><div className="cd">{o.cd}</div></div><div className="spacer" /><span className={`status ${o.on ? 'on' : 'off'}`}>{o.on ? '已连接' : '未连接'}</span></div>)}
            </div>
            <div className="card"><h3><span className="tag ren-bg">⚡</span>战时指挥小组（双十一）</h3>
              {teams.map((t) => <div key={t[0]} className="row"><span className="k">{t[0]}</span><span className="v">{t[1]} <span className={`st ${t[3]}`}>{t[2]}</span></span></div>)}
            </div>
          </div>
          <div className="grid-2" style={{ marginTop: 16 }}>
            <div className="card"><h3><span className="tag ren-bg">🌳</span>组织架构（含场地归属）</h3>
              <div className="tree">
                <div className="node">🏢 集团总部 · 城市经理 张敏</div>
                <div className="node l2">华东区域 · 供应链计划 王芳</div>
                <div className="node l3">杭州龙翔桥店 · 店长 李伟 / 员工 18 · L4 客流 87%</div>
                <div className="node l3">宁波鼓楼店 · 店长 周涛 / 员工 15 · 可支援 60 件</div>
                <div className="node l3">杭州仓 A · 主管 陈刚 / 员工 12 · 月台 4</div>
                <div className="node l2">华南区域 · 城市经理 赵磊</div>
                <div className="node l3">深圳南山店 · 店长 孙倩 / 员工 15 · 缺货率 4.8%</div>
              </div>
            </div>
            <div className="card"><h3><span className="tag ren-bg">📋</span>授权与审计</h3>
              <div className="row"><span className="k">成员总数 / 待入职</span><span className="v">128 / 4 人</span></div>
              <div className="row"><span className="k">临时授权（自动到期）</span><span className="v" style={{ color: 'var(--warn)' }}>8 人 · 48h</span></div>
              <div className="row"><span className="k">跨店调货审批平均耗时</span><span className="v" style={{ color: 'var(--good)' }}>3.2 分钟</span></div>
              <div className="row"><span className="k">越权拦截 / 误操作</span><span className="v" style={{ color: 'var(--good)' }}>0 / 0</span></div>
              <div className="row"><span className="k">审计留存</span><span className="v">90 天 · 可导出</span></div>
              <div className="side-note">大促峰值下临时授权自动收紧 review；AI 生成的方案草稿保留发起人、数据快照与规则版本，可追溯可回滚。</div>
            </div>
          </div>
        </div>
      </Win>
    </>
  )
}

import Win, { SectionHead } from '../components/Win'
import Toggle from '../components/common/Toggle'
import DataIngestPanel from '../features/ingest/DataIngestPanel'
import { useAgentStore } from '../store/agent'
import { useAvatarStore } from '../store/avatar'
import type { AvatarConfig } from '../types'
import { AvatarCanvas } from '../features/avatar/AvatarCanvas'
import UserAuthorizationPanel from '../features/admin/UserAuthorizationPanel'

const connectors: [string, string, string, boolean][] = [
  ['支','支付宝 POS','销售明细 / 退货（只读）',true],
  ['W','通天晓 WMS+OMS','库存 / 批次 / 库位（只读）',true],
  ['物','跨越物流','运单 / 轨迹 / ETA',true],
  ['飞','飞书','卡片推送 / 群内 @AI',true],
  ['ERP','ERP 主数据','商品主档（MCP）',false],
  ['+','新增连接器','MCP / API 向导',false],
]

const personas: { id: NonNullable<AvatarConfig['persona']>; label: string; desc: string }[] = [
  { id: 'professional', label: '专业稳重', desc: '简洁、克制，适合正式汇报' },
  { id: 'warm', label: '温暖亲切', desc: '像同事一样陪你一件件处理' },
  { id: 'playful', label: '俏皮轻快', desc: '带点小调侃，轻松开工' },
  { id: 'witty', label: '机智幽默', desc: '金句式播报，重点突出' },
]

export default function SettingsPage() {
  const setConfigOpen = useAgentStore((s) => s.setConfigOpen)
  const refreshGreeting = useAgentStore((s) => s.refreshGreeting)
  const config = useAvatarStore((s) => s.config)
  const setConfig = useAvatarStore((s) => s.setConfig)
  const saveAvatar = useAvatarStore((s) => s.save)
  const humanState = useAgentStore((s) => s.humanState)

  return (

    <>
      <SectionHead kicker="设置 · 系统设置" title={<>按你的方式<span className="grad">定义一切</span></>} desc="自定义页面、虚拟网址、文件跳转、第三方系统对接与页面展示" />
      <Win url="app.supply-ai.cn / settings">
        <div style={{ padding: 22 }}>
          <div className="card agent-settings-entry">
            <div className="agent-settings-preview"><AvatarCanvas config={config} state={humanState} height={72} /></div>
            <div className="agent-settings-copy">
              <h3>数字人助理 · {config.name}</h3>
              <p>重新编辑形象、名字、主色、配饰与语音偏好。设置会同步到全局悬浮入口。</p>
              <div className="agent-settings-meta">
                <span>预设：{config.presetId}</span>
                <span>资产：{config.assetType === 'glb' ? '三维模型' : '虚拟形象模型'}</span>
                <span>配饰：{config.accessory === 'glowRing' ? '光环' : config.accessory === 'headset' ? '耳机' : config.accessory === 'badge' ? '徽章' : '无'}</span>
                <span>语音：{config.voiceEnabled ? '开启' : '关闭'}</span>
                <span>风格：{personas.find((p) => p.id === config.persona)?.label || '俏皮轻快'}</span>
              </div>
            </div>
            <button className="btn primary" onClick={() => setConfigOpen(true)}>编辑数字人</button>
          </div>

          <div className="card agent-persona-card">
            <h3><span className="tag ai-bg">✦</span>智能体对话风格</h3>
            <p>决定登录问候、任务卡说明与执行回执的语气。切换后下次登录即可感受到变化。</p>
            <div className="persona-row">
              {personas.map((persona) => (
                <button
                  key={persona.id}
                  type="button"
                  className={`persona-chip ${(config.persona || 'playful') === persona.id ? 'active' : ''}`}
                  onClick={() => { setConfig({ ...config, persona: persona.id }); saveAvatar(); refreshGreeting() }}
                >
                  <b>{persona.label}</b>
                  <small>{persona.desc}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <h3><span className="tag ren-bg">▤</span>自定义页面</h3>
              <div className="set-row"><div><div className="t">悬浮功能坞</div><div className="d">可拖动位置、可收起到页面侧边；图标点击进入对应功能页</div></div><Toggle /></div>
              <div className="set-row"><div><div className="t">组件拖拽编排</div><div className="d">显示或隐藏首页模块，拖动调整顺序</div></div><Toggle /></div>
              <div className="set-row"><div><div className="t">默认落地页</div><div className="d">登录后优先进入的页面</div></div><span className="chip">首页 / home</span></div>
              <div className="set-row"><div><div className="t">功能域顺序</div><div className="d">功能坞图标排序</div></div><span className="chip">人 → 场 → 货 → 物流</span></div>
            </div>
            <div className="card">
              <h3><span className="tag chang-bg">🌐</span>虚拟网址 & OSS 跳转</h3>
              <div className="set-row"><div><div className="t">自定义域名</div><div className="d">绑定企业二级域名与 HTTPS 证书</div></div></div>
              <div className="url-box">https://<b>supply.yourcompany.com</b>/home</div>
              <div className="set-row" style={{ marginTop: 8 }}><div><div className="t">虚拟路径映射</div><div className="d">如 /goods/sku001 直达商品详情</div></div><Toggle /></div>
              <div className="set-row"><div><div className="t">OSS 跳转与预览</div><div className="d">文件/图片/报表默认跳转，私有桶签名 URL，权限继承</div></div><Toggle /></div>
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="integration-hero">
              <h3>第三方系统对接 <span className="badge-new">强大能力</span></h3>
              <p>可对接一切三方系统 —— MCP / API / Webhook 全套方式，厂商字段仅在防腐层边界，默认只读、可授权写入并留回执。</p>
              <div className="protos"><span>MCP</span><span>REST API</span><span>Webhook</span><span>OAuth2</span><span>SAML</span><span>批量文件</span><span>设备边缘代理</span></div>
            </div>
            <div className="grid-3">
              {connectors.map((c) => <div key={c[0]} className="connector"><div className="ci">{c[0]}</div><div><div className="cn">{c[1]}</div><div className="cd">{c[2]}</div></div><div className="spacer" /><span className={`status ${c[3] ? 'on' : 'off'}`}>{c[3] ? '已连接' : c[0] === '+' ? '添加' : '沙箱联调'}</span></div>)}
            </div>
          </div>
          <UserAuthorizationPanel />
          <DataIngestPanel />

          <div className="card" style={{ marginTop: 16 }}>
            <h3><span className="tag huo-bg">◐</span>页面展示</h3>
            <div className="set-row"><div><div className="t">外观模式</div><div className="d">浅色 / 深色 / 跟随系统（右上角可实时切换）</div></div><span className="chip">跟随系统</span></div>
            <div className="set-row"><div><div className="t">人场货调色板</div><div className="d">发布会经典 / 柔和 / 高对比 / 色弱友好</div></div><span className="chip">发布会经典</span></div>
            <div className="set-row"><div><div className="t">字号与密度</div><div className="d">舒适 / 紧凑</div></div><span className="chip">舒适</span></div>
            <div className="set-row"><div><div className="t">动效强度</div><div className="d">发布会风格平滑过渡</div></div><Toggle /></div>
          </div>
        </div>
      </Win>
    </>
  )
}

import { useEffect, useRef } from 'react'
import { Bot, Database, Globe, Layers3, PlugZap, Sparkles } from 'lucide-react'
import Win, { SectionHead } from '../components/Win'
import Toggle from '../components/common/Toggle'
import DataIngestPanel from '../features/ingest/DataIngestPanel'
import DataFoundationPanel from '../features/ingest/DataFoundationPanel'
import { useAgentStore } from '../store/agent'
import { useAvatarStore } from '../store/avatar'
import { useUIStore } from '../store/ui'
import { AvatarCanvas } from '../features/avatar/AvatarCanvas'
import { personaOptions } from '../utils/personaCopy'
import { SectionCard } from '../components/ui'

const connectors: [string, string, string, boolean][] = [
  ['支', '支付宝收银', '销售明细 / 退货（规划中；开发阶段用电子表格导入）', false],
  ['仓', '通天晓仓储与订单系统', '库存 / 批次 / 库位（规划中；开发阶段用电子表格导入）', false],
  ['运', '跨越物流', '运单 / 轨迹 / 预计到达（规划中；开发阶段模拟数据）', false],
  ['飞', '飞书', '卡片推送 / 群内 @智能助理（规划中）', false],
  ['企', '企业主数据', '商品主档（规划中；开发阶段用电子表格导入）', false],
  ['+', '沙箱连接器', '映射 / 原始记录配置见下方「数据底座」', false],
]

const venueIntegrations: Array<{ code: string; name: string; protocol: string; description: string; fields: string }> = [
  { code: '仓', name: '仓储管理系统', protocol: '标准接口 / 回调通知', description: '库位、批次、上架与出库指令双向同步；场地布局图与库位下钻使用其回传数据。', fields: '仓库编码、库位、批次、效期、库存状态' },
  { code: '企', name: '企业资源系统', protocol: '标准接口 / 批量文件', description: '采购入库单、库存账实核对与商品主档同步。', fields: '商品主档、采购单、入库单、成本口径' },
  { code: '运', name: '运输管理系统', protocol: '标准接口 / 设备边缘代理', description: '到货预约、月台排队、在途轨迹与预计到达时间回传。', fields: '运单号、线路、节点状态、预计到达、温控温度' },
  { code: '视', name: '智能视觉识别', protocol: '设备边缘代理 / 图片回传', description: '货架实拍图片结构化识别数量、库位与效期，辅助账实核对。', fields: '图片、货架编码、识别数量、识别效期' },
]

export default function SettingsPage() {
  const setConfigOpen = useAgentStore((s) => s.setConfigOpen)
  const refreshGreeting = useAgentStore((s) => s.refreshGreeting)
  const dockFolded = useUIStore((s) => s.dockFolded)
  const toggleDock = useUIStore((s) => s.toggleDock)
  const config = useAvatarStore((s) => s.config)
  const setConfig = useAvatarStore((s) => s.setConfig)
  const saveAvatar = useAvatarStore((s) => s.save)
  const humanState = useAgentStore((s) => s.humanState)
  const integrationsRef = useRef<HTMLElement>(null)

  useEffect(() => {
    let target = ''
    try { target = window.sessionStorage.getItem('supply_scroll_target') || '' } catch { /* ignore */ }
    if (target !== 'settings-integrations') return
    try { window.sessionStorage.removeItem('supply_scroll_target') } catch { /* ignore */ }
    const timer = window.setTimeout(() => {
      const node = integrationsRef.current || document.getElementById('settings-integrations')
      if (!node) return
      node.scrollIntoView({ behavior: 'smooth', block: 'start' })
      node.classList.add('settings-anchor-flash')
      window.setTimeout(() => node.classList.remove('settings-anchor-flash'), 1700)
    }, 80)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <>
      <SectionHead kicker="设置 · 系统设置" title={<>按你的方式<span className="grad">定义一切</span></>} />
      <Win url="app.supply-ai.cn / settings">
        <div className="page-pad settings-stack">

          {/* 1. 数字人助理 */}
          <section className="settings-layer" aria-labelledby="settings-layer-avatar">
            <div className="settings-layer-head">
              <span className="settings-layer-no">01</span>
              <h2 id="settings-layer-avatar">数字人助理</h2>
              <p>形象、名字、主色、配饰与对话语气；设置会同步到全局悬浮入口。</p>
            </div>
            <div className="settings-subgrid">
              <SectionCard id="settings-avatar" title={<>数字人助理 · {config.name}</>} icon={<Bot size={15} />}
                subtitle="编辑形象、名字、主色、配饰与语音偏好"
                actions={<button className="btn primary" style={{ width: 'auto', height: 34, padding: '0 14px', fontSize: 12 }} onClick={() => setConfigOpen(true)}>编辑数字人</button>}>
                <div className="settings-avatar-row">
                  <div className="agent-settings-preview"><AvatarCanvas config={config} state={humanState} height={72} /></div>
                  <div className="agent-settings-copy">
                    <div className="agent-settings-meta" style={{ marginTop: 0 }}>
                      <span>预设：{config.presetId === 'navigator' ? '星际领航员' : config.presetId === 'guardian' ? '森林守护者' : config.presetId === 'amberManager' ? '琥珀店长' : config.presetId}</span>
                      <span>资产：{config.assetType === 'glb' ? '三维模型' : '虚拟形象模型'}</span>
                      <span>配饰：{config.accessory === 'glowRing' ? '光环' : config.accessory === 'headset' ? '耳机' : config.accessory === 'badge' ? '徽章' : '无'}</span>
                      <span>语音：{config.voiceEnabled ? '开启' : '关闭'}</span>
                      <span>风格：{personaOptions.find((p) => p.id === config.persona)?.label || '俏皮轻快'}</span>
                    </div>
                  </div>
                </div>
              </SectionCard>

              <SectionCard title={<><Sparkles size={15} />智能体对话风格</>} subtitle="决定登录问候、任务卡说明与执行回执的语气。切换后下次登录即可感受到变化。">
                <div className="persona-row">
                  {personaOptions.map((persona) => (
                    <button
                      key={persona.id}
                      type="button"
                      className={`persona-chip ${(config.persona || 'playful') === persona.id ? 'active' : ''}`}
                      aria-pressed={(config.persona || 'playful') === persona.id}
                      onClick={() => { setConfig({ ...config, persona: persona.id }); saveAvatar(); refreshGreeting() }}
                    >
                      <b>{persona.label}</b>
                      <small>{persona.desc}</small>
                    </button>
                  ))}
                </div>
              </SectionCard>
            </div>
          </section>

          {/* 2. 自定义页面 & 虚拟网址 & 对象存储跳转 */}
          <section className="settings-layer" aria-labelledby="settings-layer-pages">
            <div className="settings-layer-head">
              <span className="settings-layer-no">02</span>
              <h2 id="settings-layer-pages">自定义页面 &amp; 虚拟网址 &amp; 对象存储跳转</h2>
              <p>页面入口编排、企业域名与文件跳转方式。</p>
            </div>
            <div className="settings-subgrid">
              <SectionCard title="自定义页面" icon={<Layers3 size={15} />}>
                <div className="set-row"><div><div className="t">悬浮功能坞</div><div className="d">可拖动位置、可收起到页面侧边；图标点击进入对应功能页</div></div><Toggle label="悬浮功能坞" checked={!dockFolded} onChange={toggleDock} /></div>
                <div className="set-row"><div><div className="t">组件拖拽编排</div><div className="d">显示或隐藏首页模块，拖动调整顺序</div></div><Toggle disabled label="组件拖拽编排（演示占位，暂未开放）" /></div>
                <div className="set-row"><div><div className="t">默认落地页</div><div className="d">登录后优先进入的页面</div></div><span className="chip">首页</span></div>
                <div className="set-row"><div><div className="t">功能域顺序</div><div className="d">功能坞图标排序</div></div><span className="chip">人 → 场 → 货 → 物流</span></div>
              </SectionCard>
              <SectionCard title="虚拟网址 & 对象存储跳转" icon={<Globe size={15} />}>
                <div className="set-row"><div><div className="t">自定义域名</div><div className="d">绑定企业二级域名与安全证书</div></div></div>
                <div className="url-box"><b>企业域名</b> / 首页（加密访问）</div>
                <div className="set-row" style={{ marginTop: 8 }}><div><div className="t">虚拟路径映射</div><div className="d">如为商品生成专属路径，直达商品详情</div></div><Toggle disabled label="虚拟路径映射（演示占位，暂未开放）" /></div>
                <div className="set-row"><div><div className="t">对象存储跳转与预览</div><div className="d">文件/图片/报表默认跳转，私有桶签名链接，权限继承</div></div><Toggle disabled label="对象存储跳转与预览（演示占位，暂未开放）" /></div>
              </SectionCard>
            </div>
          </section>

          {/* 3. 第三方系统对接 */}
          <section className="settings-layer" aria-labelledby="settings-layer-integrations">
            <div className="settings-layer-head">
              <span className="settings-layer-no">03</span>
              <h2 id="settings-layer-integrations">第三方系统对接</h2>
              <p>开发阶段统一通过电子表格导入导出；场地管理仅展示对接状态，完整说明集中在此处。</p>
            </div>
            <SectionCard id="settings-integrations" title="系统对接总览" icon={<PlugZap size={15} />} subtitle="当前处于开发阶段，不接真实第三方系统；真实系统后续按同一契约接入">
              <div className="integration-hero">
                <h3>第三方系统对接 <span className="badge-new">开发阶段：电子表格导入导出</span></h3>
                <p>当前业务数据通过电子表格导入导出；下方「数据底座」以沙箱连接器验证字段映射、内外编号绑定与同步规则，真实系统后续按同一契约接入。</p>
                <div className="protos"><span>模型上下文协议</span><span>标准接口</span><span>回调通知</span><span>授权登录</span><span>单点登录</span><span>批量文件</span><span>设备边缘代理</span></div>
              </div>
              <div className="grid-3" style={{ marginTop: 12 }}>
                {connectors.map((c) => <div key={c[0]} className="connector"><div className="ci">{c[0]}</div><div><div className="cn">{c[1]}</div><div className="cd">{c[2]}</div></div><div className="spacer" /><span className="status off">{c[0] === '+' ? '见下方' : '规划中'}</span></div>)}
              </div>
            </SectionCard>

            <SectionCard title="场地与物流系统对接说明" icon={<Database size={15} />} subtitle="仓储系统 / 企业资源系统 / 运输系统 / 智能视觉：接入方式、协议与字段范围；在「场地管理」中仅展示接入状态">
              <div className="settings-integration-grid">
                {venueIntegrations.map((item) => (
                  <div key={item.code} className="settings-integration-card">
                    <b><span className="venue-integration-icon" style={{ width: 24, height: 24, borderRadius: 7 }}>{item.code}</span>{item.name}</b>
                    <p>{item.description}</p>
                    <small>协议：{item.protocol}</small>
                    <small>字段：{item.fields}</small>
                    <small style={{ display: 'inline-block', marginTop: 7 }}><span className="status off">待接入</span></small>
                  </div>
                ))}
              </div>
              <div className="settings-integration-note">接入说明：开发阶段可用人工表单或电子表格导入对应字段；正式接入时由服务端保存凭据引用（页面与日志不出现密钥），通过沙箱连接器完成字段映射、差额复核与增量同步。智能视觉仅做识别与回执建议，写回业务系统前需由有权限人员确认。</div>
            </SectionCard>
          </section>

          {/* 4. 数据底座 */}
          <section className="settings-layer" aria-labelledby="settings-layer-data">
            <div className="settings-layer-head">
              <span className="settings-layer-no">04</span>
              <h2 id="settings-layer-data">数据底座</h2>
              <p>人工表单 / 电子表格录入 → 校验 → 底座映射与全量复核；真实系统按同一映射契约接入。</p>
            </div>
            <div id="settings-data" className="settings-layer-inner">
              <DataIngestPanel />
              <DataFoundationPanel />
            </div>
          </section>

          {/* 5. 页面展示 */}
          <section className="settings-layer" aria-labelledby="settings-layer-display">
            <div className="settings-layer-head">
              <span className="settings-layer-no">05</span>
              <h2 id="settings-layer-display">页面展示</h2>
              <p>外观模式、调色板、字号密度与动效强度；首页与登录页保持现有排版。</p>
            </div>
            <SectionCard id="settings-display" title="页面展示" icon={<Sparkles size={15} />}>
              <div className="set-row"><div><div className="t">外观模式</div><div className="d">浅色 / 深色 / 跟随系统（右上角可实时切换）</div></div><span className="chip">跟随系统</span></div>
              <div className="set-row"><div><div className="t">人场货调色板</div><div className="d">发布会经典 / 柔和 / 高对比 / 色弱友好</div></div><span className="chip">发布会经典</span></div>
              <div className="set-row"><div><div className="t">字号与密度</div><div className="d">舒适 / 紧凑</div></div><span className="chip">舒适</span></div>
              <div className="set-row"><div><div className="t">动效强度</div><div className="d">发布会风格平滑过渡</div></div><Toggle disabled label="动效强度（演示占位，暂未开放）" /></div>
            </SectionCard>
          </section>
        </div>
      </Win>
    </>
  )
}

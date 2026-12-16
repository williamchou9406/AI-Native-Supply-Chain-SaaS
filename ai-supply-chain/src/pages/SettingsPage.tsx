import Win, { SectionHead } from '../components/Win'
import Toggle from '../components/common/Toggle'
import DataIngestPanel from '../features/ingest/DataIngestPanel'

const connectors: [string, string, string, boolean][] = [
  ['支','支付宝 POS','销售明细 / 退货（只读）',true],
  ['W','通天晓 WMS+OMS','库存 / 批次 / 库位（只读）',true],
  ['物','跨越物流','运单 / 轨迹 / ETA',true],
  ['飞','飞书','卡片推送 / 群内 @AI',true],
  ['ERP','ERP 主数据','商品主档（MCP）',false],
  ['+','新增连接器','MCP / API 向导',false],
]

export default function SettingsPage() {
  return (
    <>
      <SectionHead kicker="Settings · 系统设置" title={<>按你的方式<span className="grad">定义一切</span></>} desc="自定义页面、虚拟网址、OSS 跳转、第三方系统对接与页面展示" />
      <Win url="app.supply-ai.cn / settings">
        <div style={{ padding: 22 }}>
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

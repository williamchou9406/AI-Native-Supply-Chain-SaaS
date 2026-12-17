import type { OaProvider, ConnectorStatus } from './permissionTypes'

/** 官方授权步骤说明（演示级：仅展示与状态机，不真实调用官方 API）。 */
export interface OaGuide {
  provider: OaProvider
  label: string
  authUrl: string
  credentials: string[]
  callback: string
  steps: string[]
  note: string
}

export const OA_GUIDES: Record<OaProvider, OaGuide> = {
  feishu: {
    provider: 'feishu', label: '飞书',
    authUrl: 'https://accounts.feishu.cn/oauth/v3/token',
    credentials: ['App ID (app_id)', 'App Secret (app_secret)', '重定向 URL'],
    callback: '/api/org/connectors/feishu/callback',
    steps: [
      '在飞书开放平台创建企业自建应用，获取 App ID 与 App Secret',
      '配置重定向 URL 与「获取用户基本信息」「通讯录」权限',
      '前端跳转授权页获取 code，后端用 code + app_secret 换取 user_access_token',
      '用 app_id + app_secret 换取 tenant_access_token 读取部门与成员',
    ],
    note: 'App Secret 仅存服务端凭据引用，禁止下发前端或写入日志；token 有效期 2 小时需定时刷新。',
  },
  dingtalk: {
    provider: 'dingtalk', label: '钉钉',
    authUrl: 'https://oapi.dingtalk.com/gettoken',
    credentials: ['AppKey (Client ID)', 'AppSecret (Client Secret)', 'CorpId', '回调域名'],
    callback: '/api/org/connectors/dingtalk/callback',
    steps: [
      '在钉钉开放平台创建企业内部应用，获取 AppKey 与 AppSecret',
      '设置可信回调域名与通讯录读权限',
      '构造授权页 URL 获取 code，用 code + access_token 换取 userId / unionId',
      '按应用维度缓存 access_token（7200 秒）并读取部门树',
    ],
    note: 'CorpId 与 AppSecret 仅存服务端；access_token 按应用缓存，避免频繁换取触发限流。',
  },
  wecom: {
    provider: 'wecom', label: '企业微信',
    authUrl: 'https://open.weixin.qq.com/connect/oauth2/authorize',
    credentials: ['CorpID', 'Secret / Suite ID', 'AgentId', '可信域名'],
    callback: '/api/org/connectors/wecom/callback',
    steps: [
      '在企业微信管理后台创建自建应用，获取 CorpID、Secret 与 AgentId',
      '配置应用可信域名（带端口需完全一致）与通讯录同步权限',
      '按 scope=snsapi_base（静默）/ snsapi_privateinfo（敏感）构造授权链接',
      '回调拿 code 换取 access_token 与 userId，读取部门成员',
    ],
    note: 'redirect_uri 域名必须与可信域名完全一致；敏感信息授权需单独申请 scope 权限。',
  },
  oss: {
    provider: 'oss', label: '其他 OA / OSS',
    authUrl: '/oauth/authorize',
    credentials: ['Client ID', 'Client Secret', '授权端点', '回调地址'],
    callback: '/api/org/connectors/oss/callback',
    steps: [
      '在第三方 OA / OSS 系统注册应用，获取 Client ID 与 Client Secret',
      '配置 OAuth2 授权端点、令牌端点与回调地址',
      '跳转授权页获取 code，后端用 code 换取 access_token',
      '按约定接口读取组织与成员信息',
    ],
    note: '走通用 OAuth2 / SSO 适配器，具体端点由租户配置；凭据以引用标识存服务端。',
  },
}

/** 演示级授权状态机：disconnected → authorizing → connected；expired 可重试。 */
export function nextConnectorStatus(current: ConnectorStatus, action: 'start' | 'callback' | 'expire' | 'reset'): ConnectorStatus {
  if (action === 'start') return 'authorizing'
  if (action === 'callback') return 'connected'
  if (action === 'expire') return 'expired'
  if (action === 'reset') return 'disconnected'
  return current
}

export function isKnownProvider(value: string): value is OaProvider {
  return value === 'feishu' || value === 'dingtalk' || value === 'wecom' || value === 'oss'
}

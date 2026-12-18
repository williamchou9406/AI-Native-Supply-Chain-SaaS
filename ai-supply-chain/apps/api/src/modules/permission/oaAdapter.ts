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

/** 统一展示顺序：飞书 → 钉钉 → 企业微信 → 其他办公系统。 */
export const OA_PROVIDER_ORDER: OaProvider[] = ['feishu', 'dingtalk', 'wecom', 'oss']

export const OA_GUIDES: Record<OaProvider, OaGuide> = {
  feishu: {
    provider: 'feishu', label: '飞书',
    authUrl: '',
    credentials: ['应用编号', '应用密钥', '回调地址'],
    callback: '/api/org/connectors/feishu/callback',
    steps: [
      '在飞书开放平台创建企业自建应用，获取应用编号与应用密钥',
      '配置回调地址与「获取用户基本信息」「通讯录」权限',
      '前端跳转授权页获取授权码，后端用授权码与应用密钥换取用户访问令牌',
      '用应用编号与应用密钥换取企业访问令牌，读取部门与成员',
    ],
    note: '应用密钥仅存服务端凭据引用，禁止下发前端或写入日志；访问令牌有效期 2 小时，需定时刷新。',
  },
  dingtalk: {
    provider: 'dingtalk', label: '钉钉',
    authUrl: '',
    credentials: ['应用键', '应用密钥', '企业编号', '回调域名'],
    callback: '/api/org/connectors/dingtalk/callback',
    steps: [
      '在钉钉开放平台创建企业内部应用，获取应用键与应用密钥',
      '设置可信回调域名与通讯录读取权限',
      '构造授权页地址获取授权码，用授权码与访问令牌换取用户编号与统一编号',
      '按应用维度缓存访问令牌（7200 秒）并读取部门树',
    ],
    note: '企业编号与应用密钥仅存服务端；访问令牌按应用缓存，避免频繁换取触发限流。',
  },
  wecom: {
    provider: 'wecom', label: '企业微信',
    authUrl: '',
    credentials: ['企业编号', '应用密钥 / 套件编号', '应用编号', '可信域名'],
    callback: '/api/org/connectors/wecom/callback',
    steps: [
      '在企业微信管理后台创建自建应用，获取企业编号、应用密钥与应用编号',
      '配置应用可信域名（带端口需完全一致）与通讯录同步权限',
      '按静默授权或敏感信息授权方式构造授权链接',
      '回调获取授权码，换取访问令牌与用户编号，读取部门成员',
    ],
    note: '回调域名必须与可信域名完全一致；敏感信息授权需单独申请权限。',
  },
  oss: {
    provider: 'oss', label: '其他办公系统',
    authUrl: '',
    credentials: ['客户端编号', '客户端密钥', '授权地址', '回调地址'],
    callback: '/api/org/connectors/oss/callback',
    steps: [
      '在第三方办公系统注册应用，获取客户端编号与客户端密钥',
      '配置授权地址、令牌地址与回调地址',
      '跳转授权页获取授权码，后端用授权码换取访问令牌',
      '按约定接口读取组织与成员信息',
    ],
    note: '走通用授权与单点登录适配器，具体地址由租户配置；凭据以引用标识存服务端。',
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

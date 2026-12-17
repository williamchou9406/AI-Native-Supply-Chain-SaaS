export interface CatalogLocationLite { id: string; name: string; type: string }

/** 人员池中悬浮展示的人员权限摘要。 */
export interface PersonSummary {
  name: string
  roles: string[]
  permissionNames: string[]
  regions: string[]
  nodes: string[]
  dimensions?: string[]
  fields?: string[]
}

export type OaProvider = 'feishu' | 'dingtalk' | 'wecom' | 'oss'
export type ConnectorStatus = 'disconnected' | 'authorizing' | 'connected' | 'expired'
export type DataScope = 'own' | 'store' | 'city' | 'all'

export interface OaConnector {
  id: string; provider: OaProvider; status: ConnectorStatus; credentialsRef: string
  callbackPath: string; lastSyncAt?: string; error?: string; updatedAt: string
}
export interface OrgNode {
  id: string; provider: OaProvider; kind: 'department' | 'role' | 'member'
  externalId: string; externalName: string; parentExternalId?: string; syncedAt: string
}
export interface OrgMapping {
  id: string; provider: OaProvider; externalRole: string; internalRole: string
  scope: string; createdAt: string
}

import { api } from './client'

export interface ConnectorView {
  id: string; name: string; domain: string; vendor: string; protocol: string; direction: string
  environment: string; status: string; config?: Record<string, unknown>; enabled: boolean
  lastSyncAt: string; lastFullSyncAt: string; lastError: string
  rawCount: number; pendingCount: number; rejectedCount: number
  createdAt?: string; updatedAt?: string
}

export interface ConnectorFieldMeta {
  key: string; label: string; type: string; required: boolean; enumValues: string[]
}
export interface ConnectorObjectMeta {
  type: string; label: string; sheetName: string; fields: ConnectorFieldMeta[]
}
export interface ConnectorMeta {
  objectTypes: ConnectorObjectMeta[]
  transforms: Array<{ value: string; label: string }>
  protocols: Array<{ value: string; label: string }>
}

export interface ExternalField {
  rawName: string; label: string; description: string; type: string
  required: boolean; example: string; objectType?: string
}
export interface ParsedApiDoc {
  title: string; version: string; endpoints: string[]; fields: ExternalField[]
  suggestedObjectType: string; notes: string[]; redactedText?: string
}

export interface FieldMapping {
  id?: string; objectType: string; externalField: string; internalField: string
  transform: string; transformConfig?: Record<string, unknown>; sortOrder?: number
}
export interface ValueMapping { id?: string; objectType: string; fieldName: string; externalValue: string; internalValue: string }
export interface Binding { id: string; entityType: string; externalId: string; internalId: string }
export interface MappingVersion { id: string; objectType: string; version: string; operatorName: string; note: string; createdAt: string }
export interface MappingBundle {
  fieldMappings: FieldMapping[]; valueMappings: ValueMapping[]; bindings: Binding[]; versions: MappingVersion[]
}

export interface AssistSuggestion {
  internalField: string; internalLabel: string; externalField: string; externalLabel: string
  transform: string; confidence: number; reason: string
}
export interface AssistPlanResponse {
  connectorId: string; objectType: string
  suggestions: AssistSuggestion[]; unmatchedInternal: string[]; unmatchedExternal: string[]
}
export interface DraftMappingInput { externalField: string; internalField: string; transform?: string; transformConfig?: Record<string, unknown> }

export interface VerifyIssue {
  code: string; severity: 'error' | 'warn'; step: 'doc' | 'mapping' | 'sandbox' | 'recheck'
  title: string; message: string; field?: string; recordId?: string; guidance: string
  fixAction?: { type: 'open-mapping' | 'open-doc' | 'auto-sample' | 'resync' | 'open-recheck' | 'open-raw'; label: string; objectType?: string; field?: string }
}
export interface VerifyStep { key: string; title: string; status: 'pass' | 'warn' | 'fail'; summary: string; details: string[] }
export interface VerifyResult {
  connectorId: string; connectorName: string; vendor: string; domain: string; protocol: string
  environment: string; objectType: string; passed: boolean; checkedAt: string
  steps: VerifyStep[]; issues: VerifyIssue[]
}
export interface AgentVerifyResult {
  result: VerifyResult
  autoDone: string[]
  needsHuman: VerifyIssue[]
  suggestions: AssistSuggestion[]
}

export interface RawRecord {
  id: string; objectType: string; externalId: string; eventId: string; status: string
  error: string; receivedAt: string; payload: string
}

export const listConnectors = () => api<ConnectorView[]>('/api/connectors')
export const createConnector = (body: Record<string, unknown>) => api<ConnectorView>('/api/connectors', { method: 'POST', body })
export const updateConnector = (id: string, body: Record<string, unknown>) => api<ConnectorView>(`/api/connectors/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const deleteConnector = (id: string) => api<{ deleted: boolean }>(`/api/connectors/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const getConnectorMeta = () => api<ConnectorMeta>('/api/connectors/meta')
export const getConnectorMappings = (id: string) => api<MappingBundle>(`/api/connectors/${encodeURIComponent(id)}/mappings`)
export const saveConnectorMappings = (id: string, body: { objectType: string; fieldMappings: Array<{ externalField: string; internalField: string; transform?: string; transformConfig?: Record<string, unknown> }>; valueMappings?: Array<{ fieldName: string; externalValue: string; internalValue: string }> }) =>
  api<MappingBundle>(`/api/connectors/${encodeURIComponent(id)}/mappings`, { method: 'PUT', body })
export const saveMappingVersion = (id: string, objectType: string, note = '') =>
  api<{ id: string; version: string }>(`/api/connectors/${encodeURIComponent(id)}/mapping-versions`, { method: 'POST', body: { objectType, note } })
export const rollbackMappingVersion = (id: string, versionId: string) =>
  api<{ objectType: string; version: string }>(`/api/connectors/${encodeURIComponent(id)}/mapping-versions/${encodeURIComponent(versionId)}/rollback`, { method: 'POST', body: {} })
export const parseApiDoc = (body: { text: string; title?: string; sourceName?: string; objectType?: string }) =>
  api<ParsedApiDoc>('/api/connectors/assist/parse-doc', { method: 'POST', body })
export const getConnectorDoc = (id: string) =>
  api<{ saved: boolean; doc: ParsedApiDoc | null }>(`/api/connectors/${encodeURIComponent(id)}/doc`)
export const saveConnectorDoc = (id: string, doc: ParsedApiDoc & { sourceName?: string }) =>
  api<ParsedApiDoc>(`/api/connectors/${encodeURIComponent(id)}/doc`, { method: 'PUT', body: doc })
export const requestAssistPlan = (id: string, body: { objectType: string; draftMappings: DraftMappingInput[]; externalFields?: ExternalField[] }) =>
  api<AssistPlanResponse>(`/api/connectors/${encodeURIComponent(id)}/assist/plan`, { method: 'POST', body })
export const verifyConnector = (id: string) =>
  api<VerifyResult>(`/api/connectors/${encodeURIComponent(id)}/verify`, { method: 'POST', body: {} })
export const agentVerifyConnector = (id: string) =>
  api<AgentVerifyResult>(`/api/connectors/${encodeURIComponent(id)}/verify/agent`, { method: 'POST', body: {} })
export const syncConnector = (id: string, mode: 'incremental' | 'full') =>
  api<{ fetched: number; accepted: number; rejected: number; skipped: number; cursor: string }>(`/api/connectors/${encodeURIComponent(id)}/sync`, { method: 'POST', body: { mode } })
export const getConnectorRaw = (id: string) => api<RawRecord[]>(`/api/connectors/${encodeURIComponent(id)}/raw`)
export const addConnectorBinding = (id: string, body: { entityType: string; externalId: string; internalId: string }) =>
  api(`/api/connectors/${encodeURIComponent(id)}/bindings`, { method: 'POST', body })
export const deleteConnectorBinding = (id: string, bindingId: string) =>
  api(`/api/connectors/${encodeURIComponent(id)}/bindings/${encodeURIComponent(bindingId)}`, { method: 'DELETE' })

/**
 * 前后端共享数据契约（第一阶段：前端工程化占位）
 * 对齐 PRD：领域模型厂商无关；所有演示数据 synthetic=true。
 * 后续阶段的 API 将按此契约实现，数据源统一为系统自动生成的初始数据与第三方系统对接同步。
 */

import type {AgentTaskCard, PlanView } from './types'

export interface ApiEnvelope<T> {
  code: number
  message: string
  data: T
  meta?: {
    source: string
    occurredAt: string
    synthetic: boolean
    ruleVersion?: string
  }
}

export interface SkuSnapshot {
  skuId: string
  name: string
  unit: string
  locationId: string
  quantity: number
  available: number
  locked: number
  inTransit: number
  batchId?: string
  expiryDate?: string
  source: string
  capturedAt: string
  synthetic: boolean
}

export interface RiskIssue {
  issueId: string
  level: 'urgent' | 'mid' | 'low'
  title: string
  description: string
  metrics: { label: string; value: string }[]
  rootCause: string
  confidence: number
  locationId: string
  skuId?: string
  detectedAt: string
  ruleVersion: string
  synthetic: boolean
}

export interface Solution {
  solutionId: string
  kind: 'recommended' | 'alternative'
  title: string
  description: string
  eta: string
  quantities: { skuId: string; amount: number; from: string; to: string }[]
  synthetic: boolean
}

export interface TransferTask {
  taskId: string
  issueId: string
  solutionId: string
  status: 'pending' | 'approved' | 'executing' | 'done'
  approver: string
  createdAt: string
  receiptRefs: string[]
  synthetic: boolean
}

export interface ShipmentRecord {
  shipmentId: string
  from: string
  to: string
  sku: string
  quantity: number
  progress: number
  eta: string
  status: string
  temperature?: number
  checkpoints: { label: string; time: string; state: string }[]
  synthetic: boolean
}

/** 数据同步批次：第三方系统对接 / 系统初始化 */
export interface ImportBatch {
  batchId: string
  sourceType: 'manual_form' | 'excel'
  importedAt: string
  rowCount: number
  accepted: number
  rejected: number
  mappingVersion: string
  errors: { row: number; field: string; reason: string }[]
  templateType?: string
  templateLabel?: string
  operatorId?: string
  operatorName?: string
  fileName?: string
  fileHash?: string
  status?: 'accepted' | 'rejected' | string
  notice?: string
}

export interface IngestBatchDetail {
  batch: ImportBatch
  rows: { id: string; rowNo: number; raw: Record<string, unknown>; normalized: Record<string, unknown>; status: string; errors: { row: number; field: string; reason: string }[] }[]
  files: { id: string; file_name: string; mime: string; size: number; sha256: string; created_at: string }[]
}

export interface ReceiptExceptionRecord {
  id: string
  receiptId: string
  receiptNo: string
  locationId: string
  locationName: string
  skuId: string
  skuCode: string
  skuName: string
  diffType: string
  expectedQty: number
  receivedQty: number
  status: string
  resolvedBy: string
  resolvedAt: string
  note: string
  createdAt: string
}

export interface AuditRecord {
  auditId: string
  actor: string
  action: string
  target: string
  occurredAt: string
  tenantId: string
}

export interface ConfirmationChecklistItem {
  id: string
  title: string
  currentValue: string
  suggestedValue: string
  accepted: boolean
  edited?: boolean
  editedFrom?: string
  fieldType?: 'fixed' | 'select' | 'number' | 'text'
  options?: string[]
  unit?: string
  planItemId?: string
}

export interface AgentTurnResponse {
  sessionId: string
  answer: string
  toolCalls: { id: string; name: string; risk: string; argsSummary: string; status: string; result?: string }[]
  plans: PlanView[]
  pendingConfirmation?: { id: string; title: string; message: string; argsSummary: string; planId?: string; stage?: 'plan' | 'execute' | 'revision'; checklist?: ConfirmationChecklistItem[] }
  uiActions: string[]
  humanState: 'idle' | 'listening' | 'thinking' | 'speaking' | 'executing' | 'error'
  source: string
  ruleVersion: string
  assumptions: string[]
  reasoning?: string[]
  taskCards?:AgentTaskCard[]
  synthetic: boolean
}

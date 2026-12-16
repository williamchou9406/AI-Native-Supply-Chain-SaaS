/**
 * 前后端共享数据契约（第一阶段：前端工程化占位）
 * 对齐 PRD：领域模型厂商无关；所有演示数据 synthetic=true。
 * 后续阶段的 API 将按此契约实现，第一批数据源为表单/Excel 导入。
 */

import type { AgentTaskCard } from './types'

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

/** 第一批数据入口：人工表单 / Excel 导入批次 */
export interface ImportBatch {
  batchId: string
  sourceType: 'manual_form' | 'excel'
  importedAt: string
  rowCount: number
  accepted: number
  rejected: number
  mappingVersion: string
  errors: { row: number; field: string; reason: string }[]
}

export interface AuditRecord {
  auditId: string
  actor: string
  action: string
  target: string
  occurredAt: string
  tenantId: string
}

export interface AgentTurnResponse {
  sessionId: string
  answer: string
  toolCalls: { id: string; name: string; risk: string; argsSummary: string; status: string; result?: string }[]
  plans: {
    planId: string; scenario: string; status: string
    items: { id: string; title: string; action: string; risk: string; status: string; progress: number; result?: string }[]
  }[]
  pendingConfirmation?: { id: string; title: string; message: string; argsSummary: string }
  uiActions: string[]
  humanState: 'idle' | 'listening' | 'thinking' | 'speaking' | 'executing' | 'error'
  source: string
  ruleVersion: string
  assumptions: string[]
  reasoning?: string[]
  taskCards?: AgentTaskCard[]
  synthetic: boolean
}

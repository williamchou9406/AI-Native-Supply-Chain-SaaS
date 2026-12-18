import { api } from './client'

export interface FoundationSummary {
  generatedAt: string
  source: string
  counts: {
    locations: number; skus: number; batches: number; snapshots: number
    salesFacts: number; inboundOrders: number; receiptRecords: number; shipments: number
    issues: number; connectors: number
  }
}

export const getFoundationSummary = () => api<FoundationSummary>('/api/foundation/summary')
export const regenerateInitialData = (confirm: string) =>
  api<FoundationSummary>('/api/foundation/regenerate', { method: 'POST', body: { confirm } })

import type { FoundationSummary } from '../../api/foundation'

const COUNT_KEYS: Array<keyof FoundationSummary['counts']> = [
  'locations', 'skus', 'batches', 'snapshots', 'salesFacts',
  'inboundOrders', 'receiptRecords', 'shipments', 'issues', 'connectors',
]

export function normalizeSummary(input: unknown): FoundationSummary | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const candidate = input as Partial<FoundationSummary>
  if (!candidate.counts || typeof candidate.counts !== 'object' || Array.isArray(candidate.counts)) return null
  const counts = {} as FoundationSummary['counts']
  for (const key of COUNT_KEYS) {
    const value = Number((candidate.counts as Record<string, unknown>)[key])
    counts[key] = Number.isFinite(value) ? value : 0
  }
  return {
    generatedAt: typeof candidate.generatedAt === 'string' ? candidate.generatedAt : '',
    source: typeof candidate.source === 'string' && candidate.source ? candidate.source : '系统自动生成',
    counts,
  }
}

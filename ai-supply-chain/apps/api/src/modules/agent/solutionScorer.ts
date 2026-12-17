export interface ScoredSolution {
  id: string
  kind: string
  title: string
  description: string
  eta: string
  quantities: unknown
  score: number
  breakdown: Record<string, number>
}

const weights = { benefit: 0.3, urgency: 0.25, confidence: 0.2, cost: 0.15, risk: 0.1 }

export function scoreSolutions(solutions: Record<string, unknown>[], confidence = 0.8): ScoredSolution[] {
  const safeConfidence = Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0.8
  return solutions.map((s, index) => {
    const kind = String(s.kind || 'alternative')
    const breakdown = {
      benefit: kind === 'recommended' ? 0.9 : 0.6,
      urgency: Math.max(0.2, safeConfidence - index * 0.1),
      confidence: safeConfidence,
      cost: kind === 'recommended' ? 0.7 : 0.5,
      risk: kind === 'recommended' ? 0.8 : 0.6,
    }
    const score = Object.entries(weights).reduce((sum, [key, weight]) =>
      sum + (breakdown[key as keyof typeof weights] || 0) * weight, 0)
    let quantities: unknown = []
    try {
      const raw = s.quantities
      quantities = Array.isArray(raw) ? raw : JSON.parse(typeof raw === 'string' ? raw : '[]')
    } catch { quantities = [] }
    return {
      id: String(s.id), kind, title: String(s.title), description: String(s.description), eta: String(s.eta),
      quantities, score: Number(score.toFixed(3)), breakdown,
    }
  }).sort((a, b) => b.score - a.score)
}

export function formatSolutions(items: ScoredSolution[]) {
  return items.map((s, i) => `方案${i + 1}「${s.title}」建议值 ${s.score}，${s.description}，时效 ${s.eta}`).join('；')
}

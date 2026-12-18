export function tempZoneLabel(value: string | null | undefined): string {
  const text = String(value || '').trim()
  if (!text) return '常温'
  if (text.includes('冷冻')) return '冷冻'
  if (text.includes('冷藏')) return '冷藏'
  if (text.includes('常温')) return '常温'
  return '常温'
}

/** 货架/环节等展示文本的中文化补充。 */
export function etaNear(eta: string): boolean {
  const match = eta.match(/([\d.]+)\s*h/i)
  if (!match) return false
  const hours = Number(match[1])
  return Number.isFinite(hours) && hours <= 2
}

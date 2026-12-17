import type { AvatarConfig } from '../../types'

export interface AvatarGenerationPreference {
  style: 'tech' | 'nature' | 'warm'
  tone: 'calm' | 'lively' | 'professional'
  nameHint?: string
}

/** 风格预设色板。切换预设时写入 config，之后的自定义颜色以 config 为准。 */
export const presetPalettes: Record<string, Partial<AvatarConfig>> = {
  navigator: { primaryColor: '#6A5BD8', accentColor: '#4DD8FF', hairColor: '#2B2445', outfitColor: '#6A5BD8' },
  guardian: { primaryColor: '#16A34A', accentColor: '#86EFAC', hairColor: '#3F2A1D', outfitColor: '#166534' },
  amberManager: { primaryColor: '#F59E0B', accentColor: '#FDE68A', hairColor: '#4A2E1B', outfitColor: '#B45309' },
}

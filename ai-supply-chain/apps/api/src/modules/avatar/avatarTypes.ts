export interface AvatarConfig {
  name: string
  presetId: string
  assetType: 'glb' | 'vrm'
  primaryColor: string
  accentColor: string
  hairColor: string
  outfitColor: string
  accessory: 'badge' | 'glowRing' | 'headset' | 'none'
  expressionSet: string[]
  voiceEnabled: boolean
  persona: 'professional' | 'warm' | 'playful' | 'witty'
}

export interface AvatarGenerationPreference {
  style: 'tech' | 'nature' | 'warm'
  tone: 'calm' | 'lively' | 'professional'
  nameHint?: string
}

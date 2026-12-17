import { create } from 'zustand'
import type { AvatarConfig } from '../types'
import { generateAvatar, getAvatarConfig, saveAvatarConfig } from '../api/client'

const KEY = 'supply_agent_avatar'

const fallback: AvatarConfig = {
  name: '星野领航员', presetId: 'navigator', assetType: 'glb',
  primaryColor: '#6A5BD8', accentColor: '#4DD8FF', hairColor: '#B8A8FF',
  outfitColor: '#7A6BE8', accessory: 'glowRing',
  expressionSet: ['idle', 'listening', 'thinking', 'speaking', 'executing', 'error'], voiceEnabled: true,
  persona: 'playful',
}

function load(): AvatarConfig {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(KEY) : null
    return raw ? { ...fallback, ...JSON.parse(raw) as AvatarConfig } : fallback
  } catch (e) {
    console.error('读取本地头像配置失败', e)
    return fallback
  }
}

interface AvatarState {
  config: AvatarConfig
  setConfig: (config: AvatarConfig) => void
  loadFromServer: () => void
  save: () => void
  generate: (preference: { style: 'tech' | 'nature' | 'warm'; tone: 'calm' | 'lively' | 'professional'; nameHint?: string }) => void
}

export const useAvatarStore = create<AvatarState>((set, get) => ({
  config: load(),
  setConfig: (config) => {
    set({ config })
    if (typeof window !== 'undefined') {
      try { window.localStorage.setItem(KEY, JSON.stringify(config)) } catch { /* 隐私模式/配额限制忽略 */ }
    }
  },
  loadFromServer: () => {
    getAvatarConfig<{ config: AvatarConfig | null }>().then((res) => {
      if (res.config) get().setConfig({ ...get().config, ...res.config, persona: res.config.persona || get().config.persona })
    }).catch((e) => console.error('加载服务端头像配置失败', e))
  },
  save: () => {
    const config = get().config
    saveAvatarConfig<{ config: AvatarConfig }>(config).then((res) =>
      get().setConfig({ ...res.config, persona: res.config.persona || get().config.persona }),
    ).catch((e) => console.error('保存头像配置失败', e))
  },
  generate: (preference) => {
    generateAvatar<{ config: AvatarConfig }>(preference).then((res) =>
      get().setConfig({ ...res.config, persona: res.config.persona || get().config.persona }))
      .catch((e) => console.error('生成头像失败', e))
  },
}))

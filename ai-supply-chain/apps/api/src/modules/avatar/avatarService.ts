import { db } from '../../db'
import type { AvatarConfig, AvatarGenerationPreference } from './avatarTypes'
import { suggestAvatarName } from './nameGenerator'

const defaults: Record<string, Partial<AvatarConfig>> = {
  navigator: { primaryColor: '#6A5BD8', accentColor: '#4DD8FF', hairColor: '#B8A8FF', outfitColor: '#7A6BE8', accessory: 'glowRing' },
  guardian: { primaryColor: '#16A34A', accentColor: '#86EFAC', hairColor: '#65A30D', outfitColor: '#22C55E', accessory: 'badge' },
  amberManager: { primaryColor: '#F59E0B', accentColor: '#FDE68A', hairColor: '#92400E', outfitColor: '#D97706', accessory: 'headset' },
}

export function generateAvatar(pref: AvatarGenerationPreference): AvatarConfig {
  const presetId = pref.style === 'nature' ? 'guardian' : pref.style === 'warm' ? 'amberManager' : 'navigator'
  return {
    name: suggestAvatarName(pref),
    presetId,
    assetType: 'glb',
    ...defaults[presetId],
    expressionSet: ['idle', 'listening', 'thinking', 'speaking', 'executing', 'error'],
    voiceEnabled: true,
    persona: pref.tone === 'professional' ? 'professional' : pref.tone === 'lively' ? 'playful' : 'warm',
  } as AvatarConfig
}

export async function getAvatar(tenantId: string, userId: string): Promise<AvatarConfig | null> {
  const rows = await db.query('SELECT * FROM user_avatars WHERE tenant_id=? AND user_id=? LIMIT 1', [tenantId, userId])
  if (!rows.length) return null
  const r = rows[0]
  return {
    name: r.name as string, presetId: r.preset_id as string, assetType: r.asset_type as AvatarConfig['assetType'],
    primaryColor: r.primary_color as string, accentColor: r.accent_color as string, hairColor: r.hair_color as string,
    outfitColor: r.outfit_color as string, accessory: r.accessory as AvatarConfig['accessory'],
    expressionSet: JSON.parse(r.expression_set as string), voiceEnabled: Number(r.voice_enabled) === 1,
    persona: (r.persona as AvatarConfig['persona']) || 'playful',
  }
}

export async function saveAvatar(tenantId: string, userId: string, config: AvatarConfig): Promise<AvatarConfig> {
  const now = new Date().toISOString()
  const values = [config.name, config.presetId, config.assetType, config.primaryColor, config.accentColor,
    config.hairColor, config.outfitColor, config.accessory, JSON.stringify(config.expressionSet),
    config.voiceEnabled ? 1 : 0, config.persona || 'playful', now]
  await db.transaction(async (tx) => {
    const existing = await tx.query('SELECT id FROM user_avatars WHERE tenant_id=? AND user_id=? LIMIT 1', [tenantId, userId])
    if (existing.length) {
      await tx.execute(`UPDATE user_avatars SET name=?,preset_id=?,asset_type=?,primary_color=?,accent_color=?,hair_color=?,
        outfit_color=?,accessory=?,expression_set=?,voice_enabled=?,persona=?,updated_at=? WHERE id=?`, [...values, existing[0].id])
    } else {
      await tx.execute(`INSERT INTO user_avatars(id,tenant_id,user_id,name,preset_id,asset_type,primary_color,accent_color,
        hair_color,outfit_color,accessory,expression_set,voice_enabled,persona,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), tenantId, userId, ...values, now])
    }
  })
  return config
}

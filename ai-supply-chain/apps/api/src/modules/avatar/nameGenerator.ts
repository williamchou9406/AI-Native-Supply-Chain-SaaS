import type { AvatarGenerationPreference } from './avatarTypes'

const prefixes: Record<string, string[]> = {
  tech: ['星野', '极光', '量子', '蓝屿'],
  nature: ['青禾', '松果', '林鹿', '晨露'],
  warm: ['琥珀', '暖阳', '橙心', '糖霜'],
}
const suffixes: Record<string, string[]> = {
  calm: ['智能体', '小助手', '伙伴', '顾问'],
  lively: ['精灵', '搭档', '同学', '队长'],
  professional: ['主管', '参谋', '管家', '领航员'],
}

export function suggestAvatarName(pref: AvatarGenerationPreference): string {
  if (pref.nameHint?.trim()) return pref.nameHint.trim().slice(0, 20)
  const first = prefixes[pref.style] || prefixes.tech
  const second = suffixes[pref.tone] || suffixes.professional
  const seed = Math.floor(Math.random() * first.length * second.length)
  return `${first[seed % first.length]}${second[Math.floor(seed / first.length) % second.length]}`
}

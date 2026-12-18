import type { BrandPalette } from '../../api/portal'

export interface BrandPaletteOption {
  id: Exclude<BrandPalette, 'custom'>
  label: string
  desc: string
  colors: [string, string, string]
}

export const BRAND_PALETTES: BrandPaletteOption[] = [
  { id: 'classic', label: '经典紫', desc: '发布会经典紫青配色', colors: ['#6A5BD8', '#8A7BFF', '#22C1C3'] },
  { id: 'ocean', label: '海洋蓝', desc: '清爽通透的蓝青配色', colors: ['#2563EB', '#60A5FA', '#06B6D4'] },
  { id: 'emerald', label: '森系绿', desc: '沉稳自然的绿色系', colors: ['#0F766E', '#34D399', '#059669'] },
  { id: 'sunset', label: '暖阳橙', desc: '温暖有活力的橙金色', colors: ['#EA580C', '#FB923C', '#F59E0B'] },
  { id: 'rose', label: '玫瑰红', desc: '柔和醒目的玫红色', colors: ['#DB2777', '#F472B6', '#FB7185'] },
  { id: 'graphite', label: '石墨黑', desc: '克制专业的黑白灰', colors: ['#1F2937', '#4B5563', '#9CA3AF'] },
  { id: 'violet', label: '紫罗兰', desc: '优雅深邃的紫色渐变', colors: ['#7C3AED', '#A78BFA', '#C4B5FD'] },
  { id: 'mint', label: '薄荷青', desc: '清新通透的青绿色', colors: ['#0D9488', '#2DD4BF', '#99F6E4'] },
  { id: 'amber', label: '琥珀金', desc: '沉稳高级的琥珀金色', colors: ['#B45309', '#F59E0B', '#FDE68A'] },
]

export function getBrandPalette(id: string | undefined | null): BrandPaletteOption {
  return BRAND_PALETTES.find((item) => item.id === id) || BRAND_PALETTES[0]
}

/** 解析调色板颜色：自定义调色板使用用户提供的三色，否则取预设。 */
export function resolveBrandColors(
  id: string | undefined | null,
  customPalette?: string[],
): { label: string; desc: string; colors: [string, string, string] } {
  if (id === 'custom') {
    const colors = customPalette && customPalette.length === 3
      && customPalette.every((color) => /^#[0-9a-fA-F]{6}$/.test(color))
      ? customPalette as [string, string, string]
      : BRAND_PALETTES[0].colors
    return { label: '自定义配色', desc: '由你自定义的专属配色', colors }
  }
  const preset = getBrandPalette(id)
  return { label: preset.label, desc: preset.desc, colors: preset.colors }
}

import { api } from './client'

export type LoginStyle = 'classic' | 'minimal' | 'dark' | 'vibrant' | 'glass' | 'tech' | 'neon' | 'custom'
export type BrandPalette = 'classic' | 'ocean' | 'emerald' | 'sunset' | 'rose' | 'graphite' | 'violet' | 'mint' | 'amber' | 'custom'
export type CustomStyleTone = 'dark' | 'light' | 'brand'
export interface CustomStyle { angle: number; tone: CustomStyleTone }

export interface PortalBranding {
  brandName: string
  moduleTitle: string
  logoMark: string
  logoImage: string
  brandColor: string
  brandPalette: BrandPalette
  customPalette: string[]
  customStyle: CustomStyle
  tagline: string
  loginStyle: LoginStyle
  portalDomain: string
  portalSlug: string
  ossEntryUrl: string
  matchedBySlug: boolean
  fromOss: boolean
}

export interface PortalSettings {
  brandName: string
  moduleTitle: string
  logoMark: string
  logoImage: string
  brandColor: string
  brandPalette: BrandPalette
  customPalette: string[]
  customStyle: CustomStyle
  tagline: string
  loginStyle: LoginStyle
  portalDomain: string
  portalSlug: string
  ossEntryUrl: string
  allowedOrigins: string[]
  updatedBy: string
  updatedAt: string
}

export const DEFAULT_BRANDING: PortalBranding = {
  brandName: '原生智能供应链',
  moduleTitle: '品牌与专属门户',
  logoMark: '',
  logoImage: '',
  brandColor: '#6A5BD8',
  brandPalette: 'classic',
  customPalette: ['#6A5BD8', '#8A7BFF', '#22C1C3'],
  customStyle: { angle: 150, tone: 'dark' },
  tagline: '供应链的事，智能先想到，你来决定。',
  loginStyle: 'classic',
  portalDomain: '',
  portalSlug: 'default',
  ossEntryUrl: '',
  matchedBySlug: false,
  fromOss: false,
}

export function getPortalBranding(options: { portal?: string; from?: string } = {}) {
  const qs = new URLSearchParams()
  if (options.portal) qs.set('portal', options.portal)
  if (options.from) qs.set('from', options.from)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return api<PortalBranding>(`/api/portal/branding${suffix}`, { auth: false })
}

export function getPortalSettings() {
  return api<PortalSettings>('/api/portal/settings')
}

export function savePortalSettings(input: Partial<PortalSettings>) {
  return api<PortalSettings>('/api/portal/settings', { method: 'PUT', body: input })
}

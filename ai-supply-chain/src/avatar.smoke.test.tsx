import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import React from 'react'
import { AvatarFallback } from './features/avatar/AvatarFallback'
import type { AvatarConfig } from './types'

const config: AvatarConfig = {
  name: '星野领航员', presetId: 'navigator', assetType: 'glb',
  primaryColor: '#6A5BD8', accentColor: '#4DD8FF', hairColor: '#B8A8FF',
  outfitColor: '#7A6BE8', accessory: 'glowRing', expressionSet: ['idle'], voiceEnabled: true, persona: 'playful',
}

describe('数字人降级形象', () => {
  it('渲染名字与状态', () => {
    const html = renderToStaticMarkup(React.createElement(AvatarFallback, { config, state: 'thinking' }))
    expect(html).toContain('aria-label="星野领航员 数字人"')
    expect(html).toContain('思考中')
  })
})

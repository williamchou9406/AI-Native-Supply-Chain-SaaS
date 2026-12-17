import { useCallback, useState } from 'react'
import { useAvatarStore } from '../../store/avatar'
import { useDialogA11y } from '../../hooks/useDialogA11y'
import { useAgentStore } from '../../store/agent'
import { personaOptions } from '../../utils/personaCopy'
import { presetPalettes, type AvatarGenerationPreference } from './avatarTypes'
import { AvatarCanvas } from './AvatarCanvas'

const presets = [
  { id: 'navigator', name: '星际领航员', style: 'tech' as const },
  { id: 'guardian', name: '森林守护者', style: 'nature' as const },
  { id: 'amberManager', name: '琥珀店长', style: 'warm' as const },
]
const colors = ['#6A5BD8', '#16A34A', '#F59E0B', '#2563EB', '#8A7BFF', '#DC2626']

export default function AvatarConfigPanel() {
  const config = useAvatarStore((s) => s.config)
  const setConfig = useAvatarStore((s) => s.setConfig)
  const save = useAvatarStore((s) => s.save)
  const generate = useAvatarStore((s) => s.generate)
  const configOpen = useAgentStore((s) => s.configOpen)
  const setConfigOpen = useAgentStore((s) => s.setConfigOpen)
  const refreshGreeting = useAgentStore((s) => s.refreshGreeting)
  const close = useCallback(() => setConfigOpen(false), [setConfigOpen])
  const dialogRef = useDialogA11y(configOpen, close)
  const [style, setStyle] = useState<AvatarGenerationPreference['style']>('tech')
  const [tone, setTone] = useState<AvatarGenerationPreference['tone']>('professional')
  const [nameHint, setNameHint] = useState('')

  return (
    <div ref={dialogRef} className="avatar-overlay" role="dialog" aria-modal="true" aria-label="数字人设定">
      <div className="avatar-dialog glass">
        <div className="avatar-dialog-head">
          <div><span className="kicker">数字人 · 自定义形象</span><h2>设定你的数字人伙伴</h2></div>
          <button className="chip" onClick={() => setConfigOpen(false)}>关闭</button>
        </div>
        <div className="avatar-config-body">
          <div className="avatar-config-form">
            <label>风格预设</label>
            <div className="avatar-choice-row">
              {presets.map((p) => (
                <button key={p.id} className={`avatar-choice ${config.presetId === p.id ? 'active' : ''}`}
                  onClick={() => setConfig({ ...config, ...presetPalettes[p.id], presetId: p.id })}>{p.name}</button>
              ))}
            </div>
            <label>偏好生成</label>
            <div className="avatar-choice-row">
              <select value={style} onChange={(e) => setStyle(e.target.value as typeof style)}>
                <option value="tech">科技感</option><option value="nature">自然感</option><option value="warm">温暖感</option>
              </select>
              <select value={tone} onChange={(e) => setTone(e.target.value as typeof tone)}>
                <option value="professional">专业</option><option value="lively">活泼</option><option value="calm">沉稳</option>
              </select>
              <button className="chip ai" onClick={() => generate({ style, tone, nameHint })}>生成形象与名字</button>
            </div>
            <label>对话风格</label>
            <div className="avatar-choice-row">
              {personaOptions.map((persona) => (
                <button
                  key={persona.id}
                  type="button"
                  className={`avatar-choice ${(config.persona || 'playful') === persona.id ? 'active' : ''}`}
                  onClick={() => { setConfig({ ...config, persona: persona.id }); refreshGreeting() }}
                  title={persona.desc}
                >
                  {persona.label}
                </button>
              ))}
            </div>
            <label>名字</label>
            <input value={config.name} onChange={(e) => setConfig({ ...config, name: e.target.value })} aria-label="数字人名字" />
            <label>命名提示（可选）</label>
            <input value={nameHint} onChange={(e) => setNameHint(e.target.value)} placeholder="例如：小满、星野、阿禾" aria-label="命名提示" />
            <label>主色</label>
            <div className="avatar-choice-row">
              {colors.map((c) => <button key={c} className="avatar-swatch" style={{ background: c }}
                onClick={() => setConfig({ ...config, primaryColor: c })} aria-label={`选择主色 ${c}`} />)}
            </div>
            <label>配饰</label>
            <div className="avatar-choice-row">
              {(['badge', 'glowRing', 'headset', 'none'] as const).map((a) => (
                <button key={a} className={`avatar-choice ${config.accessory === a ? 'active' : ''}`}
                  onClick={() => setConfig({ ...config, accessory: a })}>{{ badge: '徽章', glowRing: '光环', headset: '耳机', none: '无' }[a]}</button>
              ))}
            </div>
            <button className="btn primary" onClick={() => { window.localStorage.setItem('supply_agent_configured', '1'); window.dispatchEvent(new Event('agent-configured')); save(); setConfigOpen(false) }}>保存并启用</button>
          </div>
          <div className="avatar-config-preview">
            <AvatarPreview config={config} />
            <div className="avatar-preview-name">{config.name}</div>
            <small>设定完成后，点击右下角数字人即可唤起 Agent</small>
          </div>
        </div>
      </div>
    </div>
  )
}

function AvatarPreview({ config }: { config: import('../../types').AvatarConfig }) {
  return (
    <div className="avatar-preview-card" style={{ background: `radial-gradient(circle at 50% 35%, ${config.primaryColor}44, #1b1638 70%)` }}>
      <AvatarCanvas config={config} state="idle" height={188} interactive />
    </div>
  )
}

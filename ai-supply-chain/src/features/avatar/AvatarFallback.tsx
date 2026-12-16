import type { AvatarConfig, HumanState } from '../../types'

const labels: Record<HumanState, string> = {
  idle: '在线', listening: '倾听中', thinking: '思考中', speaking: '正在回答', executing: '执行中', error: '需要注意',
}

export function AvatarFallback({ config, state, height = 92 }: { config: AvatarConfig; state: HumanState; height?: number }) {
  return (
    <div className={`avatar-fallback state-${state}`} style={{ height, width: height }} aria-label={`${config.name} 数字人`}>
      <div className="fallback-face" style={{ background: `linear-gradient(135deg, ${config.primaryColor}, ${config.accentColor})` }}>
        <span className="fallback-eye left" /><span className="fallback-eye right" />
      </div>
      <span className="fallback-state">{labels[state]}</span>
    </div>
  )
}

import {
  Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { ContactShadows, useGLTF, useProgress } from '@react-three/drei'
import * as THREE from 'three'
import type { AvatarConfig, HumanState } from '../../types'
import { AvatarFallback } from './AvatarFallback'

const ASSET_URL = '/avatars/presets/navigator.glb'
useGLTF.preload(ASSET_URL)

const presetPalettes: Record<string, Partial<AvatarConfig>> = {
  navigator: { primaryColor: '#6A5BD8', accentColor: '#4DD8FF', hairColor: '#2B2445', outfitColor: '#6A5BD8' },
  guardian: { primaryColor: '#16A34A', accentColor: '#86EFAC', hairColor: '#3F2A1D', outfitColor: '#166534' },
  amberManager: { primaryColor: '#F59E0B', accentColor: '#FDE68A', hairColor: '#4A2E1B', outfitColor: '#B45309' },
}

class AvatarErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  componentDidCatch(error: Error) {
    console.warn('3D Avatar 加载失败，已切换为轻量形象', error)
  }

  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const handler = (event: MediaQueryListEvent) => setReduced(event.matches)
    query.addEventListener?.('change', handler)
    return () => query.removeEventListener?.('change', handler)
  }, [])
  return reduced
}

function AvatarObject({
  config, state, active, reducedMotion,
}: {
  config: AvatarConfig; state: HumanState; active: boolean; reducedMotion: boolean
}) {
  const { scene } = useGLTF(ASSET_URL)
  const group = useRef<THREE.Group>(null)
  const cloned = useMemo(() => scene.clone(true), [scene])

  useEffect(() => {
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh & { material?: THREE.MeshStandardMaterial }
      if (!mesh.isMesh || !mesh.material) return
      const material = mesh.material.clone()
      const name = (material.name || '').toLowerCase()
      const color = (material.color?.getHexString() || '').toLowerCase()
      if (name.includes('hair') || color === 'b8a8ff') material.color.set(config.hairColor)
      else if (name.includes('outfit') || color === '7a6be8') material.color.set(config.outfitColor)
      else if (name.includes('accent') || color === '4dd8ff') material.color.set(config.accentColor)
      else if (name.includes('primary') || color === '6a5bd8') material.color.set(config.primaryColor)
      mesh.material = material
    })
  }, [cloned, config.primaryColor, config.accentColor, config.hairColor, config.outfitColor])

  const transform = useMemo(() => {
    const box = new THREE.Box3().setFromObject(cloned)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const scale = 1.32 / (Math.max(size.x, size.y, size.z) || 1)
    return {
      scale,
      x: -center.x * scale,
      y: -center.y * scale - 0.1,
      z: -center.z * scale,
    }
  }, [cloned])

  useFrame((frame) => {
    if (!group.current) return
    const t = frame.clock.elapsedTime
    const targetRotation = reducedMotion ? 0 : active ? 0.16 : Math.sin(t * 0.55) * 0.22
    group.current.rotation.y += (targetRotation - group.current.rotation.y) * 0.06
    const amplitude = reducedMotion ? 0 : active ? 0.035 : state === 'thinking' || state === 'executing' ? 0.032 : 0.018
    group.current.position.y = transform.y + Math.sin(t * (state === 'executing' ? 2.6 : 1.4)) * amplitude
  })

  return (
    <group ref={group} scale={transform.scale} position={[transform.x, transform.y, transform.z]}>
      <primitive object={cloned} />
      {config.accessory === 'glowRing' && (
        <mesh position={[0, 0.62, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.24, 0.014, 10, 36]} />
          <meshBasicMaterial color={config.accentColor} transparent opacity={0.85} />
        </mesh>
      )}
      {config.accessory === 'badge' && (
        <mesh position={[0.3, 0.16, 0.26]}>
          <sphereGeometry args={[0.055, 16, 16]} />
          <meshBasicMaterial color={config.accentColor} />
        </mesh>
      )}
      {config.accessory === 'headset' && (
        <mesh position={[0, 0.42, 0]} rotation={[0, 0, Math.PI]}>
          <torusGeometry args={[0.3, 0.018, 10, 36, Math.PI]} />
          <meshStandardMaterial color={config.accentColor} metalness={0.4} roughness={0.3} />
        </mesh>
      )}
    </group>
  )
}

function AvatarLoader() {
  const { active, progress } = useProgress()
  if (!active) return null
  return <div className="avatar-loading">形象加载 {Math.round(progress)}%</div>
}

export function AvatarCanvas({
  config, state, height = 92, interactive = false,
}: {
  config: AvatarConfig; state: HumanState; height?: number; interactive?: boolean
}) {
  const reducedMotion = useReducedMotion()
  const effectiveConfig = useMemo<AvatarConfig>(() => ({ ...config, ...presetPalettes[config.presetId] }), [config])
  const [active, setActive] = useState(false)
  const supported = useMemo(() => {
    if (typeof document === 'undefined') return false
    const canvas = document.createElement('canvas')
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'))
  }, [])
  const fallback = <AvatarFallback config={effectiveConfig} state={state} height={height} />

  if (!supported || effectiveConfig.assetType === 'vrm') return fallback

  return (
    <AvatarErrorBoundary fallback={fallback}>
      <div
        className={`avatar-canvas state-${state} ${active && interactive ? 'active' : ''}`}
        style={{ width: height, height }}
        aria-label={`${effectiveConfig.name} 数字人`}
        onPointerEnter={() => interactive && setActive(true)}
        onPointerLeave={() => interactive && setActive(false)}
      >
        <Canvas
          camera={{ position: [0, 0.1, 3.55], fov: 36 }}
          dpr={[1, 1.75]}
          gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping
            gl.toneMappingExposure = 1.1
          }}
        >
          <ambientLight intensity={0.85} />
          <hemisphereLight args={['#ffffff', effectiveConfig.primaryColor, 0.65]} />
          <directionalLight position={[3, 4, 5]} intensity={1.35} />
          <pointLight position={[-3, 1.2, 2]} intensity={0.75} color={effectiveConfig.accentColor} />
          <Suspense fallback={null}>
            <AvatarObject config={effectiveConfig} state={state} active={active} reducedMotion={reducedMotion} />
            <ContactShadows position={[0, -0.92, 0]} opacity={0.22} scale={2.8} blur={2.8} far={2.6} />
          </Suspense>
        </Canvas>
        <AvatarLoader />
        <span className="avatar-state-dot" aria-hidden="true" />
      </div>
    </AvatarErrorBoundary>
  )
}

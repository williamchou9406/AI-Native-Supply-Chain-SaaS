import { Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { ContactShadows, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import type { AvatarConfig, HumanState } from '../../types'
import { AvatarFallback } from './AvatarFallback'

const ASSET_URL = '/avatars/presets/navigator.glb'
useGLTF.preload(ASSET_URL)

function AvatarObject({ config, state }: { config: AvatarConfig; state: HumanState }) {
  const { scene } = useGLTF(ASSET_URL)
  const group = useRef<THREE.Group>(null)
  const cloned = useMemo(() => scene.clone(true), [scene])

  useEffect(() => {
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh & { material?: THREE.MeshStandardMaterial }
      if (!mesh.isMesh || !mesh.material) return
      const material = mesh.material.clone()
      if (material.name?.toLowerCase().includes('primary') || material.color?.getHexString() === '6a5bd8') material.color.set(config.primaryColor)
      else if (material.name?.toLowerCase().includes('accent')) material.color.set(config.accentColor)
      mesh.material = material
    })
  }, [cloned, config.primaryColor, config.accentColor])

  const box = new THREE.Box3().setFromObject(cloned)
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  const scale = 1.35 / (Math.max(size.x, size.y, size.z) || 1)
  const baseX = -center.x * scale
  const baseY = -center.y * scale - 0.12
  const baseZ = -center.z * scale

  useFrame((s) => {
    if (!group.current) return
    const t = s.clock.elapsedTime
    group.current.rotation.y = Math.sin(t * 0.6) * 0.25
    group.current.position.y = baseY + Math.sin(t * (state === 'thinking' ? 2.2 : 1.3)) * 0.025
  })

  return (
    <group ref={group} scale={scale} position={[baseX, baseY, baseZ]}>
      <primitive object={cloned} />
    </group>
  )
}

export function AvatarCanvas({ config, state, height = 92 }: { config: AvatarConfig; state: HumanState; height?: number }) {
  const supported = typeof document !== 'undefined' && !!document.createElement('canvas').getContext('webgl2')
  if (!supported || config.assetType === 'vrm') return <AvatarFallback config={config} state={state} height={height} />
  return (
    <div className={`avatar-canvas state-${state}`} style={{ width: height, height }} aria-label={`${config.name} 数字人`}>
      <Canvas camera={{ position: [0, 0.15, 3.6], fov: 38 }} dpr={[1, 1.5]} gl={{ alpha: true, antialias: true }}>
        <ambientLight intensity={1.2} />
        <directionalLight position={[3, 4, 5]} intensity={1.4} />
        <pointLight position={[-3, 1, 2]} intensity={0.8} color={config.accentColor} />
        <Suspense fallback={null}>
          <AvatarObject config={config} state={state} />
          <ContactShadows position={[0, -1.1, 0]} opacity={0.18} scale={3} blur={2.5} far={3} />
        </Suspense>
      </Canvas>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import {
  buildWorkstationScene,
  HERO_SCENE_MODES,
  type HeroSceneVariant,
} from './three/buildWorkstationScene'

export interface Hero3DCanvasProps {
  variant: HeroSceneVariant
}

function detectDarkTheme(): boolean {
  if (typeof document === 'undefined') return false
  const root = document.documentElement
  const attr = root.getAttribute('data-theme')
  if (attr === 'dark') return true
  if (attr === 'light') return false
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}

const DEFAULT_THETA = 0.54
const DEFAULT_PHI = 1.16
const DEFAULT_RADIUS = 5.9

/**
 * Lightweight, lazy-loaded WebGL 3D workstation canvas.
 *
 * - Full 3D spherical drag orbit (horizontal 360° + vertical tilt) with pointer capture
 * - Click/tap triggers an interactive data-flow burst & cycles the active 3D mode
 * - Capped DPR (<= 1.5) and pauses rendering off-screen via IntersectionObserver
 */
export default function Hero3DCanvas({ variant }: Hero3DCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [modeIndex, setModeIndex] = useState(0)
  const modeRef = useRef(0)
  const pulseRef = useRef(0)

  const modes = HERO_SCENE_MODES[variant]

  useEffect(() => {
    modeRef.current = modeIndex
    pulseRef.current = 1
  }, [modeIndex])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.domElement.className = 'hero-webgl-canvas'
    host.appendChild(renderer.domElement)

    const workstation = buildWorkstationScene(variant, detectDarkTheme())

    const resize = () => {
      const rect = host.getBoundingClientRect()
      const w = Math.max(1, Math.floor(rect.width))
      const h = Math.max(1, Math.floor(rect.height))
      renderer.setSize(w, h, false)
      workstation.camera.aspect = w / h
      workstation.camera.updateProjectionMatrix()
    }
    resize()

    let visible = true
    let rafId = 0

    // Spherical orbit angles (persist after drag so user can freely inspect from any side)
    let targetTheta = DEFAULT_THETA
    let targetPhi = DEFAULT_PHI
    let targetRadius = DEFAULT_RADIUS
    let hoverTheta = 0
    let hoverPhi = 0

    let dragging = false
    let activePointerId: number | null = null
    let lastX = 0
    let lastY = 0
    let dragDistance = 0

    const clock = new THREE.Clock()

    const animate = () => {
      if (!visible) {
        rafId = 0
        return
      }
      const delta = clock.getDelta()
      const elapsed = clock.elapsedTime

      // Decay interaction pulse smoothly
      if (pulseRef.current > 0.005) {
        pulseRef.current *= Math.max(0, 1 - delta * 2.4)
      } else {
        pulseRef.current = 0
      }

      workstation.update(
        elapsed,
        delta,
        modeRef.current,
        targetTheta + hoverTheta,
        Math.max(0.55, Math.min(1.48, targetPhi + hoverPhi)),
        targetRadius,
        pulseRef.current,
      )
      renderer.render(workstation.scene, workstation.camera)
      rafId = window.requestAnimationFrame(animate)
    }

    const start = () => {
      if (!rafId && visible) {
        clock.getDelta()
        rafId = window.requestAnimationFrame(animate)
      }
    }

    const io = new IntersectionObserver(
      (entries) => {
        visible = Boolean(entries[0]?.isIntersecting)
        if (visible) start()
      },
      { threshold: 0.05 },
    )
    io.observe(host)

    const ro = new ResizeObserver(resize)
    ro.observe(host)

    const themeMo = new MutationObserver(() => {
      workstation.applyTheme(detectDarkTheme())
    })
    themeMo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    })

    const onPointerDown = (e: PointerEvent) => {
      dragging = true
      activePointerId = e.pointerId
      lastX = e.clientX
      lastY = e.clientY
      dragDistance = 0
      hoverTheta = 0
      hoverPhi = 0
      host.setPointerCapture?.(e.pointerId)
    }

    const onPointerMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return

      if (dragging && activePointerId === e.pointerId) {
        const dx = e.clientX - lastX
        const dy = e.clientY - lastY
        lastX = e.clientX
        lastY = e.clientY
        dragDistance += Math.abs(dx) + Math.abs(dy)

        targetTheta -= dx * 0.0085
        targetPhi = Math.max(0.58, Math.min(1.45, targetPhi - dy * 0.0065))
      } else if (!dragging && e.pointerType === 'mouse') {
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1
        hoverTheta = nx * 0.16
        hoverPhi = ny * 0.08
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      if (activePointerId !== e.pointerId) return
      dragging = false
      activePointerId = null
      host.releasePointerCapture?.(e.pointerId)

      // Quick click (not a drag) pulses the 3D data flow & cycles to the next mode
      if (dragDistance < 6) {
        pulseRef.current = 1
        setModeIndex((prev) => (prev + 1) % modes.length)
      }
    }

    const onPointerLeave = () => {
      if (!dragging) {
        hoverTheta = 0
        hoverPhi = 0
      }
    }

    const onDoubleClick = () => {
      targetTheta = DEFAULT_THETA
      targetPhi = DEFAULT_PHI
      targetRadius = DEFAULT_RADIUS
      pulseRef.current = 0.8
    }

    host.addEventListener('pointerdown', onPointerDown)
    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerup', onPointerUp)
    host.addEventListener('pointercancel', onPointerUp)
    host.addEventListener('pointerleave', onPointerLeave)
    host.addEventListener('dblclick', onDoubleClick)

    start()

    return () => {
      window.cancelAnimationFrame(rafId)
      io.disconnect()
      ro.disconnect()
      themeMo.disconnect()
      host.removeEventListener('pointerdown', onPointerDown)
      host.removeEventListener('pointermove', onPointerMove)
      host.removeEventListener('pointerup', onPointerUp)
      host.removeEventListener('pointercancel', onPointerUp)
      host.removeEventListener('pointerleave', onPointerLeave)
      host.removeEventListener('dblclick', onDoubleClick)
      workstation.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === host) {
        host.removeChild(renderer.domElement)
      }
    }
  }, [variant, modes.length])

  return (
    <div className="hero-3d-viewport-wrap">
      <div
        ref={hostRef}
        className="hero-3d-viewport"
        role="img"
        aria-label={`Interactive 3D workstation model for ${variant}. Drag to rotate, click to pulse data flow.`}
      />
      <div className="hero-3d-controls" role="tablist" aria-label="3D interaction modes">
        {modes.map((m, idx) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={idx === modeIndex}
            className={`hero-3d-mode-btn ${idx === modeIndex ? 'is-active' : ''}`}
            onClick={() => setModeIndex(idx)}
          >
            {m.label}
          </button>
        ))}
        <span className="hero-3d-drag-hint">Drag to rotate · Click to pulse</span>
      </div>
    </div>
  )
}

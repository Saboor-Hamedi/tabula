import * as THREE from 'three'

export type HeroSceneVariant = 'landing' | 'features' | 'sources' | 'posts'

export interface SceneModeOption {
  id: string
  label: string
}

export const HERO_SCENE_MODES: Record<HeroSceneVariant, SceneModeOption[]> = {
  landing: [
    { id: 'analyze', label: 'Analyze Data' },
    { id: 'transition', label: 'Data Transition' },
    { id: 'search', label: 'Search Scan' },
  ],
  features: [
    { id: 'markets', label: 'Market Feed' },
    { id: 'compute', label: 'Local Compute' },
    { id: 'benchmark', label: 'Benchmark Diff' },
  ],
  sources: [
    { id: 'kaggle', label: 'Kaggle' },
    { id: 'worldbank', label: 'World Bank' },
    { id: 'owid', label: 'OWID' },
    { id: 'hf', label: 'HF Hub' },
  ],
  posts: [
    { id: 'publish', label: 'Publish Flow' },
    { id: 'charts', label: 'Chart Embeds' },
    { id: 'index', label: 'Search Index' },
  ],
}

interface DataPacket {
  mesh: THREE.Mesh
  curve: THREE.CatmullRomCurve3
  t: number
  speed: number
  sourceGroup?: number
}

interface DynamicBar {
  mesh: THREE.Mesh
  baseY: number
  baseHeight: number
  phase: number
  targetScale: number
}

export interface WorkstationSceneHandle {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  update: (
    elapsed: number,
    delta: number,
    modeIndex: number,
    orbitTheta: number,
    orbitPhi: number,
    orbitRadius: number,
    pulseStrength: number,
  ) => void
  applyTheme: (isDark: boolean) => void
  dispose: () => void
}

function createScreenTexture(variant: HeroSceneVariant, isDark: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 320
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = isDark ? '#11161d' : '#f8fafc'
    ctx.fillRect(0, 0, 512, 320)

    // Top chrome bar
    ctx.fillStyle = isDark ? '#1a222c' : '#e6ebf1'
    ctx.fillRect(0, 0, 512, 34)
    const dots = ['#e16b62', '#e0b354', '#53b87a']
    dots.forEach((c, i) => {
      ctx.fillStyle = c
      ctx.beginPath()
      ctx.arc(20 + i * 16, 17, 4.5, 0, Math.PI * 2)
      ctx.fill()
    })

    const accent = isDark ? '#2dd4bf' : '#0f766e'
    const muted = isDark ? '#334155' : '#cbd5e1'
    const text = isDark ? '#e2e8f0' : '#0f172a'

    // Subtle header bar / query strip
    ctx.fillStyle = isDark ? '#18212b' : '#ffffff'
    ctx.fillRect(22, 48, 468, 28)
    ctx.fillStyle = accent
    ctx.fillRect(28, 55, 42, 14)
    ctx.fillStyle = muted
    ctx.fillRect(82, 59, 240, 6)

    if (variant === 'landing') {
      // Spreadsheet grid + rising area chart
      for (let r = 0; r < 5; r++) {
        ctx.fillStyle = r === 0 ? accent : muted
        ctx.globalAlpha = r === 0 ? 0.35 : 0.45
        ctx.fillRect(22, 92 + r * 24, 210, 14)
      }
      ctx.globalAlpha = 1
      const bars = [44, 68, 56, 94, 118, 142]
      bars.forEach((h, i) => {
        ctx.fillStyle = i >= 4 ? accent : muted
        ctx.fillRect(262 + i * 36, 250 - h, 24, h)
      })
    } else if (variant === 'features') {
      // Market candlesticks
      const candles = [
        [150, 190, true],
        [170, 155, false],
        [155, 205, true],
        [205, 192, false],
        [192, 232, true],
        [232, 252, true],
        [252, 240, false],
        [240, 272, true],
      ] as const
      candles.forEach(([o, c, up], i) => {
        const x = 44 + i * 56
        ctx.strokeStyle = up ? accent : '#e16b62'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(x + 10, 310 - Math.max(o, c) - 18)
        ctx.lineTo(x + 10, 310 - Math.min(o, c) + 18)
        ctx.stroke()
        ctx.fillStyle = up ? accent : '#e16b62'
        ctx.fillRect(x, 310 - Math.max(o, c), 20, Math.max(12, Math.abs(c - o)))
      })
    } else if (variant === 'sources') {
      // Repository schema rows
      for (let r = 0; r < 6; r++) {
        ctx.fillStyle = isDark ? '#1a232e' : '#edf2f7'
        ctx.fillRect(24, 92 + r * 34, 464, 24)
        ctx.fillStyle = accent
        ctx.fillRect(34, 99 + r * 34, 72, 10)
        ctx.fillStyle = text
        ctx.globalAlpha = 0.55
        ctx.fillRect(126, 99 + r * 34, 150, 10)
        ctx.fillRect(360, 99 + r * 34, 110, 10)
        ctx.globalAlpha = 1
      }
    } else {
      // Editorial published report preview
      ctx.fillStyle = text
      ctx.globalAlpha = 0.85
      ctx.fillRect(28, 94, 230, 16)
      ctx.globalAlpha = 0.35
      ctx.fillRect(28, 120, 190, 8)
      ctx.fillRect(28, 136, 210, 8)
      ctx.fillRect(28, 152, 160, 8)
      ctx.globalAlpha = 1
      // Embedded report chart
      ctx.fillStyle = isDark ? '#17202a' : '#eef3f7'
      ctx.fillRect(28, 178, 456, 116)
      ctx.strokeStyle = accent
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(48, 272)
      ctx.lineTo(135, 248)
      ctx.lineTo(220, 256)
      ctx.lineTo(315, 214)
      ctx.lineTo(445, 196)
      ctx.stroke()
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Builds a complete, lightweight, physically-lit Three.js 3D workstation scene:
 * - Sculpted architectural 3D human user seated at a modern studio desk
 * - Realistic 3D computer(s), keyboard, mouse, and live data screen
 * - Variant-specific 3D data models & animated 3D data transition streams
 */
export function buildWorkstationScene(
  variant: HeroSceneVariant,
  initialDark: boolean,
): WorkstationSceneHandle {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(34, 1.25, 0.1, 60)
  camera.position.set(2.9, 2.35, 4.9)
  camera.lookAt(0, 0.65, 0)

  // Lighting — crisp architectural studio rig (lightweight, single shadow map)
  const ambient = new THREE.AmbientLight(0xffffff, initialDark ? 0.65 : 0.88)
  scene.add(ambient)

  const keyLight = new THREE.DirectionalLight(0xffffff, initialDark ? 1.35 : 1.15)
  keyLight.position.set(4.5, 6.5, 4.2)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.camera.near = 1
  keyLight.shadow.camera.far = 18
  keyLight.shadow.camera.left = -4.5
  keyLight.shadow.camera.right = 4.5
  keyLight.shadow.camera.top = 4.5
  keyLight.shadow.camera.bottom = -4.5
  keyLight.shadow.bias = -0.0005
  scene.add(keyLight)

  const rimLight = new THREE.DirectionalLight(0x2dd4bf, initialDark ? 0.9 : 0.45)
  rimLight.position.set(-4.5, 3.2, -3.5)
  scene.add(rimLight)

  // Shared materials
  const accentMat = new THREE.MeshStandardMaterial({
    color: initialDark ? 0x2dd4bf : 0x0f766e,
    roughness: 0.3,
    metalness: 0.15,
    emissive: initialDark ? 0x0d9488 : 0x064e48,
    emissiveIntensity: initialDark ? 0.38 : 0.14,
  })
  const coralMat = new THREE.MeshStandardMaterial({
    color: 0xe06c5f,
    roughness: 0.35,
    metalness: 0.1,
  })
  const deskMat = new THREE.MeshStandardMaterial({
    color: initialDark ? 0x232730 : 0xe5dfd5,
    roughness: 0.72,
    metalness: 0.05,
  })
  const legMat = new THREE.MeshStandardMaterial({
    color: initialDark ? 0x161920 : 0x2c333f,
    roughness: 0.45,
    metalness: 0.4,
  })
  const chassisMat = new THREE.MeshStandardMaterial({
    color: initialDark ? 0x2b313c : 0xd5dbe4,
    roughness: 0.32,
    metalness: 0.55,
  })
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x151921,
    roughness: 0.4,
    metalness: 0.35,
  })
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xe2b89b,
    roughness: 0.65,
    metalness: 0.02,
  })
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x252830,
    roughness: 0.8,
    metalness: 0.05,
  })
  const sweaterMat = new THREE.MeshStandardMaterial({
    color: initialDark ? 0x334155 : 0x1e293b,
    roughness: 0.78,
    metalness: 0.04,
  })
  const cardMat = new THREE.MeshStandardMaterial({
    color: initialDark ? 0x1e242d : 0xffffff,
    roughness: 0.45,
    metalness: 0.08,
  })
  const shadowFloorMat = new THREE.ShadowMaterial({ opacity: initialDark ? 0.35 : 0.14 })

  const root = new THREE.Group()
  scene.add(root)

  // Ground plane for soft contact shadow
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4.2, 48), shadowFloorMat)
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.82
  floor.receiveShadow = true
  root.add(floor)

  // =========================================================================
  // 1. Studio Desk
  // =========================================================================
  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.1, 1.55), deskMat)
  deskTop.position.set(0, 0, 0)
  deskTop.castShadow = true
  deskTop.receiveShadow = true
  root.add(deskTop)

  const deskMatPad = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.015, 0.68),
    darkMetalMat,
  )
  deskMatPad.position.set(0, 0.058, 0.16)
  deskMatPad.receiveShadow = true
  root.add(deskMatPad)

  const legPositions = [
    [-1.42, -0.44, -0.62],
    [1.42, -0.44, -0.62],
    [-1.42, -0.44, 0.62],
    [1.42, -0.44, 0.62],
  ] as const
  legPositions.forEach(([x, y, z]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.78, 12), legMat)
    leg.position.set(x, y, z)
    leg.castShadow = true
    root.add(leg)
  })

  // =========================================================================
  // 2. Computer Hardware (Main Monitor + optional Secondary Monitor on Features)
  // =========================================================================
  let screenTex = createScreenTexture(variant, initialDark)
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex })

  const buildMonitor = (width: number, height: number) => {
    const group = new THREE.Group()
    const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.07), chassisMat)
    body.castShadow = true
    group.add(body)

    const bezel = new THREE.Mesh(
      new THREE.BoxGeometry(width - 0.06, height - 0.06, 0.015),
      darkMetalMat,
    )
    bezel.position.z = 0.036
    group.add(bezel)

    const screen = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.12, height - 0.12), screenMat)
    screen.position.z = 0.045
    group.add(screen)

    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.05), chassisMat)
    neck.position.set(0, -height * 0.5 - 0.14, -0.04)
    neck.castShadow = true
    group.add(neck)

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.03, 0.32), chassisMat)
    base.position.set(0, -height * 0.5 - 0.3, 0.02)
    base.castShadow = true
    group.add(base)

    return group
  }

  const mainMonitor = buildMonitor(1.38, 0.86)
  if (variant === 'features') {
    mainMonitor.position.set(-0.46, 0.77, -0.34)
    mainMonitor.rotation.y = 0.18
    root.add(mainMonitor)

    const secondMonitor = buildMonitor(1.12, 0.74)
    secondMonitor.position.set(0.74, 0.71, -0.26)
    secondMonitor.rotation.y = -0.34
    root.add(secondMonitor)
  } else {
    mainMonitor.position.set(0, 0.77, -0.34)
    root.add(mainMonitor)
  }

  // Keyboard & Mouse
  const keyboard = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.028, 0.24), chassisMat)
  keyboard.position.set(-0.08, 0.08, 0.16)
  keyboard.rotation.x = 0.06
  keyboard.castShadow = true
  root.add(keyboard)

  const mouse = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.055, 6, 12), chassisMat)
  mouse.rotation.x = Math.PI / 2
  mouse.position.set(0.46, 0.08, 0.18)
  mouse.castShadow = true
  root.add(mouse)

  // =========================================================================
  // 3. Architectural 3D Human User Seated & Working at the Computer
  // =========================================================================
  const userGroup = new THREE.Group()
  userGroup.position.set(0, 0, 0.94)
  root.add(userGroup)

  // Minimalist studio chair
  const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.09, 0.66), darkMetalMat)
  chairSeat.position.set(0, -0.26, 0.06)
  chairSeat.castShadow = true
  userGroup.add(chairSeat)

  const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.76, 0.08), darkMetalMat)
  chairBack.position.set(0, 0.16, 0.38)
  chairBack.rotation.x = -0.1
  chairBack.castShadow = true
  userGroup.add(chairBack)

  const chairStem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.52, 12), legMat)
  chairStem.position.set(0, -0.56, 0.08)
  userGroup.add(chairStem)

  const chairBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.04, 16), legMat)
  chairBase.position.set(0, -0.8, 0.08)
  userGroup.add(chairBase)

  // User torso (breathes gently)
  const upperBody = new THREE.Group()
  upperBody.position.set(0, -0.18, 0.04)
  userGroup.add(upperBody)

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.36, 10, 18), sweaterMat)
  torso.position.set(0, 0.34, 0)
  torso.scale.set(1.12, 1, 0.76)
  torso.rotation.x = -0.12
  torso.castShadow = true
  upperBody.add(torso)

  // Neck & Head (subtle gaze tracking)
  const headGroup = new THREE.Group()
  headGroup.position.set(0, 0.72, -0.05)
  upperBody.add(headGroup)

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.14, 14), skinMat)
  neck.position.set(0, -0.02, 0)
  headGroup.add(neck)

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.195, 22, 20), skinMat)
  head.position.set(0, 0.15, -0.01)
  head.scale.set(0.94, 1.06, 0.98)
  head.castShadow = true
  headGroup.add(head)

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.202, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat,
  )
  hairCap.position.set(0, 0.17, 0.015)
  hairCap.rotation.x = -0.25
  hairCap.scale.set(0.95, 1.05, 1.01)
  headGroup.add(hairCap)

  // Left & Right articulated arms reaching to keyboard & mouse
  const leftArm = new THREE.Group()
  leftArm.position.set(-0.31, 0.54, -0.04)
  upperBody.add(leftArm)

  const leftUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.28, 8, 12), sweaterMat)
  leftUpper.position.set(-0.04, -0.15, -0.12)
  leftUpper.rotation.set(0.68, 0, 0.18)
  leftUpper.castShadow = true
  leftArm.add(leftUpper)

  const leftFore = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.3, 8, 12), sweaterMat)
  leftFore.position.set(0.06, -0.27, -0.44)
  leftFore.rotation.set(1.48, 0.25, -0.2)
  leftFore.castShadow = true
  leftArm.add(leftFore)

  const leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 12), skinMat)
  leftHand.position.set(0.14, -0.27, -0.66)
  leftHand.scale.set(1.1, 0.65, 1.25)
  leftArm.add(leftHand)

  const rightArm = new THREE.Group()
  rightArm.position.set(0.31, 0.54, -0.04)
  upperBody.add(rightArm)

  const rightUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.28, 8, 12), sweaterMat)
  rightUpper.position.set(0.04, -0.15, -0.12)
  rightUpper.rotation.set(0.68, 0, -0.18)
  rightUpper.castShadow = true
  rightArm.add(rightUpper)

  const rightFore = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.3, 8, 12), sweaterMat)
  rightFore.position.set(-0.02, -0.27, -0.44)
  rightFore.rotation.set(1.48, -0.15, 0.12)
  rightFore.castShadow = true
  rightArm.add(rightFore)

  const rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 12), skinMat)
  rightHand.position.set(0.05, -0.27, -0.66)
  rightHand.scale.set(1.1, 0.65, 1.25)
  rightArm.add(rightHand)

  // =========================================================================
  // 4. Variant-Specific 3D Data Transitions & Interactive Models
  // =========================================================================
  const packets: DataPacket[] = []
  const bars: DynamicBar[] = []
  const floatingNodes: THREE.Object3D[] = []
  let scanRing: THREE.Mesh | null = null

  const packetGeo = new THREE.BoxGeometry(0.075, 0.075, 0.075)

  const addDataStream = (
    points: THREE.Vector3[],
    count: number,
    mat: THREE.Material,
    sourceGroup?: number,
  ) => {
    const curve = new THREE.CatmullRomCurve3(points)
    const tubeGeo = new THREE.TubeGeometry(curve, 28, 0.011, 6, false)
    const tubeMat = new THREE.MeshBasicMaterial({
      color: initialDark ? 0x2dd4bf : 0x0f766e,
      transparent: true,
      opacity: 0.22,
    })
    root.add(new THREE.Mesh(tubeGeo, tubeMat))

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(packetGeo, mat)
      root.add(mesh)
      packets.push({
        mesh,
        curve,
        t: i / count,
        speed: 0.24 + (i % 3) * 0.04,
        sourceGroup,
      })
    }
  }

  if (variant === 'landing') {
    // Left: Floating 3D spreadsheet / data tiles streaming into the computer
    for (let i = 0; i < 3; i++) {
      const tile = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.3, 0.03), cardMat)
      tile.position.set(-1.72, 0.55 + i * 0.38, -0.15 + i * 0.14)
      tile.rotation.y = 0.42
      tile.castShadow = true
      root.add(tile)
      floatingNodes.push(tile)
    }

    // Stream from floating spreadsheets -> computer -> 3D rising analytics chart
    addDataStream(
      [
        new THREE.Vector3(-1.55, 0.92, -0.05),
        new THREE.Vector3(-0.95, 1.15, -0.25),
        new THREE.Vector3(-0.32, 0.85, -0.34),
      ],
      4,
      accentMat,
    )
    addDataStream(
      [
        new THREE.Vector3(0.45, 0.85, -0.34),
        new THREE.Vector3(1.05, 1.12, -0.28),
        new THREE.Vector3(1.55, 0.82, -0.18),
      ],
      4,
      accentMat,
    )

    // Right: Rising 3D analytical bar columns
    const heights = [0.32, 0.52, 0.44, 0.74, 0.94]
    heights.forEach((h, i) => {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.15, h, 0.15),
        i >= 3 ? accentMat : cardMat,
      )
      bar.position.set(1.22 + i * 0.21, 0.08 + h * 0.5, -0.22)
      bar.castShadow = true
      root.add(bar)
      bars.push({ mesh: bar, baseY: 0.08, baseHeight: h, phase: i * 0.7, targetScale: 1 })
    })

    // Search scan halo above the computer
    scanRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.022, 12, 32),
      accentMat,
    )
    scanRing.position.set(0, 1.56, -0.32)
    scanRing.rotation.x = Math.PI * 0.42
    root.add(scanRing)
  } else if (variant === 'features') {
    // 3D Market candlestick towers on both sides feeding the dual-monitor workstation
    const marketHeights = [0.46, 0.78, 0.58, 0.96, 1.12, 0.84]
    marketHeights.forEach((h, i) => {
      const side = i < 3 ? -1 : 1
      const idx = i % 3
      const isUp = i !== 2
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, h, 0.16),
        isUp ? accentMat : coralMat,
      )
      bar.position.set(side * (1.52 + idx * 0.24), 0.1 + h * 0.5, -0.15 + idx * 0.12)
      bar.castShadow = true
      root.add(bar)
      bars.push({ mesh: bar, baseY: 0.1, baseHeight: h, phase: i * 0.8, targetScale: 1 })
    })

    // Bi-directional market data streams into both monitors
    addDataStream(
      [
        new THREE.Vector3(-1.7, 1.15, -0.05),
        new THREE.Vector3(-1.15, 1.38, -0.25),
        new THREE.Vector3(-0.52, 0.88, -0.34),
      ],
      4,
      accentMat,
    )
    addDataStream(
      [
        new THREE.Vector3(1.75, 1.22, -0.05),
        new THREE.Vector3(1.22, 1.42, -0.22),
        new THREE.Vector3(0.74, 0.82, -0.26),
      ],
      4,
      accentMat,
    )
  } else if (variant === 'sources') {
    // 4 Open-Data 3D Repository Cylinders orbiting behind/around the workstation
    const repoCoords = [
      new THREE.Vector3(-1.75, 0.68, -0.45),
      new THREE.Vector3(-0.85, 1.52, -0.78),
      new THREE.Vector3(0.85, 1.52, -0.78),
      new THREE.Vector3(1.75, 0.68, -0.45),
    ]

    repoCoords.forEach((pos, idx) => {
      const hub = new THREE.Group()
      hub.position.copy(pos)
      for (let s = 0; s < 3; s++) {
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24, 0.24, 0.09, 20),
          s === 2 ? accentMat : cardMat,
        )
        disc.position.y = (s - 1) * 0.12
        disc.castShadow = true
        hub.add(disc)
      }
      root.add(hub)
      floatingNodes.push(hub)

      addDataStream(
        [
          pos.clone(),
          pos.clone().lerp(new THREE.Vector3(0, 1.18, -0.35), 0.5).add(new THREE.Vector3(0, 0.22, 0)),
          new THREE.Vector3(0, 0.84, -0.34),
        ],
        3,
        accentMat,
        idx,
      )
    })
  } else {
    // Posts: Published 3D editorial report pages fanning out from the computer
    const pageCoords = [
      new THREE.Vector3(-1.62, 0.88, -0.28),
      new THREE.Vector3(-0.98, 1.52, -0.58),
      new THREE.Vector3(0.98, 1.52, -0.58),
      new THREE.Vector3(1.62, 0.88, -0.28),
    ]
    pageCoords.forEach((pos, idx) => {
      const page = new THREE.Group()
      page.position.copy(pos)
      page.rotation.y = idx < 2 ? 0.34 : -0.34
      const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.025), cardMat)
      sheet.castShadow = true
      page.add(sheet)

      const headerBar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.03), accentMat)
      headerBar.position.set(0, 0.18, 0.008)
      page.add(headerBar)

      root.add(page)
      floatingNodes.push(page)

      addDataStream(
        [
          new THREE.Vector3(0, 0.86, -0.34),
          pos.clone().lerp(new THREE.Vector3(0, 1.25, -0.4), 0.45),
          pos.clone(),
        ],
        3,
        accentMat,
        idx,
      )
    })
  }

  // Smooth spherical camera orbit state
  let curTheta = 0.54
  let curPhi = 1.16
  let curRadius = 5.9

  const update = (
    elapsed: number,
    delta: number,
    modeIndex: number,
    orbitTheta: number,
    orbitPhi: number,
    orbitRadius: number,
    pulseStrength: number,
  ) => {
    const dt = Math.min(delta, 0.05)

    // Smoothly damp spherical camera orbit (user can freely rotate & inspect from any angle)
    curTheta += (orbitTheta - curTheta) * 0.1
    curPhi += (orbitPhi - curPhi) * 0.1
    curRadius += (orbitRadius - curRadius) * 0.1

    const targetY = 0.65
    camera.position.set(
      curRadius * Math.sin(curPhi) * Math.sin(curTheta),
      targetY + curRadius * Math.cos(curPhi),
      curRadius * Math.sin(curPhi) * Math.cos(curTheta),
    )
    camera.lookAt(0, targetY, -0.05)

    // Subtle human analyst breathing, typing, and gaze
    upperBody.position.y = -0.18 + Math.sin(elapsed * 2.1) * 0.012
    headGroup.rotation.y = Math.sin(elapsed * 0.85) * 0.12 + Math.sin(curTheta - 0.54) * 0.18
    headGroup.rotation.x = -0.05 + Math.sin(elapsed * 1.3) * 0.03
    const typingSpeed = 7.5 + pulseStrength * 5
    leftArm.position.y = 0.54 + Math.sin(elapsed * typingSpeed) * 0.014
    rightArm.position.y = 0.54 + Math.cos(elapsed * (typingSpeed - 0.4)) * 0.014

    // Animate 3D data packets along curves (accelerates on user interaction pulse)
    const speedBoost = (modeIndex === 1 ? 1.85 : 1.0) + pulseStrength * 1.6
    packets.forEach((p) => {
      const isActiveSource =
        p.sourceGroup === undefined || variant !== 'sources' || p.sourceGroup === modeIndex
      p.t = (p.t + dt * p.speed * (isActiveSource ? speedBoost : 0.45)) % 1
      p.curve.getPointAt(p.t, p.mesh.position)
      p.mesh.rotation.x += dt * 1.8
      p.mesh.rotation.y += dt * 2.2
      const s = (isActiveSource ? 1.05 : 0.55) * (1 + pulseStrength * 0.35)
      p.mesh.scale.setScalar(s)
    })

    // Animate 3D analytical / market bars
    bars.forEach((b, idx) => {
      const modeWave =
        modeIndex === 0
          ? 1 + Math.sin(elapsed * 1.8 + b.phase) * 0.14
          : modeIndex === 1
            ? 0.78 + ((idx + 1) / (bars.length + 1)) * 0.55 + Math.sin(elapsed * 2.8 + b.phase) * 0.12
            : 1.15 - (idx % 2) * 0.28 + Math.cos(elapsed * 2.2 + b.phase) * 0.1
      const pulsed = modeWave * (1 + pulseStrength * 0.18)
      b.targetScale += (pulsed - b.targetScale) * 0.09
      b.mesh.scale.y = b.targetScale
      b.mesh.position.y = b.baseY + (b.baseHeight * b.targetScale) * 0.5
    })

    // Gentle levitation on floating 3D spreadsheets / source hubs / published pages
    floatingNodes.forEach((node, idx) => {
      node.position.y += Math.sin(elapsed * 1.6 + idx * 1.1) * 0.0008
      if (variant === 'sources') {
        const isSelected = idx === modeIndex
        const targetS = (isSelected ? 1.18 : 0.92) + pulseStrength * 0.08
        node.scale.lerp(new THREE.Vector3(targetS, targetS, targetS), 0.1)
      }
    })

    // Search scan halo on Landing
    if (scanRing) {
      scanRing.visible = true
      const scanning = modeIndex === 2 || pulseStrength > 0.2
      scanRing.rotation.z += dt * (scanning ? 2.6 : 0.65)
      const s = scanning ? 1.22 + Math.sin(elapsed * 4) * 0.08 : 0.92
      scanRing.scale.setScalar(s)
    }
  }

  const applyTheme = (isDark: boolean) => {
    ambient.intensity = isDark ? 0.65 : 0.88
    keyLight.intensity = isDark ? 1.35 : 1.15
    rimLight.intensity = isDark ? 0.9 : 0.45
    accentMat.color.setHex(isDark ? 0x2dd4bf : 0x0f766e)
    accentMat.emissive.setHex(isDark ? 0x0d9488 : 0x064e48)
    accentMat.emissiveIntensity = isDark ? 0.38 : 0.14
    deskMat.color.setHex(isDark ? 0x232730 : 0xe5dfd5)
    legMat.color.setHex(isDark ? 0x161920 : 0x2c333f)
    chassisMat.color.setHex(isDark ? 0x2b313c : 0xd5dbe4)
    sweaterMat.color.setHex(isDark ? 0x334155 : 0x1e293b)
    cardMat.color.setHex(isDark ? 0x1e242d : 0xffffff)
    shadowFloorMat.opacity = isDark ? 0.35 : 0.14

    const nextTex = createScreenTexture(variant, isDark)
    screenMat.map = nextTex
    screenMat.needsUpdate = true
    screenTex.dispose()
    screenTex = nextTex
  }

  const dispose = () => {
    screenTex.dispose()
    scene.traverse((obj: THREE.Object3D) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose()
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m: { dispose: () => void }) => m.dispose())
        } else {
          obj.material.dispose()
        }
      }
    })
  }

  return { scene, camera, update, applyTheme, dispose }
}

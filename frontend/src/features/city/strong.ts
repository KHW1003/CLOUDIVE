/** 강함: 건물을 모두 3D 로 한 번에 그려 두고, 엔진이 뒤에서부터 한 채씩 옮겨 붙인다 */
import { heightOf, LIMIT, LONG, SPREAD, TILT, type Palette, type Pen, type Standing, type View } from './draw'
import { raise, type Resources } from './strong-build.js'
import THREE, { type Node3D, type Sun } from './three.js'

const [FLAT, UP] = [Math.sin(TILT), Math.cos(TILT)]
/** 눕히기 전 땅에서 잰 건물의 반 변. 3D 에서 1 이다 */
const HALF = ((LONG.i + LONG.j) / 4) * SPREAD
/** 그림 한 칸의 너비, 지붕 위와 땅 아래의 여유. 단위는 HALF */
const [WIDE, OVER, FOOT] = [3.3, 1.75, 0.95]
/** 아주 낮은 건물도 문과 받침은 보이게 한다 */
const LOWEST = 0.17
/** 고른 건물의 테두리 두께 */
const OUTLINE = 1.75

type Made = { key: string; holder: Node3D; height: number; resources: Resources }
/** 그림에서 건물 한 채의 자리(x)와, 화면에 붙일 자리(left, top). 단위는 화면의 점 */
type Cell = { x: number; w: number; h: number; left: number; top: number }

export function createSprites() {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true })
  if (!context) return null
  const sheet = document.createElement('canvas')
  const sheetPen = sheet.getContext('2d')
  if (!sheetPen) return null
  const renderer = new THREE.Renderer({ canvas, context, alpha: true, antialias: true, preserveDrawingBuffer: true })
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = 'srgb'
  renderer.toneMapping = 1
  renderer.toneMappingExposure = 0.96
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = 1
  const widest = Math.min(context.getParameter(context.MAX_RENDERBUFFER_SIZE), 16384)
  let lost = false
  canvas.addEventListener('webglcontextlost', () => (lost = true))

  const camera = new THREE.Camera(-1, 1, 1, -1, 0.1, 200)
  camera.position.set(0, FLAT * 80, UP * 80)
  camera.lookAt(0, 0, 0)
  let stage: { scene: Node3D; sun: Sun; dark: boolean } | null = null
  const made = new Map<string, Made>()
  let cells = new Map<string, Cell>()
  let last = ''

  const drop = ({ holder, resources }: Made) => {
    stage?.scene.remove(holder)
    for (const shape of resources.geometries) shape.dispose()
    for (const paint of resources.materials) paint.dispose()
  }
  function clear() {
    for (const one of made.values()) drop(one)
    made.clear()
    stage?.sun.shadow.dispose()
  }
  function light(dark: boolean) {
    clear()
    const scene = new THREE.Scene()
    scene.add(new THREE.SkyLight(dark ? 0xd7e8ff : 0xf4f8ff, dark ? 0x84959c : 0xe1e4dd, dark ? 1.64 : 1.92))
    const sun = new THREE.SunLight(dark ? 0xffede0 : 0xfff1de, dark ? 2.14 : 2.02)
    sun.position.set(-35.2, 53.6, 16.8)
    sun.castShadow = true
    sun.shadow.mapSize.set(1536, 2560)
    sun.shadow.bias = -0.00023
    sun.shadow.normalBias = 0.018
    sun.shadow.radius = 2
    const soft = new THREE.SunLight(dark ? 0xc0d9ff : 0xddeaff, dark ? 0.66 : 0.43)
    soft.position.set(36.8, 24.8, -14.4)
    scene.add(sun, sun.target, soft, soft.target)
    return { scene, sun, dark }
  }

  /** 건물 그림 한 장을 한 가지 색으로 물들인다. 빈 곳은 비워 둔다 */
  function dye({ x, w, h }: Cell, color: string, opacity: number, solid: number) {
    if (sheet.width < w || sheet.height < h) {
      sheet.width = Math.max(sheet.width, w)
      sheet.height = Math.max(sheet.height, h)
    }
    const pen = sheetPen!
    pen.globalAlpha = 1
    pen.globalCompositeOperation = 'copy'
    pen.drawImage(canvas, x, 0, w, h, 0, 0, w, h)
    if (solid > 0) {
      // 비치는 예상 높이 선은 뺀다. 제 투명도를 solid 번 거듭 곱하면 건물만 남는다
      pen.globalCompositeOperation = 'destination-in'
      for (let n = 0; n < solid; n++) pen.drawImage(sheet, 0, 0)
    }
    pen.globalCompositeOperation = 'source-atop'
    pen.globalAlpha = opacity
    pen.fillStyle = color
    pen.fillRect(0, 0, w, h)
  }
  /** 다시 뭉개지지 않게 화면의 점에 딱 맞춰 붙인다 */
  function put(pen: Pen, from: HTMLCanvasElement, { x, w, h, left, top }: Cell, dx = 0, dy = 0) {
    pen.save()
    pen.setTransform(1, 0, 0, 1, 0, 0)
    pen.drawImage(from, from === sheet ? 0 : x, 0, w, h, left + dx, top + dy, w, h)
    pen.restore()
  }

  let ratio = 1
  return {
    /** 보이는 건물을 모두 그린다. 달라진 것이 없으면 앞서 그린 것을 쓴다. 그릴 수 없으면 false */
    draw(standing: Standing[], most: number, view: View, dpr: number, dark: boolean, moving: boolean) {
      if (lost) return false
      ratio = dpr
      const unit = HALF * view.scale * dpr
      const tall = (value: number) => heightOf(value, most, 1) / UP / HALF
      const wide = Math.ceil(WIDE * unit)
      const width = wide * standing.length
      if (width > widest) return false
      const top = Math.max(...standing.flatMap((one) => [tall(one.recent), tall(one.average * LIMIT)])) * UP + OVER
      const high = Math.ceil((top + FOOT) * unit)
      const spots = standing.map(({ center }) => {
        const [x, y] = [center.x * dpr, center.y * dpr]
        return { x: Math.floor(x), y: Math.floor(y), restX: x - Math.floor(x), restY: y - Math.floor(y) }
      })
      const key = JSON.stringify([
        view.u, unit, most, dark, moving,
        standing.map((one, n) => [one.id, one.recent, one.average, one.grade, spots[n]!.restX, spots[n]!.restY]),
      ])
      if (key !== last) {
        last = key
        if (stage?.dark !== dark) stage = light(dark)
        const { scene, sun } = stage
        if (canvas.width !== width || canvas.height !== high) renderer.setSize(width, high, false)
        camera.left = -width / 2 / unit
        camera.right = width / 2 / unit
        camera.top = top
        camera.bottom = top - high / unit
        camera.updateProjectionMatrix()

        const angle = Math.atan2(-view.u.y / FLAT, view.u.x)
        standing.forEach((one, n) => {
          const h = Math.max(LOWEST, tall(one.recent))
          const shape = JSON.stringify([one.recent, one.average, one.grade, most])
          let own = made.get(one.id)
          // 높이가 바뀌는 동안 이상 없는 건물은 늘이기만 하고, 멈추면 제 높이로 다시 짓는다
          if (!own || (own.key !== shape && !(moving && !one.grade))) {
            if (own) drop(own)
            const resources: Resources = { geometries: new Set(), materials: new Set() }
            const { service, grade, average } = one
            const place = { service, h, base: tall(average), limit: tall(average * LIMIT), grade }
            const seed = [...one.id].reduce((sum, c) => sum + c.charCodeAt(0), 0)
            own = { key: shape, holder: raise(resources, place, seed, dark), height: h, resources }
            made.set(one.id, own)
            scene.add(own.holder)
          }
          const { holder } = own
          holder.scale.y = h / own.height
          holder.rotation.y = angle
          const { restX, restY } = spots[n]!
          const x = (wide * n + Math.floor(wide / 2) + restX) / unit + camera.left
          const y = camera.top - (Math.round(top * unit) + restY) / unit
          // 옆 칸의 그림자가 닿지 않게 보는 쪽으로 번갈아 당겨 놓는다. 원근이 없어 그림은 같다
          const near = n % 2 ? 7 : -3
          holder.position.set(x, y * UP + near * FLAT, -y * FLAT + near * UP)
        })
        const here = new Set(standing.map((one) => one.id))
        for (const [id, one] of made) {
          if (here.has(id)) continue
          drop(one)
          made.delete(id)
        }

        const reach = (WIDE * standing.length) / 2
        const lens = sun.shadow.camera
        lens.left = -(reach * 0.44 + 8)
        lens.right = reach * 0.44 + 8
        lens.top = reach * 0.74 + 9
        lens.bottom = -(reach * 0.74 + 7)
        lens.near = 1
        lens.far = 140
        lens.updateProjectionMatrix()
        renderer.render(scene, camera)
      }
      cells = new Map(
        standing.map((one, n) => {
          const [left, up] = [spots[n]!.x - Math.floor(wide / 2), spots[n]!.y - Math.round(top * unit)]
          return [one.id, { x: wide * n, w: wide, h: high, left, top: up }]
        }),
      )
      return true
    },
    stamp(pen: Pen, palette: Palette, id: string, focus: boolean) {
      const cell = cells.get(id)
      if (!cell) return
      if (focus) {
        dye(cell, palette.ink, 1, 3)
        for (let n = 0; n < 12; n++) {
          const way = (n * Math.PI) / 6
          put(pen, sheet, cell, Math.cos(way) * OUTLINE * ratio, Math.sin(way) * OUTLINE * ratio)
        }
      }
      put(pen, canvas, cell)
    },
    /** 도는 동안 또렷하게 남기는 외곽선만 그린다. pen 은 빈 장이어야 한다. 땅에 닿는 쪽은 긋지 않는다 */
    rim(pen: Pen, palette: Palette, id: string, focus: boolean) {
      const cell = cells.get(id)
      if (!cell) return
      dye(cell, palette[focus ? 'ink' : 'building-edge'], 1, 2)
      const thick = (focus ? OUTLINE : 1.2) * ratio
      for (let n = 0; n <= 6; n++) {
        const way = (n * Math.PI) / 6
        put(pen, sheet, cell, Math.cos(way) * thick, -Math.sin(way) * thick)
      }
      // 건물 안쪽과, 바로 아래로 비어져 나온 선을 지운다
      pen.globalCompositeOperation = 'destination-out'
      for (const down of [0, 1, 2]) put(pen, sheet, cell, 0, down * ratio)
      put(pen, canvas, cell)
      pen.globalCompositeOperation = 'source-over'
    },
    /** 다른 팀을 볼 때 바탕색으로 덮어 옅게 만든다 */
    fade(pen: Pen, palette: Palette, id: string) {
      const cell = cells.get(id)
      if (!cell) return
      dye(cell, palette.bg, Number(palette.fade), 0)
      put(pen, sheet, cell)
    },
    destroy() {
      clear()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
export type Sprites = NonNullable<ReturnType<typeof createSprites>>

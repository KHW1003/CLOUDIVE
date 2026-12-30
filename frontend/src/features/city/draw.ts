/** 비용 도시를 도면처럼 그린다: 가는 선으로 쌓은 층, 평소를 뜻하는 투명한 상자, 늘어난 만큼의 색 */
import type { Grade } from '@/lib/codes'
import type { Block, Cell, Land } from './plan'

export type Point = { x: number; y: number }
export type Building = {
  id: string
  /** Compute, Storage, Network. 도시 그래픽이 중간이나 강함일 때 건물의 모양을 정한다 */
  service: string
  recent: number
  /** 지난 4주 평균. 넘은 만큼이 늘어난 비용이다 */
  average: number
  grade: Grade | null
}

/** 한 칸을 오른쪽 아래(i)와 왼쪽 아래(j)로 갈 때의 자리 */
const U = { x: 78, y: 30 }
const V = { x: -61, y: 38 }
export const FLAT = Math.sqrt((U.y * V.y) / (-U.x * V.x))
/** 눕히기 전 땅에서 잰 한 칸의 길이 */
export const LONG = { i: Math.hypot(U.x, U.y / FLAT), j: Math.hypot(V.x, V.y / FLAT) }
/** 내려다보는 각도 */
export const TILT = Math.asin(FLAT)
/** 알림 기준. 투명한 상자의 높이다 */
export const LIMIT = 1.3
/** 건물이 한 칸에서 차지하는 몫 */
export const SPREAD = 0.85
/** 가장 비싼 건물의 높이와, 그 위의 이름표 자리, 앞쪽 길과 팀 이름 자리 */
const TALLEST = 178
const ABOVE = 60
const BELOW = 52
/** 한 화면에 도시가 다 들어오는 크기까지만 키운다 */
const BIGGEST = 1.12

const NAMES = [
  'bg', 'ink', 'secondary', 'muted', 'grid', 'grid-cross', 'district', 'district-fill',
  'district-active', 'building-left', 'building-right', 'building-top', 'building-line',
  'building-line-dark', 'building-roof', 'building-edge', 'expected', 'warning', 'warning-face',
  'warning-side', 'warning-stripe', 'warning-roof', 'caution', 'caution-face', 'caution-side',
  'caution-stripe', 'caution-roof',
  'warning-plain', 'warning-deep', 'caution-plain', 'caution-deep', 'grid-opacity', 'edge-weight', 'edge-opacity', 'fade', 'beam',
] as const
export type Palette = Record<(typeof NAMES)[number], string>

export function readPalette(element: Element): Palette {
  const style = getComputedStyle(element)
  return Object.fromEntries(
    NAMES.map((name) => [name, style.getPropertyValue(`--${name}`).trim()]),
  ) as Palette
}

const add = (p: Point, q: Point, k = 1): Point => ({ x: p.x + q.x * k, y: p.y + q.y * k })
const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
})
export const lift = (p: Point, height: number): Point => ({ x: p.x, y: p.y - height })

export type Quad = [Point, Point, Point, Point]
/** 도시를 어느 쪽으로 돌려도 0 은 뒤, 1 은 오른쪽, 2 는 앞, 3 은 왼쪽 꼭짓점이 되게 맞춘다 */
function facing(quad: Quad) {
  const front = quad.indexOf(quad.reduce((a, b) => (b.y > a.y ? b : a)))
  const turned = [0, 1, 2, 3].map((n) => quad[(n + front + 2) % 4]!) as Quad
  return { quad: turned, crossed: front % 2 === 1 }
}
function corners(center: Point, u: Point, v: Point, size: number): Quad {
  const k = size / 2
  return [
    add(add(center, u, -k), v, -k),
    add(add(center, u, k), v, -k),
    add(add(center, u, k), v, k),
    add(add(center, u, -k), v, k),
  ]
}

/** 점을 모두 담는 가장 작은 원. 가장 먼 점 쪽으로 조금씩 다가가며 찾는다 */
function circleOf(points: Point[]) {
  let at = points[0]!
  const gap = (p: Point) => Math.hypot(p.x - at.x, p.y - at.y)
  const farthest = () => points.reduce((a, b) => (gap(b) > gap(a) ? b : a))
  for (let n = 2; n < 400; n++) at = mix(at, farthest(), 1 / n)
  return { at, radius: gap(farthest()) }
}

/** 도시를 한 바퀴 돌려도 상자 안에 들어가는 크기. 도시는 언제나 화면 가운데에 온다 */
export function fitCity(
  { blocks, ground }: Land,
  /** side 는 도시의 양옆에 비워 두는 너비 */
  box: { width: number; height: number; side: number },
) {
  const EDGE = 0.58
  const { at, radius } = circleOf(
    blocks.flatMap(({ from, to }) => {
      const [a, b] = [ground(from), ground(to)]
      return [a.i - EDGE, b.i + EDGE].flatMap((i) =>
        [a.j - EDGE, b.j + EDGE].map((j) => ({ x: i * LONG.i, y: j * LONG.j })),
      )
    }),
  )
  const scale = Math.min(BIGGEST, (box.width - box.side * 2) / (radius * 2))
  return {
    scale,
    ground,
    /** 화면에서 도시가 도는 원의 반지름 */
    radius: radius * scale,
    /** 이름표까지 다 보이는 데 필요한 높이 */
    need: Math.ceil((radius * 2 * FLAT + TALLEST) * scale + ABOVE + BELOW),
    middle: { i: at.x / LONG.i, j: at.y / LONG.j },
    center: { x: box.width / 2, y: box.height - BELOW - radius * FLAT * scale },
  }
}
export type Fit = ReturnType<typeof fitCity>

export function project({ scale, middle, center, ground }: Fit, turn: number) {
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const spin = (x: number, y: number): Point => ({
    x: (x * c - (y / FLAT) * s) * scale,
    y: (y * c + x * FLAT * s) * scale,
  })
  return {
    scale,
    u: spin(U.x, U.y),
    v: spin(V.x, V.y),
    at(cell: Cell) {
      const at = ground(cell)
      const [i, j] = [at.i - middle.i, at.j - middle.j]
      return add(center, spin(i * U.x + j * V.x, i * U.y + j * V.y))
    },
    /** 땅 위의 방향을 경비원이 바라보는 각도로 */
    angle(di: number, dj: number) {
      const way = spin(di * U.x + dj * V.x, di * U.y + dj * V.y)
      return Math.atan2(way.x, way.y / FLAT)
    },
  }
}
export type View = ReturnType<typeof project>

/** 화면에 선 건물 하나. outline 은 누를 수 있는 겉모양이다 */
export type Standing = Building & {
  base: Quad
  roof: Quad
  /** 투명한 상자의 윗면 */
  box: Quad
  center: Point
  outline: Point[]
  height: number
  /** 지붕의 줄이 0 과 1 을 잇는 변과 엇갈리는지 */
  crossed: boolean
}

export const heightOf = (value: number, most: number, scale: number) =>
  (value / most) * TALLEST * scale

/** 뒤에 있는 건물부터 차례로 */
export function standUp(
  blocks: Block[],
  buildings: Map<string, Building>,
  most: number,
  view: View,
): Standing[] {
  return blocks
    .flatMap((block) => block.plots)
    .flatMap(({ id, cell }) => {
      const building = buildings.get(id)
      if (!building) return []
      const center = view.at(cell)
      const { quad: base, crossed } = facing(corners(center, view.u, view.v, SPREAD))
      const height = heightOf(building.recent, most, view.scale)
      const roof = base.map((p) => lift(p, height)) as Quad
      const limit = Math.max(height, heightOf(building.average * LIMIT, most, view.scale))
      const box = base.map((p) => lift(p, limit)) as Quad
      const outline = [roof[0], roof[1], base[1], base[2], base[3], roof[3]]
      return [{ ...building, base, roof, box, center, outline, height, crossed }]
    })
    .sort((a, b) => a.center.y - b.center.y)
}

/** 건물을 눌렀을 때의 움직임(밀리초). 평소 높이로 내려가 잠깐 섰다가 지금 높이로 간다 */
const [DOWN, HOLD, BACK] = [320, 140, 900]
/** 누른 뒤 지난 시간으로 지금 높이에 얼마나 가까운지. 0 이면 평소 높이, 1 이면 지금 높이다 */
export function swing(past: number) {
  if (past < DOWN) return 1 - (past / DOWN) ** 2
  const t = Math.max(0, Math.min(1, (past - DOWN - HOLD) / BACK))
  return 1 - (1 - t) ** 3
}
export const SWING = DOWN + HOLD + BACK

/** 지붕의 가운데. 이름표의 선이 닿는 자리다 */
export const topOf = ({ id, roof }: Standing) => ({
  id,
  x: (roof[0].x + roof[2].x) / 2,
  y: (roof[0].y + roof[2].y) / 2,
})

export function isInside(p: Point, shape: Point[]) {
  let inside = false
  shape.forEach((a, n) => {
    const b = shape[(n + shape.length - 1) % shape.length]!
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside
    }
  })
  return inside
}

export type Pen = CanvasRenderingContext2D

export function trace(pen: Pen, points: Point[], close = false) {
  pen.beginPath()
  points.forEach((p, n) => (n === 0 ? pen.moveTo(p.x, p.y) : pen.lineTo(p.x, p.y)))
  if (close) pen.closePath()
}
function line(pen: Pen, points: Point[], color: string, weight = 1, opacity = 1) {
  if (opacity <= 0) return
  pen.save()
  pen.globalAlpha *= opacity
  pen.strokeStyle = color
  pen.lineWidth = weight
  trace(pen, points)
  pen.stroke()
  pen.restore()
}
function fill(pen: Pen, points: Point[], color: string, opacity = 1) {
  pen.save()
  pen.globalAlpha *= opacity
  pen.fillStyle = color
  trace(pen, points, true)
  pen.fill()
  pen.restore()
}

export type Area = { left: number; top: number; right: number; bottom: number }

/** 바닥의 모눈. 가장자리와 글 자리에서는 옅어진다. 돌리는 동안 자주 그려서, 진하기가 같은 선은 모아 긋는다 */
export function drawGround(pen: Pen, palette: Palette, fit: Fit, view: View, size: Point, quiet: Area[]) {
  const { u, v } = view
  const { center } = fit
  const far = Math.hypot(
    Math.max(center.x, size.x - center.x),
    Math.max(center.y, size.y - center.y) / FLAT,
  )
  const reach = Math.ceil((far * 2) / (Math.min(LONG.i, LONG.j) * view.scale)) + 1
  const fade = (p: Point) => {
    const x = Math.abs(p.x - size.x / 2) / (size.x * 0.56)
    const y = Math.abs(p.y - center.y) / (size.y * 0.62)
    const near = Math.max(0, Math.min(1, 1.15 - x ** 3 - y ** 2.4))
    const under = quiet.some((a) => p.x > a.left && p.x < a.right && p.y > a.top && p.y < a.bottom)
    return under ? near * 0.12 : near
  }
  const STEPS = 14
  const [lines, crosses] = [0, 1].map(() => Array.from({ length: STEPS + 1 }, () => new Path2D()))
  const put = (paths: Path2D[], opacity: number, from: Point, to: Point) => {
    const path = paths[Math.round(opacity * STEPS)]!
    path.moveTo(from.x, from.y)
    path.lineTo(to.x, to.y)
  }
  for (let i = -reach; i <= reach; i++) {
    for (let j = -reach; j <= reach; j++) {
      const p = add(add(center, u, i / 2), v, j / 2)
      if (p.x < -90 || p.x > size.x + 90 || p.y < -60 || p.y > size.y + 60) continue
      const seen = fade(p)
      put(lines!, seen * (j % 2 ? 0.45 : 1), p, add(p, u, 0.5))
      put(lines!, seen * (i % 2 ? 0.45 : 1), p, add(p, v, 0.5))
      if (i % 4 === 0 && j % 4 === 0) {
        put(crosses!, seen, { x: p.x - 2.8, y: p.y }, { x: p.x + 2.8, y: p.y })
        put(crosses!, seen, { x: p.x, y: p.y - 2.8 }, { x: p.x, y: p.y + 2.8 })
      }
    }
  }
  const draw = (paths: Path2D[], color: string, weight: number, strong: number) => {
    pen.save()
    pen.strokeStyle = color
    pen.lineWidth = weight
    paths.forEach((path, n) => {
      pen.globalAlpha = (n / STEPS) * strong
      if (n > 0) pen.stroke(path)
    })
    pen.restore()
  }
  draw(lines!, palette.grid, 0.65, Number(palette['grid-opacity']))
  draw(crosses!, palette['grid-cross'], 0.8, 0.6)
}

/** 팀 구역의 네 모서리 */
export function floorOf(block: Block, view: View): Quad {
  const [from, to] = [view.at(block.from), view.at(block.to)]
  const [i, j] = [block.to.i - block.from.i + 1.16, block.to.j - block.from.j + 1.16]
  const center = mix(from, to, 0.5)
  const { u, v } = view
  const spot = (a: number, b: number) => add(add(center, u, (a * i) / 2), v, (b * j) / 2)
  return facing([spot(-1, -1), spot(1, -1), spot(1, 1), spot(-1, 1)]).quad
}

/** 팀 구역: 건물들이 함께 올라선 받침 하나 */
export function drawBlock(pen: Pen, palette: Palette, block: Block, view: View, active: boolean) {
  const floor = floorOf(block, view)
  const thick = 5 * view.scale
  const under = floor.map((p) => lift(p, -thick)) as Quad
  const edge = palette[active ? 'ink' : 'district']
  for (const [a, b] of [[3, 2], [2, 1]] as const) {
    const side = [floor[a], floor[b], under[b], under[a]]
    fill(pen, side, palette['district-active'])
    line(pen, [...side, side[0]!], edge, 0.8, 0.8)
  }
  fill(pen, floor, palette.bg)
  fill(pen, floor, palette[active ? 'district-active' : 'district-fill'], active ? 0.75 : 0.62)
  line(pen, [...floor, floor[0]], edge, active ? 1.5 : 0.9, active ? 1 : 0.8)
}

function face(pen: Pen, bottom: [Point, Point], top: [Point, Point], color: string, stripe: string, gap: number, opacity: number) {
  const shape = [bottom[0], bottom[1], top[1], top[0]]
  fill(pen, shape, color)
  const height = bottom[0].y - top[0].y
  if (height <= 0) return
  pen.save()
  trace(pen, shape, true)
  pen.clip()
  pen.beginPath()
  for (let z = 0.75; z < height; z += gap) {
    pen.moveTo(bottom[0].x, bottom[0].y - z)
    pen.lineTo(bottom[1].x, bottom[1].y - z)
  }
  pen.lineWidth = Math.min(1.14, gap * 0.47)
  pen.strokeStyle = stripe
  pen.globalAlpha *= opacity
  pen.stroke()
  pen.restore()
}

const mixed = new Map<string, string>()
/** 두 색 사이. 벽이 향하는 쪽에 따라 밝은 벽과 어두운 벽 사이를 부드럽게 오간다 */
export function blend(a: string, b: string, t: number, steps = 24) {
  const step = Math.round(t * steps)
  const key = `${a}${b}${step}/${steps}`
  let color = mixed.get(key)
  if (!color) {
    const part = (hex: string, n: number) => parseInt(hex.slice(1 + n * 2, 3 + n * 2), 16)
    const parts = [0, 1, 2].map((n) => Math.round(part(a, n) + ((part(b, n) - part(a, n)) * step) / steps))
    color = `rgb(${parts.join(' ')})`
    mixed.set(key, color)
  }
  return color
}
/** 벽이 얼마나 오른쪽을 보는지. 0 이면 가장 밝은 왼쪽 벽이다 */
function shadeOf(a: Point, b: Point, center: Point) {
  const [x, y] = [(a.x + b.x) / 2 - center.x, ((a.y + b.y) / 2 - center.y) / FLAT]
  return Math.max(0, Math.min(1, (x / Math.hypot(x, y) + 0.62) / 1.4))
}

/** 다른 팀을 볼 때 건물을 바탕색으로 덮어 옅게 만든다. 외곽선은 남겨서 모양이 보인다 */
export function fade(pen: Pen, palette: Palette, { base, roof, outline }: Standing) {
  fill(pen, outline, palette.bg, Number(palette.fade))
  const edge = [Number(palette['edge-weight']), 0.55] as const
  line(pen, [...outline, outline[0]!], palette['building-edge'], ...edge)
  line(pen, [roof[3], roof[2], roof[1]], palette['building-edge'], ...edge)
  line(pen, [base[2], roof[2]], palette['building-edge'], ...edge)
}

/** floor 는 땅에 닿는 선이 보이는 정도 */
export function drawBuilding(pen: Pen, palette: Palette, building: Standing, most: number, view: View, focus: boolean, floor: number) {
  const { base, roof, grade, recent, average } = building
  const up = (value: number) => base.map((p) => lift(p, heightOf(value, most, view.scale))) as Quad
  const usual = up(average)
  const over = grade !== null && recent > average
  const gap = Math.max(1.9, Math.min(3.2, 2.8 * view.scale))
  const edge = focus ? palette.ink : palette['building-edge']
  const [weight, strong] = [Number(palette['edge-weight']), Number(palette['edge-opacity'])]

  const floors = (from: Quad, to: Quad, kind: Grade | null) => {
    const [face1, face2, line1, line2] = kind
      ? [palette[`${kind}-face`], palette[`${kind}-side`], palette[`${kind}-stripe`], palette[`${kind}-stripe`]]
      : [palette['building-left'], palette['building-right'], palette['building-line'], palette['building-line-dark']]
    for (const [a, b] of [[3, 2], [2, 1]] as const) {
      const shade = shadeOf(base[a], base[b], building.center)
      face(pen, [from[a], from[b]], [to[a], to[b]], blend(face1, face2, shade), blend(line1, line2, shade), gap, kind ? 0.9 : 0.81)
    }
  }
  floors(base, over ? usual : roof, null)
  if (over) floors(usual, roof, grade)
  for (const n of [1, 2, 3] as const) {
    line(pen, [base[n], over ? usual[n] : roof[n]], edge, focus ? 1.4 : weight, focus ? 1 : strong)
    if (over) line(pen, [usual[n], roof[n]], palette[`${grade}-roof`], 0.95, 0.95)
  }
  line(pen, [base[3], base[2], base[1]], edge, weight, strong * floor)

  // 지붕
  const top = over
    ? { fill: palette[`${grade}-stripe`], line: palette[`${grade}-roof`], edge: palette[`${grade}-roof`] }
    : { fill: palette['building-top'], line: palette['building-roof'], edge: palette['building-edge'] }
  fill(pen, roof, top.fill)
  const [a, b, c, d] = building.crossed ? [roof[1], roof[2], roof[3], roof[0]] : roof
  const rows = Math.max(4, Math.floor((LONG.j * SPREAD * view.scale * 0.73) / gap))
  for (let n = 1; n < rows; n++) {
    line(pen, [mix(a, d, n / rows), mix(b, c, n / rows)], top.line, 0.8, over ? 0.85 : 0.68)
  }
  line(pen, [...roof, roof[0]], top.edge, weight, 0.95)

  if (over) {
    // 평소 높이를 두른 선
    line(pen, [usual[3], usual[2], usual[1]], palette.expected, 1.1)
  } else {
    const { box } = building
    for (const n of [0, 1, 2, 3] as const) line(pen, [roof[n], box[n]], palette.expected, 0.65, 0.48)
    line(pen, [...box, box[0]], palette.expected, 0.85, 0.8)
  }
  if (focus) {
    line(pen, [...building.outline, building.outline[0]!], palette.ink, 1.75)
    line(pen, [roof[3], roof[2], roof[1]], palette.ink, 1.1, 0.85)
  }
}

/** 도시가 도는 동안 건물의 불투명도. 외곽선은 옅어지지 않는다 */
export const VEIL = 0.6

/** 도는 동안 옅어진 건물 위에 또렷하게 남기는 외곽선. 땅에 닿는 선은 긋지 않는다 */
export function drawEdges(pen: Pen, palette: Palette, building: Standing, most: number, view: View, focus: boolean, opacity: number) {
  const { base, roof, grade, recent, average } = building
  const over = grade !== null && recent > average
  const usual = over ? (base.map((p) => lift(p, heightOf(average, most, view.scale))) as Quad) : roof
  const plain = palette[focus ? 'ink' : 'building-edge']
  const top = over ? palette[`${grade}-roof`] : plain
  const weight = focus ? 1.75 : 1.1
  for (const n of [1, 2, 3] as const) {
    line(pen, [base[n], usual[n]], plain, weight, opacity)
    if (over) line(pen, [usual[n], roof[n]], top, weight, opacity)
  }
  line(pen, [...roof, roof[0]], top, weight, opacity)
}

/** 손전등 불빛: 건물 벽을 아래에서 위로 훑는다 */
export function drawBeam(pen: Pen, palette: Palette, from: Point, building: Standing, seen: number, light: number) {
  const { base, outline, height, center } = building
  const left = from.x < center.x ? 0.36 : -0.36
  const spot = {
    x: center.x - (base[1].x - base[3].x) * left * 0.55,
    y: base[2].y - 6 - (height * 0.84) * (0.5 - 0.5 * Math.cos(seen * Math.PI * 1.7)),
  }
  const radius = Math.max(9, Math.min(24, height * 0.24))
  const side = Math.atan2(spot.y - from.y, spot.x - from.x) + Math.PI / 2
  const edge = (p: Point, r: number, k: number) => ({ x: p.x + Math.cos(side) * r * k, y: p.y + Math.sin(side) * r * k })
  pen.save()
  pen.globalAlpha = light * 0.34
  pen.fillStyle = palette.beam
  trace(pen, [edge(from, 2, 1), edge(spot, radius, 1), edge(spot, radius, -1), edge(from, 2, -1)], true)
  pen.fill()
  trace(pen, outline, true)
  pen.clip()
  pen.globalAlpha = light * 0.78
  pen.beginPath()
  pen.ellipse(spot.x, spot.y, radius, radius * 1.06, 0, 0, Math.PI * 2)
  pen.fill()
  pen.restore()
}

/** 중간: 쓰임에 따라 다른 건물을 창과 문 없이 면으로만 그린다 */
import { blend, FLAT, heightOf, lift, type Palette, type Pen, type Point, type Quad, type Standing, type View } from './draw'

type Range = [number, number]
/** 땅 위의 자리(-0.5~0.5)와 높이 */
type Box = { a: Range; b: Range; z: Range }
type Wall = { from: Point; to: Point; shade: number }
type Solid = Box & { ring: Quad; walls: Wall[] }
/** 늘어난 부분의 색 */
type Tone = { roof: string; deep: string }

const E = 0.47
/** 벽 색을 나누는 단계. 돌릴 때 색이 계단지지 않게 촘촘히 둔다 */
const STEPS = 32
const drawn = new WeakMap<Standing, Solid[]>()

function shapeOf({ service, height }: Standing, scale: number): Box[] {
  const h = height
  // 넓은 창고와 앞쪽의 낮은 하역장
  if (service === 'Storage') {
    return [
      { a: [-E, E], b: [-E, 0.25], z: [0, h] },
      { a: [-E, E], b: [0.25, E], z: [0, Math.min(15 * scale, h * 0.5)] },
    ]
  }
  // 가는 두 동을 위쪽 다리가 잇는다
  if (service === 'Network') {
    return [
      { a: [-E, -0.13], b: [-0.42, 0.42], z: [0, h] },
      { a: [-0.13, 0.13], b: [-0.17, 0.17], z: [h * 0.5, h] },
      { a: [0.13, E], b: [-0.42, 0.42], z: [0, h] },
    ]
  }
  // 두 겹의 몸체 사이로 안쪽 탑이 보인다. 높은 타워는 한쪽 몸체가 조금 낮다
  return [
    { a: [-E, 0.02], b: [-E, E], z: [0, h] },
    { a: [0.02, 0.13], b: [-0.34, 0.34], z: [0, h] },
    { a: [0.13, E], b: [-0.42, 0.42], z: [0, h * (h / scale >= 60 ? 0.86 : 1)] },
  ]
}

/** 건물마다 바라보는 쪽을 달리한다 */
const wayOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7) % 4
function turned(box: Box, times: number): Box {
  let { a, b } = box
  for (let n = 0; n < times; n++) [a, b] = [b, [-a[1], -a[0]]]
  return { ...box, a, b }
}

/** 벽이 화면 오른쪽을 보는 정도. 정면은 가운데 밝기이고, 돌리는 동안 끊기지 않고 이어진다 */
function wallShade(from: Point, to: Point) {
  const [x, y] = [to.x - from.x, (to.y - from.y) / FLAT]
  const right = -y / (Math.hypot(x, y) || 1)
  return 0.5 + right * (0.75 - 0.25 * right * right)
}

function solidOf(box: Box, center: Point, { u, v }: View): Solid {
  const at = (a: number, b: number) => ({
    x: center.x + 0.85 * (u.x * a + v.x * b),
    y: center.y + 0.85 * (u.y * a + v.y * b),
  })
  const [a0, a1] = u.y >= 0 ? box.a : [box.a[1], box.a[0]]
  const [b0, b1] = v.y >= 0 ? box.b : [box.b[1], box.b[0]]
  // 뒤, 한쪽 옆, 앞, 다른 쪽 옆
  const ring: Quad = [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)]
  const wall = (p: Point, q: Point): Wall => {
    const [from, to] = p.x <= q.x ? [p, q] : [q, p]
    return { from, to, shade: wallShade(from, to) }
  }
  return { ...box, ring, walls: [wall(ring[1], ring[2]), wall(ring[3], ring[2])] }
}

/** 뒤와 아래에 있는 덩이부터 */
function inOrder(solids: Solid[], { u, v }: View) {
  const near = 1e-6
  const side = (m: Range, n: Range, way: number) =>
    m[1] <= n[0] + near ? way : n[1] <= m[0] + near ? -way : 0
  const isBehind = (p: Solid, q: Solid) => {
    const says = [side(p.a, q.a, Math.sign(u.y)), side(p.b, q.b, Math.sign(v.y)), side(p.z, q.z, 1)]
    return says.some((way) => way > 0) && !says.some((way) => way < 0)
  }
  const left = [...solids]
  const ordered: Solid[] = []
  while (left.length > 0) {
    const next = left.findIndex((p) => !left.some((q) => q !== p && isBehind(q, p)))
    ordered.push(...left.splice(Math.max(0, next), 1))
  }
  return ordered
}

function path(pen: Pen, points: Point[], close = true) {
  points.forEach((p, n) => (n === 0 ? pen.moveTo(p.x, p.y) : pen.lineTo(p.x, p.y)))
  if (close) pen.closePath()
}
function paint(pen: Pen, points: Point[], color: string) {
  pen.beginPath()
  path(pen, points)
  pen.fillStyle = color
  pen.fill()
}
function stroke(pen: Pen, color: string, weight: number, opacity: number, draw: () => void) {
  if (opacity <= 0) return
  pen.save()
  pen.beginPath()
  draw()
  pen.strokeStyle = color
  pen.lineWidth = weight
  pen.globalAlpha *= opacity
  pen.stroke()
  pen.restore()
}

function drawWall(pen: Pen, palette: Palette, { from, to, shade }: Wall, [low, high]: Range, tone: Tone | null, dark: boolean) {
  if (high - low < 0.05 || to.x - from.x < 0.5) return
  const color = tone
    ? blend(tone.roof, tone.deep, 0.04 + shade * 0.36, STEPS)
    : blend(palette['building-top'], palette['building-right'], dark ? 0.35 + shade * 0.5 : 0.12 + shade * 0.72, STEPS)
  paint(pen, [lift(from, low), lift(to, low), lift(to, high), lift(from, high)], color)
}

/** 난간 안쪽으로 한 뼘 내려앉은 옥상 */
function drawRoof(pen: Pen, palette: Palette, box: Solid, tone: Tone | null, scale: number, dark: boolean) {
  const height = box.z[1]
  const roof = box.ring.map((p) => lift(p, height)) as Quad
  const [plain, right, seam] = [palette['building-top'], palette['building-right'], palette['building-line']]
  const rim = tone
    ? blend(tone.roof, '#ffffff', 0.12, STEPS)
    : dark
      ? blend(plain, palette.ink, 0.12, STEPS)
      : blend(plain, '#ffffff', 0.55, STEPS)
  paint(pen, roof, rim)
  stroke(pen, tone ? tone.deep : palette['building-roof'], 0.6, tone ? 0.45 : 0.6, () => path(pen, roof))

  const [back, one, , other] = roof
  const e1 = { x: one.x - back.x, y: one.y - back.y }
  const e2 = { x: other.x - back.x, y: other.y - back.y }
  const on = (s: number, t: number) => ({ x: back.x + e1.x * s + e2.x * t, y: back.y + e1.y * s + e2.y * t })
  const w1 = 0.045 / Math.max(0.2, box.a[1] - box.a[0])
  const w2 = 0.045 / Math.max(0.2, box.b[1] - box.b[0])
  // 바닥이 내려앉은 만큼 뒤쪽 난간의 안벽이 보인다
  const area = e1.x * e2.y - e1.y * e2.x
  const deep = Math.min(3 * scale, height * 0.12)
  const [s, t] = [(-e2.x * deep) / area, (e1.x * deep) / area]
  if (s + w1 * 2 > 0.9 || t + w2 * 2 > 0.9) return
  const inside = tone ? blend(tone.roof, tone.deep, 0.5, STEPS) : blend(right, seam, dark ? 0.05 : 0.18, STEPS)
  const floor = tone ? tone.roof : blend(plain, right, dark ? 0.25 : 0.2, STEPS)
  paint(pen, [on(w1, w2), on(1 - w1, w2), on(1 - w1, 1 - w2), on(w1, 1 - w2)], inside)
  paint(pen, [on(w1 + s, w2 + t), on(1 - w1, w2 + t), on(1 - w1, 1 - w2), on(w1 + s, 1 - w2)], floor)
}

type Side = [Point, Point]
const heightAt = ([p, q]: Side, x: number) => p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x)
const sidesOf = (points: Point[]) =>
  points
    .map((p, n): Side => {
      const q = points[(n + 1) % points.length]!
      return p.x < q.x ? [p, q] : [q, p]
    })
    .filter(([p, q]) => q.x - p.x > 1e-6)

/** 여러 변 가운데 가장 위(또는 아래)를 왼쪽부터 이은 선 */
function chain(sides: Side[], pick: (a: number, b: number) => number) {
  const xs = sides.flatMap(([p, q]) => [p.x, q.x])
  sides.forEach((m, n) =>
    sides.slice(n + 1).forEach((other) => {
      const [from, to] = [Math.max(m[0].x, other[0].x), Math.min(m[1].x, other[1].x)]
      if (to - from < 1e-6) return
      const [first, last] = [from, to].map((x) => heightAt(m, x) - heightAt(other, x)) as Range
      if (first * last < 0) xs.push(from + ((to - from) * first) / (first - last))
    }),
  )
  xs.sort((a, b) => a - b)
  const points: Point[] = []
  xs.slice(1).forEach((right, n) => {
    const left = xs[n]!
    const middle = (left + right) / 2
    const over = sides.filter(([p, q]) => p.x < middle && q.x > middle)
    if (right - left < 1e-5 || over.length === 0) return
    const y = (side: Side) => heightAt(side, middle)
    const best = over.reduce((a, b) => (pick(y(a), y(b)) === y(a) ? a : b))
    points.push({ x: left, y: heightAt(best, left) }, { x: right, y: heightAt(best, right) })
  })
  return points
}
/** 덩이들을 합친 겉모양의 위쪽과 아래쪽. 고르거나 흐리게 하거나 돌릴 때만 구한다 */
function rims(solids: Solid[]) {
  const roofs = solids.flatMap(({ ring, z }) => sidesOf(ring.map((p) => lift(p, z[1]))))
  const floors = solids.filter(({ z }) => z[0] === 0).flatMap(({ ring }) => sidesOf(ring))
  return { over: chain(roofs, Math.min), under: chain(floors, Math.max).reverse() }
}
function around(solids: Solid[]) {
  const { over, under } = rims(solids)
  return [...over, ...under]
}

/** 도는 동안 또렷하게 남기는 외곽선. 땅에 닿는 선은 긋지 않는다 */
export function edgeMiddle(pen: Pen, palette: Palette, building: Standing, focus: boolean, opacity: number) {
  const solids = drawn.get(building)
  if (!solids) return
  const { over, under } = rims(solids)
  const shape = [under.at(-1)!, ...over, under[0]!]
  stroke(pen, palette[focus ? 'ink' : 'building-edge'], focus ? 1.75 : 1.1, opacity, () => path(pen, shape, false))
}

export function drawMiddle(pen: Pen, palette: Palette, building: Standing, most: number, view: View, focus: boolean, dark: boolean, floor: number) {
  const { height, grade, recent, average, roof, box: limit } = building
  const tone =
    grade && recent > average ? { roof: palette[`${grade}-plain`], deep: palette[`${grade}-deep`] } : null
  const usual = tone ? Math.max(0, Math.min(height, heightOf(average, most, view.scale))) : height
  const way = wayOf(building.id)
  const solids = inOrder(
    shapeOf(building, view.scale).map((box) => solidOf(turned(box, way), building.center, view)),
    view,
  )
  drawn.set(building, solids)

  pen.save()
  pen.lineJoin = 'round'
  for (const box of solids) {
    const [low, high] = box.z
    const split = Math.max(low, Math.min(high, usual))
    for (const wall of box.walls) {
      drawWall(pen, palette, wall, [low, split], null, dark)
      if (tone) drawWall(pen, palette, wall, [split, high], tone, dark)
    }
    // 모서리는 벽보다 조금 진한 가는 선으로만 읽힌다
    const front = box.ring.slice(1)
    const posts = (from: number, to: number) => () =>
      front.forEach((p) => path(pen, [lift(p, from), lift(p, to)], false))
    const belt = (z: number) => () => path(pen, front.map((p) => lift(p, z)), false)
    if (split > low) stroke(pen, palette['building-edge'], 0.6, dark ? 0.22 : 0.42, posts(low, split))
    if (tone && high > split) stroke(pen, tone.deep, 0.6, 0.45, posts(split, high))
    if (low === 0) stroke(pen, palette['building-edge'], 0.7, (dark ? 0.3 : 0.5) * floor, belt(0))
    drawRoof(pen, palette, box, high > usual ? tone : null, view.scale, dark)
    // 평소 높이를 두른 선
    if (tone && usual > low && usual < high) stroke(pen, palette.expected, 1, 0.9, belt(usual))
  }
  if (!tone) {
    stroke(pen, palette.expected, 0.65, 0.4, () =>
      roof.forEach((p, n) => path(pen, [p, limit[n]!], false)),
    )
    stroke(pen, palette.expected, 0.8, 0.66, () => path(pen, limit))
  }
  if (focus) stroke(pen, palette.ink, 1.75, 1, () => path(pen, around(solids)))
  pen.restore()
}

export function fadeMiddle(pen: Pen, palette: Palette, building: Standing) {
  const solids = drawn.get(building)
  if (!solids) return
  const shape = around(solids)
  pen.save()
  pen.lineJoin = 'round'
  pen.globalAlpha *= Number(palette.fade)
  paint(pen, shape, palette.bg)
  pen.restore()
  stroke(pen, palette['building-edge'], 0.8, 0.45, () => path(pen, shape))
}

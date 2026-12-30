/** 도시 화면의 움직이는 부분. 멈춰 있는 도시와 달리는 경비원을 두 장으로 나눠 그려서,
    경비원이 움직이는 동안 도시는 다시 그리지 않는다 */
import type { Place } from '@/lib/cost'
import { rateChange } from '@/lib/format'
import { look } from '@/lib/look'
import {
  drawBeam,
  drawBlock,
  drawGround,
  drawShadows,
  fitCity,
  floorOf,
  isInside,
  project,
  readPalette,
  standUp,
  SWING,
  swing,
  TILT,
  VEIL,
  topOf,
  trace,
  type Area,
  type Building,
  type Fit,
  type Palette,
  type Point,
  type Standing,
  type View,
} from './draw'
import { createGraphic } from './graphic'
import type { GuardModel } from './guard'
import { GUARD } from './size'
import { createPatrol, type Patrol } from './patrol'
import { createProps } from './props'
import { planCity, roadsOf, type Block, type Land, type Roads } from './plan'

export type CityPlace = Place & Building

type Options = {
  /** 가장 높은 건물의 값. 날짜를 넘겨도 높이의 기준이 바뀌지 않게 밖에서 정한다 */
  most: number
  onPick: (id: string | null) => void
  onHover: (id: string | null) => void
  /** 처음 방향에서 돌아가 있는지 */
  onTurn: (turned: boolean) => void
}

const PHONE = 700
const LABEL_GAP = 12
const GROW = 520

type LabelSpot = Point & { from: ReturnType<typeof topOf> | null }
type Leader = { from: Point; to: Point }
type LabelLayout = { taken: Area[]; leaders: Leader[] }

function crosses(area: Area, { from, to }: Leader) {
  if (
    Math.max(from.x, to.x) < area.left ||
    Math.min(from.x, to.x) > area.right ||
    Math.max(from.y, to.y) < area.top ||
    Math.min(from.y, to.y) > area.bottom
  ) return false
  const dx = to.x - from.x
  const dy = to.y - from.y
  const x = (area.left + area.right) / 2 - from.x
  const y = (area.top + area.bottom) / 2 - from.y
  return Math.abs(dx * y - dy * x) <=
    (Math.abs(dx) * (area.bottom - area.top) + Math.abs(dy) * (area.right - area.left)) / 2
}
const TAU = Math.PI * 2
/** 손을 뗀 뒤 도는 빠르기의 한계(라디안/초)와 느려지는 정도 */
const FASTEST = 4
const SLOWING = 3.2
const MARK = 2.2
/** 도시가 돌기 시작하거나 멈출 때 건물이 옅어지고 돌아오는 데 걸리는 시간(초) */
const AIRY = 0.22

export function createCity(box: HTMLElement, options: Options) {
  const [still, live] = box.querySelectorAll('canvas') as unknown as [
    HTMLCanvasElement,
    HTMLCanvasElement,
  ]
  const ground = document.createElement('canvas')
  const pens = [still, live, ground].map((canvas) => canvas.getContext('2d'))
  if (pens.some((pen) => !pen)) return null
  const [stillPen, livePen, groundPen] = pens as [
    CanvasRenderingContext2D,
    CanvasRenderingContext2D,
    CanvasRenderingContext2D,
  ]

  let { most } = options
  let places: CityPlace[] = []
  let layout = ''
  let land: Land
  let blocks: Block[] = []
  let patrol: Patrol | null = null
  let model: GuardModel | null = null
  const graphic = createGraphic(() => paint())
  let palette: Palette
  let size = { width: 0, height: 0, dpr: 1 }
  let fit: Fit
  let view: View
  let standing: Standing[] = []
  let values = new Map<string, Building>()
  let grow: { from: Map<string, Building>; start: number } | null = null
  /** 눌러서 평소 높이와 지금 높이를 오가는 건물 */
  let swinging: { id: string; start: number } | null = null
  let turn = 0
  /** 손을 뗀 뒤에 남은 빠르기와, 버튼을 눌렀을 때 돌아갈 방향 */
  let speed = 0
  let aim: number | null = null
  let wasTurned = false
  /** 도는 중인 정도. 0 이면 멈춘 도시, 1 이면 건물이 옅고 외곽선만 또렷하다 */
  let air = 0
  let picked: string | null = null
  let hovered: string | null = null
  /** 아래 표에서 가리킨 팀. undefined 면 없음 */
  let pointed: string | null | undefined
  /** 나무, 잔디, 연못과 오리 */
  const props = createProps()
  /** 오리가 비켜 가는 이름표 자리 */
  let signs: Area[] = []
  let drag: { x: number; turn: number; moved: boolean; last: number; at: number; speed: number } | null = null
  let areas: Area[] = []
  const lastEdge = new WeakMap<HTMLElement, number>()
  let marks: { id: string; left: number }[] = []
  let [frame, before, time] = [0, 0, 0]
  let [shown, closed, groundDirty] = [true, false, true]

  const moving = () =>
    look.read().motion && !matchMedia('(prefers-reduced-motion: reduce)').matches
  /** 거의 다 돌았으면 멈추기 전에 건물이 돌아오기 시작한다 */
  const airGoal = () =>
    moving() && (drag?.moved || Math.abs(speed) > 0.25 || (aim !== null && Math.abs(aim - turn) > 0.05)) ? 1 : 0
  const element = (kind: string, id: string) =>
    box.querySelector<HTMLElement>(`[data-${kind}="${CSS.escape(id)}"]`)

  /** 경고, 주의, 그다음 나머지. 사이사이에 이상 없는 곳도 살펴본다 */
  function rounds(roads: Roads) {
    const all = blocks.flatMap((block) => block.plots)
    const open = all.filter((plot) => roads.isOpen(plot.cell))
    const plots = open.length > 1 ? open : all
    const gradeOf = (id: string) => places.find((place) => place.id === id)?.grade ?? null
    const found = plots.filter((plot) => gradeOf(plot.id))
    found.sort((a, b) => +(gradeOf(a.id) === 'caution') - +(gradeOf(b.id) === 'caution'))
    // 앞에 있는 건물부터 돌아야 경비원이 잘 보인다
    const rest = plots
      .filter((plot) => !gradeOf(plot.id))
      .sort((a, b) => view.at(b.cell).y - view.at(a.cell).y)
    return found.length > 0
      ? rest.flatMap((plot, n) => (n % 2 === 0 ? [found[(n / 2) % found.length]!, plot] : [plot]))
      : rest
  }

  function plan() {
    const teams = [...new Set(places.map((place) => place.team))]
    const next = JSON.stringify(places.map((place) => [place.team, place.id]))
    if (next !== layout) {
      layout = next
      land = planCity(
        teams.map((team) => ({
          team,
          ids: places.filter((place) => place.team === team).map((place) => place.id),
        })),
      )
      blocks = land.blocks
      patrol = null
      groundDirty = true
    }
  }

  function measure() {
    const { clientWidth: width, clientHeight: height } = box
    if (!width || places.length === 0) return
    plan()
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    size = { width, height, dpr }
    areas = quiet()
    // 옆의 글을 비켜서 가운데에 놓는다. 한 바퀴 돌려도 겹치지 않는 크기다
    // 가운데에 걸친 회전 버튼은 도시 아래에 있으므로 옆 너비로 세지 않는다
    const sides = areas.filter(({ left, right }) => right < width / 2 || left > width / 2)
    const beside = Math.max(0, ...sides.map((area) => Math.min(area.right, width - area.left)))
    fit = fitCity(land, { width, height, side: beside ? beside - 6 : width < PHONE ? 8 : 40, tallest: width < PHONE ? undefined : parseFloat(getComputedStyle(box).maxHeight) || undefined })
    props.plan(land, fit)
    box.style.setProperty('--need', `${fit.need}px`)
    // 자리가 아직 없으면 그리지 않는다. 높이가 생기면 다시 불린다
    if (!height) return void (size = { width: 0, height: 0, dpr })
    for (const canvas of [still, live, ground]) {
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    }
    groundDirty = true
    view = project(fit, turn)
    reroute()
    model?.setSize(guardWidth() * dpr * 1.5)
    paint()
  }

  /** 도시가 바뀌거나 돌아가면 앞이 트인 길을 다시 찾는다 */
  function reroute() {
    const roads = openRoads()
    if (patrol) patrol.setPlots(rounds(roads), roads)
    else patrol = createPatrol(roads, rounds(roads), (di, dj) => view.angle(di, dj))
    if (!moving()) patrol.stand(picked ?? undefined)
  }

  const guardTall = () => Math.max(36, 46 * fit.scale)
  const guardWidth = () => (guardTall() * GUARD.width) / GUARD.tall

  /** 다 자란 도시에서, 자리마다 앞 건물이 경비원을 얼마나 가리는지 재 둔다 */
  function openRoads() {
    const grown = standUp(blocks, new Map(places.map((place) => [place.id, place])), most, view)
    return roadsOf(
      blocks,
      (cell) => hiddenAt(view.at(cell), grown),
      ({ i, j }) => i * view.u.y + j * view.v.y > 6 * fit.scale,
      props.water(),
    )
  }
  function hiddenAt(at: Point, buildings: Standing[]) {
    const [w, h] = [guardWidth() * 0.5, guardTall()]
    const front = buildings.filter((building) => building.center.y > at.y + 2)
    const body = [-0.5, 0, 0.5].flatMap((x) =>
      [0, 0.2, 0.4, 0.6, 0.8, 1].map((y) => ({ x: at.x + x * w, y: at.y - y * h })),
    )
    return body.filter((p) => front.some((item) => isInside(p, item.outline))).length / body.length
  }

  /** 글과 원그래프가 도시 위에 놓이는 넓은 화면에서만 그 자리를 비운다 */
  function quiet(): Area[] {
    const frame = box.getBoundingClientRect()
    const over = box.closest('.city-stage')?.querySelectorAll('[data-over-city]') ?? []
    return [...over]
      .filter((item) => getComputedStyle(item).position === 'absolute')
      .map((item) => {
        const { left, right, top, bottom } = item.getBoundingClientRect()
        return { left: left - frame.left, right: right - frame.left, top: top - frame.top, bottom: bottom - frame.top }
      })
  }

  function clear(pen: CanvasRenderingContext2D) {
    pen.setTransform(1, 0, 0, 1, 0, 0)
    pen.clearRect(0, 0, still.width, still.height)
    pen.setTransform(size.dpr, 0, 0, size.dpr, 0, 0)
    pen.lineJoin = pen.lineCap = 'round'
  }

  /** 멈춰 있는 도시와 이름표 */
  function paint() {
    if (closed || !size.width) return
    view = project(fit, turn)
    areas = quiet()
    if (groundDirty) {
      clear(groundPen)
      drawGround(groundPen, palette, fit, view, { x: size.width, y: size.height }, areas)
      groundDirty = false
    }
    clear(stillPen)
    stillPen.drawImage(ground, 0, 0, size.width, size.height)
    const active = hovered ?? picked
    const teamOf = (id: string) => places.find((place) => place.id === id)?.team
    const team = pointed !== undefined ? pointed : active ? teamOf(active) : undefined
    const dark = look.read().theme === 'dark'
    props.ground(stillPen, view, size.dpr, team, false)
    for (const block of blocks) drawBlock(stillPen, palette, block, view, block.team === team, dark)
    props.ground(stillPen, view, size.dpr, team, true)
    // 이름표는 움직이는 동안에도 제자리에 있게, 다 자란 높이로 자리를 정한다
    const settled = standUp(blocks, values, most, view)
    standing = swinging ? standUp(blocks, swung(swinging), most, view) : settled
    graphic.prepare(standing, most, view, size.dpr, grow !== null || swinging !== null, air)
    drawShadows(stillPen, standing, view, dark)
    props.sort(standing, view)
    for (const [n, building] of standing.entries()) {
      props.draw(stillPen, n, team)
      // 한 팀을 볼 때는 다른 팀을 흐리게 한다
      const dim = team !== undefined && teamOf(building.id) !== team
      graphic.draw(stillPen, palette, building, most, view, building.id === active, dim)
    }
    props.draw(stillPen, standing.length, team)
    for (const block of blocks) {
      element('team', String(block.team))?.classList.toggle('on', block.team === team)
    }
    const labels = placeLabels(settled)
    const kept = labels.taken.length - props.areas(view).length
    const spare = labels.taken.length
    placeNames(settled, labels)
    // 오리는 도시 위에 놓인 이름표만 비켜 간다
    signs = [...labels.taken.slice(areas.length, kept), ...labels.taken.slice(spare)]
    placeHits()
    wake()
    if (!moving()) paintGuard()
  }

  /** 누른 건물만 평소와 지금 사이의 높이로 바꾼다 */
  function swung({ id, start }: { id: string; start: number }) {
    const place = values.get(id)
    if (!place) return values
    const { recent, average } = place
    const near = swing(performance.now() - start)
    return new Map(values).set(id, { ...place, recent: average + (recent - average) * near })
  }

  function placeSign(
    sign: HTMLElement,
    spots: LabelSpot[],
    layout: LabelLayout,
    color?: string,
    team?: {
      floor: ReturnType<typeof floorOf>
      neighbors: ReturnType<typeof floorOf>[]
      normal: Standing[]
      others: Standing[]
      alerts: Standing[]
    },
  ) {
    const { taken, leaders } = layout
    const bounds = sign.getBoundingClientRect()
    const w = Math.ceil(bounds.width)
    const h = Math.ceil(bounds.height)
    const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
    const first = spots[0]!
    let anchor = (building: Standing) => topOf(building)
    const covers = (area: Area, outline: Parameters<typeof isInside>[1]) =>
      isInside({ x: (area.left + area.right) / 2, y: (area.top + area.bottom) / 2 }, outline) ||
      outline.some((from, n) => crosses(area, { from, to: outline[(n + 1) % outline.length]! }))
    const candidate = ({ x, y, from }: LabelSpot, foot?: Point) => {
      const left = clamp(x - w / 2, 8, size.width - w - 8)
      const top = clamp(y - h / 2, 8, size.height - h - 8)
      const area = { left, top, right: left + w, bottom: top + h }
      if (taken.some((other) =>
        area.left < other.right + LABEL_GAP && area.right + LABEL_GAP > other.left &&
        area.top < other.bottom + LABEL_GAP && area.bottom + LABEL_GAP > other.top
      )) return null
      const edge = { left: left - 4, top: top - 4, right: area.right + 4, bottom: area.bottom + 4 }
      if (leaders.some((line) => crosses(edge, line))) return null
      if (team?.alerts.some(({ outline }) => covers(area, outline))) return null
      const source = from ?? foot
      const line = source && {
        from: source,
        to: {
          x: clamp(source.x, left, area.right),
          y: clamp(source.y, top, area.bottom),
        },
      }
      if (line && taken.some((other) => crosses(other, line))) return null
      return { area, line, roof: from }
    }

    const byFloor = () => {
      if (!team) return null
      const { floor, neighbors, others } = team
      const front = floor[2]
      const left = Math.max(8, floor[3].x + 2) + w / 2
      const right = Math.min(size.width - 8, floor[1].x - 2) - w / 2
      if (left > right) return null

      // 앞 모서리가 바뀌는 동안에도 두 모서리 사이를 부드럽게 지난다
      const pull = floor.map((p) => Math.exp((p.y - front.y) / (7 * fit.scale)))
      const center = floor.reduce((all, p, n) => all + p.x * pull[n]!, 0) / pull.reduce((a, b) => a + b)
      const below = clamp(center, left, right)
      const previous = clamp(lastEdge.get(sign) ?? below, left, right)
      const sides = new Set([left, right, previous])
      for (let dx = 2; dx < right - left; dx += 2) {
        if (below - dx > left) sides.add(below - dx)
        if (below + dx < right) sides.add(below + dx)
      }
      const distance = (x: number) => Math.abs(x - below) + Math.abs(x - previous) * 0.75
      const xs = [below, ...[...sides].sort((a, b) => distance(a) - distance(b))]
      const blocked = (area: Area, room = 0) => {
        if (others.some(({ outline }) => covers(area, outline))) return true
        const base = {
          left: area.left - room,
          right: area.right + room,
          top: area.top - Math.max(room, 6 * fit.scale),
          bottom: area.bottom + room,
        }
        return neighbors.some((outline) => covers(base, outline))
      }

      // 이름표 너비 안에서 가장 앞으로 나온 가장자리에 윗변을 맞춘다
      const edges = xs.map((x) => {
        const at = clamp(front.x, x - w / 2, x + w / 2)
        const side = at < front.x ? floor[3] : floor[1]
        const t = side.x === front.x ? 0 : (at - front.x) / (side.x - front.x)
        return { x, foot: { x: at, y: front.y + (side.y - front.y) * t } }
      }).filter(({ foot }) => !blocked({
        left: foot.x,
        right: foot.x,
        top: foot.y,
        bottom: foot.y,
      }))

      // 이웃 땅에서도 떨어진 자리를 먼저 찾고, 없으면 이웃 땅과 가까운 자리도 쓴다
      const tries = [h * 0.7, h * 0.35].flatMap((room) => [1, 3, 6].map((gap) => ({ gap, room })))
      for (const gap of [1, 3, 6, 8, 10, 12, 14, 16]) tries.push({ gap, room: 0 })
      for (const { gap, room } of tries) {
        for (const { x, foot } of edges) {
          const top = foot.y + gap
          if (top < 8 || top + h > size.height - 8) continue
          const free = candidate({ x, y: top + h / 2, from: null }, gap > 6 ? foot : undefined)
          if (!free || blocked(free.area, room)) continue
          if (free.line && blocked({
            left: foot.x,
            right: foot.x,
            top: foot.y,
            bottom: top,
          })) continue
          lastEdge.set(sign, x)
          return free
        }
      }
      return null
    }

    let found = byFloor()
    if (!found) {
      if (team) lastEdge.delete(sign)
      for (const spot of spots) {
        found = candidate(spot)
        if (found) break
      }
    }
    // 위쪽이 막히면 이미 놓인 이름표의 양옆과 아래까지 살펴본다
    if (!found) {
      const xs = new Set([first.x, 8 + w / 2, size.width - 8 - w / 2])
      const ys = new Set([first.y, 8 + h / 2, size.height - 8 - h / 2])
      for (const area of taken) {
        xs.add(area.left - LABEL_GAP - w / 2)
        xs.add(area.right + LABEL_GAP + w / 2)
        ys.add(area.top - LABEL_GAP - h / 2)
        ys.add(area.bottom + LABEL_GAP + h / 2)
      }
      for (const { from, to } of leaders) {
        xs.add(Math.min(from.x, to.x) - LABEL_GAP - w / 2)
        xs.add(Math.max(from.x, to.x) + LABEL_GAP + w / 2)
        ys.add(Math.min(from.y, to.y) - LABEL_GAP - h / 2)
        ys.add(Math.max(from.y, to.y) + LABEL_GAP + h / 2)
      }
      const nearest = (origin: Point, from: LabelSpot['from']) => {
        if (from && taken.some((area) => crosses(area, { from, to: from }))) return null
        let distance = Infinity
        let best = null
        for (const x of xs) {
          for (const y of ys) {
            const next = (x - origin.x) ** 2 + (y - origin.y) ** 2
            if (next >= distance) continue
            const free = candidate({ x, y, from })
            if (!free) continue
            best = free
            distance = next
          }
        }
        return best
      }
      found = nearest(first, spots.find((spot) => spot.from)?.from ?? null)

      // 땅에 붙일 수 없으면 각 건물의 지붕에서 가까운 빈자리로 잇는다
      if (!found && team) {
        const step = Math.max(4, Math.floor(h / 3))
        const fill = (points: Set<number>, length: number, span: number) => {
          let value = 8 + span / 2
          while (value < length - 8 - span / 2) {
            points.add(value)
            value += step
          }
        }
        fill(xs, size.width, w)
        fill(ys, size.height, h)
        for (const building of team.normal) {
          const roof = topOf(building)
          xs.add(roof.x)
          xs.add(roof.x - w / 2 - LABEL_GAP)
          xs.add(roof.x + w / 2 + LABEL_GAP)
          ys.add(building.box[0].y - h / 2 - LABEL_GAP)
        }
        // 지붕 가운데가 다른 이름표에 가렸으면 지붕의 모서리에서도 잇는다
        const anchors = [
          anchor,
          ...([0, 3, 1, 2] as const).map((n) => (building: Standing) => ({
            ...topOf(building),
            x: building.roof[n].x,
            y: building.roof[n].y,
          })),
        ]
        for (const at of anchors) {
          let distance = Infinity
          for (const building of team.normal) {
            const from = at(building)
            const origin = { x: from.x, y: building.box[0].y - h / 2 - LABEL_GAP }
            const free = nearest(origin, from)
            if (!free) continue
            const dx = free.area.left + w / 2 - origin.x
            const dy = free.area.top + h / 2 - origin.y
            const next = dx * dx + dy * dy
            if (next >= distance) continue
            found = free
            distance = next
            anchor = at
          }
          if (found) break
        }
      }
    }

    sign.style.visibility = found ? 'visible' : 'hidden'
    if (!found) return
    const { area, line, roof } = found
    taken.push(area)
    sign.style.transform = `translate(${area.left}px, ${area.top}px)`
    if (!line) return
    leaders.push(line)
    const { to } = line
    const from = roof ? anchor(standing.find(({ id }) => id === roof.id)!) : line.from
    if (color) {
      stillPen.strokeStyle = palette.bg
      stillPen.lineWidth = 4
      trace(stillPen, [from, to])
      stillPen.stroke()
    }
    stillPen.strokeStyle = color ?? palette.secondary
    stillPen.lineWidth = color ? 2 : 1
    trace(stillPen, [from, to])
    stillPen.stroke()
    if (color) {
      stillPen.beginPath()
      stillPen.arc(from.x, from.y, 3, 0, TAU)
      stillPen.fillStyle = color
      stillPen.fill()
      stillPen.strokeStyle = palette.bg
      stillPen.lineWidth = 1
      stillPen.stroke()
    }
  }

  /** 알림이 없는 건물의 팀 팻말만 따로 놓는다 */
  function placeNames(standing: Standing[], layout: LabelLayout) {
    const alerts = standing.filter((item) => item.grade)
    for (const block of blocks) {
      const sign = element('team', String(block.team))
      const own = standing.filter(({ id }) => block.plots.some((plot) => plot.id === id))
      const normal = own.filter((item) => !item.grade)
      if (!sign) continue
      if (normal.length === 0) {
        sign.style.visibility = 'hidden'
        continue
      }
      const [w, h] = [sign.offsetWidth, sign.offsetHeight]
      const floor = floorOf(block, view)
      const above = normal
        .sort((a, b) => b.height - a.height)
        .map((building) => {
          const from = topOf(building)
          return { x: from.x, y: Math.max(h / 2 + 8, building.box[0].y - 14), from }
        })
      const clearOf = (buildings: Standing[]) => (at: Point) => ![-w / 2, 0, w / 2].some((dx) =>
        buildings.some((item) => isInside({ x: at.x + dx, y: at.y }, item.outline)),
      )
      const higher = above.map((spot) => ({ ...spot, y: spot.y - h - LABEL_GAP }))
      // 땅 가장자리가 먼저다. 땅이 앞 건물에 가렸으면 경고 건물을 비켜서 지붕 위에 놓는다
      const others = standing.filter((item) => !own.includes(item))
      const roofs = [...above, ...higher]
      const beside = roofs
        .flatMap((spot) => [0, w / 2, -w / 2].map((dx) => ({ ...spot, x: spot.x + dx })))
        .filter(clearOf(alerts))
      placeSign(sign, [...beside, ...roofs], layout, undefined, {
        floor,
        neighbors: blocks.filter((other) => other !== block).map((other) => floorOf(other, view)),
        normal,
        others,
        alerts,
      })
    }
  }

  /** 글자판으로 고를 수 있게 건물마다 놓은 단추의 자리 */
  function placeHits() {
    for (const { id, roof, base } of standing) {
      const hit = element('hit', id)
      if (!hit) continue
      const [left, top] = [base[3].x, roof[0].y]
      hit.style.transform = `translate(${left}px, ${top}px)`
      hit.style.width = `${base[1].x - left}px`
      hit.style.height = `${base[2].y - top}px`
    }
  }

  /** 알림 이름표를 먼저 놓고 지붕과 연결선의 자리를 비워 둔다 */
  function placeLabels(standing: Standing[]): LabelLayout {
    const found = standing
      .filter((building) => building.grade)
      .sort((a, b) => a.roof[0].y - b.roof[0].y)
      .map((building) => ({
        id: building.id,
        grade: building.grade,
        top: building.roof[0].y,
        from: topOf(building),
      }))
    const layout: LabelLayout = {
      taken: [...areas],
      leaders: found.map(({ from }) => ({ from, to: from })),
    }
    for (const { id, grade, top, from } of found) {
      const label = element('label', id)
      if (!label || !grade) continue
      const y = top - label.offsetHeight / 2 - 22
      const side = label.offsetWidth / 2 + 18
      placeSign(label, [
        { x: from.x, y, from },
        { x: from.x - side, y, from },
        { x: from.x + side, y, from },
      ], layout, palette[grade])
    }
    layout.taken.push(...props.areas(view))
    return layout
  }

  /** 순찰하는 경비원, 손전등, 확인 표시 */
  function paintGuard() {
    clear(livePen)
    if (!patrol || !model) return
    const { guard } = patrol
    const at = view.at(guard.at)
    // 건물 뒤를 지날 때는 모자만 지붕 위로 나오지 않게 통째로 사라진다. 건물이 옅으면 뒤에 있어도 비친다
    const visible = 1 - Math.max(0, Math.min(1, (hiddenAt(at, standing) - 0.1) / 0.2)) * (1 - air)
    livePen.globalAlpha = visible
    const tall = guardTall()
    const unit = tall / GUARD.tall
    const [w, h] = [guardWidth(), GUARD.height * unit]

    livePen.fillStyle = '#00000026'
    livePen.beginPath()
    livePen.ellipse(at.x, at.y, tall * 0.29, tall * 0.13, 0, 0, Math.PI * 2)
    livePen.fill()

    const target = standing.find((building) => building.id === guard.target?.id)
    if (target && guard.light > 0.05) {
      const [sin, cos] = [Math.sin(guard.angle), Math.cos(guard.angle)]
      const [side, front] = [42 * cos + 82 * sin, 82 * cos - 42 * sin]
      const lamp = {
        x: at.x + side * unit,
        y: at.y - (111 * Math.cos(TILT) - front * Math.sin(TILT)) * unit,
      }
      drawBeam(livePen, palette, lamp, target, guard.seen, guard.light)
    }
    const picture = model.draw(guard, moving() ? time : 0)
    livePen.drawImage(picture, at.x - w / 2, at.y - h + GUARD.foot * unit, w, h)

    livePen.globalAlpha = 1
    props.cover(livePen, at, view)

    // 앞에 있는 건물에 가린 부분을 지우면 아래 장의 건물이 보인다
    livePen.globalCompositeOperation = 'destination-out'
    livePen.fillStyle = '#000'
    for (const building of standing) {
      if (building.center.y <= at.y + 2 || Math.abs(building.center.x - at.x) > 160 * fit.scale) continue
      livePen.globalAlpha = 1 - (1 - VEIL) * air
      trace(livePen, building.outline, true)
      livePen.fill()
      livePen.globalAlpha = 1
      // 앞 건물의 투명한 상자는 선만 앞으로 나온다
      const { roof, box: top } = building
      livePen.lineWidth = 1.4
      for (const n of [0, 1, 2, 3] as const) {
        trace(livePen, [roof[n], top[n], top[(n + 1) % 4]!])
        livePen.stroke()
      }
    }
    livePen.globalCompositeOperation = 'source-over'
    props.swim(livePen, standing, view, at, time, size.dpr, signs)

    for (const { id, left } of marks) {
      const building = standing.find((item) => item.id === id)
      if (building) drawMark(building, Math.min(1, left / 0.5))
    }
  }

  function drawMark(building: Standing, opacity: number) {
    const { x, y: top } = topOf(building)
    const y = top - 20 * Math.max(0.8, fit.scale)
    livePen.save()
    livePen.globalAlpha = opacity
    livePen.fillStyle = palette.ink
    livePen.beginPath()
    livePen.arc(x, y, 9, 0, Math.PI * 2)
    livePen.fill()
    livePen.strokeStyle = palette.bg
    livePen.lineWidth = 1.8
    trace(livePen, [{ x: x - 3.8, y }, { x: x - 1, y: y + 3 }, { x: x + 4, y: y - 3.2 }])
    livePen.stroke()
    livePen.restore()
  }

  function step(now: number) {
    frame = 0
    if (closed) return
    const seconds = before ? Math.min(0.05, (now - before) / 1000) : 0
    before = now
    time += seconds
    const growing = grow !== null
    if (grow) {
      const t = moving() ? Math.min(1, (now - grow.start) / GROW) : 1
      const eased = 1 - (1 - t) ** 3
      const { from } = grow
      values = new Map(
        places.map((place) => {
          const old = from.get(place.id) ?? { ...place, recent: 0 }
          const between = (a: number, b: number) => a + (b - a) * eased
          return [
            place.id,
            {
              ...place,
              recent: between(old.recent, place.recent),
              average: between(old.average, place.average),
            },
          ]
        }),
      )
      if (t === 1) grow = null
    }
    const swung = swinging !== null
    if (swinging && performance.now() - swinging.start > SWING) swinging = null
    const turning = aim !== null || speed !== 0
    if (turning) spin(seconds)
    const goal = airGoal()
    const airy = air !== goal
    if (airy) {
      const by = seconds / AIRY
      air = moving() ? (goal ? Math.min(1, air + by) : Math.max(0, air - by)) : goal
    }
    if (growing || swung || turning || airy) paint()
    if (moving() && patrol) {
      const done = patrol.tick(seconds)
      const calm = done && !places.find((place) => place.id === done.id)?.grade
      marks = marks.map((mark) => ({ ...mark, left: mark.left - seconds })).filter((mark) => mark.left > 0)
      if (calm) marks.push({ id: done.id, left: MARK })
      paintGuard()
    }
    wake()
  }
  function setTurn(next: number) {
    turn = next
    groundDirty = true
    const turned = Math.abs(turn - TAU * Math.round(turn / TAU)) > 0.02
    if (turned !== wasTurned) options.onTurn((wasTurned = turned))
  }
  /** 버튼을 눌렀으면 그 방향까지, 손을 뗐으면 느려져서 설 때까지 돈다 */
  function spin(seconds: number) {
    if (aim !== null) {
      const left = aim - turn
      const near = Math.abs(left) < 0.003
      setTurn(near ? aim : turn + left * Math.min(1, seconds * 7))
      if (near) aim = null
    } else {
      setTurn(turn + speed * seconds)
      speed *= Math.exp(-SLOWING * seconds)
      if (Math.abs(speed) < 0.04) speed = 0
    }
    if (aim === null && speed === 0) {
      view = project(fit, turn)
      reroute()
    }
  }
  function turnTo(next: number) {
    speed = 0
    if (moving()) aim = next
    else {
      setTurn(next)
      view = project(fit, turn)
      reroute()
      paint()
    }
    wake()
  }

  /** 움직일 것이 있을 때만 다음 장을 그린다 */
  function wake() {
    if (frame || closed || !shown || document.hidden || !size.width) return
    if (!grow && !swinging && aim === null && speed === 0 && air === airGoal() && !(moving() && model)) {
      before = 0
      return
    }
    frame = requestAnimationFrame(step)
  }
  function sleep() {
    cancelAnimationFrame(frame)
    frame = before = 0
  }

  const spot = (event: PointerEvent): Point => {
    const { left, top } = box.getBoundingClientRect()
    return { x: event.clientX - left, y: event.clientY - top }
  }
  const under = (p: Point) => standing.findLast((building) => isInside(p, building.outline))?.id ?? null
  function hover(id: string | null) {
    if (id === hovered) return
    hovered = id
    still.classList.toggle('hit', id !== null)
    options.onHover(id)
    paint()
    // 설명은 화면이 새로 그려진 다음에 그 건물 옆으로 옮긴다
    requestAnimationFrame(placeTip)
  }
  function placeTip() {
    const tip = box.querySelector<HTMLElement>('.city-tip')
    const building = standing.find((item) => item.id === hovered)
    if (!tip || !building) return
    const [w, h] = [tip.offsetWidth, tip.offsetHeight]
    const right = building.base[1].x + 10
    const x = right + w + 8 < size.width ? right : building.base[3].x - w - 10
    const y = Math.max(8, Math.min(size.height - h - 8, building.roof[1].y - h / 2))
    tip.style.transform = `translate(${Math.max(8, x)}px, ${y}px)`
  }
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return
    speed = 0
    aim = null
    drag = { x: event.clientX, turn, moved: false, last: event.clientX, at: event.timeStamp, speed: 0 }
    still.setPointerCapture(event.pointerId)
  }
  const move = (event: PointerEvent) => {
    if (drag) {
      const gap = event.clientX - drag.x
      if (Math.abs(gap) > 5) drag.moved = true
      if (!drag.moved) return
      // 앞쪽 가장자리를 잡고 돌리는 것처럼 손을 따라 돈다. 끝없이 돌릴 수 있다
      setTurn(drag.turn - gap / fit.radius)
      const seconds = (event.timeStamp - drag.at) / 1000
      if (seconds > 0) {
        const now = -(event.clientX - drag.last) / fit.radius / seconds
        const mixed = drag.speed * 0.4 + now * 0.6
        drag.speed = Math.max(-FASTEST, Math.min(FASTEST, mixed))
        drag.last = event.clientX
        drag.at = event.timeStamp
      }
      hover(null)
      paint()
    } else if (event.pointerType === 'mouse') hover(under(spot(event)))
  }
  const up = (event: PointerEvent) => {
    if (!drag) return
    const { moved, at, speed: left } = drag
    drag = null
    if (!moved) return options.onPick(under(spot(event)))
    // 멈췄다가 뗐으면 그 자리에 선다
    if (!moving() || event.timeStamp - at > 80 || Math.abs(left) < 0.3) return turnTo(turn)
    speed = left
    wake()
  }
  const cancel = () => {
    if (drag?.moved) turnTo(turn)
    drag = null
    hover(null)
  }
  still.addEventListener('pointerdown', down)
  still.addEventListener('pointermove', move)
  still.addEventListener('pointerup', up)
  still.addEventListener('pointercancel', cancel)
  still.addEventListener('pointerleave', () => drag || hover(null))

  const recolor = () => {
    const { theme } = look.read()
    palette = readPalette(document.documentElement)
    model?.setDark(theme === 'dark')
    props.setDark(theme === 'dark')
    groundDirty = true
    sleep()
    if (!moving()) patrol?.stand(picked ?? undefined)
    paint()
  }
  palette = readPalette(document.documentElement)
  props.setDark(look.read().theme === 'dark')
  const offLook = look.subscribe(recolor)
  const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
  if (resized) resized.observe(box)
  else window.addEventListener('resize', measure)
  const seen = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
    shown = entry!.isIntersecting
    if (shown) wake()
    else sleep()
  })
  seen?.observe(box)
  const onHidden = () => (document.hidden ? sleep() : wake())
  document.addEventListener('visibilitychange', onHidden)
  // 글꼴이 들어오면 이름표의 폭이 달라진다
  void document.fonts?.ready.then(paint)

  void import('./guard').then(({ createGuard }) => {
    if (closed) return
    model = createGuard(TILT)
    model?.setDark(look.read().theme === 'dark')
    if (size.width) model?.setSize(guardWidth() * size.dpr * 1.5)
    if (moving()) wake()
    else paint()
  })

  return {
    update(next: CityPlace[], tallest: number) {
      const first = places.length === 0
      places = next
      most = tallest
      swinging = null
      for (const place of places) {
        if (!place.grade) continue
        const heading = element('label', place.id)?.querySelector('b')
        if (heading) heading.dataset.rate = place.average > 0 ? rateChange(place.recent / place.average - 1) : '새 비용'
      }
      grow = { from: first ? new Map(next.map((place) => [place.id, { ...place, recent: place.average }])) : values, start: performance.now() }
      if (first) values = grow.from
      measure()
      wake()
    },
    pick(id: string | null) {
      picked = id
      // 도시가 자라는 중이면 이미 평소 높이에서 올라오고 있다
      if (id && moving() && !grow) swinging = { id, start: performance.now() }
      if (id && moving()) patrol?.call(id)
      else if (!moving()) patrol?.stand(id ?? undefined)
      paint()
    },
    focus: hover,
    /** 한 팀만 또렷하게. undefined 면 모두 보인다 */
    point(team: string | null | undefined) {
      pointed = team
      paint()
    },
    /** 왼쪽(-1)이나 오른쪽(1)으로 반의반의 반 바퀴 */
    rotate(way: 1 | -1) {
      turnTo((aim ?? turn) - (way * TAU) / 8)
    },
    /** 처음 방향으로. 가까운 쪽으로 돈다 */
    straighten() {
      turnTo(TAU * Math.round(turn / TAU))
    },
    destroy() {
      closed = true
      sleep()
      offLook()
      if (resized) resized.disconnect()
      else window.removeEventListener('resize', measure)
      seen?.disconnect()
      document.removeEventListener('visibilitychange', onHidden)
      props.destroy()
      model?.destroy()
      graphic.destroy()
    },
  }
}
export type City = NonNullable<ReturnType<typeof createCity>>

/** 경비원의 순찰: 두 바퀴를 타고 길을 달려 건물 앞에 서고, 손전등으로 살펴본 뒤 다음 건물로 간다 */
import type { Cell, Plot, Roads } from './plan'

/** 1초에 달리는 칸, 한 건물을 살펴보는 시간(초), 방향을 바꾸는 빠르기(라디안) */
const SPEED = 2.7
const LOOK = 1.9
const TURN = 11

/** 땅 위의 방향을 경비원이 몸을 돌리는 각도로 바꾼다. 0 이면 화면 앞을 본다 */
export type ToAngle = (di: number, dj: number) => number

const TAU = Math.PI * 2
const nearest = (angle: number) => angle - TAU * Math.round(angle / TAU)

export type Guard = {
  at: Cell
  angle: number
  /** 달린 거리(칸). 바퀴를 굴리는 데 쓴다 */
  rolled: number
  /** 달리는 빠르기와 손전등을 든 정도. 0 부터 1 */
  pace: number
  light: number
  /** 출발할 때는 앞으로, 멈출 때는 뒤로 기운다 */
  lean: number
  /** 살펴보는 건물과, 얼마나 살펴봤는지 0 부터 1 */
  target: Plot | null
  seen: number
}

export function createPatrol(roads: Roads, plots: Plot[], toAngle: ToAngle) {
  const first = plots[0]!
  const guard: Guard = {
    at: { ...roads.standAt(first.cell) },
    angle: 0,
    rolled: 0,
    pace: 0,
    light: 0,
    lean: 0,
    target: null,
    seen: 0,
  }
  let steps: Cell[] = []
  let goal = first
  let turn = 0
  let looked = 0

  const round = ({ i, j }: Cell): Cell => ({ i: Math.round(i), j: Math.round(j) })
  const go = (plot: Plot) => {
    // 칸 사이에서 방향을 바꾸면 가까운 칸으로 먼저 간다
    const here = round(guard.at)
    goal = plot
    steps = [here, ...roads.walk(here, roads.standAt(plot.cell))]
    guard.target = null
    guard.seen = looked = 0
  }
  const faceTo = (angle: number, seconds: number) => {
    const left = nearest(angle - guard.angle)
    guard.angle += Math.sign(left) * Math.min(Math.abs(left), TURN * seconds)
    return Math.abs(left) < 1.2
  }

  return {
    guard,
    /** 살펴보는 순서와 다니는 길을 바꾼다. 하던 일은 마저 한다 */
    setPlots(next: Plot[], open: Roads) {
      plots = next
      roads = open
      turn = 0
    },
    /** 이 건물부터 살펴본다 */
    call(id: string) {
      const plot = plots.find((item) => item.id === id)
      if (plot && (guard.target ?? goal).id !== id) go(plot)
    },
    /** 움직이지 않을 때: 그 건물 앞에 바로 선다 */
    stand(id = plots[0]!.id) {
      goal = plots.find((item) => item.id === id) ?? plots[0]!
      Object.assign(guard, { at: { ...roads.standAt(goal.cell) }, target: goal })
      Object.assign(guard, { pace: 0, light: 1, lean: 0, seen: 0.5, angle: sideways(goal) })
      steps = []
    },
    /** 시간만큼 움직인다. 막 다 살펴본 건물이 있으면 돌려준다 */
    tick(seconds: number): Plot | null {
      const next = steps[0]
      const far = next ? Math.hypot(next.i - guard.at.i, next.j - guard.at.j) : 0
      // 마지막 칸에서는 속도를 줄이며 선다
      const want = !next ? 0 : steps.length > 1 ? 1 : Math.min(1, 0.3 + far * 0.8)
      const push = want - guard.pace
      guard.pace += push * Math.min(1, seconds * 6)
      guard.lean += (guard.pace * 0.1 + push * 0.22 - guard.lean) * Math.min(1, seconds * 10)
      guard.light += ((next ? 0 : 1) - guard.light) * Math.min(1, seconds * 9)
      if (next) {
        const [di, dj] = [next.i - guard.at.i, next.j - guard.at.j]
        const move = SPEED * Math.max(0.2, guard.pace) * seconds
        if (far <= move) {
          guard.at = { ...next }
          steps.shift()
        } else if (faceTo(toAngle(di, dj), seconds)) {
          guard.at.i += (di / far) * move
          guard.at.j += (dj / far) * move
        }
        guard.rolled += Math.min(far, move)
        return null
      }
      guard.target = goal
      faceTo(sideways(goal), seconds)
      looked += seconds
      guard.seen = Math.min(1, looked / LOOK)
      if (looked < LOOK) return null
      const done = goal
      turn = (turn + 1) % plots.length
      if (plots[turn]!.id === done.id) turn = (turn + 1) % plots.length
      go(plots[turn]!)
      return done
    },
  }

  /** 건물을 보되 등만 보이지 않게 옆모습까지만 돌린다 */
  function sideways(plot: Plot) {
    const angle = nearest(toAngle(plot.cell.i - guard.at.i, plot.cell.j - guard.at.j))
    const most = 1.75
    return Math.max(-most, Math.min(most, angle))
  }
}
export type Patrol = ReturnType<typeof createPatrol>

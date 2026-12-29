import { expect, test } from 'vitest'
import { fitCity, floorOf, project, swing, SWING } from './draw'
import { planCity, roadsOf, type Cell } from './plan'
import { createPatrol } from './patrol'

const land = planCity([
  { team: '가', ids: ['a1', 'a2', 'a3'] },
  { team: '나', ids: ['b1', 'b2'] },
  { team: '다', ids: ['c1', 'c2', 'c3', 'c4', 'c5'] },
  { team: null, ids: ['d1'] },
])
const plots = land.blocks.flatMap((block) => block.plots)
const key = ({ i, j }: Cell) => `${i},${j}`

test('누른 건물은 지금 높이에서 평소 높이로 내려갔다가 지금 높이로 돌아온다', () => {
  const path = Array.from({ length: SWING + 1 }, (_, ms) => swing(ms))
  expect(path[0]).toBe(1)
  expect(path.at(-1)).toBe(1)
  const lowest = path.indexOf(Math.min(...path))
  expect(path[lowest]).toBe(0)
  expect(path.slice(0, lowest + 1)).toEqual(path.slice(0, lowest + 1).toSorted((a, b) => b - a))
  expect(path.slice(lowest)).toEqual(path.slice(lowest).toSorted((a, b) => a - b))
})

test('건물은 한 칸에 하나씩 놓인다', () => {
  expect(plots).toHaveLength(11)
  expect(new Set(plots.map((plot) => key(plot.cell))).size).toBe(11)
})

test('경비원은 건물이 있는 칸을 지나지 않고 모든 건물에 간다', () => {
  const built = new Set(plots.map((plot) => key(plot.cell)))
  const roads = roadsOf(land.blocks)
  const start = roads.standAt(plots[0]!.cell)
  for (const { cell } of plots) {
    const seat = roads.standAt(cell)
    const steps = roads.walk(start, seat)
    expect(key(steps.at(-1) ?? start)).toBe(key(seat))
    for (const step of [seat, ...steps]) expect(built.has(key(step))).toBe(false)
  }
})

test('가려지는 자리 대신 보이는 자리에 선다', () => {
  // 앞이 모두 트인 건물
  const target = plots.at(-1)!.cell
  const first = roadsOf(land.blocks).standAt(target)
  const other = roadsOf(land.blocks, (at) => (key(at) === key(first) ? 1 : 0)).standAt(target)
  expect(key(other)).not.toBe(key(first))
})

test('한 건물을 다 살펴보면 다음 건물로 간다', () => {
  const patrol = createPatrol(roadsOf(land.blocks), plots, (i, j) => Math.atan2(i, j))
  const done: string[] = []
  for (let n = 0; n < 60 * 30 && done.length < 3; n++) {
    const plot = patrol.tick(1 / 60)
    if (plot) done.push(plot.id)
  }
  expect(done).toEqual(['a1', 'a2', 'a3'])
})

/** 한 바퀴를 열두 방향으로 나눈다 */
const turns = Array.from({ length: 12 }, (_, n) => (n / 12) * Math.PI * 2)

test('어느 쪽으로 돌려도 도시가 화면 안에 있고 앞 모서리가 앞에 온다', () => {
  const box = { width: 1440, height: 660, side: 330 }
  const fit = fitCity(land, box)
  for (const turn of turns) {
    const view = project(fit, turn)
    for (const block of land.blocks) {
      const floor = floorOf(block, view)
      for (const { x, y } of floor) {
        expect(x).toBeGreaterThanOrEqual(box.side - 1)
        expect(x).toBeLessThanOrEqual(box.width - box.side + 1)
        expect(y).toBeLessThan(box.height)
      }
      expect(Math.max(...floor.map(({ y }) => y))).toBe(floor[2].y)
    }
  }
})

test('어느 쪽으로 돌려도 경비원이 설 자리가 있다', () => {
  const fit = fitCity(land, { width: 1440, height: 660, side: 330 })
  const built = new Set(plots.map((plot) => key(plot.cell)))
  for (const turn of turns) {
    const { u, v } = project(fit, turn)
    const roads = roadsOf(land.blocks, undefined, ({ i, j }) => i * u.y + j * v.y > 6 * fit.scale)
    for (const { cell } of plots) expect(built.has(key(roads.standAt(cell)))).toBe(false)
  }
})

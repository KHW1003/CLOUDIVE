import { expect, test } from 'vitest'
import { fitCity } from './draw'
import { planCity } from './plan'
import { createProps } from './props'

const city = (sizes: number[]) =>
  planCity(sizes.map((size, n) => ({ team: `팀${n}`, ids: Array.from({ length: size }, (_, m) => `${n}-${m}`) })))

test.each([
  [[1]],
  [[3]],
  [[2, 2]],
  [[4, 4, 4]],
  [[3, 2, 5, 1]],
  [[6, 6, 6, 6]],
  [[8, 9, 7, 9, 8]],
  [[12, 12, 12, 12]],
  [[1, 1, 1, 1, 1, 1, 1, 1]],
])('건물 수가 %j 여도 오리와 나무가 있다', (sizes) => {
  for (const box of [{ width: 1840, height: 800, side: 330 }, { width: 390, height: 420, side: 8 }]) {
    const land = city(sizes)
    const props = createProps()
    props.plan(land, fitCity(land, box))
    const { ducks, trees } = props.count()
    expect(ducks).toBeGreaterThan(0)
    expect(trees).toBeGreaterThan(1)
  }
})

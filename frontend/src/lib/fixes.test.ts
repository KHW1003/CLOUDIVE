import { expect, it } from 'vitest'
import { CAUSE, NO_TEAM } from './codes'
import { fixOf, type Cause } from './fixes'

it('원인 유형마다 해결 방법이 있다', () => {
  for (const cause of Object.keys(CAUSE) as Cause[]) {
    const { kind, steps } = fixOf('공연팀', cause)
    expect(kind).toBe(CAUSE[cause])
    expect(steps).toHaveLength(3)
    for (const step of steps) expect(step).toMatch(/니다\.$/)
  }
})

it('담당 팀을 모르면 원인보다 팀 정하기를 먼저 알려 준다', () => {
  expect(fixOf(null, 'usage_up').kind).toBe(NO_TEAM)
  expect(fixOf('공연팀', null).kind).toBe('원인 확인 전')
})

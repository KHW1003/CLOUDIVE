import { expect, test } from 'vitest'
import { NO_TEAM } from './codes'
import { teamName } from './cost'

test('팀 이름은 서버가 준 그대로 쓴다', () => {
  expect(teamName('결제팀')).toBe('결제팀')
  expect(teamName(null)).toBe(NO_TEAM)
})

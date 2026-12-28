import { expect, it } from 'vitest'
import { withObject, withTo } from './particle'

it('숫자를 읽는 소리에 맞춰 조사를 고른다', () => {
  expect(withObject('5,940')).toBe('5,940을')
  expect(withObject('117,284')).toBe('117,284를')
  expect(withTo('5,940')).toBe('5,940으로')
  expect(withTo('2.68')).toBe('2.68로')
  expect(withTo('1,281')).toBe('1,281로')
})

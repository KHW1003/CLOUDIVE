import { describe, expect, it } from 'vitest'
import { cost, costChange, dateTime, rate, rateChange } from './format'

describe('숫자 쓰는 법', () => {
  it('비용은 정수와 쉼표, 비율은 소수 첫째 자리로 쓴다', () => {
    expect(cost(1284.4)).toBe('1,284')
    expect(rate(0.421)).toBe('42.1%')
  })
  it('늘면 ▲, 줄면 ▼를 붙이고, 0으로 보이면 붙이지 않는다', () => {
    expect(costChange(482)).toBe('▲482')
    expect(costChange(-13)).toBe('▼13')
    expect(costChange(0.2)).toBe('0')
    expect(rateChange(0.601)).toBe('▲60.1%')
    expect(rateChange(-0.0001)).toBe('0.0%')
  })
  it('값이 없으면 0이 아니라 -로 쓴다', () => {
    expect([cost(null), costChange(undefined), rate(null), dateTime(null)]).toEqual(['-', '-', '-', '-'])
  })
  it('서버 시각을 한국 시각으로 바꾼다', () => {
    expect(dateTime('2026-11-20T15:12:00Z')).toBe('2026-11-21 00:12')
  })
})

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { DayLine } from './DayLine'
import { Donut } from './Donut'
import { RuleChart } from './RuleChart'

afterEach(cleanup)

test('원그래프는 일곱 곳이 넘으면 나머지를 하나로 묶는다', () => {
  const slices = [30, 5, 20, 15, 10, 8, 7, 5].map((value, n) => ({ id: `${n}`, name: `곳${n}`, value }))
  render(<Donut label="비용" slices={slices} />)
  const rows = screen.getAllByRole('listitem').map((row) => row.textContent)
  expect(rows).toEqual(['곳030', '곳220', '곳315', '곳410', '곳58', '그 밖17'])
})

test('원그래프의 이름을 가리키면 그곳을 알려 준다', () => {
  const onPoint = vi.fn()
  const slices = [{ id: 'a', name: '공연 팀', value: 3 }, { id: 'b', name: '결제 팀', value: 1 }]
  render(<Donut label="비용" slices={slices} onPoint={onPoint} />)
  expect(screen.getByText('75.0%')).toBeTruthy()
  fireEvent.focus(screen.getAllByRole('listitem')[1]!)
  expect(onPoint).toHaveBeenLastCalledWith('b')
  expect(screen.getByText('25.0%')).toBeTruthy()
})

test('선그래프는 늘기 시작한 날과 날짜별 숫자를 함께 보여 준다', () => {
  const days = [100, 100, 100, 180, 260].map((cost, n) => ({ date: `2026-06-0${n + 1}`, cost }))
  render(<DayLine days={days} usual={100} since="2026-06-04" />)
  expect(screen.getByText('6월 4일부터 늘었습니다')).toBeTruthy()
  expect(screen.getAllByRole('listitem')).toHaveLength(5)
})

test('알림 기준을 넘은 점에만 이름이 처음부터 붙는다', () => {
  const spot = { side: '공연 팀', rate: 0.6, share: 0.2 }
  render(
    <RuleChart
      rules={{ warning: { rate: 0.5, share: 0.1 }, caution: { rate: 0.3, share: 0.05 } }}
      spots={[
        { ...spot, id: 'a', name: '넘은 곳', grade: 'warning' },
        { ...spot, id: 'b', name: '아닌 곳', rate: 0.1, share: 0.01, grade: null },
      ]}
    />,
  )
  expect(screen.getByText('넘은 곳')).toBeTruthy()
  expect(screen.queryByText('아닌 곳')).toBeNull()
  fireEvent.focus(screen.getByRole('img', { name: /아닌 곳/ }))
  expect(screen.getByText('아닌 곳')).toBeTruthy()
})

import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => {
  const state = { report: {} as object, asked: [] as string[] }
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/me') return Response.json({ app: { base_date: '2026-11-20' } })
    state.asked.push(pathname)
    return Response.json(state.report)
  })
  return state
})

import { queryClient } from '@/api/queryClient'
import { ReportPage } from './ReportPage'

const REPORT = {
  months: ['2026-11', '2026-10'], made_on: '2026-11-20',
  a_from: '2026-11-01', a_to: '2026-11-20', b_from: '2026-10-01', b_to: '2026-10-20',
  teams: [
    { team: { id: 1, name: '결제팀' }, cost: 3000, previous: 2000 },
    { team: { id: 2, name: '채팅팀' }, cost: 800, previous: 900 },
    { team: null, cost: 200, previous: 100 },
  ],
  services: [{ service: 'Compute', cost: 4000, previous: 3000 }],
  daily: [{ date: '2026-11-01', cost: 200 }, { date: '2026-11-02', cost: 210 }],
  tag_by_cost: 0.75, summary: null,
}

async function open(change: object = {}) {
  server.report = { ...REPORT, ...change }
  render(<QueryClientProvider client={queryClient}><ReportPage /></QueryClientProvider>)
  await screen.findByRole('heading', { level: 1 })
}
const title = () => screen.getByRole('heading', { level: 1 }).textContent

beforeEach(() => {
  queryClient.clear()
  server.asked = []
})
afterEach(cleanup)

it('이번 달은 기준일까지라고 적고 지난달의 같은 날까지와 견준다', async () => {
  await open()
  screen.getByText('11월 20일까지', { selector: '.report-meta span' })
  expect(screen.getAllByRole('columnheader', { name: '11월 20일까지' })).toHaveLength(2)
  expect(title()).toBe('10월 20일까지보다 33.3% 많습니다.')
  screen.getByText(
    '11월 20일까지의 총비용은 4,000으로 10월 20일까지보다 1,000 늘었습니다. ' +
      '가장 많이 늘어난 팀은 결제팀(▲1,000)입니다. 태그가 모두 붙은 비용은 75.0%입니다.',
  )
  screen.getByRole('heading', { name: '서비스별 비용' })
  // 코드가 만든 문장에는 AI가 썼다고 적지 않는다
  expect(screen.queryByText(/AI가 쓴 요약/)).toBeNull()
  expect(screen.queryByRole('button', { name: '요약 다시 만들기' })).toBeNull()
})

it('다른 달을 고르면 그 달을 다시 읽는다', async () => {
  await open()
  fireEvent.change(screen.getByLabelText('달 고르기'), { target: { value: '2026-10' } })
  await vi.waitFor(() =>
    expect(server.asked).toEqual(['/api/reports/2026-11', '/api/reports/2026-10']),
  )
})

it('끝난 달은 한 달 모두를 견준다', async () => {
  await open({ made_on: '2026-12-01', a_to: '2026-11-30', b_to: '2026-10-31' })
  screen.getByText('12월 1일에 만듦')
  expect(title()).toBe('10월보다 33.3% 많습니다.')
})

it('지난달의 기록이 모자라면 견주지 않는다', async () => {
  const alone = <Row extends object>(rows: Row[]) => rows.map((row) => ({ ...row, previous: null }))
  await open({
    b_from: null, b_to: null, teams: alone(REPORT.teams), services: alone(REPORT.services),
  })
  expect(title()).toBe('10월의 기록이 모자라 견줄 수 없습니다.')
  expect(screen.queryByText('두 달의 비용')).toBeNull()
  expect(document.body.textContent).not.toMatch(/NaN|Infinity/)
})

it('받는 팀에게는 팀별 합계만 보여 준다', async () => {
  await open({ services: null, daily: null, tag_by_cost: null })
  screen.getByRole('heading', { name: '팀별 비용' })
  expect(screen.queryByRole('heading', { name: '서비스별 비용' })).toBeNull()
  expect(screen.queryByText('11월의 하루 비용')).toBeNull()
  expect(screen.queryByText(/총비용은/)).toBeNull()
})

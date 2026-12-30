import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** 지어낸 값만 쓴다 */
const server = vi.hoisted(() => {
  const state = {
    role: 'writer', team: null as object | null, baseDate: '2026-11-20' as string | null,
    firstDate: '2026-01-01' as string | null, noCases: false, newCost: false, urls: [] as URL[],
  }
  const pay = { id: 2, name: '결제팀' }
  const chat = { id: 3, name: '채팅팀' }
  const period = (cost: number, previous: number) => ({ cost, previous, change: cost - previous })
  const item = (id: number, project_id: string, grade: string, more: object = {}) => ({
    id, version: 1, kind: 'increase', grade, status: 'checked', project_id, service: 'Compute', team: pay,
    recent_cost: 160, increase_amount: 60, increase_rate: 0.6, is_declining: false,
    investigation_status: 'none', found_date: '2026-11-19', ...more,
  })
  const cases = () =>
    state.noCases ? [] : [
      item(1, 'pay-core', 'warning', state.newCost ? { increase_rate: null } : {}),
      item(2, 'old-batch', 'warning', { status: 'team_wait', team: null }),
      item(3, 'pay-web', 'warning'),
      item(4, 'chat-core', 'caution', { status: 'approval_wait', team: chat }),
    ]
  vi.stubGlobal('fetch', async (request: Request) => {
    const url = new URL(request.url)
    state.urls.push(url)
    const { pathname, searchParams } = url
    if (pathname === '/api/me')
      return Response.json({
        user: { id: 1, name: '김', role: state.role, team: state.team, theme: 'light' },
        app: { base_date: state.baseDate },
      })
    if (pathname === '/api/costs/daily')
      return Response.json({
        first_date: state.firstDate,
        trend: ['2026-11-19', '2026-11-20'].map((date) => ({ date, total: 50, teams: [{ team_id: 2, cost: 30 }] })),
      })
    if (pathname === '/api/costs/compare') {
      const place = (project_id: string, cost: number, previous: number) => ({ project_id, service: 'Compute', ...period(cost, previous) })
      const mine = state.role !== 'receiver'
      return Response.json({
        a_from: searchParams.get('a_from'), a_to: searchParams.get('a_to'),
        teams: [
          { team: pay, ...period(260, 800), children: [place('pay-core', 160, state.newCost ? 0 : 400), place('pay-web', 100, 400)] },
          { team: chat, ...period(40, 160), children: mine ? [place('chat-core', 40, 160)] : null },
          { team: null, ...period(0, 0), children: mine ? [place('gone', 0, 0)] : null },
        ],
      })
    }
    if (pathname === '/api/cases') return Response.json({ items: cases(), total: cases().length, page: 1, size: 100, open_counts: [] })
    if (pathname === '/api/requests')
      return Response.json({ items: [{ id: 1, status: 'delivered' }, { id: 2, status: 'closed' }], total: 2 })
    const found = cases().find((one) => pathname === `/api/cases/${one.id}`)!
    return Response.json({
      ...found, numbers: { baseline_cost: found.increase_rate === null ? null : 100 },
      criteria: found.grade === 'warning' ? { rate: 0.5, share: 0.1 } : { rate: 0.3, share: 0.05 },
      trend: ['2026-11-19', '2026-11-20'].map((date) => ({ date, cost: 20 })),
      increased_since: '2026-11-17', resource_count: found.id === 1 ? { before: 12, after: 19 } : null,
    })
  })
  return state
})

import { queryClient } from '@/api/queryClient'
import { HomePage } from './HomePage'

const open = () => {
  const router = createMemoryRouter([{ path: '/', element: <HomePage /> }, { path: '*', element: null }])
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>)
  return router
}
const compared = () => server.urls.filter((url) => url.pathname === '/api/costs/compare')

beforeEach(() => {
  queryClient.clear()
  Object.assign(server, {
    role: 'writer', team: null, baseDate: '2026-11-20', firstDate: '2026-01-01', noCases: false, newCost: false, urls: [],
  })
})
afterEach(cleanup)

it('최근 7일을 지난 4주 평균과 견주고 먼저 볼 비용 세 건을 보여 준다', async () => {
  const router = open()
  await screen.findByText('리소스가 12개에서 19개로 늘었습니다.')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('pay-core 비용이 60.0% 늘었습니다.')
  screen.getByText('확인 부서를 먼저 지정해야 합니다.')
  screen.getByText('300', { selector: '.big' })
  expect(Object.fromEntries(compared()[0]!.searchParams)).toEqual({
    a_from: '2026-11-14', a_to: '2026-11-20', b_from: '2026-10-17', b_to: '2026-11-13',
  })
  screen.getByRole('heading', { name: '확인할 비용 4건' })
  expect(document.querySelectorAll('.todo > li')).toHaveLength(3)
  // 비용이 없는 곳은 건물을 세우지 않는다
  expect(document.querySelector('[data-hit$="gone/Compute"]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '원인 보기' }))
  expect(router.state.location.pathname).toBe('/cases/1')
})

it('건물을 고르면 그 비용을 보여 주고 건으로 보낸다', async () => {
  const router = open()
  await screen.findByText('리소스가 12개에서 19개로 늘었습니다.')
  fireEvent.click(document.querySelector('[data-hit="결제팀/pay-core/Compute"]')!)
  screen.getByText('11월 17일부터 비용이 평소보다 60.0% 늘었습니다.')
  fireEvent.click(screen.getByRole('button', { name: '원인 보기' }))
  expect(router.state.location.pathname).toBe('/cases/1')
})

it('새로 생긴 비용은 비율 없이 적는다', async () => {
  server.newCost = true
  open()
  await screen.findByText('리소스가 12개에서 19개로 늘었습니다.')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('pay-core에 새 비용이 생겼습니다.')
  expect(document.body.textContent).not.toMatch(/NaN|Infinity|null|undefined/)
})

it('견줄 4주가 모자란 날은 부르지 않는다', async () => {
  server.firstDate = '2026-10-15'
  open()
  await screen.findByRole('button', { name: '11월 18일' })
  expect(new Set(compared().map((url) => url.searchParams.get('a_to')))).toEqual(
    new Set(['2026-11-20', '2026-11-19', '2026-11-18']),
  )
})

it.each([
  ['approver', '승인할 요청서 보기', '/approvals'],
  ['admin', '확인 부서 지정하기', '/tags'],
])('%s 에게는 할 일을 하나 보여 준다', async (role, name, path) => {
  server.role = role
  const router = open()
  fireEvent.click(await screen.findByRole('button', { name }))
  expect(router.state.location.pathname).toBe(path)
})

it('건이 없거나 데이터가 없으면 그렇게 알려 준다', async () => {
  server.noCases = true
  open()
  await screen.findByRole('heading', { name: '알림 기준을 넘은 곳이 없습니다.' })
  cleanup()
  queryClient.clear()
  server.baseDate = null
  open()
  await screen.findByText('아직 적재한 데이터가 없습니다.')
})

it('받는 팀에게는 우리 팀의 비용과 할 일만 보여 준다', async () => {
  Object.assign(server, { role: 'receiver', team: { id: 2, name: '결제팀' } })
  const router = open()
  await screen.findByText('평소보다 30.0% 많습니다.')
  screen.getByText('260', { selector: '.big' })
  expect(server.urls.some((url) => url.pathname.startsWith('/api/cases'))).toBe(false)
  fireEvent.click(await screen.findByRole('button', { name: /새로 받은 요청서 1건/ }))
  expect(router.state.location.pathname).toBe('/inbox')
})

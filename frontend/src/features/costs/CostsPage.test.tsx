import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => {
  const state = { role: 'writer', empty: false, urls: [] as string[] }
  const day = (cost: number, previous: number | null, week_ago: number | null) => ({ cost, previous, week_ago })
  const period = (cost: number, previous: number) => ({ cost, previous, change: cost - previous })
  const chat = { id: 3, name: '채팅팀' }
  const pay = { id: 2, name: '결제팀' }
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url)
    state.urls.push(pathname + new URL(request.url).search)
    if (pathname === '/api/me') {
      return Response.json({ user: { id: 1, name: '김', role: state.role, team: null, theme: 'dark' }, app: {} })
    }
    const mine = state.role !== 'receiver'
    if (pathname === '/api/costs/compare') {
      const a_from = searchParams.get('a_from') ?? '2026-11-01'
      return Response.json({
        a_from, a_to: '2026-11-20', b_from: '2026-10-01', b_to: '2026-10-20',
        different_length: a_from !== '2026-11-01',
        total: period(900, 500),
        teams: [{ team: pay, ...period(900, 500), children: [] }],
      })
    }
    const date = searchParams.get('date') ?? '2026-11-20'
    const first = date === '2026-10-01'
    const before = (value: number) => (first ? null : value)
    return Response.json({
      date, previous_date: date, week_ago_date: date,
      first_date: state.empty ? null : '2026-10-01',
      total: day(380, before(300), before(300)),
      teams: state.empty ? [] : [
        { team: chat, usual: 200, ...day(200, before(200), before(200)),
          children: mine ? [{ project_id: 'chat-core', service: 'Compute', ...day(200, before(200), before(200)) }] : null },
        { team: pay, usual: 100, ...day(170, before(100), before(100)), children: [
          { project_id: 'pay-core', service: 'Compute', ...day(150, before(90), before(90)) },
          { project_id: 'pay-core', service: 'Database', ...day(20, before(10), before(10)) },
        ] },
        { team: null, usual: 0, ...day(10, before(0), before(0)), children: mine ? [] : null },
      ],
      trend: ['2026-11-19', '2026-11-20'].map((at) => ({
        date: at, total: state.empty ? null : 380, teams: [{ team_id: 3, cost: 200 }, { team_id: 2, cost: 170 }],
      })),
    })
  })
  return state
})

import { queryClient } from '@/api/queryClient'
import { CostsPage } from './CostsPage'

const open = () =>
  render(<QueryClientProvider client={queryClient}><CostsPage /></QueryClientProvider>)
const names = () =>
  within(screen.getByRole('table')).getAllByRole('row').slice(1, -1).map((row) => row.querySelector('b')!.textContent)

beforeEach(() => {
  queryClient.clear()
  Object.assign(server, { role: 'writer', empty: false, urls: [] })
})
afterEach(cleanup)

it('기준일의 비용을 전날과 견주어 보여 준다', async () => {
  open()
  await screen.findByText('전날보다 80 많습니다.')
  screen.getByText('가장 많이 늘어난 곳은 결제팀(▲70)입니다.')
  expect(names()).toEqual(['채팅팀', '결제팀', '태그 없음'])
})

it('프로젝트로 묶으면 서비스 비용을 더한다', async () => {
  open()
  fireEvent.click(await screen.findByRole('button', { name: '프로젝트별' }))
  expect(names()).toEqual(['chat-core', 'pay-core'])
  within(screen.getByRole('table')).getByText('170')
})

it('받는 팀에게는 자기 팀의 프로젝트만 보인다', async () => {
  server.role = 'receiver'
  open()
  fireEvent.click(await screen.findByRole('button', { name: '프로젝트별' }))
  expect(names()).toEqual(['pay-core'])
})

it('전날 기록이 없으면 0이 아니라 견줄 수 없다고 한다', async () => {
  open()
  fireEvent.change(await screen.findByLabelText('날짜'), { target: { value: '2026-10-01' } })
  await screen.findByText('전날에는 기록이 없어 견줄 수 없습니다.')
  expect(screen.queryByRole('table')).toBeNull()
})

it('두 기간을 고르면 그 기간을 서버에 묻고, 길이가 다르면 알린다', async () => {
  open()
  fireEvent.click(await screen.findByRole('button', { name: '기간 비교' }))
  await screen.findByText('지난달 같은 날까지보다 400 많습니다.')
  fireEvent.change(screen.getByLabelText('이번 달 첫날'), { target: { value: '2026-11-10' } })
  await screen.findByText(/두 기간의 길이가 다릅니다\./)
  expect(server.urls.at(-1)).toBe(
    '/api/costs/compare?a_from=2026-11-10&a_to=2026-11-20&b_from=2026-10-01&b_to=2026-10-20',
  )
  fireEvent.click(screen.getByRole('button', { name: '이번 달로' }))
  await screen.findByText('지난달 같은 날까지보다 400 많습니다.')
})

it('적재한 데이터가 없으면 알려 준다', async () => {
  server.empty = true
  open()
  await screen.findByText('아직 적재한 데이터가 없습니다.')
})

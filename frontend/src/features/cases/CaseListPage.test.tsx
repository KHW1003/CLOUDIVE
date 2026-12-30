import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, Link, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CASE_STATUS } from '@/lib/codes'

const server = vi.hoisted(() => {
  const state = { calls: [] as string[], total: 1, items: [] as object[], counts: [] as object[], failed: false, gate: null as Promise<void> | null }
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname, search, searchParams } = new URL(request.url)
    if (pathname === '/api/me') return Response.json({ user: { role: 'writer' }, app: {} })
    if (pathname === '/api/teams') return Response.json({ items: [{ id: 2, name: '결제팀' }], total: 1 })
    state.calls.push(decodeURIComponent(search))
    if (state.gate) await state.gate
    if (state.failed)
      return Response.json({ code: 'forbidden', detail: '이 화면을 볼 권한이 없습니다.' }, { status: 403 })
    const page = Number(searchParams.get('page'))
    const items = page > Math.max(1, Math.ceil(state.total / 20)) ? [] : state.items
    return Response.json({ items, total: state.total, page, size: 20, open_counts: state.counts })
  })
  return state
})

import { queryClient } from '@/api/queryClient'
import { CaseListPage } from './CaseListPage'

const row = (project: string, more: object = {}) => ({
  id: 12, kind: 'increase', grade: 'warning', status: 'new', project_id: project, service: 'Compute',
  team: { id: 2, name: '결제팀' }, recent_cost: 1284, increase_amount: 482, increase_rate: 0.601,
  is_declining: false, investigation_status: 'none', found_date: '2026-11-20', ...more,
})

function open(path = '/cases') {
  const router = createMemoryRouter(
    [
      {
        element: <><Link to="/cases">메뉴</Link><Outlet /></>,
        children: [
          { path: '/cases', element: <CaseListPage /> },
          { path: '/cases/:caseId', element: <p>건 상세</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  const address = () => decodeURIComponent(router.state.location.search)
  return Object.assign(address, { key: () => router.state.location.key })
}

const table = async () => within(await screen.findByRole('table'))

beforeEach(() => {
  queryClient.clear()
  Object.assign(server, {
    calls: [], total: 1, items: [row('pay-api')], failed: false, gate: null,
    counts: [
      { status: 'new', kind: 'increase', grade: 'warning', count: 1 },
      { status: 'team_wait', kind: 'increase', grade: 'caution', count: 2 },
      { status: 'delivered', kind: 'idle', grade: 'caution', count: 1 },
    ],
  })
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

it('끝나지 않은 건의 수와 차례, 목록을 보여 주고 누르면 상세로 간다', async () => {
  server.items = [
    row('pay-api', { is_declining: true, investigation_status: 'held' }),
    row('new-web', { id: 13, increase_rate: null, team: null, status: 'team_wait' }),
    row('fell-web', { id: 14, increase_amount: -54, increase_rate: -0.076, status: 'closed' }),
  ]
  open()
  const shown = await table()
  shown.getByText('60.1% 증가, 줄어드는 중')
  shown.getByText('마침')
  shown.getByText('내 차례')
  shown.getByText('새 비용')
  shown.getByText('7.6% 감소')
  shown.getByText('확인 부서 미정')
  shown.getByText('관리자 차례')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/건 가운데 1건이 경고입니다\.$/)
  const turns = screen.getAllByRole('listitem').map((item) => item.textContent)
  expect(turns).toEqual(['작성자 내 차례1건', '승인자 0건', '받는 팀 1건', '관리자 2건'])
  const mine = screen.getAllByRole('listitem').filter((item) => item.className === 'mine')
  expect(mine.map((item) => item.textContent)).toEqual(['작성자 내 차례1건'])
  // 안 쓰는 곳은 주의와 다른 네모다
  expect(screen.getByTitle('안 쓰는 곳, 전달됨').className).toBe('fill')
  expect(screen.queryByRole('navigation', { name: '쪽 넘기기' })).toBeNull()

  fireEvent.click(shown.getByRole('button', { name: 'pay-api Compute' }))
  await screen.findByText('건 상세')
})

it('상태마다 누구 차례인지 보여 준다', async () => {
  const turns = {
    new: '내', checked: '내', team_wait: '관리자', drafting: '내', approval_wait: '승인자', author_check: '내',
    rejected: '내', delivered: '받는 팀', in_progress: '받는 팀', done_reply: '내', unable_reply: '내', canceled: '내',
    closed: null, dismissed: null,
  }
  server.items = Object.keys(turns).map((status, id) => row(status, { id, status }))
  open()
  const rows = (await table()).getAllByRole('row').slice(1)
  expect(rows).toHaveLength(Object.keys(CASE_STATUS).length)
  Object.values(turns).forEach((who, n) => {
    const shown = within(rows[n]!)
    if (who) shown.getByText(`${who} 차례`)
    else expect(shown.queryByText(/차례$/)).toBeNull()
  })
})

it('조사를 마친 것만 마침이고, 안 쓰는 곳은 7일 비용을 보여 준다', async () => {
  server.items = ['none', 'running', 'failed', 'disabled', 'done', 'held'].map((status, id) =>
    row(status, { id, investigation_status: status }),
  )
  server.items.push(row('log', { id: 9, kind: 'idle', grade: 'caution', increase_amount: 1, increase_rate: null }))
  open()
  const shown = await table()
  expect(shown.getAllByText('마침')).toHaveLength(2)
  within(shown.getAllByRole('row').at(-1)!).getByText('1,284')
})

it('새 조건을 불러오는 동안 앞의 목록을 보여 주지 않는다', async () => {
  server.total = 45
  open()
  await table()
  let go = () => {}
  server.gate = new Promise((done) => (go = done))
  fireEvent.click(screen.getByRole('button', { name: '끝난 건' }))
  await screen.findByRole('status', { name: '불러오는 중입니다.' })
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.queryByRole('navigation', { name: '쪽 넘기기' })).toBeNull()
  // 고르는 칸은 그대로 있어야 치던 글자가 끊기지 않는다
  screen.getByRole('searchbox')
  go()
  await table()
})

it('주소에 남은 조건으로 다시 연다', async () => {
  open('/cases?state=all&grade=warning&status=new&team_id=2&q=pay&found_date=2026-11-20')
  await table()
  expect(server.calls).toEqual([
    '?state=all&grade=warning&status=new&team_id=2&q=pay&found_date=2026-11-20&page=1',
  ])
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: '팀' }).value).toBe('결제팀')
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('pay')
  screen.getByText('필터 5')
  fireEvent.click(screen.getByRole('button', { name: /11월 20일에 찾은 건만/ }))
  await waitFor(() => expect(server.calls.at(-1)).not.toContain('found_date'))
  // 등급, 상태, 팀, 글자가 남는다
  screen.getByText('필터 4')
})

it('주소의 모르는 값은 거르지 않는다', async () => {
  open('/cases?state=x&grade=toString&status=x&team_id=99&found_date=2026-02-31&q=%00&page=-1')
  await table()
  expect(server.calls).toEqual(['?page=1'])
})

it('고른 조건은 주소에 남고 1쪽으로 돌아간다', async () => {
  server.total = 45
  const address = open('/cases?page=2')
  await table()
  fireEvent.change(screen.getByRole('combobox', { name: '등급' }), { target: { value: 'idle' } })
  await waitFor(() => expect(address()).toBe('?kind=idle'))
  fireEvent.change(screen.getByRole('combobox', { name: '팀' }), { target: { value: '결제팀' } })
  await waitFor(() => expect(address()).toBe('?kind=idle&team_id=2'))
})

it('찾는 글자는 다 친 뒤에 한 번만 부르고, 치는 동안 고른 조건도 지킨다', async () => {
  const address = open()
  await table()
  const search = screen.getByRole<HTMLInputElement>('searchbox')
  // 느린 컴퓨터에서도 같게, 시계를 멈추고 0.3초가 되기 직전마다 한 글자씩 친다
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  for (const value of ['p', 'pa', 'pay']) {
    fireEvent.change(search, { target: { value } })
    act(() => void vi.advanceTimersByTime(299))
  }
  expect(search.value).toBe('pay')
  act(() => void vi.advanceTimersByTime(1))
  vi.useRealTimers()
  // 주소가 바뀐 뒤에 서버를 부른다
  await waitFor(() => expect(server.calls).toEqual(['?page=1', '?q=pay&page=1']))
  expect(address()).toBe('?q=pay')
  // 옮긴 뒤에는 주소를 다시 바꾸거나 서버를 또 부르지 않는다
  const key = address.key()
  await new Promise((done) => setTimeout(done, 400))
  expect(address.key()).toBe(key)
  expect(server.calls).toHaveLength(2)

  fireEvent.change(search, { target: { value: 'pay-' } })
  fireEvent.click(screen.getByRole('button', { name: '전체' }))
  await waitFor(() => expect(address()).toBe('?state=all&q=pay-'))
})

it('치는 중에 메뉴를 누르면 치던 글자를 버린다', async () => {
  const address = open('/cases?grade=warning')
  await table()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pay' } })
  fireEvent.click(screen.getByRole('link', { name: '메뉴' }))
  await waitFor(() => expect(address()).toBe(''))
  await new Promise((done) => setTimeout(done, 400))
  expect(address()).toBe('')
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('')
})

it('조건에 맞는 건이 없으면 알려 주고, 지우면 모두 지운다', async () => {
  Object.assign(server, { items: [], total: 0 })
  const address = open('/cases?state=closed&grade=caution&q=zzz')
  await screen.findByText('조건에 맞는 건이 없습니다.')
  fireEvent.click(screen.getByRole('button', { name: '조건 지우기' }))
  await waitFor(() => expect(address()).toBe('?state=closed'))
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('')
  await screen.findByText('끝난 건이 없습니다.')
})

it('20건이 넘으면 쪽을 넘긴다', async () => {
  server.total = 45
  const address = open('/cases?grade=warning')
  await table()
  screen.getByText('3쪽 가운데 1쪽')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '이전' }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '다음' }))
  await screen.findByText('3쪽 가운데 2쪽')
  expect(address()).toBe('?grade=warning&page=2')
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: '건 목록' }))
  fireEvent.click(screen.getByRole('button', { name: '이전' }))
  await screen.findByText('3쪽 가운데 1쪽')
})

it('없어진 쪽을 열면 마지막 쪽을 보여 준다', async () => {
  server.total = 45
  const address = open('/cases?page=9')
  await screen.findByText('3쪽 가운데 3쪽')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '다음' }).disabled).toBe(true)
  expect(address()).toBe('?page=3')
})

it('볼 수 없는 역할이면 알려 준다', async () => {
  server.failed = true
  open()
  await screen.findByText('이 화면을 볼 권한이 없습니다.')
})

it('내 차례만 볼 수 있고, 한 쪽에 다 들어오지 않으면 그 버튼을 보여 주지 않는다', async () => {
  server.items = [row('pay-api'), row('new-web', { id: 13, status: 'team_wait' })]
  open()
  const names = async () => (await table()).getAllByRole('button').map((button) => button.textContent)
  expect(await names()).toEqual(['pay-api Compute', 'new-web Compute'])
  fireEvent.click(screen.getByRole('button', { name: '내 차례만' }))
  expect(await names()).toEqual(['pay-api Compute'])

  server.total = 45
  fireEvent.click(screen.getByRole('button', { name: '전체' }))
  await screen.findByText('3쪽 가운데 1쪽')
  expect(screen.queryByRole('button', { name: '내 차례만' })).toBeNull()
  expect(await names()).toHaveLength(2)
})

import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Schema } from '@/api/client'

type CaseData = Schema['CaseOut']

const server = vi.hoisted(() => {
  const RUNNING = { status: 'running', evidence: [], other_causes: [], check_points: [] }
  const state = {
    found: {} as Record<string, unknown>,
    /** 열었을 때 바뀌는 값 */
    opened: {} as Record<string, unknown>,
    written: {} as Record<string, unknown>,
    events: [] as object[],
    latest: {} as object,
    asked: 0,
    sent: [] as { path: string; body: unknown }[],
    /** 초안을 부르면 돌려줄 답 */
    draft: async () => Response.json({}),
    failed: null as { status: number; code: string; detail: string } | null,
  }
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url)
    if (request.method === 'POST') {
      const text = await request.text()
      state.sent.push({ path: pathname, body: text ? JSON.parse(text) : null })
      if (pathname.endsWith('/investigations')) {
        state.found = { ...state.found, investigation: RUNNING, allowed_actions: ['write_request'] }
        return Response.json(RUNNING, { status: 202 })
      }
      if (pathname.endsWith('/draft')) return state.draft()
      if (pathname.endsWith('/requests')) {
        state.found = { ...state.found, status: state.written.status, allowed_actions: ['dismiss'] }
        return Response.json(state.written)
      }
      state.found = { ...state.found, ...state.opened }
    }
    if (pathname.endsWith('/latest')) {
      state.asked += 1
      return Response.json(state.latest)
    }
    if (pathname.endsWith('/events'))
      return Response.json({ items: state.events, total: state.events.length })
    if (pathname.startsWith('/api/requests/')) return Response.json({ version: 3 })
    if (state.failed) return Response.json(state.failed, { status: state.failed.status })
    return Response.json(state.found)
  })
  return state
})

import { queryClient } from '@/api/queryClient'
import { Toast } from '@/components/Toast'
import { hideToast } from '@/components/toastStore'
import { CaseDetailPage } from './CaseDetailPage'

const NUMBERS: CaseData['numbers'] = {
  result_code: 'normal', recent_cost: 1284, baseline_cost: 802, increase_amount: 482, increase_rate: 0.601,
  share: 0.421, expected_cost: 810, expected_low: 724, expected_high: 880, usage_ratio: null, cost_ratio: null,
}
const NOT_YET: CaseData['investigation'] = {
  status: 'disabled', evidence: [], other_causes: [], check_points: [],
}
const BASE: CaseData = {
  id: 12, version: 2, kind: 'increase', grade: 'warning', status: 'checked', project_id: 'pay-core', service: 'Compute',
  sku: null, team: { id: 2, name: '결제팀' }, team_source: 'tag', found_date: '2026-11-20', is_declining: false,
  numbers: NUMBERS, criteria: { rate: 0.5, share: 0.1, cost_limit: null },
  trend: [
    { date: '2026-11-18', cost: 110, recent_cost: 800, expected_low: null, expected_high: null },
    { date: '2026-11-19', cost: 270, recent_cost: 1144, expected_low: 724, expected_high: 880 },
    { date: '2026-11-20', cost: 261, recent_cost: 1284, expected_low: 724, expected_high: 880 },
  ],
  increased_since: '2026-11-19', resource_count: { before: 12, after: 19 },
  shares: [{ team: { id: 2, name: '결제팀' }, increase_amount: 400 }, { team: null, increase_amount: 82 }],
  investigation: NOT_YET, current_request_id: null, allowed_actions: ['write_request', 'dismiss'],
}

async function open(change: Partial<CaseData> = {}, path = '/cases/12') {
  server.found = { ...BASE, ...change }
  const router = createMemoryRouter(
    [{ path: '/cases/:caseId', element: <CaseDetailPage /> }, { path: '*', element: <p>다른 화면</p> }],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toast />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(screen.queryByRole('status', { name: '불러오는 중입니다.' })).toBeNull())
  return router
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const section = (name: string) => within(screen.getByRole('heading', { name }).closest('section')!)

beforeEach(() => {
  queryClient.clear()
  Object.assign(server, { opened: {}, written: {}, events: [], sent: [], failed: null, latest: {}, asked: 0 })
  server.draft = async () => Response.json({})
})
afterEach(() => {
  cleanup()
  hideToast()
})

it('숫자와 기준, 추이, 리소스 수, 팀별 몫을 보여 준다', async () => {
  await open()
  expect(title()).toBe('비용이 지난 4주 평균보다 60.1% 늘었습니다.')
  screen.getByText('최근 7일 증가액')
  screen.getByText('pay-core Compute')
  screen.getByText('찾은 날 11월 20일')
  screen.getByText('▲60.1%')
  const basis = section('이렇게 찾았습니다')
  basis.getByText('810 (예상 범위 724 ~ 880)')
  basis.getByText('증가율 50.0% 이상, 비중 10.0% 이상')
  screen.getByText('11월 19일부터 늘었습니다')
  screen.getByRole('img', { name: '리소스 12개에서 19개' })
  const shares = section('팀별 몫').getAllByRole('listitem')
  expect(shares.map((row) => row.textContent?.trim())).toEqual(['결제팀 400', '태그 없음 82'])
  section('AI 조사 결과').getByText('AI를 사용하지 않는 상태입니다.')
  // 이미 연 건은 다시 남기지 않는다. 아직 API 가 없는 버튼도 보여 주지 않는다
  expect(server.sent).toEqual([])
  expect(screen.queryByText('이상 아님으로 닫기')).toBeNull()
})

it('확인 전인 건을 작성자가 열면 한 번 남기고 확인함으로 바뀐다', async () => {
  server.opened = { status: 'checked', version: 2, allowed_actions: ['write_request', 'dismiss'] }
  await open({ status: 'new', version: 1, allowed_actions: ['open', 'dismiss'] })
  await screen.findByText('확인함')
  expect(server.sent).toEqual([{ path: '/api/cases/12/open', body: null }])
})

it('요청서를 쓰면 AI 초안까지 받고 요청서 화면으로 간다', async () => {
  server.written = { request_id: 31, status: 'drafting' }
  const router = await open()
  press('요청서 쓰기')
  await screen.findByText('다른 화면')
  expect(router.state.location.pathname).toBe('/requests/31')
  expect(server.sent).toEqual([
    { path: '/api/cases/12/requests', body: { version: 2 } },
    { path: '/api/requests/31/draft', body: { version: 3 } },
  ])
  expect(document.querySelector('#toast.on')).toBeNull()
})

it.each([
  ['llm_failed', '초안을 쓰지 못했습니다. 직접 써 주십시오.', true],
  ['llm_disabled', 'AI를 사용하지 않는 상태입니다.', false],
])('초안을 못 받아도 요청서 화면으로 간다 (%s)', async (code, detail, isShown) => {
  server.written = { request_id: 31, status: 'drafting' }
  server.draft = async () => Response.json({ status: 503, code, detail, fields: [] }, { status: 503 })
  const router = await open()
  press('요청서 쓰기')
  await screen.findByText('다른 화면')
  expect(router.state.location.pathname).toBe('/requests/31')
  expect(document.querySelector('#toast.on')?.textContent).toBe(isShown ? detail : undefined)
})

it('초안을 기다리다 다른 화면으로 가면 끌려오지 않는다', async () => {
  let finish = () => {}
  server.written = { request_id: 31, status: 'drafting' }
  server.draft = () => new Promise((done) => (finish = () => done(Response.json({}))))
  const router = await open()
  press('요청서 쓰기')
  await screen.findByText('초안을 쓰고 있습니다. 최대 1분이 걸립니다.')
  await waitFor(() => expect(server.sent).toHaveLength(2))
  await act(() => router.navigate('/costs'))
  await act(async () => finish())
  await waitFor(() => expect(queryClient.isMutating()).toBe(0))
  expect(router.state.location.pathname).toBe('/costs')
})

it('확인 부서가 미정이면 관리자에게 알리고 이 화면에 남는다', async () => {
  server.written = { request_id: null, status: 'team_wait' }
  const router = await open({ team: null, team_source: null })
  screen.getByText('확인 부서가 미정입니다. 요청서 쓰기를 누르면 관리자에게 지정을 요청합니다.')
  press('요청서 쓰기')
  await screen.findByText('부서 지정 대기')
  expect(screen.getAllByText('확인 부서를 지정해야 합니다. 관리자에게 알렸습니다.').length).toBe(2)
  expect(router.state.location.pathname).toBe('/cases/12')
  expect(screen.queryByRole('button', { name: '요청서 쓰기' })).toBeNull()
})

it('요청서가 있으면 누구나 바로 간다', async () => {
  const router = await open({ status: 'approval_wait', current_request_id: 31, allowed_actions: [] })
  press('요청서 보기')
  expect(router.state.location.pathname).toBe('/requests/31')
})

it('관리자는 부서를 지정하는 화면으로 간다', async () => {
  const router = await open({ status: 'team_wait', team: null, team_source: null, allowed_actions: ['set_team'] })
  screen.getByText('확인 부서가 미정입니다. 부서를 지정해 주십시오.')
  press('부서 지정')
  expect(router.state.location.pathname + router.state.location.search).toBe('/tags?id=12')
})

it('할 수 없는 일의 버튼은 보여 주지 않는다', async () => {
  await open({ status: 'new', allowed_actions: ['dismiss'] })
  expect(screen.queryByRole('button', { name: '요청서 쓰기' })).toBeNull()
})

it('볼 수만 있는 사람에게는 목록으로 가는 버튼만 준다', async () => {
  const router = await open({ allowed_actions: [] })
  expect(screen.queryByRole('button', { name: '요청서 쓰기' })).toBeNull()
  press('건 목록으로 가기')
  expect(router.state.location.pathname).toBe('/cases')
  expect(server.sent).toEqual([])
})

it('새로 생긴 비용은 증가율과 증가율 기준을 보여 주지 않는다', async () => {
  await open({ numbers: { ...NUMBERS, result_code: 'new_cost', baseline_cost: 0, increase_rate: null } })
  expect(title()).toBe('새 비용이 생겼습니다.')
  screen.getByText('새 비용')
  section('이렇게 찾았습니다').getByText('비중 10.0% 이상')
  expect(document.body.textContent).not.toMatch(/NaN|Infinity|null/)
})

it('안 쓰는 곳은 중앙값과 견준 사용량과 비용을 보여 준다', async () => {
  await open({
    kind: 'idle', grade: 'caution', criteria: null, trend: [], increased_since: null, resource_count: null, shares: [],
    numbers: {
      ...NUMBERS, baseline_cost: null, increase_rate: null, share: null, expected_cost: null, expected_low: null,
      expected_high: null, usage_ratio: 0.12, cost_ratio: 0.95,
    },
  })
  screen.getByText('같은 sku 중앙값의 12.0%')
  screen.getByText('같은 sku 중앙값의 95.0%')
  expect(screen.queryByText('최근 5주의 하루 비용')).toBeNull()
  expect(screen.queryByText('새 비용')).toBeNull()
  expect(document.body.textContent).not.toMatch(/NaN|Infinity|null/)
})

it('줄어든 건은 줄었다고 적는다', async () => {
  await open({
    is_declining: true, resource_count: { before: 19, after: 12 },
    numbers: { ...NUMBERS, increase_amount: -61, increase_rate: -0.076 },
  })
  expect(title()).toBe('비용이 지난 4주 평균보다 7.6% 줄었습니다.')
  screen.getByText('줄어드는 중')
  screen.getByText('▼7.6%')
  screen.getByText('▼', { selector: 'i' })
  screen.getByText('평소 19개, 지금 12개입니다.')
})

it.each([
  ['none', '아직 조사하지 않았습니다.'],
  ['running', '조사하고 있습니다. 최대 1분이 걸립니다.'],
  ['failed', '조사하지 못했습니다. 다시 조사하거나 직접 써 주십시오.'],
] as const)('조사 상태가 %s 이면 그 문구를 보여 준다', async (status, text) => {
  await open({ investigation: { ...NOT_YET, status } })
  section('AI 조사 결과').getByText(text)
})

const DONE: CaseData['investigation'] = {
  status: 'done', cause_code: 'new_resource', summary: '새 리소스가 추가되었습니다.',
  evidence: [{
    order_no: 1, value: '12개, 19개', sentence: '리소스가 12개에서 19개로 늘었습니다.', query_name: 'resource_count',
    table: { columns: ['날짜', '리소스 수', '비용'], rows: [['2026-11-20', 19, 1284.5], ['2026-11-19', null, 1010987]] },
  }],
  other_causes: [{ cause_code: 'pricier_sku', reason: '단가가 평소와 같습니다.' }],
  check_points: ['새 배포가 있었는지 확인해 주십시오.'], base_date: '2026-11-20', finished_at: '2026-11-20T00:01:00Z',
}

it('조사 결과와 근거의 표를 보여 준다', async () => {
  await open({ investigation: DONE })
  expect(title()).toBe('새 리소스가 추가되었습니다.')
  screen.getByText('새 리소스 추가')
  section('다른 원인이 아닌 이유').getByText('비싼 사양으로 변경')
  screen.getByText('새 배포가 있었는지 확인해 주십시오.')
  section('원인 조사').getByText('11월 20일까지의 비용으로 조사했습니다.')
  // 조사할 수 없는 사람에게는 버튼을 주지 않는다
  expect(screen.queryByRole('button', { name: '다시 조사' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /12개, 19개.*조회: 리소스 수 변화/ }))
  const cells = screen.getAllByRole('cell').map((one) => one.textContent)
  expect(cells).toEqual(['11월 20일', '19', '1,284.5', '11월 19일', '-', '1,010,987'])
})

it('리소스 기록이 없어도 조사 결과를 보여 준다', async () => {
  await open({ investigation: DONE, resource_count: null })
  expect(title()).toBe('새 리소스가 추가되었습니다.')
  expect(document.body.textContent).not.toMatch(/undefined|null|NaN|켜 둔/)
})

it('원인 조사를 누르면 조사하고, 끝나면 저절로 결과로 바뀐다', async () => {
  server.latest = { ...NOT_YET, status: 'running' }
  await open({ investigation: { ...NOT_YET, status: 'none' }, allowed_actions: ['investigate', 'write_request'] })
  vi.useFakeTimers({ shouldAdvanceTime: true })
  press('원인 조사')
  await waitFor(() => expect(server.asked).toBe(1))
  section('원인 조사').getByText('조사하고 있습니다. 최대 1분이 걸립니다.')
  expect((screen.getByRole('button', { name: '다시 조사' }) as HTMLButtonElement).disabled).toBe(true)
  expect(server.sent.map(({ path }) => path)).toEqual(['/api/cases/12/investigations'])

  server.latest = DONE
  server.found = { ...server.found, investigation: DONE, allowed_actions: ['investigate', 'write_request'] }
  await vi.advanceTimersByTimeAsync(3000)
  await waitFor(() => expect(title()).toBe('새 리소스가 추가되었습니다.'))
  // 끝난 뒤에는 더 묻지 않는다
  const asked = server.asked
  await vi.advanceTimersByTimeAsync(9000)
  expect(server.asked).toBe(asked)

  // 다시 조사해도 앞의 결과를 끝난 것으로 보지 않는다
  server.latest = { ...NOT_YET, status: 'running' }
  press('다시 조사')
  await waitFor(() => expect(server.asked).toBe(asked + 1))
  section('원인 조사').getByText('조사하고 있습니다. 최대 1분이 걸립니다.')
  vi.useRealTimers()
})

it('판단을 보류하면 근거 대신 확인할 점을 보여 준다', async () => {
  await open({ investigation: { ...NOT_YET, status: 'held', check_points: ['행사가 있었는지 확인해 주십시오.'] } })
  section('AI 조사 결과').getByText('근거가 부족해 판단을 보류했습니다.')
  section('원인 조사').getByText('행사가 있었는지 확인해 주십시오.')
  expect(screen.queryByText('이렇게 판단했습니다')).toBeNull()
})

it('없는 건과 권한이 없는 사람에게 이유를 보여 준다', async () => {
  server.failed = { status: 404, code: 'not_found', detail: '삭제되었거나 없는 항목입니다.' }
  await open()
  screen.getByText('삭제되었거나 없는 항목입니다.')
  cleanup()
  queryClient.clear()
  server.failed = { status: 403, code: 'forbidden', detail: '이 화면을 볼 권한이 없습니다.' }
  await open()
  screen.getByText('이 화면을 볼 권한이 없습니다.')
  cleanup()
  await open({}, '/cases/abc')
  screen.getByText('삭제되었거나 없는 항목입니다.')
})

it('누가 언제 무엇을 했는지 기준일과 실제 시각을 함께 보여 준다', async () => {
  const event = { from_status: null, to_status: null, actor: null, base_date: '2026-11-20', reason: null }
  const writer = { id: 1, name: '김작성' }
  server.events = [
    { ...event, id: 1, event_type: 'found', created_at: '2026-12-30T00:00:00Z' },
    { ...event, id: 2, event_type: 'status', from_status: 'new', to_status: 'checked', actor: writer, created_at: '2026-12-30T00:12:00Z' },
    { ...event, id: 3, event_type: 'grade_up', base_date: '2026-11-21', created_at: '2026-12-30T01:00:00Z' },
    { ...event, id: 4, event_type: 'status', from_status: 'delivered', to_status: 'unable_reply', actor: { id: 3, name: '이담당' }, reason: '우리 팀 서버가 아닙니다.', created_at: '2026-12-30T02:00:00Z' },
  ]
  await open()
  await screen.findByRole('heading', { name: '처리 이력' })
  const lines = section('처리 이력').getAllByRole('listitem').map((line) => line.textContent)
  expect(lines).toEqual([
    '비용 변화를 찾음11월 20일자동2026-12-30 09:00 기록',
    '원인 확인함11월 20일김작성2026-12-30 09:12 기록',
    '경고로 올라감11월 21일자동2026-12-30 10:00 기록',
    '회신함11월 20일이담당2026-12-30 11:00 기록우리 팀 서버가 아닙니다.',
  ])
})

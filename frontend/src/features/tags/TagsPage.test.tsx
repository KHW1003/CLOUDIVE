import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => {
  const state = {
    body: {} as object,
    role: 'writer',
    waiting: [] as { id: number }[],
    sent: [] as { path: string; body: object }[],
    fail: false,
  }
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url)
    if (request.method === 'POST') {
      state.sent.push({ path: pathname, body: await request.json() })
      state.waiting = state.waiting.filter((row) => !pathname.includes(`/${row.id}/`))
      return state.fail
        ? Response.json({ code: 'already_handled', detail: '이미 처리된 요청서입니다.' }, { status: 409 })
        : Response.json({ team: { id: 5, name: '채팅팀' }, status: 'checked' })
    }
    if (pathname === '/api/me') return Response.json({ user: { id: 1, name: '최관리', role: state.role }, app: {} })
    if (pathname === '/api/teams')
      return Response.json({ items: [{ id: 2, name: '결제팀' }, { id: 5, name: '채팅팀' }], total: 2 })
    if (pathname === '/api/cases')
      return Response.json({ items: state.waiting, total: state.waiting.length, page: 1, size: 100, open_counts: [] })
    return Response.json(state.body)
  })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  return state
})

import { queryClient } from '@/api/queryClient'
import { TagsPage } from './TagsPage'

function open(body: object) {
  server.body = body
  render(<MemoryRouter><QueryClientProvider client={queryClient}><TagsPage /></QueryClientProvider></MemoryRouter>)
}

const TAGS = { by_cost: 0.6, by_line: 0.3, projects: [{ project_id: 'data-lake', missing: ['team'], recent_cost: 250 }] }
const wait = (id: number, project_id: string, increase_rate: number | null = 0.6) => ({
  id, version: 4, kind: 'increase', grade: 'warning', status: 'team_wait', project_id, service: 'Storage',
  team: null, recent_cost: 1284, increase_amount: 482, increase_rate, is_declining: false,
  investigation_status: 'none', found_date: '2026-11-20',
})
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  queryClient.clear()
  Object.assign(server, { role: 'writer', waiting: [], sent: [], fail: false })
})
afterEach(cleanup)

it('태그가 없는 비용이 큰 프로젝트와 빠진 태그를 보여 준다', async () => {
  open({
    by_cost: 0.6, by_line: 0.3,
    projects: [
      { project_id: 'data-lake', missing: ['team', 'env'], recent_cost: 250 },
      { project_id: 'infra-log', missing: ['env'], recent_cost: 50 },
    ],
  })
  await screen.findByText('최근 28일 비용 가운데 300에 태그가 없습니다.')
  screen.getByText('팀, 환경 태그 없음')
  expect(screen.getAllByText('60.0%')).not.toHaveLength(0)
  screen.getByText('30.0%')
})

it('모두 태그가 있으면 그렇게 알려 준다', async () => {
  open({ by_cost: 1, by_line: 1, projects: [] })
  await screen.findByText('최근 28일 비용에 모두 태그가 있습니다.')
})

it('비용 기록이 없으면 비율을 보여 주지 않는다', async () => {
  open({ by_cost: null, by_line: null, projects: [] })
  await screen.findByText('최근 28일에 비용 기록이 없습니다.')
})

it('작성자에게는 기다리는 건을 보여 주지 않는다', async () => {
  server.waiting = [wait(12, 'data-lake')]
  open(TAGS)
  await screen.findByText('최근 28일 비용 가운데 250에 태그가 없습니다.')
  expect(screen.queryByText('확인 부서를 지정할 건')).toBeNull()
})

it('관리자가 기다리는 건을 골라 확인 부서를 지정하면 목록에서 빠진다', async () => {
  Object.assign(server, { role: 'admin', waiting: [wait(12, 'data-lake')] })
  open(TAGS)
  fireEvent.click(await screen.findByRole('button', { name: 'data-lake Storage' }))
  await screen.findByText('비용이 60.0% 늘었지만 누구에게 물어볼지 모릅니다.')
  // 추천 기능이 아직 없으니 추천했다거나 보류했다고 말하지 않는다
  expect(screen.queryByText(/추천/)).toBeNull()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '확인 부서로 지정하기' }).disabled).toBe(true)

  fireEvent.change(screen.getByRole('combobox'), { target: { value: '채팅팀' } })
  press('채팅팀으로 지정하기')
  expect(server.sent).toEqual([])
  press('지정합니다')
  await screen.findByText('확인 부서를 지정할 건이 없습니다.')
  expect(server.sent).toEqual([{ path: '/api/cases/12/team', body: { version: 4, team_id: 5 } }])
})

it('다른 관리자가 먼저 지정했으면 목록으로 돌아간다', async () => {
  Object.assign(server, { role: 'admin', waiting: [wait(12, 'data-lake', null), wait(13, 'web')], fail: true })
  open(TAGS)
  fireEvent.click(await screen.findByRole('button', { name: 'data-lake Storage' }))
  await screen.findByText('새 비용이 생겼지만 누구에게 물어볼지 모릅니다.')
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '결제팀' } })
  press('결제팀으로 지정하기')
  press('지정합니다')
  await screen.findByRole('button', { name: 'web Storage' })
  await waitFor(() => expect(screen.queryByRole('button', { name: 'data-lake Storage' })).toBeNull())
})

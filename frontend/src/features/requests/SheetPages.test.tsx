import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SheetRow } from './SheetListView'
import type { RequestData } from './toRequest'

const server = vi.hoisted(() => {
  const state = {
    rows: [] as object[],
    request: {} as Record<string, unknown>,
    after: {} as object,
    asked: [] as string[],
    sent: [] as { path: string; body: object }[],
  }
  const json = (body: unknown) => Response.json(body)
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname, search } = new URL(request.url)
    if (request.method === 'POST') {
      state.sent.push({ path: pathname, body: await request.json() })
      state.request = { ...state.request, ...state.after }
      return json(state.request)
    }
    state.asked.push(decodeURIComponent(pathname + search))
    if (pathname === '/api/me')
      return json({
        user: { id: 3, name: '이담당', role: 'receiver', team: null, theme: 'dark' },
        app: { data_kind: 'synthetic', base_date: '2026-11-22', is_last_date: false, llm_enabled: false },
      })
    if (pathname.endsWith('/events')) return json({ items: [], total: 0 })
    if (pathname === '/api/requests')
      return json({ items: state.rows, total: state.rows.length, page: 1, size: 100 })
    return json(state.request)
  })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  return state
})

import { queryClient } from '@/api/queryClient'
import { ApprovalsPage } from './ApprovalsPage'
import { InboxPage } from './InboxPage'

const ROW: SheetRow = {
  id: 31, case_id: 12, status: 'approval_wait', title: '', project_id: 'pay-core', service: 'Compute',
  team: { id: 2, name: '결제팀' }, author: { id: 1, name: '김작성' }, increase_amount: 482.2,
  delivered_date: null, due_date: null, is_overdue: false, waiting_since: '2026-11-20', updated_date: '2026-11-20',
}
const BASE: RequestData = {
  id: 31, case_id: 12, request_no: 1, version: 5, status: 'approval_wait', grade: 'warning', title: '',
  project_id: 'pay-core', service: 'Compute', author: ROW.author, approver: null, team: ROW.team,
  base_date: '2026-11-20', period_from: '2026-11-14', period_to: '2026-11-20',
  numbers: { recent_cost: 1284, baseline_cost: 802, increase_amount: 482, increase_rate: 0.601 },
  other_shares: null, due_days: 7, delivered_date: null, due_date: null, is_overdue: false,
  waiting_since: '2026-11-20', reject_reason: null, cancel_reason: null, reply_note: null,
  versions: [{
    version_no: 1, written_by: 'writer', user_name: '김작성', cause_text: '서버가 늘었습니다.',
    actual_reason: null, action_text: '확인해 주십시오.', created_at: '2026-11-20T00:20:00Z',
  }],
  number_warnings: [], allowed_actions: ['approve', 'reject'],
}
const DELIVERED = { status: 'delivered', delivered_date: '2026-11-20', due_date: '2026-11-27' } as const

async function open(path: string) {
  const router = createMemoryRouter(
    [{ path: '/approvals', element: <ApprovalsPage /> }, { path: '/inbox', element: <InboxPage /> }],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { level: 1 })
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const write = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } })

beforeEach(() => {
  queryClient.clear()
  Object.assign(server, { rows: [], request: BASE, after: {}, asked: [], sent: [] })
})
afterEach(cleanup)

it('승인함에서 골라 승인하면 받는 팀에 전달된다', async () => {
  server.rows = [ROW]
  server.after = { ...DELIVERED, version: 6, allowed_actions: [] }
  await open('/approvals')
  expect(server.asked).toContain('/api/requests?sort=oldest&status=approval_wait,author_check&page=1&size=100')
  const line = within(screen.getByRole('table')).getAllByRole('row')[1]!.textContent
  expect(line).toContain('김작성')
  expect(line).toContain('▲482')
  await screen.findByText('2일째')

  press('pay-core Compute 비용 확인 요청')
  await screen.findByText('요청서를 확인하고 결정해 주십시오.')
  press('승인하기')
  press('승인합니다')
  await screen.findByText('승인했습니다. 결제팀에 전달했습니다.')
  expect(server.sent).toEqual([{ path: '/api/requests/31/approve', body: { version: 5, reason: null } }])
  press('승인함으로 가기')
  await screen.findByRole('table')
})

it('반려하는 이유를 서버로 보낸다', async () => {
  server.after = { status: 'rejected', version: 6, allowed_actions: [] }
  await open('/approvals?id=31')
  press('반려하기')
  press('반려합니다')
  expect(server.sent).toEqual([])
  write('원인을 더 적어 주십시오.')
  press('반려합니다')
  await waitFor(() => expect(server.sent[0]?.body).toEqual({ version: 5, reason: '원인을 더 적어 주십시오.' }))
})

it('기다리는 요청서가 없으면 알려 준다', async () => {
  await open('/approvals')
  screen.getByText('승인을 기다리는 요청서가 없습니다.')
  cleanup()
  await open('/inbox')
  screen.getByText('받은 요청서가 없습니다.')
})

it('받은 요청서는 기한이 지난 것을 표시한다', async () => {
  server.rows = [
    { ...ROW, ...DELIVERED, due_date: '2026-11-21', is_overdue: true },
    { ...ROW, ...DELIVERED, id: 32, project_id: 'pay-batch' },
  ]
  await open('/inbox')
  screen.getByText('1건은 회신 기한이 지났습니다.')
  await screen.findByText('기한 지남, 1일 지남')
  screen.getByText('5일 남음')
})

it('처리를 시작해야 한 일을 적어 회신할 수 있다', async () => {
  server.request = { ...BASE, ...DELIVERED, allowed_actions: ['start', 'unable'] }
  server.after = { status: 'in_progress', version: 6, allowed_actions: ['complete', 'unable'] }
  await open('/inbox?id=31')
  await screen.findByText(/5일 남음/)
  expect(screen.queryByRole('button', { name: '처리 완료 회신 보내기' })).toBeNull()
  // 사람이 쓴 글에는 AI 표시를 붙이지 않는다
  expect(screen.queryByText(/AI/)).toBeNull()
  press('처리 시작하기')
  await screen.findByRole('button', { name: '처리 완료 회신 보내기' })

  server.after = { status: 'done_reply', reply_note: '밤에는 끄도록 했습니다.', version: 7, allowed_actions: [] }
  write('밤에는 끄도록 했습니다.')
  press('처리 완료 회신 보내기')
  press('회신합니다')
  await screen.findByText('회신을 보냈습니다.')
  expect(server.sent.at(-1)).toEqual({
    path: '/api/requests/31/complete', body: { version: 6, reason: '밤에는 끄도록 했습니다.' },
  })
  screen.getByText('밤에는 끄도록 했습니다.')
  // 이력은 받는 팀에게 막혀 있으므로 부르지 않는다
  expect(server.asked.some((path) => path.endsWith('/events'))).toBe(false)
})

it('취소된 요청서는 이유를 보여 준다', async () => {
  server.request = { ...BASE, ...DELIVERED, status: 'canceled', cancel_reason: '잘못 보냈습니다.', allowed_actions: [] }
  await open('/inbox?id=31')
  screen.getByText('요청서가 취소되었습니다.')
  screen.getByText('잘못 보냈습니다.')
})

it('시작하기 전에도 이유를 적어 처리 불가로 회신할 수 있다', async () => {
  server.request = { ...BASE, ...DELIVERED, allowed_actions: ['start', 'unable'] }
  server.after = { status: 'unable_reply', reply_note: '다른 팀 서버입니다.', version: 6, allowed_actions: [] }
  await open('/inbox?id=31')
  press('처리 불가로 회신')
  press('처리 불가 사유 보내기')
  expect(server.sent).toEqual([])
  write('다른 팀 서버입니다.')
  press('처리 불가 사유 보내기')
  press('회신합니다')
  await screen.findByText('처리 불가로 회신했습니다.')
  expect(server.sent).toEqual([
    { path: '/api/requests/31/unable', body: { version: 5, reason: '다른 팀 서버입니다.' } },
  ])
  screen.getByLabelText('보낸 회신')
})

it('문장을 고쳐 보내면 작성자가 동의할 때까지 승인 버튼을 끈다', async () => {
  server.request = { ...BASE, allowed_actions: ['approve', 'reject', 'approver_edit'] }
  const edited = '밤에도 켜 두어야 하는지 확인해 주십시오.'
  server.after = {
    status: 'author_check', version: 6, allowed_actions: [],
    versions: [...BASE.versions, { ...BASE.versions[0]!, version_no: 2, written_by: 'approver', user_name: '박승인', action_text: edited }],
  }
  await open('/approvals?id=31')
  press('문구 고치기')
  // 요청할 일 말고는 고칠 수 있는 칸이 없다
  expect(screen.getAllByRole('textbox')).toHaveLength(1)
  press('작성자에게 보내기')
  expect(server.sent).toEqual([])
  write(edited)
  press('작성자에게 보내기')
  await screen.findByText('김작성 님이 고친 문구에 동의하면 승인할 수 있습니다.')
  expect(server.sent).toEqual([
    { path: '/api/requests/31/approver-edit', body: { version: 5, action_text: edited } },
  ])
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '승인하기' }).disabled).toBe(true)
  screen.getByText(edited)
})

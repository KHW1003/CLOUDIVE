import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RequestData } from './toRequest'

const server = vi.hoisted(() => {
  const state = {
    request: {} as Record<string, unknown>,
    sent: [] as { path: string; body: Record<string, unknown> }[],
    /** 바꾸는 주소마다 돌려줄 답 */
    answers: {} as Record<string, object>,
    failed: {} as Record<string, object>,
  }
  const json = (body: unknown, status = 200) => Response.json(body, { status })
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url)
    if (request.method === 'POST') {
      const name = pathname.split('/').at(-1)!
      state.sent.push({ path: pathname, body: await request.json() })
      if (state.failed[name]) return json(state.failed[name], 409)
      if (name === 'requests') return json({ request_id: 32, status: 'drafting' })
      state.request = { ...state.request, ...state.answers[name] }
      return json(state.request)
    }
    if (pathname === '/api/me')
      return json({
        user: { id: 1, name: '김작성', role: 'writer', team: null, theme: 'dark' },
        app: { data_kind: 'synthetic', base_date: '2026-11-22', is_last_date: false, llm_enabled: false },
      })
    if (pathname.endsWith('/events'))
      return json({
        items: [
          { id: 2, event_type: 'status', from_status: 'checked', to_status: 'team_wait', actor: { id: 1, name: '김작성' }, base_date: '2026-11-20', created_at: '2026-11-20T00:00:00Z', reason: null },
          { id: 3, event_type: 'team_set', from_status: 'team_wait', to_status: 'checked', actor: { id: 4, name: '최관리' }, base_date: '2026-11-20', created_at: '2026-11-20T00:00:00Z', reason: null },
          { id: 1, event_type: 'status', from_status: 'checked', to_status: 'drafting', actor: { id: 1, name: '김작성' }, base_date: '2026-11-20', created_at: '2026-11-20T00:00:00Z', reason: null },
        ],
        total: 3,
      })
    return json(state.request)
  })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  return state
})

import { queryClient } from '@/api/queryClient'
import { RequestPage } from './RequestPage'

const version = (cause_text: string, action_text: string, version_no = 1) => ({
  version_no, written_by: 'writer' as const, user_name: '김작성', cause_text, action_text,
  actual_reason: null, created_at: '2026-11-20T00:20:00Z',
})
const BASE: RequestData = {
  id: 31, case_id: 12, request_no: 1, version: 5, status: 'drafting', grade: 'warning',
  title: 'pay-core Compute 비용 증가 확인 요청', project_id: 'pay-core', service: 'Compute',
  author: { id: 1, name: '김작성' }, approver: null, team: { id: 2, name: '결제팀' },
  base_date: '2026-11-20', period_from: '2026-11-14', period_to: '2026-11-20',
  numbers: { recent_cost: 1284.4, baseline_cost: 802.2, increase_amount: 482.2, increase_rate: 0.601 },
  other_shares: null, due_days: 7, delivered_date: null, due_date: null, is_overdue: false,
  waiting_since: null, reject_reason: null, cancel_reason: null, reply_note: null, versions: [], number_warnings: [],
  allowed_actions: ['save', 'submit', 'dismiss'],
}

async function open(change: Partial<RequestData> = {}) {
  server.request = { ...BASE, ...change }
  const router = createMemoryRouter(
    [{ path: '/requests/:requestId', element: <RequestPage /> }, { path: '*', element: <p>다른 화면</p> }],
    { initialEntries: ['/requests/31'] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { level: 1 })
  return router
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const type = (name: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } })
const buttons = () => screen.queryAllByRole('button').map((button) => button.textContent)

beforeEach(() => {
  queryClient.clear()
  Object.assign(server, { sent: [], answers: {}, failed: {} })
})
afterEach(cleanup)

it('AI 초안 없이 직접 써서 저장하고 승인을 요청한다', async () => {
  server.answers = {
    versions: { version: 6, versions: [version('서버가 늘었습니다.', '확인해 주십시오.')] },
    submit: { version: 7, status: 'approval_wait', allowed_actions: ['withdraw'] },
  }
  await open()
  screen.getByText('결제팀에 보낼 요청서를 써 주십시오.')
  expect(screen.queryByText(/AI/)).toBeNull()

  type(/추정 원인/, '서버가 늘었습니다.')
  type(/요청할 일/, '확인해 주십시오.')
  type(/회신 기한/, '5')
  press('승인 요청하기')

  await screen.findByText('승인을 기다리고 있습니다.')
  expect(server.sent).toEqual([
    {
      path: '/api/requests/31/versions',
      body: {
        version: 5, cause_text: '서버가 늘었습니다.', action_text: '확인해 주십시오.',
        actual_reason: null, due_days: 5,
      },
    },
    // 저장하면서 바뀐 번호로 이어서 부른다
    { path: '/api/requests/31/submit', body: { version: 6 } },
  ])
  // 승인하기 전에는 승인자와 기한이 정해지지 않았다
  screen.getByText('승인자에게 알렸습니다. 승인되면 바로 결제팀에 전달됩니다.')
  screen.getByText('전달한 날부터 7일')
  expect(buttons()).toContain('거둬들이기')
})

it('빈칸이 있으면 승인을 요청하지 않고 그 칸으로 옮긴다', async () => {
  await open({ versions: [version('서버가 늘었습니다.', '')] })
  press('승인 요청하기')
  const box = screen.getByLabelText<HTMLTextAreaElement>(/요청할 일/)
  expect(document.activeElement).toBe(box)
  expect(box.validationMessage).toBe('꼭 써야 하는 칸입니다.')
  expect(server.sent).toEqual([])
})

it('저장하면 계산과 다른 숫자를 알려 주고, 저장하지 않은 글이 있으면 나갈 때 묻는다', async () => {
  server.answers = { versions: { version: 6, versions: [version('999대가 늘었습니다.', '')], number_warnings: ['999'] } }
  const router = await open()
  type(/추정 원인/, '999대가 늘었습니다.')
  void router.navigate('/')
  await screen.findByText('저장하지 않은 내용이 있습니다.')
  press('돌아가기')

  press('저장하기')
  await waitFor(() => expect(screen.getByText(/계산한 값과 다른 숫자가 있습니다/).textContent).toContain('999'))
  void router.navigate('/')
  await screen.findByText('다른 화면')
})

it('다른 사람이 먼저 처리했으면 쓰던 글을 지우지 않는다', async () => {
  server.failed = { versions: { code: 'already_handled', detail: '이미 처리된 요청서입니다.' } }
  await open()
  type(/추정 원인/, '서버가 늘었습니다.')
  press('저장하기')
  await waitFor(() => expect(server.sent).toHaveLength(1))
  expect(screen.getByLabelText<HTMLTextAreaElement>(/추정 원인/).value).toBe('서버가 늘었습니다.')
})

it('반려되면 이유를 보여 주고, 고쳐 쓰는 동안에도 남아 있다', async () => {
  server.answers = { revise: { version: 6, status: 'drafting', allowed_actions: ['save', 'submit'] } }
  await open({
    status: 'rejected', reject_reason: '원인을 더 적어 주십시오.', allowed_actions: ['revise', 'dismiss'],
    versions: [version('늘었습니다.', '확인해 주십시오.')],
  })
  screen.getByText('원인을 더 적어 주십시오.')
  press('고쳐 쓰기')
  await screen.findByRole('button', { name: '승인 요청하기' })
  screen.getByText('원인을 더 적어 주십시오.')
})

it('볼 수만 있는 사람에게는 버튼을 보여 주지 않는다', async () => {
  await open({ allowed_actions: [], versions: [version('늘었습니다.', '확인해 주십시오.')] })
  screen.getByText('작성자가 요청서를 쓰고 있습니다.')
  expect(buttons()).toEqual([])
})

it('이유를 적어야 취소할 수 있고, 남은 날은 기준일로 센다', async () => {
  server.answers = { cancel: { version: 6, status: 'canceled', allowed_actions: ['write_request'] } }
  await open({
    status: 'delivered', delivered_date: '2026-11-20', due_date: '2026-11-27', allowed_actions: ['cancel'],
    approver: { id: 2, name: '박승인' }, versions: [version('늘었습니다.', '확인해 주십시오.')],
  })
  await screen.findByText('회신까지 5일 남았습니다')
  press('요청서 취소하기')
  press('취소합니다')
  screen.getByText('이유를 써 주십시오.')
  expect(server.sent).toEqual([])
  type(/취소하는 이유/, '잘못 보냈습니다.')
  press('취소합니다')
  await screen.findByText('요청서를 취소했습니다.')
  expect(server.sent[0]!.body).toEqual({ version: 5, reason: '잘못 보냈습니다.' })
})

it('회신을 확인하고 새로 요청하면 새 요청서로 옮긴다', async () => {
  const router = await open({
    status: 'unable_reply', reply_note: '우리 팀 서버가 아닙니다.', due_date: '2026-11-27',
    allowed_actions: ['write_request', 'close', 'dismiss'], versions: [version('늘었습니다.', '확인해 주십시오.')],
  })
  screen.getByText('우리 팀 서버가 아닙니다.')
  press('새로 요청하기')
  await waitFor(() => expect(router.state.location.pathname).toBe('/requests/32'))
  expect(server.sent[0]).toEqual({ path: '/api/cases/12/requests', body: { version: 5 } })
})

it('다른 부서의 비용이라는 회신이면 확인 부서를 다시 지정하게 한다', async () => {
  server.answers = { reassign: { version: 6, status: 'unable_reply', allowed_actions: [] } }
  await open({
    status: 'unable_reply', reply_note: '우리 팀 서버가 아닙니다.', due_date: '2026-11-27',
    allowed_actions: ['write_request', 'close', 'reassign', 'dismiss'],
    versions: [version('늘었습니다.', '확인해 주십시오.')],
  })
  press('확인 부서 다시 지정하기')
  await waitFor(() => expect(buttons()).not.toContain('확인 부서 다시 지정하기'))
  expect(server.sent).toEqual([{ path: '/api/requests/31/reassign', body: { version: 5, reason: null } }])
})

it('관리자가 지정한 확인 부서와 태그 없는 몫을 바르게 적는다', async () => {
  await open({
    status: 'approval_wait', allowed_actions: ['withdraw'], versions: [version('늘었습니다.', '확인해 주십시오.')],
    other_shares: [{ team: null, increase_amount: 300 }],
  })
  await screen.findByText('확인 부서 지정함')
  screen.getByText('확인 부서 지정 요청함')
  expect(screen.queryByText('원인 확인함')).toBeNull()
  screen.getByText(/태그 없음/)
  expect(screen.queryByText(/확인 부서 미정/)).toBeNull()
})

it('회신 기한을 바꿔도 확인한 실제 이유가 남는다', async () => {
  await open({ versions: [version('서버가 늘었습니다.', '확인해 주십시오.')] })
  type(/확인한 실제 이유/, '행사 준비입니다.')
  type(/회신 기한/, '5')
  press('저장하기')
  await waitFor(() => expect(server.sent).toHaveLength(1))
  expect(server.sent[0]!.body).toMatchObject({ actual_reason: '행사 준비입니다.', due_days: 5 })
})

const edited = (before: string, after: string): Partial<RequestData> => ({
  status: 'author_check', allowed_actions: ['agree', 'revise', 'dismiss'],
  versions: [version('늘었습니다.', before), { ...version('늘었습니다.', after, 2), written_by: 'approver', user_name: '박승인' }],
})
const changed = () => [...document.querySelectorAll('.letter u')].map((text) => text.textContent)

it('승인자가 고친 곳을 고치기 전과 견주어 보고 동의한다', async () => {
  server.answers = { agree: { version: 6, status: 'approval_wait', allowed_actions: ['withdraw'] } }
  await open(edited('확인해 주십시오. 기다립니다.', '밤에도 필요합니까. 기다립니다.'))
  screen.getByText('고치기 전')
  // 달라진 문장에만 줄이 그어지고, 짧은 글에는 펼치는 버튼이 없다
  expect(changed()).toEqual(['밤에도 필요합니까.', '확인해 주십시오.'])
  expect(buttons()).not.toContain('모두 보기')
  expect(buttons()).toEqual(expect.arrayContaining(['다시 고칩니다', '동의합니다']))
  press('동의합니다')
  await screen.findByText('승인을 기다리고 있습니다.')
  expect(server.sent[0]).toEqual({ path: '/api/requests/31/agree', body: { version: 5, reason: null } })
  expect(screen.queryByText('고치기 전')).toBeNull()
})

it('고치기 전 글이 길면 바뀐 문장부터 줄여 보여 주고, 누르면 모두 보여 준다', async () => {
  const height = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(200)
  await open(edited('앞 문장입니다. 확인해 주십시오.', '앞 문장입니다. 밤에도 필요합니까.'))
  const line = () => document.querySelector('.before-edit')!.textContent
  expect(line()).toBe('고치기 전 … 확인해 주십시오.')
  press('모두 보기')
  expect(line()).toBe('고치기 전 앞 문장입니다. 확인해 주십시오.')
  press('줄여 보기')
  expect(line()).toContain('…')
  height.mockRestore()
})

import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Schema } from '@/api/client'

type Detail = Schema['LlmCallDetailOut']

const server = vi.hoisted(() => {
  const state = { calls: [] as Detail[], asked: [] as string[] }
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname, search, searchParams: query } = new URL(request.url)
    state.asked.push(pathname + search)
    if (pathname === '/api/llm-usage')
      return Response.json({
        items: [
          { date: '2026-12-29', calls: 1, failed: 0, tokens: 50, cost: 3 },
          { date: '2026-12-30', calls: 2, failed: 1, tokens: 120, cost: 7 },
        ],
      })
    const id = Number(pathname.split('/')[3])
    if (id) return Response.json(state.calls.find((call) => call.id === id))
    const [page, size] = [Number(query.get('page')), Number(query.get('size'))]
    const items = state.calls.filter(
      (call) =>
        call.called_at.startsWith(query.get('date')!) &&
        (!query.has('purpose') || call.purpose === query.get('purpose')) &&
        (!query.has('ok') || String(call.ok) === query.get('ok')),
    )
    return Response.json({ items: items.slice((page - 1) * size, page * size), total: items.length, page, size })
  })
  return state
})

import { queryClient } from '@/api/queryClient'
import { LlmCallsPage } from './LlmCallsPage'

const call = (id: number, more: Partial<Detail> = {}): Detail => ({
  id, called_at: '2026-12-30T03:00:00Z', purpose: 'investigate', model: 'fake', prompt_version: '1', seconds: 2.3,
  ok: true, tokens: 50, cost: 3, status: 'success', input: `보낸 글 ${id}`, output: `받은 글 ${id}`,
  error_message: null, ...more,
})
const failed = { ok: false, status: 'failed', output: null, error_message: '연결하지 못했습니다' } as const

function open(...calls: Detail[]) {
  Object.assign(server, { calls, asked: [] })
  render(<QueryClientProvider client={queryClient}><LlmCallsPage /></QueryClientProvider>)
}
HTMLDialogElement.prototype.showModal = function () { this.open = true }
HTMLDialogElement.prototype.close = function () { this.open = false }
const rows = () => screen.queryAllByRole('row').slice(1).length
afterEach(() => {
  cleanup()
  queryClient.clear()
})

it('오늘의 합계와 기록을 보여 주고, 누르면 보낸 글과 받은 글이 보인다', async () => {
  open(call(1), call(2, { called_at: '2026-12-29T03:00:00Z' }))
  fireEvent.click(await screen.findByRole('button', { name: '원인 조사' }))
  expect(screen.getByText('2번')).toBeTruthy()
  expect(screen.getByText('1번은 실패했습니다.')).toBeTruthy()
  expect(rows()).toBe(1)
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText('보낸 글 1')).toBeTruthy()
  expect(dialog.getByText('받은 글 1')).toBeTruthy()
})

it('결과, 쓰임, 날짜로 거른다', async () => {
  open(call(1), call(2, failed), call(3, { purpose: 'monthly' }), call(4, { called_at: '2026-12-29T03:00:00Z' }))
  await waitFor(() => expect(rows()).toBe(3))
  fireEvent.click(screen.getByText('실패', { selector: 'button, label, label *' }))
  await waitFor(() => expect(rows()).toBe(1))
  fireEvent.click(screen.getByText('전체'))
  fireEvent.change(screen.getByLabelText('쓰임'), { target: { value: '월간 요약' } })
  await waitFor(() => expect(server.asked.at(-1)).toContain('purpose=monthly'))
  await waitFor(() => expect(rows()).toBe(1))
  fireEvent.change(screen.getByLabelText('쓰임'), { target: { value: '' } })
  fireEvent.change(screen.getByLabelText('날짜'), { target: { value: '2026-12-29' } })
  expect(await screen.findByText('12월 29일에 AI를 부른 횟수')).toBeTruthy()
  expect(screen.getByText('모두 성공했습니다.')).toBeTruthy()
  await waitFor(() => expect(rows()).toBe(1))
})

it.each([
  [failed, '연결하지 못했습니다'],
  [{ ...failed, status: 'timeout', error_message: null }, '시간 안에 답이 오지 않아 멈췄습니다.'],
  [
    { ...failed, status: 'wrong_number', output: '틀린 답', error_message: '계산한 값에 없는 숫자: 9' },
    '계산한 값에 없는 숫자: 9\n\n받은 글\n틀린 답',
  ],
] as [Partial<Detail>, string][])('실패한 이유를 보여 준다 %#', async (more, reason) => {
  open(call(1, more))
  fireEvent.click(await screen.findByRole('button', { name: '원인 조사' }))
  const found = screen.getByText('실패한 이유').nextElementSibling
  expect(found?.textContent).toBe(reason)
})

it('100개가 넘어도 모두 보여 주고, 없으면 없다고 알린다', async () => {
  open(...Array.from({ length: 101 }, (_, n) => call(n + 1)))
  await waitFor(() => expect(rows()).toBe(101))
  cleanup()
  queryClient.clear()
  open()
  expect(await screen.findByText('AI를 부른 기록이 없습니다.')).toBeTruthy()
})

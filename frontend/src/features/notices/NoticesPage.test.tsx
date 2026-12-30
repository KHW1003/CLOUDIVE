import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Schema } from '@/api/client'

type NoticeData = Schema['NoticeOut']

const server = vi.hoisted(() => {
  const state = {
    items: [] as { id: number; is_read: boolean }[],
    calls: [] as string[],
    failed: false,
  }
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url)
    state.calls.push(`${request.method} ${pathname}`)
    if (state.failed) return Response.json({ code: 'server_error', detail: '잠시 문제가 생겼습니다.' }, { status: 500 })
    if (pathname.endsWith('/unread-count'))
      return Response.json({ count: state.items.filter((item) => !item.is_read).length })
    if (request.method === 'POST') {
      const id = Number(pathname.split('/').at(-2))
      state.items = state.items.map((item) =>
        pathname.endsWith('/read-all') || item.id === id ? { ...item, is_read: true } : item,
      )
      return new Response(null, { status: 204 })
    }
    const [page, size] = [Number(searchParams.get('page')), Number(searchParams.get('size'))]
    const items = state.items.slice((page - 1) * size, page * size)
    return Response.json({ items, total: state.items.length, page, size })
  })
  return state
})

import { queryClient } from '@/api/queryClient'
import { Bell } from './Bell'
import { NoticesPage } from './NoticesPage'

const notice = (id: number, more: Partial<NoticeData> = {}): NoticeData => ({
  id, kind: 'warning', text: `알림 ${id}`, about: 'pay-core Compute', base_date: '2026-11-20', is_read: false,
  link: '/cases/12', ...more,
})

function open(items: NoticeData[]) {
  server.items = items
  const router = createMemoryRouter(
    [{ path: '/notifications', element: <NoticesPage /> }, { path: '*', element: <p>다른 화면</p> }],
    { initialEntries: ['/notifications'] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <header data-testid="bell"><Bell /></header>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}
const bell = () => screen.getByTestId('bell').textContent!.trim()
const section = (name: string) => within(screen.getByRole('heading', { name }).closest('section')!)

beforeEach(() => {
  queryClient.clear()
  Object.assign(server, { items: [], calls: [], failed: false })
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

it('읽지 않은 것과 읽은 것을 나누고, 무엇에 대한 알림인지 보여 준다', async () => {
  open([
    notice(1),
    notice(2, { kind: 'caution_group', about: null }),
    notice(3, { kind: 'system_failed', about: null, is_read: true }),
  ])
  await screen.findByText('읽지 않은 알림이 2건 있습니다.')
  section('읽지 않은 알림').getByText('pay-core Compute')
  section('읽지 않은 알림').getByText('11월 20일에 찾은 주의')
  section('읽은 알림').getByText('자동 탐지')
  await waitFor(() => expect(bell()).toBe('알림 2'))
})

it('누르면 읽음으로 바꾸고 그 화면으로 간다', async () => {
  const router = open([notice(1, { link: '/cases?state=all&grade=caution&found_date=2026-11-20' }), notice(2)])
  fireEvent.click(await screen.findByRole('button', { name: /알림 1/ }))
  await screen.findByText('다른 화면')
  expect(router.state.location.pathname + router.state.location.search).toBe(
    '/cases?state=all&grade=caution&found_date=2026-11-20',
  )
  await waitFor(() => expect(bell()).toBe('알림 1'))
  expect(server.calls).toContain('POST /api/notifications/1/read')
})

it('이미 읽은 알림은 다시 남기지 않는다', async () => {
  open([notice(1, { is_read: true })])
  await screen.findByText('알림을 모두 읽었습니다.')
  fireEvent.click(screen.getByRole('button', { name: /알림 1/ }))
  await screen.findByText('다른 화면')
  expect(server.calls.filter((call) => call.startsWith('POST'))).toEqual([])
})

it('모두 읽으면 종의 숫자도 사라진다', async () => {
  open([notice(1), notice(2)])
  fireEvent.click(await screen.findByRole('button', { name: '모두 읽음' }))
  await screen.findByText('알림을 모두 읽었습니다.')
  await waitFor(() => expect(bell()).toBe('알림'))
  expect(screen.queryByRole('button', { name: '모두 읽음' })).toBeNull()
})

it('100건이 넘어도 모두 센다', async () => {
  open(Array.from({ length: 130 }, (_, n) => notice(n + 1)))
  await screen.findByText('읽지 않은 알림이 130건 있습니다.')
})

it('화면을 켜 두면 1분마다 새 알림을 확인한다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  open([notice(1)])
  await screen.findByText('읽지 않은 알림이 1건 있습니다.')
  server.items = [notice(2), notice(1)]
  await act(() => vi.advanceTimersByTimeAsync(60_000))
  await screen.findByText('읽지 않은 알림이 2건 있습니다.')
  await waitFor(() => expect(bell()).toBe('알림 2'))
})

it('받은 알림이 없거나 불러오지 못하면 알려 준다', async () => {
  open([])
  await screen.findByText('아직 받은 알림이 없습니다.')
  cleanup()
  queryClient.clear()
  server.failed = true
  open([])
  await screen.findByRole('button', { name: '다시 시도' })
  expect(bell()).toBe('알림')
})

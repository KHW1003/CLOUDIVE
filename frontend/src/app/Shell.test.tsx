import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => {
  const state = { role: null as string | null }
  const json = (body: unknown, status = 200) => Response.json(body, { status })
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/auth/logout') {
      state.role = null
      return new Response(null, { status: 204 })
    }
    if (pathname !== '/api/me') return json({ code: 'not_found', detail: '없음' }, 404)
    if (!state.role) return json({ code: 'login_required', detail: '다시 로그인' }, 401)
    return json({
      user: { id: 1, name: '김작성', role: state.role, team: null, theme: 'dark' },
      app: { data_kind: 'synthetic', base_date: '2026-11-20', is_last_date: false, llm_enabled: false },
    })
  })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  return state
})

import { queryClient } from '@/api/queryClient'
import { Shell } from './Shell'

function open(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <p>로그인 화면</p> },
      {
        path: '/',
        element: <Shell />,
        children: [
          { path: 'cases', element: <p>건 목록 내용</p> },
          { path: 'data', element: <p>데이터 관리 내용</p> },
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
}

beforeEach(() => queryClient.clear())
afterEach(cleanup)

it('로그인하지 않으면 로그인 화면으로 보낸다', async () => {
  server.role = null
  open('/cases')
  await screen.findByText('로그인 화면')
})

it('위쪽에 데이터 종류와 기준일을 보여 준다', async () => {
  server.role = 'writer'
  open('/cases')
  await screen.findByText('건 목록 내용')
  screen.getByText('가상 데이터')
  screen.getByText('2026-11-20')
})

it('메뉴에 없는 화면의 주소를 직접 열면 권한이 없다고 알린다', async () => {
  server.role = 'writer'
  open('/data')
  await screen.findByText('이 화면을 볼 권한이 없습니다.')
  expect(screen.queryByText('데이터 관리 내용')).toBeNull()
})

it('로그아웃하면 로그인 화면으로 가고 보던 내용을 지운다', async () => {
  server.role = 'writer'
  open('/cases')
  await screen.findByText('건 목록 내용')
  queryClient.setQueryData(['cases'], ['앞사람이 보던 건'])
  fireEvent.click(screen.getAllByRole('button', { name: '로그아웃' })[0]!)
  await screen.findByText('로그인 화면')
  expect(queryClient.getQueryData(['cases'])).toBeUndefined()
})

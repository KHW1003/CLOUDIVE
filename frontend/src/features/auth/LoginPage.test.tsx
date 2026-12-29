import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => {
  const state = { inside: false, locked: false, sent: [] as unknown[] }
  const fail = (status: number, code: string, detail: string) =>
    Response.json({ status, code, detail, fields: [] }, { status })
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/auth/login') {
      const body = await request.json()
      state.sent.push(body)
      if (state.locked) return fail(429, 'login_locked', '5분 뒤에 다시 시도해 주십시오.')
      if (body.password !== 'right') {
        return fail(401, 'login_failed', '이메일 또는 비밀번호가 맞지 않습니다.')
      }
      state.inside = true
      return new Response(null, { status: 204 })
    }
    if (!state.inside) return fail(401, 'login_required', '다시 로그인')
    return Response.json({
      user: { id: 1, name: '김작성', role: 'writer', team: null, theme: 'dark' },
      app: {},
    })
  })
  return state
})

import { queryClient } from '@/api/queryClient'
import { LoginPage } from './LoginPage'

beforeEach(() => {
  queryClient.clear()
  Object.assign(server, { inside: false, locked: false, sent: [] })
  const router = createMemoryRouter(
    [
      { path: '/login', element: <LoginPage /> },
      { path: '/', element: <p>홈 화면</p> },
    ],
    { initialEntries: ['/login'] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
})
afterEach(cleanup)

function login(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('이메일'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: '로그인' }))
}

it('맞으면 홈으로 간다', async () => {
  login('writer@example.com', 'right')
  await screen.findByText('홈 화면')
  expect(server.sent).toEqual([{ email: 'writer@example.com', password: 'right' }])
})

it('틀리면 서버의 문구를 보여 주고 다시 할 수 있다', async () => {
  login('writer@example.com', 'wrong')
  expect((await screen.findByRole('alert')).textContent).toBe(
    '이메일 또는 비밀번호가 맞지 않습니다.',
  )
  login('writer@example.com', 'right')
  await screen.findByText('홈 화면')
})

it('잠기면 5분 뒤에 하라고 알린다', async () => {
  server.locked = true
  login('writer@example.com', 'right')
  expect((await screen.findByRole('alert')).textContent).toBe('5분 뒤에 다시 시도해 주십시오.')
})

it('빈칸이면 서버에 보내지 않는다', async () => {
  login('writer@example.com', '')
  expect((await screen.findByRole('alert')).textContent).toBe('비밀번호를 적어 주십시오.')
  expect(server.sent).toEqual([])
})

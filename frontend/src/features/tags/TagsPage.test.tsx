import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => {
  const state = { body: {} as object }
  vi.stubGlobal('fetch', async () => Response.json(state.body))
  return state
})

import { queryClient } from '@/api/queryClient'
import { TagsPage } from './TagsPage'

function open(body: object) {
  server.body = body
  render(<QueryClientProvider client={queryClient}><TagsPage /></QueryClientProvider>)
}

beforeEach(() => queryClient.clear())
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

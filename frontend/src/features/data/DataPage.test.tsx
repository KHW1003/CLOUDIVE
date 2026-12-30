import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => {
  const state = { body: {} as object, code: 200 }
  vi.stubGlobal('fetch', async () => Response.json(state.body, { status: state.code }))
  return state
})

import { queryClient } from '@/api/queryClient'
import { DataPage } from './DataPage'

const check = (source: string, check_code: string, item_count: number, action = 'kept') => ({
  source, check_code, item_count, action,
})
const STATUS = {
  data_kind: 'synthetic', first_date: '2026-06-21', last_date: '2026-12-17', base_date: '2026-11-20',
  load: { raw_rows: 990, mart_rows: 100, finished_at: '2026-12-29T00:12:00Z', failed_at: null },
  checks: [
    check('raw', 'unreadable', 10, 'excluded'),
    check('raw', 'tag_missing', 50),
    check('mart', 'unreadable', 0, 'excluded'),
    check('both', 'cost_mismatch', 1),
  ],
  totals: { raw: 5000, mart: 5020, difference: 20 },
  detection: { base_date: '2026-11-20', status: 'done', found: null, no_team: null, raised: null },
}

async function open() {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><DataPage /></MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { level: 1 })
}
const row = (name: string) => screen.getAllByText(name)[0]!.closest('tr')!.textContent

beforeEach(() => {
  queryClient.clear()
  Object.assign(server, { body: STATUS, code: 200 })
})
afterEach(cleanup)

it('뺀 줄을 더해 전체 줄 수를 보여 주고 항목마다 처리를 적는다', async () => {
  await open()
  screen.getByText('전체 1,000줄')
  expect(row('날짜나 숫자로 읽을 수 없음')).toContain('10빼고 계산')
  expect(row('두 합계의 차이')).toContain('▲20')
  expect(row('두 파일의 비용이 맞지 않는 조합')).toContain('1개, 확인 필요')
  // 기준일을 넘기는 API 가 없는 동안에는 버튼을 보이지 않는다
  expect(screen.queryByRole('button')).toBeNull()
})

it('새로 찾은 건과 확인 부서가 미정인 건을 알려 준다', async () => {
  server.body = { ...STATUS, detection: { ...STATUS.detection, found: 3, no_team: 1 } }
  await open()
  screen.getByText('평소보다 많이 쓴 곳 3건을 찾았습니다.')
  screen.getByRole('button', { name: '확인 부서 지정하기' })
})

it('새로 찾은 건이 없어도 경고로 올라간 건을 알려 준다', async () => {
  server.body = { ...STATUS, detection: { ...STATUS.detection, found: 0, no_team: 0, raised: 1 } }
  await open()
  screen.getByText('새로 찾은 건은 없고, 1건이 경고로 올라갔습니다.')
  expect(screen.queryByText('새로 찾은 건이 없습니다.')).toBeNull()
})

it('새로 찾은 건과 경고로 올라간 건이 함께 있으면 둘 다 알려 준다', async () => {
  server.body = { ...STATUS, detection: { ...STATUS.detection, found: 3, no_team: 1, raised: 2 } }
  await open()
  screen.getByText('평소보다 많이 쓴 곳 3건을 찾았습니다.')
  screen.getByText(/전에 찾은 2건은 경고로 올라갔습니다/)
})

it('마지막 탐지가 실패했으면 기준일을 넘기지 않았다고 알려 준다', async () => {
  server.body = { ...STATUS, detection: { ...STATUS.detection, status: 'failed' } }
  await open()
  screen.getByText('탐지에 실패해 기준일을 넘기지 않았습니다.')
  expect(screen.queryByText('아직 넘긴 날이 없습니다.')).toBeNull()
})

it('마지막 적재가 실패했으면 이전 데이터를 쓴다고 알려 준다', async () => {
  server.body = { ...STATUS, load: { ...STATUS.load, failed_at: '2026-12-29T01:00:00Z' } }
  await open()
  expect(row('실패한 적재')).toContain('이전 데이터를 그대로 씁니다.')
})

it('적재 전이면 서버의 문구를 보여 준다', async () => {
  Object.assign(server, { code: 404, body: { code: 'not_found', detail: '적재한 데이터가 없습니다.' } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><DataPage /></MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText('적재한 데이터가 없습니다.')
})

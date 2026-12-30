import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { CaseStatus } from '@/lib/codes'
import { groupOf, RequestListView, type RequestRow } from './RequestListView'

const row = (project: string, status: CaseStatus, dueDate: string | null, changedOn: string): RequestRow => ({
  id: project,
  project,
  service: 'Compute',
  team: null,
  status,
  dueDate,
  changedOn,
  sentOn: dueDate && '2026-05-20',
  turn: null,
  onOpen: () => {},
})
afterEach(cleanup)

it('회신을 기다리는 것을 기한 순으로, 나머지는 최근에 바뀐 순으로 보여 준다', () => {
  const rows = [
    row('closed-old-due', 'closed', '2026-05-10', '2026-05-11'),
    row('draft-new', 'drafting', null, '2026-06-03'),
    row('due-later', 'delivered', '2026-06-10', '2026-06-03'),
    row('due-passed', 'in_progress', '2026-06-01', '2026-05-27'),
  ]
  render(<RequestListView today="2026-06-03" rows={rows} group="all" onChange={() => {}} />)
  const shown = within(screen.getByRole('table')).getAllByRole('button').map((link) => link.textContent)
  expect(shown.map((name) => name!.split(' ')[0])).toEqual(['due-passed', 'due-later', 'draft-new', 'closed-old-due'])
})

it('주소에 적힌 묶음이나 상태로 연다', () => {
  expect(groupOf('waiting', null)).toBe('waiting')
  expect(groupOf(null, 'rejected')).toBe('writing')
  expect(groupOf(null, null)).toBe('all')
  expect(groupOf('없는 묶음', null)).toBe('all')
})

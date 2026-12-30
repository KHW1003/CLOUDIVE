/** S-06 요청서 목록 (담당 채은) */
import { useNavigate, useSearchParams } from 'react-router'
import type { Schema } from '@/api/client'
import { QueryView } from '@/components/PageState'
import { useMe } from '@/features/auth/useMe'
import { ROLE, type Role } from '@/lib/codes'
import { groupOf, RequestListView, type RequestRow } from './RequestListView'
import { whoseTurn } from './toRequest'
import { useRequestList } from './useRequest'

type Row = Schema['RequestRowOut']

const toRow = (row: Row, role: Role | undefined): RequestRow => {
  const who = whoseTurn(row.status)
  return {
    id: String(row.id),
    status: row.status,
    project: row.project_id,
    service: row.service,
    team: row.team.name,
    turn: who && { label: who === role ? '내 차례' : `${ROLE[who]} 차례`, mine: who === role },
    sentOn: row.delivered_date,
    dueDate: row.due_date,
    changedOn: row.updated_date,
  }
}

export function RequestListPage() {
  const navigate = useNavigate()
  const me = useMe().data
  // 홈에서 /requests?status=rejected 처럼 들어온다
  const [search, setSearch] = useSearchParams()
  const list = useRequestList({ sort: 'due' })
  return (
    <QueryView query={list}>
      {(rows) => (
        <RequestListView
          today={me?.app.base_date ?? ''}
          rows={rows.map((row) => ({
            ...toRow(row, me?.user.role),
            onOpen: () => void navigate(`/requests/${row.id}`),
          }))}
          group={groupOf(search.get('group'), search.get('status'))}
          onChange={(group) => setSearch(group === 'all' ? {} : { group }, { replace: true })}
        />
      )}
    </QueryView>
  )
}

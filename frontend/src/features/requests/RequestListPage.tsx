/** S-06 요청서 목록 (담당 채은) */
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router'
import { api, take, type Schema } from '@/api/client'
import { QueryView } from '@/components/PageState'
import { useMe } from '@/features/auth/useMe'
import { ROLE, type Role } from '@/lib/codes'
import { groupOf, RequestListView, type RequestRow } from './RequestListView'
import { whoseTurn } from './toRequest'

type Row = Schema['RequestRowOut']
const SIZE = 100

/** 상태별 건수를 화면이 세므로 모두 부른다 */
async function readAll() {
  const items: Row[] = []
  for (let page = 1; ; page++) {
    const part = await take(
      api.GET('/api/requests', { params: { query: { sort: 'due', page, size: SIZE } } }),
    )
    items.push(...part.items)
    if (part.items.length < SIZE || items.length >= part.total) return items
  }
}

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
  const list = useQuery({ queryKey: ['requests', 'list', 'due'], queryFn: readAll })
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

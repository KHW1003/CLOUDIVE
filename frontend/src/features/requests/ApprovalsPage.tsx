/** S-07 승인함 (담당 채은) */
import { QueryView } from '@/components/PageState'
import { useMe } from '@/features/auth/useMe'
import { ApprovalsView } from './ApprovalsView'
import { ApprovalListView } from './SheetListView'
import { toHistory, toPeople, toRequest, type RequestData } from './toRequest'
import { useChosen } from './useChosen'
import { useAct, useEvents, useRequest, useRequestList } from './useRequest'

export function ApprovalsPage() {
  const { id, choose, clear } = useChosen()
  return id === null ? <List onOpen={choose} /> : <One key={id} id={id} onList={clear} />
}

function List({ onOpen }: { onOpen: (id: number) => void }) {
  const today = useMe().data?.app.base_date ?? ''
  const list = useRequestList({ sort: 'oldest', status: 'approval_wait,author_check' })
  return (
    <QueryView query={list}>
      {(rows) => <ApprovalListView today={today} rows={rows} onOpen={(row) => onOpen(row.id)} />}
    </QueryView>
  )
}

function One({ id, onList }: { id: number; onList: () => void }) {
  return (
    <QueryView query={useRequest(id)}>
      {(data) => <Sheet data={data} onList={onList} />}
    </QueryView>
  )
}

function Sheet({ data, onList }: { data: RequestData; onList: () => void }) {
  const events = useEvents(data.case_id)
  const act = useAct(data)
  return (
    <ApprovalsView
      request={toRequest(data)}
      status={data.status}
      people={toPeople(data)}
      history={toHistory(events.data?.items ?? [])}
      allowed={data.allowed_actions}
      pending={act.isPending}
      onList={onList}
      onApprove={() =>
        act.mutate({ action: 'approve', done: `승인했습니다. ${data.team.name}에 전달했습니다.` })
      }
      onReject={(reason) =>
        act.mutate({ action: 'reject', reason, done: '작성자에게 반려 이유를 전했습니다.' })
      }
    />
  )
}

/** S-08 받은 요청서 (담당 채은) */
import { useState } from 'react'
import { QueryView } from '@/components/PageState'
import { UnsavedGuard } from '@/components/UnsavedGuard'
import { useMe } from '@/features/auth/useMe'
import { InboxView } from './InboxView'
import { InboxListView } from './SheetListView'
import { toAnswer, toPeople, toRequest, type RequestData } from './toRequest'
import { useChosen } from './useChosen'
import { useAct, useRequest, useRequestList } from './useRequest'

export function InboxPage() {
  const { id, choose, clear } = useChosen()
  return id === null ? <List onOpen={choose} /> : <One key={id} id={id} onList={clear} />
}

function List({ onOpen }: { onOpen: (id: number) => void }) {
  const today = useMe().data?.app.base_date ?? ''
  return (
    <QueryView query={useRequestList({ sort: 'due' })}>
      {(rows) => <InboxListView today={today} rows={rows} onOpen={(row) => onOpen(row.id)} />}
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
  const today = useMe().data?.app.base_date ?? undefined
  const act = useAct(data)
  const [dirty, setDirty] = useState(false)
  const canReply = data.allowed_actions.includes('unable')
  return (
    <>
      <UnsavedGuard dirty={dirty && canReply} />
      <InboxView
        request={toRequest(data)}
        status={data.status}
        people={toPeople(data)}
        today={today}
        sent={toAnswer(data)}
        pending={act.isPending}
        onDirty={setDirty}
        // 회신을 쓰는 동안에는 버튼 대신 뒤로 가기와 메뉴를 쓴다
        onList={canReply ? undefined : onList}
        onStart={() => act.mutate({ action: 'start', done: '처리를 시작했습니다.' })}
        onDone={(reason) =>
          act.mutate({ action: 'complete', reason, done: '작성자에게 회신했습니다.' })
        }
        onUnable={(reason) =>
          act.mutate({ action: 'unable', reason, done: '작성자에게 회신했습니다.' })
        }
      />
    </>
  )
}

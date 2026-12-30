/** S-06 요청서 쓰기와 보기 (담당 채은) */
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api, take } from '@/api/client'
import { Empty, QueryView } from '@/components/PageState'
import { showToast } from '@/components/toastStore'
import { UnsavedGuard } from '@/components/UnsavedGuard'
import { useMe } from '@/features/auth/useMe'
import type { Draft } from './RequestForm'
import { RequestView } from './RequestView'
import { toAnswer, toHistory, toPeople, toRequest, toVersions, type RequestData } from './toRequest'
import { useAct, useEvents, useRefresh, useRequest, useWrite } from './useRequest'

export function RequestPage() {
  const id = Number(useParams().requestId)
  if (!Number.isInteger(id)) return <Empty reason="삭제되었거나 없는 항목입니다." />
  // 새로 요청해서 다른 요청서로 옮기면 쓰던 글도 새로 시작한다
  return <OneRequest key={id} id={id} />
}

function OneRequest({ id }: { id: number }) {
  return <QueryView query={useRequest(id)}>{(data) => <Sheet data={data} />}</QueryView>
}

function Sheet({ data }: { data: RequestData }) {
  const navigate = useNavigate()
  const today = useMe().data?.app.base_date ?? undefined
  const events = useEvents(data.case_id)
  const act = useAct(data)
  const write = useWrite(data)
  const again = useAgain(data)

  const saved = toRequest(data)
  /** 아직 저장하지 않은 글. 고친 것이 없으면 null 이다 */
  const [draft, setDraft] = useState<Draft | null>(null)
  const canWrite = data.allowed_actions.includes('save')
  const dirty =
    canWrite &&
    draft !== null &&
    (['cause', 'task', 'actual', 'dueDays'] as const).some((key) => draft[key] !== saved[key])
  const request = canWrite && draft ? { ...saved, ...draft } : saved

  const send = (submit: boolean) => {
    if (!dirty && !submit) return showToast('고친 곳이 없습니다.')
    write.mutate(
      {
        submit,
        body: dirty
          ? {
              cause_text: request.cause,
              action_text: request.task,
              actual_reason: request.actual?.trim() || null,
              due_days: request.dueDays,
            }
          : undefined,
      },
      { onSuccess: () => setDraft(null) },
    )
  }

  return (
    <>
      <UnsavedGuard dirty={dirty} />
      <RequestView
        request={request}
        status={data.status}
        people={toPeople(data)}
        history={toHistory(events.data?.items ?? [])}
        versions={toVersions(data)}
        answer={toAnswer(data)}
        oddNumbers={data.number_warnings}
        allowed={data.allowed_actions}
        today={today}
        pending={act.isPending || write.isPending || again.isPending}
        onChange={setDraft}
        onSave={() => send(false)}
        onSubmit={() => send(true)}
        onTakeBack={() => act.mutate({ action: 'withdraw', done: '거둬들였습니다.' })}
        onAgree={() =>
          act.mutate({ action: 'agree', done: '동의했습니다. 승인자에게 알렸습니다.' })
        }
        onRewrite={() => act.mutate({ action: 'revise' })}
        onAgain={() => again.mutate()}
        onClose={() => act.mutate({ action: 'close', done: '이 건을 마쳤습니다.' })}
        onCancel={(reason) =>
          act.mutate({ action: 'cancel', reason, done: '요청서를 취소했습니다.' })
        }
        onReassign={() =>
          act.mutate({ action: 'reassign', done: '관리자에게 확인 부서 지정을 요청했습니다.' })
        }
        onCase={() => void navigate(`/cases/${data.case_id}`)}
        onHome={() => void navigate('/')}
      />
    </>
  )
}

/** 지금 기준일의 숫자로 새 요청서를 만들고 그 화면으로 옮긴다 (F-06-10) */
function useAgain({ case_id, version }: RequestData) {
  const navigate = useNavigate()
  const refresh = useRefresh()
  return useMutation({
    mutationFn: () =>
      take(
        api.POST('/api/cases/{case_id}/requests', {
          params: { path: { case_id } },
          body: { version },
        }),
      ),
    onSuccess: ({ request_id }) => {
      refresh()
      void navigate(request_id === null ? `/cases/${case_id}` : `/requests/${request_id}`)
    },
  })
}

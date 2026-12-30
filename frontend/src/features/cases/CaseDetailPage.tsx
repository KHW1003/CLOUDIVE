/** S-05 건 상세 (담당 세환) */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api, take, type Schema } from '@/api/client'
import { Empty, QueryView } from '@/components/PageState'
import { showToast } from '@/components/toastStore'
import { History } from '@/features/requests/parts'
import { toHistory } from '@/features/requests/toRequest'
import { useEvents, useRefresh } from '@/features/requests/useRequest'
import { CaseView } from './CaseView'

type CaseData = Schema['CaseOut']

const RESULT_LATER = '조사 결과를 보여 주는 기능을 준비하고 있습니다.'
/** 조사 상태마다 결과 자리에 적는 말 (기능 명세서 F-05-02) */
const INVESTIGATION_NOTE: Record<CaseData['investigation']['status'], string> = {
  none: '아직 조사하지 않았습니다.',
  running: '조사하고 있습니다. 최대 1분이 걸립니다.',
  failed: '조사하지 못했습니다. 다시 조사하거나 직접 써 주십시오.',
  disabled: 'AI를 사용하지 않는 상태입니다.',
  // 원인 조사를 만들 때 결과로 바꾼다
  done: RESULT_LATER,
  held: RESULT_LATER,
}

const caseKey = (id: number) => ['cases', id]
const target = (id: number) => ({ params: { path: { case_id: id } } })

export function CaseDetailPage() {
  const id = Number(useParams().caseId)
  if (!Number.isInteger(id)) return <Empty reason="삭제되었거나 없는 항목입니다." />
  return <OneCase key={id} id={id} />
}

function OneCase({ id }: { id: number }) {
  const found = useQuery({
    queryKey: caseKey(id),
    queryFn: () => take(api.GET('/api/cases/{case_id}', target(id))),
  })
  return <QueryView query={found}>{(data) => <CaseDetail data={data} />}</QueryView>
}

function CaseDetail({ data }: { data: CaseData }) {
  const navigate = useNavigate()
  const { numbers, criteria, status, current_request_id: requestId } = data
  const can = (action: string) => data.allowed_actions.includes(action)
  useOpen(data.id, can('open'))
  const write = useWriteRequest(data)
  const events = useEvents(data.id)

  const { expected_cost, expected_low, expected_high, usage_ratio, cost_ratio } = numbers
  // 볼 수만 있는 사람에게는 목록으로 돌아가는 버튼을 준다
  const onlyLooks =
    data.allowed_actions.length === 0 && (status === 'new' || status === 'checked')
  return (
    <CaseView
      finding={{
        project: data.project_id,
        service: data.service,
        team: data.team?.name ?? null,
        grade: data.grade,
        recent: numbers.recent_cost,
        average: numbers.baseline_cost,
        change: numbers.increase_amount,
        rate: numbers.increase_rate,
        share: numbers.share,
      }}
      kind={data.kind}
      falling={data.is_declining}
      days={data.trend}
      since={data.increased_since ?? undefined}
      expected={
        expected_cost !== null && expected_low !== null && expected_high !== null
          ? { cost: expected_cost, low: expected_low, high: expected_high }
          : undefined
      }
      criteria={
        criteria
          ? { rate: criteria.rate, share: criteria.share, limit: criteria.cost_limit }
          : undefined
      }
      ratios={
        usage_ratio !== null && cost_ratio !== null
          ? { usage: usage_ratio, cost: cost_ratio }
          : undefined
      }
      resources={data.resource_count ?? undefined}
      shares={data.shares.map((share) => ({
        team: share.team?.name ?? null,
        change: share.increase_amount,
      }))}
      investigationNote={INVESTIGATION_NOTE[data.investigation.status]}
      status={status}
      foundOn={data.found_date}
      history={events.data && <History items={toHistory(events.data.items)} />}
      pending={write.isPending}
      // 이상 아님으로 닫기(onDismiss)는 /api/cases/{id}/dismiss 가 올라온 다음에 잇는다
      onWrite={can('write_request') ? () => write.mutate() : undefined}
      onRequest={requestId === null ? undefined : () => void navigate(`/requests/${requestId}`)}
      onAssign={can('set_team') ? () => void navigate(`/tags?id=${data.id}`) : undefined}
      onHome={() => void navigate('/')}
      onList={onlyLooks ? () => void navigate('/cases') : undefined}
    />
  )
}

/** 작성자가 열면 한 번 남긴다. 확인 전이면 확인함이 되고 재알림이 멈춘다 (F-05-01) */
function useOpen(id: number, needed: boolean) {
  const client = useQueryClient()
  const refresh = useRefresh()
  const { mutate } = useMutation({
    mutationFn: () => take(api.POST('/api/cases/{case_id}/open', target(id))),
    onSuccess: (data) => {
      client.setQueryData(caseKey(id), data)
      refresh()
    },
  })
  useEffect(() => {
    if (needed) mutate()
  }, [needed, mutate])
}

/** 확인 부서가 정해졌으면 새 요청서로 가고, 미정이면 관리자에게 지정을 요청한다 (F-05-04) */
function useWriteRequest({ id, version }: CaseData) {
  const navigate = useNavigate()
  const refresh = useRefresh()
  return useMutation({
    mutationFn: () =>
      take(api.POST('/api/cases/{case_id}/requests', { ...target(id), body: { version } })),
    onSuccess: ({ request_id }) => {
      refresh()
      if (request_id === null) showToast('확인 부서를 지정해야 합니다. 관리자에게 알렸습니다.')
      else void navigate(`/requests/${request_id}`)
    },
  })
}

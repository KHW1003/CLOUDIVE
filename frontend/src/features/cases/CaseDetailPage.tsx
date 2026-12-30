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
import { monthDay } from '@/lib/format'
import { CaseView } from './CaseView'
import { toInvestigation } from './toInvestigation'

type CaseData = Schema['CaseOut']

type Investigated = CaseData['investigation']

/** 조사 상태마다 적는 말 (기능 명세서 F-05-02) */
const INVESTIGATION_NOTE: Record<Investigated['status'], string> = {
  none: '아직 조사하지 않았습니다.',
  running: '조사하고 있습니다. 최대 1분이 걸립니다.',
  failed: '조사하지 못했습니다. 다시 조사하거나 직접 써 주십시오.',
  disabled: 'AI를 사용하지 않는 상태입니다.',
  done: '',
  held: '근거가 부족해 판단을 보류했습니다.',
}
/** 조사가 끝났는지 묻는 간격(밀리초) */
const ASK_AGAIN = 3000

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
  const { numbers, criteria, status, investigation, current_request_id: requestId } = data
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
      investigation={toInvestigation(investigation, data.resource_count)}
      investigationNote={INVESTIGATION_NOTE[investigation.status]}
      status={status}
      foundOn={data.found_date}
      history={
        <>
          <InvestigationBox id={data.id} result={investigation} canStart={can('investigate')} />
          {events.data && <History items={toHistory(events.data.items)} />}
        </>
      }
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

/** 조사 중일 때만 그린다. 3초마다 묻고, 끝나면 건을 다시 불러온다 */
function WaitForResult({ id }: { id: number }) {
  const refresh = useRefresh()
  const { data } = useQuery({
    queryKey: [...caseKey(id), 'investigation'],
    queryFn: () => take(api.GET('/api/cases/{case_id}/investigations/latest', target(id))),
    refetchInterval: ASK_AGAIN,
    // 다시 조사할 때 앞의 결과를 끝난 것으로 보지 않게 남기지 않는다
    gcTime: 0,
  })
  const isOver = data !== undefined && data.status !== 'running'
  useEffect(() => {
    if (isOver) refresh()
    // refresh 는 그릴 때마다 새로 만들어진다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOver])
  return null
}

/** 조사를 시작하는 버튼과, 판단을 보류했을 때 확인할 점 (F-05-02, F-05-03) */
function InvestigationBox({ id, result, canStart }: {
  id: number
  result: Investigated
  canStart: boolean
}) {
  const client = useQueryClient()
  const start = useMutation({
    mutationFn: () => take(api.POST('/api/cases/{case_id}/investigations', target(id))),
    onSettled: () => client.invalidateQueries({ queryKey: caseKey(id) }),
  })
  const { status, summary, check_points: points, base_date: day } = result
  const isRunning = status === 'running' || start.isPending
  const hasResult = (status === 'done' || status === 'held') && !isRunning
  if (!canStart && !hasResult && !isRunning) return null
  return (
    <section>
      <h2>원인 조사</h2>
      {status === 'running' && <WaitForResult id={id} />}
      <p role="status">
        {/* 날이 지나면 위의 숫자는 바뀌고 조사 결과는 그대로다 */}
        {hasResult && day && `${monthDay(day)}까지의 비용으로 조사했습니다. `}
        {INVESTIGATION_NOTE[isRunning ? 'running' : status]}
      </p>
      {status === 'held' && hasResult && (
        <>
          {summary && <p>{summary}</p>}
          <h3>확인할 점</h3>
          <ol className="ask">
            {points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ol>
        </>
      )}
      {(canStart || isRunning) && (
        <p className="acts">
          <button
            type="button"
            className="small-button"
            disabled={isRunning}
            onClick={() => start.mutate()}
          >
            {status === 'none' ? '원인 조사' : '다시 조사'}
          </button>
        </p>
      )}
    </section>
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

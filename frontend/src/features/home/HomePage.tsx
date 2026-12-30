/** S-02 홈 (담당 세환). 역할에 맞는 할 일을 모아 주는 /api/home 이 생기면 그 값으로 바꾼다 */
import { useQueries } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { api, take, type Schema } from '@/api/client'
import { Button } from '@/components/Button'
import type { Rules, RuleSpot } from '@/components/charts/RuleChart'
import { Empty, QueryView } from '@/components/PageState'
import { useMe, type Me } from '@/features/auth/useMe'
import { whose } from '@/features/cases/turn'
import { CityStage } from '@/features/city/CityStage'
import { average, caseAt, toCityDay, useDaily, useOpenCases, useWeek, useWeeks } from '@/features/city/live'
import { PlaceDetail } from '@/features/city/PlaceDetail'
import { useRequestList } from '@/features/requests/useRequest'
import { teamName } from '@/lib/cost'
import { monthDay } from '@/lib/format'
import { HomeView, type HomeItem } from './HomeView'
import { TeamHomeView } from './TeamHomeView'

type CaseData = Schema['CaseOut']
type Case = Schema['CaseItem']

/** 먼저 볼 비용의 수 (F-02-02) */
const FIRST = 3
const LINE_DAYS = 14

export function HomePage() {
  return (
    <QueryView query={useMe()}>
      {(me) =>
        !me ? null : !me.app.base_date ? (
          <Empty reason="아직 적재한 데이터가 없습니다." />
        ) : me.user.role === 'receiver' ? (
          <TeamHome user={me.user} baseDate={me.app.base_date} />
        ) : (
          <Home role={me.user.role} baseDate={me.app.base_date} />
        )
      }
    </QueryView>
  )
}

const caseQuery = (id: number) => ({
  queryKey: ['cases', id],
  queryFn: () => take(api.GET('/api/cases/{case_id}', { params: { path: { case_id: id } } })),
})

/** 탐지가 계산한 숫자로만 쓴다. AI가 쓴 이유는 조사 결과가 생긴 다음에 넣는다 */
function whyOf(data: CaseData) {
  if (!data.team) return '확인 부서를 먼저 지정해야 합니다.'
  const { resource_count: count, increased_since: since } = data
  if (count && count.after > count.before)
    return `리소스가 ${count.before}개에서 ${count.after}개로 늘었습니다.`
  return since ? `${monthDay(since)}부터 늘었습니다.` : ''
}

function Home({ role, baseDate }: { role: Me['user']['role']; baseDate: string }) {
  const daily = useDaily()
  const cases = useOpenCases()
  return (
    <QueryView query={daily}>
      {({ first_date: firstDate }) => (
        <QueryView query={cases}>
          {({ items, total }) =>
            firstDate ? (
              <CityHome {...{ role, baseDate, firstDate, total }} cases={items} />
            ) : (
              <Empty reason="아직 적재한 데이터가 없습니다." />
            )
          }
        </QueryView>
      )}
    </QueryView>
  )
}

type CityHomeProps = {
  role: Me['user']['role']
  baseDate: string
  firstDate: string
  cases: Case[]
  total: number
}

function CityHome({ role, baseDate, firstDate, cases, total }: CityHomeProps) {
  const navigate = useNavigate()
  const [picked, setPicked] = useState<string | null>(null)
  const { last, before } = useWeeks(baseDate, firstDate)
  const top = cases.slice(0, FIRST)
  // 주의 기준은 주의 건에만 들어 있다. 먼저 볼 건에 없으면 하나 더 읽는다
  const caution = cases.find((one) => one.grade === 'caution')
  const read = caution && !top.includes(caution) ? [...top, caution] : top
  const details = useQueries({ queries: read.map((one) => caseQuery(one.id)) }).map(
    (query) => query.data,
  )
  const openCase = (id: number) => void navigate(`/cases/${id}`)

  const items = top.map((one, n): HomeItem => {
    const data = details[n]
    return {
      project: one.project_id,
      service: one.service,
      team: one.team?.name ?? null,
      grade: one.grade,
      recent: one.recent_cost,
      average: data?.numbers.baseline_cost ?? null,
      change: one.increase_amount,
      rate: one.increase_rate,
      why: data ? whyOf(data) : '',
      cause: null,
      status: one.status,
      days: data?.trend.slice(-LINE_DAYS) ?? [],
      turn: whose(one.status, role),
      onOpen: () => openCase(one.id),
    }
  })
  const rules: Partial<Rules> = {}
  for (const data of details)
    if (data?.criteria) rules[data.grade] = { rate: data.criteria.rate, share: data.criteria.share }

  const first = cases[0]
  const noTeam = cases.some((one) => one.status === 'team_wait')
  const waiting = cases.some((one) => one.status === 'approval_wait')
  const go = (label: string, onClick: () => void) => (
    <Button primary onClick={onClick}>
      {label}
    </Button>
  )
  const action =
    role === 'writer' && first
      ? go('원인 보기', () => openCase(first.id))
      : role === 'approver' && waiting
        ? go('승인할 요청서 보기', () => void navigate('/approvals'))
        : role === 'admin' && noTeam
          ? go('확인 부서 지정하기', () => void navigate('/tags'))
          : undefined

  return (
    <QueryView query={last}>
      {(week) => {
        const days = [...before, week].map((one) => toCityDay(one, cases))
        const places = days.at(-1)!.places
        if (!places.length) return <Empty reason="최근 7일에 쓴 비용이 없습니다." />
        const grown = places.reduce((sum, at) => sum + Math.max(0, at.recent - at.average), 0)
        const spots = places.flatMap((at): RuleSpot[] =>
          at.average > 0
            ? [
                {
                  id: at.id,
                  name: `${at.project} ${at.service}`,
                  side: teamName(at.team),
                  rate: at.recent / at.average - 1,
                  share: grown > 0 ? (at.recent - at.average) / grown : 0,
                  grade: at.grade,
                },
              ]
            : [],
        )
        const place = places.find((at) => at.id === picked)
        const found = place && caseAt(cases, place)
        const city = (headline: ReactNode) => (
          <CityStage
            days={days}
            picked={place ? picked : null}
            onPick={setPicked}
            detail={
              place && (
                <PlaceDetail
                  usage={{
                    ...place,
                    since: details.find((one) => one?.id === found?.id)?.increased_since ?? null,
                  }}
                  onClose={() => setPicked(null)}
                  action={found && go('원인 보기', () => openCase(found.id))}
                />
              )
            }
          >
            {headline}
          </CityStage>
        )
        return (
          <HomeView
            items={items}
            total={total}
            spots={spots}
            rules={rules}
            action={action}
            city={city}
            onList={total > items.length ? () => void navigate('/cases') : undefined}
          />
        )
      }}
    </QueryView>
  )
}

/** 받는 팀은 우리 팀의 비용과 할 일만 본다 (F-09-03) */
function TeamHome({ user, baseDate }: { user: Me['user']; baseDate: string }) {
  const navigate = useNavigate()
  const daily = useDaily()
  const week = useWeek(baseDate)
  const requests = useRequestList({ sort: 'due' })
  const { team } = user
  if (!team) return <Empty reason="속한 팀이 없습니다. 관리자에게 알려 주십시오." />
  const count = (status: string) =>
    requests.data?.filter((request) => request.status === status).length ?? 0
  const inbox = () => void navigate('/inbox')
  return (
    <QueryView query={daily}>
      {({ trend }) => (
        <QueryView query={week}>
          {({ teams }) => {
            const own = teams.find((row) => row.team?.id === team.id)
            const days = trend.flatMap(({ date, teams: costs }) => {
              const cost = costs.find((row) => row.team_id === team.id)?.cost
              return cost == null ? [] : [{ date, cost }]
            })
            if (!own || !days.length) return <Empty reason="우리 팀이 쓴 비용이 없습니다." />
            const [recent, usual] = [own.cost ?? 0, average(own.previous)]
            return (
              <TeamHomeView
                team={team.name}
                baseDate={baseDate}
                week={{
                  recent,
                  average: usual,
                  change: recent - usual,
                  rate: usual > 0 ? recent / usual - 1 : null,
                }}
                days={days}
                slices={(own.children ?? [])
                  .filter((place) => (place.cost ?? 0) > 0)
                  .map((place) => {
                    const before = average(place.previous)
                    return {
                      id: `${place.project_id}/${place.service}`,
                      name: `${place.project_id} ${place.service}`,
                      value: place.cost!,
                      change: before > 0 ? place.cost! / before - 1 : undefined,
                    }
                  })}
                todos={[
                  { name: '새로 받은 요청서', count: count('delivered'), onOpen: inbox },
                  { name: '처리 중인 요청서', count: count('in_progress'), onOpen: inbox },
                ]}
              />
            )
          }}
        </QueryView>
      )}
    </QueryView>
  )
}

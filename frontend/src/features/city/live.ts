/** 서버의 비용을 비용 도시의 날짜와 건물로 바꾼다. /api/city 가 생기면 그 응답 하나로 바꾼다 */
import { useQueries, useQuery } from '@tanstack/react-query'
import { api, take, type Schema } from '@/api/client'
import type { Grade } from '@/lib/codes'
import { addDays } from '@/lib/date'
import type { CityDay } from './CityStage'

type Compare = Schema['CompareOut']
type Case = Schema['CaseItem']

/** 날짜를 넘겨 볼 수 있는 날수 */
const DAYS = 14
/** 최근 7일을 그 앞 4주의 한 주 평균과 견준다 */
const WEEKS = 4
const PAST = WEEKS * 7
const RECENT = 7

export const useDaily = (enabled = true) =>
  useQuery({
    queryKey: ['costs', 'daily', undefined],
    queryFn: () => take(api.GET('/api/costs/daily')),
    enabled,
  })

const weekQuery = (date: string, enabled = true) => ({
  queryKey: ['costs', 'week', date],
  queryFn: () =>
    take(
      api.GET('/api/costs/compare', {
        params: {
          query: {
            a_from: addDays(date, 1 - RECENT),
            a_to: date,
            b_from: addDays(date, 1 - RECENT - PAST),
            b_to: addDays(date, -RECENT),
          },
        },
      }),
    ),
  enabled,
})

/** 기준일까지 7일과 지난 4주 */
export const useWeek = (date: string) => useQuery(weekQuery(date))

/** 기준일을 먼저 받고 앞 날짜는 그 뒤에 받는다. 견줄 4주가 모자란 날은 넣지 않는다 */
export function useWeeks(baseDate: string, firstDate: string) {
  const last = useWeek(baseDate)
  const dates = Array.from({ length: DAYS - 1 }, (_, n) => addDays(baseDate, n + 1 - DAYS)).filter(
    (date) => addDays(date, 1 - RECENT - PAST) >= firstDate,
  )
  const before = useQueries({ queries: dates.map((date) => weekQuery(date, last.isSuccess)) })
  // 날짜가 하나씩 끼어들지 않게 모두 온 뒤에 한꺼번에 넣는다
  const ready = before.every((query) => query.isSuccess)
  return { last, before: ready ? before.map((query) => query.data!) : [] }
}

/** 비용이 늘어난, 끝나지 않은 건. 경고 먼저 */
export function useOpenCases() {
  const where = { state: 'open', kind: 'increase', page: 1, size: 100 } as const
  return useQuery({
    queryKey: ['cases', where],
    queryFn: () => take(api.GET('/api/cases', { params: { query: where } })),
  })
}

/** 한 주 평균 */
export const average = (previous: number | null) => (previous ?? 0) / WEEKS

const placeId = (team: string | null, project: string, service: string) =>
  [team ?? '', project, service].join('/')

/** 이 건물에서 끝나지 않은 건. 확인 부서를 나중에 지정했으면 팀 태그가 없는 건물의 건이다 */
export const caseAt = (cases: Case[], place: { project: string; service: string; team: string | null }) => {
  const same = cases.filter(
    (one) => one.project_id === place.project && one.service === place.service,
  )
  return same.find((one) => (one.team?.name ?? null) === place.team) ??
    (place.team === null ? same[0] : undefined)
}

/** 비용이 한 번도 없던 곳은 건물을 세우지 않는다. 등급은 찾은 날부터 붙인다 */
export function toCityDay(week: Compare, cases: Case[]): CityDay {
  const places = week.teams.flatMap((row) =>
    (row.children ?? []).map((place) => {
      const team = row.team?.name ?? null
      const at = { project: place.project_id, service: place.service, team }
      const found = caseAt(cases, at)
      const grade: Grade | null = found && found.found_date <= week.a_to ? found.grade : null
      return {
        ...at,
        id: placeId(team, at.project, at.service),
        recent: place.cost ?? 0,
        average: average(place.previous),
        grade,
      }
    }),
  )
  return { date: week.a_to, places: places.filter((place) => place.recent > 0 || place.average > 0) }
}

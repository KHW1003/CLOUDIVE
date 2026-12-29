/** S-09 비용 조회 (담당 목산) */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api, take, type Schema } from '@/api/client'
import { Empty, QueryView } from '@/components/PageState'
import { useMe } from '@/features/auth/useMe'
import { NO_TAG } from '@/lib/codes'
import { CostsView, type CostGroup, type CostQuery } from './CostsView'

type Daily = Schema['DailyOut']
type Compare = Schema['CompareOut']
type Values = (number | null)[]
type Line = { team: string; places: { project: string; service: string; values: Values }[] | null; values: Values }

const dayValues = (row: Schema['DayCosts']) => [row.cost, row.previous, row.week_ago]
const periodValues = (row: Schema['PeriodCosts']) => [row.cost, row.previous]

/** 하루와 기간의 응답을 같은 모양의 줄로 바꾼다 */
function toLines<Row extends object>(
  teams: (Row & { team: { name: string } | null; children: (Row & { project_id: string; service: string })[] | null })[],
  values: (row: Row) => Values,
): Line[] {
  return teams.map((row) => ({
    team: row.team?.name ?? NO_TAG,
    values: values(row),
    places:
      row.children?.map((place) => ({
        project: place.project_id,
        service: place.service,
        values: values(place),
      })) ?? null,
  }))
}

/** 같은 이름끼리 더해서 비용이 큰 것부터. 받는 팀이 볼 수 없는 자세한 비용은 들어가지 않는다 */
function groupBy(lines: Line[], by: CostGroup) {
  if (by === 'team') return lines.map(({ team, values }) => ({ name: team, values }))
  const groups = new Map<string, Values>()
  for (const place of lines.flatMap((line) => line.places ?? [])) {
    const sum = groups.get(place[by])
    groups.set(
      place[by],
      place.values.map((value, n) => (value === null ? null : value + (sum?.[n] ?? 0))),
    )
  }
  return [...groups]
    .map(([name, values]) => ({ name, values }))
    .sort((a, b) => (b.values[0] ?? 0) - (a.values[0] ?? 0))
}

export function CostsPage() {
  const me = useMe()
  // 날짜를 고르기 전에는 기준일을 따라간다
  const [picked, setPicked] = useState<Omit<CostQuery, 'date'> & { date?: string }>({
    mode: 'day',
    by: 'team',
  })
  const { mode, periods } = picked
  const daily = useQuery({
    queryKey: ['costs', 'daily', picked.date],
    queryFn: () => take(api.GET('/api/costs/daily', { params: { query: { date: picked.date } } })),
    placeholderData: keepPreviousData,
  })
  const compare = useQuery({
    queryKey: ['costs', 'compare', periods],
    queryFn: () =>
      take(
        api.GET('/api/costs/compare', {
          params: {
            query: {
              a_from: periods?.now.from,
              a_to: periods?.now.to,
              b_from: periods?.before.from,
              b_to: periods?.before.to,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
    enabled: mode === 'period',
  })

  const view = (day: Daily, period?: Compare) => {
    const trend = day.trend.filter((one) => one.total !== null)
    if (!day.first_date) return <Empty reason="아직 적재한 데이터가 없습니다." />
    const lines = period ? toLines(period.teams, periodValues) : toLines(day.teams, dayValues)
    const now = { from: period?.a_from ?? day.date, to: period?.a_to ?? day.date }
    const before = { from: period?.b_from ?? day.date, to: period?.b_to ?? day.date }
    return (
      <CostsView
        // 불러오는 동안 앞 날짜의 숫자에 새 날짜가 붙지 않게, 받은 응답의 날짜를 쓴다
        query={{ ...picked, date: day.date }}
        baseDate={day.trend.at(-1)!.date}
        firstDate={day.first_date}
        periods={{ now, before }}
        differentLength={period?.different_length}
        days={trend.map((one) => ({ date: one.date, cost: one.total! }))}
        heat={day.teams
          .filter((row) => trend.length > 0 && row.usual !== null && row.usual > 0)
          .map((row) => ({
            name: row.team?.name ?? NO_TAG,
            usual: row.usual!,
            days: trend.map((one) => ({
              date: one.date,
              cost: one.teams.find((team) => team.team_id === (row.team?.id ?? null))?.cost ?? 0,
            })),
          }))}
        rows={groupBy(lines, picked.by)}
        limited={me.data?.user.role === 'receiver'}
        onChange={setPicked}
      />
    )
  }
  return (
    <QueryView query={daily}>
      {(day) =>
        mode === 'day' ? (
          view(day)
        ) : (
          <QueryView query={compare}>{(period) => view(day, period)}</QueryView>
        )
      }
    </QueryView>
  )
}

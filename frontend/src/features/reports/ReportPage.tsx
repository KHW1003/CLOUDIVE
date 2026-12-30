/** S-13 월간 보고서 (담당 목산) */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api, take, type Schema } from '@/api/client'
import { Empty, QueryView } from '@/components/PageState'
import { useMe } from '@/features/auth/useMe'
import { NO_TAG } from '@/lib/codes'
import { addDays } from '@/lib/date'
import { monthDay } from '@/lib/format'
import { ReportView, type ReportRow } from './ReportView'
import { writeSummary } from './summary'

type Report = Schema['ReportOut']

const toRow = (name: string, row: { cost: number; previous: number | null }): ReportRow => ({
  name,
  values: row.previous === null ? [row.cost] : [row.cost, row.previous],
})
const isMonthEnd = (date: string) => addDays(date, 1).endsWith('-01')

/** 한 달이 다 차지 않았으면 언제부터 언제까지인지 적는다 */
function periodOf({ a_from: from, a_to: to }: Report) {
  const parts = [
    from.endsWith('-01') ? '' : `${monthDay(from)}부터`,
    isMonthEnd(to) ? '' : `${monthDay(to)}까지`,
  ]
  return parts.filter(Boolean).join(' ') || undefined
}

export function ReportPage() {
  const base = useMe().data?.app.base_date
  const [picked, setPicked] = useState<string>()
  // 달을 고르기 전에는 기준일의 달을 보여 준다
  const month = picked ?? base?.slice(0, 7)
  const report = useQuery({
    queryKey: ['reports', month, base],
    queryFn: () => take(api.GET('/api/reports/{month}', { params: { path: { month: month! } } })),
    placeholderData: keepPreviousData,
    enabled: month !== undefined,
  })
  if (base === null) return <Empty reason="아직 적재한 데이터가 없습니다." />
  return (
    <QueryView query={report}>
      {(data) => {
        const shown = data.a_from.slice(0, 7)
        const period = periodOf(data)
        const beforeUntil = data.b_to && !isMonthEnd(data.a_to) ? monthDay(data.b_to) : undefined
        const rows = data.teams.map((row) => toRow(row.team?.name ?? NO_TAG, row))
        return (
          <ReportView
            month={shown}
            period={period}
            beforeUntil={beforeUntil}
            madeOn={data.made_on}
            months={data.months.map((value) => ({
              value,
              label: `${value.slice(0, 4)}년 ${Number(value.slice(5))}월`,
            }))}
            onMonth={setPicked}
            rows={rows}
            services={data.services?.map((row) => toRow(row.service, row))}
            days={data.daily ?? undefined}
            summary={
              data.summary?.text ??
              // 받는 팀에게는 팀별 합계만 보여 준다
              (data.services
                ? writeSummary({
                    now: period ? `${period}의` : `${Number(shown.slice(5))}월`,
                    before: beforeUntil ? `${beforeUntil}까지` : `${Number(data.b_from?.slice(5, 7))}월`,
                    rows,
                    tagged: data.tag_by_cost,
                  })
                : undefined)
            }
            byAi={data.summary !== null}
          />
        )
      }}
    </QueryView>
  )
}

/** S-11 데이터 관리 (담당 목산, 기준일은 해원) */
import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { api, take, type Schema } from '@/api/client'
import { QueryView } from '@/components/PageState'
import { CityStage } from '@/features/city/CityStage'
import { toCityDay, useOpenCases, useWeeks } from '@/features/city/live'
import { PlaceDetail } from '@/features/city/PlaceDetail'
import { DATA_KIND, QUALITY_CHECK, RUN_STATUS } from '@/lib/codes'
import { cost, costChange, dateTime, monthDay } from '@/lib/format'
import { DataView, type CheckedFile, type QualityCheck } from './DataView'

type Status = Schema['StatusOut']

function toFiles({ checks, load }: Status): CheckedFile[] {
  const of = (source: string) => checks.filter((check) => check.source === source)
  const toRow = ({ check_code: code, item_count: count, action }: Schema['CheckOut']): QualityCheck => ({
    name: QUALITY_CHECK[code]?.name ?? code,
    count,
    result: QUALITY_CHECK[code]?.result ?? '',
    kind: action === 'excluded' ? 'cut' : 'ok',
  })
  const file = (title: string, source: string, saved: number): CheckedFile => {
    const cut = of(source).reduce((sum, row) => sum + (row.action === 'excluded' ? row.item_count : 0), 0)
    return {
      title,
      checks: [{ name: '전체 줄', count: saved + cut, result: '', kind: 'ok' }, ...of(source).map(toRow)],
    }
  }
  return [file('원본 파일 점검', 'raw', load.raw_rows), file('일별 파일 점검', 'mart', load.mart_rows)]
}

function toFacts(status: Status) {
  const { load, totals, detection } = status
  const mismatch = status.checks.find((check) => check.check_code === 'cost_mismatch')
  return [
    { label: '데이터', value: DATA_KIND[status.data_kind] },
    { label: '기간', value: `${status.first_date ?? '-'} ~ ${status.last_date}` },
    { label: '마지막 적재', value: dateTime(load.finished_at) },
    ...(load.failed_at
      ? [{ label: '실패한 적재', value: `${dateTime(load.failed_at)}. 이전 데이터를 그대로 씁니다.` }]
      : []),
    { label: '원본 파일 합계 (기준일까지)', value: cost(totals.raw) },
    { label: '일별 파일 합계 (기준일까지)', value: cost(totals.mart) },
    { label: '두 합계의 차이', value: costChange(totals.difference) },
    {
      label: QUALITY_CHECK.cost_mismatch!.name,
      value: mismatch?.item_count ? `${cost(mismatch.item_count)}개, ${QUALITY_CHECK.cost_mismatch!.result}` : '없음',
    },
    {
      label: '마지막 탐지',
      value: detection ? `${monthDay(detection.base_date)}, ${RUN_STATUS[detection.status]}` : '아직 없음',
    },
  ]
}

/** 도시를 그릴 비용이 아직 없으면 글만 보여 준다 */
function DataCity(props: { baseDate: string; firstDate: string | null; headline: ReactNode }) {
  const { baseDate, firstDate, headline } = props
  const [picked, setPicked] = useState<string | null>(null)
  const { last, before } = useWeeks(baseDate, firstDate ?? baseDate)
  const cases = useOpenCases()
  const days = last.data
    ? [...before, last.data].map((week) => toCityDay(week, cases.data?.items ?? []))
    : []
  const place = days.at(-1)?.places.find((at) => at.id === picked)
  if (!days.at(-1)?.places.length)
    return (
      <header className="page-head">
        <div>{headline}</div>
      </header>
    )
  return (
    <CityStage
      days={days}
      picked={place ? picked : null}
      onPick={setPicked}
      detail={
        place && <PlaceDetail usage={{ ...place, since: null }} onClose={() => setPicked(null)} />
      }
    >
      {headline}
    </CityStage>
  )
}

export function DataPage() {
  const navigate = useNavigate()
  const status = useQuery({
    queryKey: ['data', 'status'],
    queryFn: () => take(api.GET('/api/data/status')),
  })
  return (
    <QueryView query={status}>
      {(data) => {
        const noTeam = data.detection?.no_team ?? 0
        return (
          // 다음 날과 되돌리기는 onNextDay, onReset 에 잇는다 (해원)
          <DataView
            baseDate={data.base_date}
            found={data.detection?.found ?? null}
            noTeam={noTeam}
            raised={data.detection?.raised ?? 0}
            failed={data.detection?.status === 'failed'}
            files={toFiles(data)}
            facts={toFacts(data)}
            city={(headline) => (
              <DataCity baseDate={data.base_date} firstDate={data.first_date} headline={headline} />
            )}
            onTags={noTeam > 0 ? () => void navigate('/tags') : undefined}
          />
        )
      }}
    </QueryView>
  )
}

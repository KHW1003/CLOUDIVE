/** S-13 월간 보고서의 모양 */
import { Button } from '@/components/Button'
import { CompareTable } from '@/components/CompareTable'
import { DayLine } from '@/components/charts/DayLine'
import { Donut } from '@/components/charts/Donut'
import { TwoBars } from '@/components/charts/TwoBars'
import { DataTable } from '@/components/DataTable'
import { Decide, Figure } from '@/components/PageHead'
import type { DayCost } from '@/lib/cost'
import { cost, monthDay, rate } from '@/lib/format'

/** 이름마다 [이번 달, 지난달]. 견줄 지난달이 없으면 [이번 달] */
export type ReportRow = { name: string; values: number[] }

type Props = {
  /** 보고서의 달. "2026-05" */
  month: string
  /** 한 달이 다 차지 않았을 때의 기간. 예: "11월 20일까지" */
  period?: string
  /** 지난달을 어디까지 견주는지. 비우면 한 달 모두다. 예: "10월 20일" */
  beforeUntil?: string
  months?: { value: string; label: string }[]
  onMonth?: (value: string) => void
  /** 보고서를 만든 날 */
  madeOn: string
  /** 받는 팀에게는 팀별 합계만 준다. 하루 비용과 서비스, 요약은 비운다 */
  days?: DayCost[]
  summary?: string
  /** AI가 쓴 요약인지. 아니면 숫자를 넣어 만든 문장이다 */
  byAi?: boolean
  rows: ReportRow[]
  services?: ReportRow[]
  /** 작성자만 요약을 다시 만들 수 있다 */
  onRemake?: () => void
}

export function ReportView(props: Props) {
  const { period, beforeUntil, months, onMonth, madeOn, days, summary, byAi, rows, services, onRemake } = props
  const month = Number(props.month.slice(5))
  const before = month === 1 ? 12 : month - 1
  const total = (at: number) => rows.reduce((sum, row) => sum + (row.values[at] ?? 0), 0)
  const hasBefore = rows.some((row) => row.values.length > 1) && total(1) > 0
  const change = total(0) / total(1) - 1
  // 이번 달이 끝나지 않았으면 두 달 모두 며칠까지인지 적는다
  const now = (beforeUntil && period) || `${month}월`
  const against = beforeUntil ? `${beforeUntil}까지` : `${before}월`

  return (
    <>
      <article className="report-paper">
        <header className="page-head two" data-theme="dark">
          <div>
            <div className="report-meta">
              <p className="note">{month}월 비용 보고서, <span>{period ?? `${monthDay(madeOn)}에 만듦`}</span></p>
              {months && months.length > 0 && onMonth && (
                <label className="report-month">
                  달 고르기
                  <select
                    value={props.month}
                    onChange={(event) => onMonth(event.target.value)}
                  >
                    {months.map(({ value, label }) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <p className="big">{cost(total(0))}</p>
            <h1>
              {hasBefore
                ? `${against}보다 ${rate(Math.abs(change))} ${change < 0 ? '적습니다' : '많습니다'}.`
                : `${before}월의 기록이 모자라 견줄 수 없습니다.`}
            </h1>
          </div>
          {hasBefore && (
            <Figure title="두 달의 비용">
              <TwoBars
                label="두 달의 비용"
                before={{ name: against, value: total(1) }}
                now={{ name: now, value: total(0) }}
              />
            </Figure>
          )}
          {days && days.length > 0 && <Facts days={days} rows={rows} />}
          {summary && (
            <div className="report-summary">
              <p className="lead">{summary}</p>
              {byAi && (
                <p className="note">AI가 쓴 요약입니다. 숫자는 보고서의 값과 같은지 확인했습니다.</p>
              )}
            </div>
          )}
        </header>
        <Costs title="팀별 비용" name="팀" rows={rows} {...{ now, against, hasBefore }} />
        <div className="split even">
          <Figure title={`${month}월 비용을 어디에 썼나`}>
            <Donut
              label="팀별 비용"
              changeLabel="지난달 대비"
              slices={rows.map(({ name, values }) => ({
                id: name,
                name,
                value: values[0]!,
                change: hasBefore && values[1]! > 0 ? values[0]! / values[1]! - 1 : undefined,
              }))}
            />
          </Figure>
          {days && (
            <Figure title={`${month}월의 하루 비용`}>
              <DayLine days={days} labelPeak />
            </Figure>
          )}
        </div>
        {services && (
          <Costs title="서비스별 비용" name="서비스" rows={services} {...{ now, against, hasBefore }} />
        )}
      </article>
      <Decide text="인쇄하면 A4 한 장에 맞춰 나옵니다.">
        {onRemake && <Button onClick={onRemake}>요약 다시 만들기</Button>}
        <Button primary onClick={() => window.print()}>
          인쇄하기
        </Button>
      </Decide>
    </>
  )
}

/** 표지에 적는 세 숫자. 모두 보고서에 있는 값으로 셈한다 */
function Facts({ days, rows }: { days: DayCost[]; rows: ReportRow[] }) {
  const total = days.reduce((sum, day) => sum + day.cost, 0)
  const peak = days.reduce((most, day) => (day.cost > most.cost ? day : most))
  const all = rows.reduce((sum, row) => sum + (row.values[0] ?? 0), 0)
  const untagged = rows.find((row) => row.name === '태그 없음')?.values[0]
  return (
    <dl className="report-facts">
      <div>
        <dt>하루 평균</dt>
        <dd>{cost(total / days.length)}</dd>
      </div>
      <div>
        <dt>가장 많이 쓴 날</dt>
        <dd>
          {monthDay(peak.date)} {cost(peak.cost)}
        </dd>
      </div>
      {untagged !== undefined && all > 0 && (
        <div>
          <dt>태그 없는 비용</dt>
          <dd>{rate(untagged / all)}</dd>
        </div>
      )}
    </dl>
  )
}

type CostsProps = {
  title: string
  name: string
  rows: ReportRow[]
  now: string
  against: string
  hasBefore: boolean
}

function Costs({ title, name, rows, now, against, hasBefore }: CostsProps) {
  return (
    <section>
      <h2>{title}</h2>
      {hasBefore ? (
        <CompareTable
          labels={{
            name,
            barHeading: `${now} 비용 · 세로선은 ${against} 비용`,
            values: [now, against],
            change: '지난달 대비',
          }}
          rows={rows}
        />
      ) : (
        <DataTable
          caption={title}
          rows={rows}
          rowKey={(row) => row.name}
          columns={[
            { label: name, cell: (row) => row.name },
            { label: now, number: true, cell: (row) => cost(row.values[0]) },
          ]}
        />
      )}
    </section>
  )
}

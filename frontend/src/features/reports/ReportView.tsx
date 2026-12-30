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
        <header className="page-head two">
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
          {summary && (
            <div className="report-summary">
              <p className="lead">{summary}</p>
              {byAi && (
                <p className="note">AI가 쓴 요약입니다. 숫자는 보고서의 값과 같은지 확인했습니다.</p>
              )}
            </div>
          )}
        </header>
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
        <Costs title="팀별 비용" name="팀" rows={rows} {...{ now, against, before, hasBefore }} />
        {services && (
          <Costs title="서비스별 비용" name="서비스" rows={services} {...{ now, against, before, hasBefore }} />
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

type CostsProps = {
  title: string
  name: string
  rows: ReportRow[]
  now: string
  against: string
  before: number
  hasBefore: boolean
}

function Costs({ title, name, rows, now, against, before, hasBefore }: CostsProps) {
  return (
    <section>
      <h2>{title}</h2>
      {hasBefore ? (
        <CompareTable
          labels={{
            name,
            compare: (
              <>
                <span className="report-month-context">지난달(</span>
                {before}월<span className="report-month-context">)</span>
              </>
            ),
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

/** S-13 월간 보고서의 모양 */
import { Button } from '@/components/Button'
import { CompareTable } from '@/components/CompareTable'
import { DayLine } from '@/components/charts/DayLine'
import { Donut } from '@/components/charts/Donut'
import { TwoBars } from '@/components/charts/TwoBars'
import { Decide, Figure } from '@/components/PageHead'
import type { DayCost } from '@/lib/cost'
import { cost, monthDay, rate } from '@/lib/format'

type Props = {
  /** 보고서의 달. 5월이면 5 */
  month: number
  months?: { value: string; label: string }[]
  onMonth?: (value: string) => void
  /** 보고서를 만든 날 */
  madeOn: string
  days: DayCost[]
  /** AI가 쓴 요약 */
  summary: string
  /** 팀마다 [이번 달, 지난달] */
  rows: { name: string; values: number[] }[]
  /** 작성자만 요약을 다시 만들 수 있다 */
  onRemake?: () => void
}

export function ReportView({ month, months, onMonth, madeOn, days, summary, rows, onRemake }: Props) {
  const before = month === 1 ? 12 : month - 1
  const total = (at: number) => rows.reduce((sum, row) => sum + row.values[at]!, 0)
  const change = total(0) / total(1) - 1
  const period = days[0]?.date.slice(0, 7)
  const selectedMonth = months?.find(({ value }) => value === period)
    ?? months?.find(({ value, label }) => Number(value) === month || label === `${month}월`)

  return (
    <>
      <article className="report-paper">
        <header className="page-head two">
          <div>
            <div className="report-meta">
              <p className="note">{month}월 비용 보고서, <span>{monthDay(madeOn)}에 만듦</span></p>
              {months && months.length > 0 && onMonth && (
                <label className="report-month">
                  달 고르기
                  <select
                    value={selectedMonth?.value ?? ''}
                    onChange={(event) => onMonth(event.target.value)}
                  >
                    {!selectedMonth && <option value="" disabled>{month}월</option>}
                    {months.map(({ value, label }) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <p className="big">{cost(total(0))}</p>
            <h1>{`${before}월보다 ${rate(Math.abs(change))} ${change < 0 ? '적습니다' : '많습니다'}.`}</h1>
          </div>
          <Figure title="두 달의 비용">
            <TwoBars
              label="두 달의 비용"
              before={{ name: `${before}월`, value: total(1) }}
              now={{ name: `${month}월`, value: total(0) }}
            />
          </Figure>
          <div className="report-summary">
            <p className="lead">{summary}</p>
            <p className="note">AI가 쓴 요약입니다. 숫자는 보고서의 값과 같은지 확인했습니다.</p>
          </div>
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
                change: values[0]! / values[1]! - 1,
              }))}
            />
          </Figure>
          <Figure title={`${month}월의 하루 비용`}>
            <DayLine days={days} labelPeak />
          </Figure>
        </div>
        <section>
          <h2>팀별 비용</h2>
          <CompareTable
            labels={{
              name: '팀',
              compare: (
                <>
                  <span className="report-month-context">지난달(</span>
                  {before}월<span className="report-month-context">)</span>
                </>
              ),
              values: [`${month}월`, `${before}월`],
              change: '지난달 대비',
            }}
            rows={rows}
          />
        </section>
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

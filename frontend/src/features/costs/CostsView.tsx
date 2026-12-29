/** S-09 비용 조회의 모양 */
import { CompareTable } from '@/components/CompareTable'
import { DayBars } from '@/components/charts/DayBars'
import { Donut } from '@/components/charts/Donut'
import { HeatGrid, type HeatRow } from '@/components/charts/HeatGrid'
import { Figure, PageHead } from '@/components/PageHead'
import type { DayCost } from '@/lib/cost'
import { cost, costChange, monthDay, monthDayWeek } from '@/lib/format'

/** 하루 비용, 또는 이번 달과 지난달의 같은 날까지 */
export type CostMode = 'day' | 'period'

const GROUP = { team: '팀', project: '프로젝트', service: '서비스' } as const
export type CostGroup = keyof typeof GROUP

export type CostQuery = { mode: CostMode; by: CostGroup; date: string }

type Props = {
  query: CostQuery
  baseDate: string
  /** 고를 수 있는 첫날 */
  firstDate: string
  /** 위쪽 막대: 최근 4주의 회사 전체 비용 */
  days: DayCost[]
  /** 팀마다 같은 4주의 하루 비용 */
  heat: HeatRow[]
  /** 하루면 [이 날, 전날, 7일 전], 기간이면 [이번 달, 지난달] */
  rows: { name: string; values: number[] }[]
  /** 받는 팀은 다른 팀의 합계만 볼 수 있다 */
  limited?: boolean
  onChange: (query: CostQuery) => void
}

export function CostsView({ query, baseDate, firstDate, days, heat, rows, limited, onChange }: Props) {
  const { mode, by, date } = query
  const day = mode === 'day'
  const total = (at: number) => rows.reduce((sum, row) => sum + row.values[at]!, 0)
  const [now, gap] = [total(0), total(0) - total(1)]
  const more = (row: Props['rows'][number]) => row.values[0]! - row.values[1]!
  const top = rows.toSorted((a, b) => more(b) - more(a))[0]
  const [month, last] = [+baseDate.slice(5, 7), +baseDate.slice(8)]
  const before = month === 1 ? 12 : month - 1
  const change = (part: Partial<CostQuery>) => onChange({ ...query, ...part })

  return (
    <>
      <div className="cost-head">
        <div className="tools cost-filters">
          <div className="seg" role="group" aria-label="보는 방법">
            <button type="button" aria-pressed={day} onClick={() => change({ mode: 'day' })}>
              하루 비용
            </button>
            <button type="button" aria-pressed={!day} onClick={() => change({ mode: 'period' })}>
              기간 비교
            </button>
          </div>
          {day ? (
            <label className="date">
              날짜{' '}
              <input
                type="date"
                min={firstDate}
                max={baseDate}
                value={date}
                onChange={(event) =>
                  event.target.value && event.target.validity.valid
                    ? change({ date: event.target.value })
                    : undefined
                }
              />
            </label>
          ) : (
            <p className="range">
              {month}월 1일~{last}일과 {before}월 1일~{last}일
            </p>
          )}
        </div>
        <PageHead
          metric={day ? `${monthDayWeek(date)} 하루 비용` : `${month}월 1일부터 ${last}일까지 비용`}
          big={cost(now)}
          title={
            `${day ? '전날' : '지난달 같은 날까지'}보다 ${cost(Math.abs(gap))} ` +
            `${gap < 0 ? '적습니다' : '많습니다'}.`
          }
          sub={
            (top && more(top) > 0
              ? `가장 많이 늘어난 곳은 ${top.name}(${costChange(more(top))})입니다.`
              : '늘어난 곳이 없습니다.') + (limited ? ' 다른 팀은 합계만 볼 수 있습니다.' : '')
          }
          figure={
            <Figure title="최근 4주의 회사 전체 하루 비용" note="막대를 누르면 그날 비용을 봅니다.">
              <DayBars
                days={days}
                picked={day ? date : null}
                onPick={(picked) => change({ mode: 'day', date: picked })}
              />
            </Figure>
          }
        />
      </div>
      <div className="split">
        <Figure title="어느 팀이 언제 늘었나">
          <HeatGrid
            rows={heat}
            picked={day ? date : null}
            onPick={(picked) => change({ mode: 'day', date: picked })}
          />
        </Figure>
        <Figure title={`${day ? monthDay(date) : '이번 달'} 비용을 어디에 썼나`}>
          <Donut
            label={`${GROUP[by]}별 비용`}
            slices={rows.map(({ name, values }) => ({ id: name, name, value: values[0]! }))}
          />
        </Figure>
      </div>
      <section>
        <div className="tools cost-groups">
          <h2>{GROUP[by]}별 비용</h2>
          <div className="seg" role="group" aria-label="묶는 기준">
            {(Object.keys(GROUP) as CostGroup[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={by === key}
                onClick={() => change({ by: key })}
              >
                {GROUP[key]}별
              </button>
            ))}
          </div>
        </div>
        <CompareTable
          labels={{
            name: GROUP[by],
            compare: day ? '전날' : '지난달',
            values: day ? ['이 날', '전날', '7일 전'] : ['이번 달', '지난달'],
            change: day ? '전날 대비' : '지난달 대비',
          }}
          rows={rows}
          highlight
        />
      </section>
    </>
  )
}

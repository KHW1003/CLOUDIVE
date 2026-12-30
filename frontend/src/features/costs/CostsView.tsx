/** S-09 비용 조회의 모양 */
import { CompareTable } from '@/components/CompareTable'
import { DayBars } from '@/components/charts/DayBars'
import { Donut } from '@/components/charts/Donut'
import { HeatGrid, type HeatRow } from '@/components/charts/HeatGrid'
import { Figure } from '@/components/PageHead'
import { SidePage } from '@/components/SidePage'
import type { DayCost } from '@/lib/cost'
import { cost, costChange, monthDay, monthDayWeek } from '@/lib/format'

/** 하루 비용, 또는 이번 달과 지난달의 같은 날까지 */
export type CostMode = 'day' | 'period'

const GROUP = { team: '팀', project: '프로젝트', service: '서비스' } as const
export type CostGroup = keyof typeof GROUP

/** 견줄 두 기간의 첫날과 끝날 */
export type Period = { from: string; to: string }
export type Periods = { now: Period; before: Period }

/** periods 를 비우면 이번 달과 지난달의 같은 날까지다 */
export type CostQuery = { mode: CostMode; by: CostGroup; date: string; periods?: Periods }

type Props = {
  query: CostQuery
  baseDate: string
  /** 지금 견주고 있는 두 기간 */
  periods: Periods
  differentLength?: boolean
  /** 고를 수 있는 첫날 */
  firstDate: string
  /** 위쪽 막대: 최근 4주의 회사 전체 비용 */
  days: DayCost[]
  /** 팀마다 같은 4주의 하루 비용 */
  heat: HeatRow[]
  /** 하루면 [이 날, 전날, 7일 전], 기간이면 [이번 달, 지난달]. 그때 기록이 없으면 null */
  rows: { name: string; values: (number | null)[] }[]
  /** 받는 팀은 다른 팀의 합계만 볼 수 있다 */
  limited?: boolean
  onChange: (query: CostQuery) => void
}

const LABELS = {
  month: ['이번 달', '지난달'],
  period: ['고른 기간', '견줄 기간'],
}

export function CostsView(props: Props) {
  const { query, baseDate, periods, differentLength, firstDate, days, heat, limited, onChange } = props
  const { mode, by, date } = query
  const day = mode === 'day'
  const { now: a, before: b } = periods
  const labels = day
    ? [monthDay(date), '전날', '7일 전']
    : LABELS[query.periods ? 'period' : 'month']
  const tableLabels = day
    ? labels
    : [`${monthDay(a.from)}~\n${monthDay(a.to)}`, labels[1]!]
  const heatRows = heat
    .map((row) => ({
      row,
      sum: row.days.reduce((sum, day) => sum + day.cost, 0),
    }))
    .sort((x, y) =>
      Number(x.row.name === '태그 없음') - Number(y.row.name === '태그 없음') ||
      y.sum - x.sum ||
      x.row.name.localeCompare(y.row.name, 'ko')
    )
    .map(({ row }) => row)
  // 기록이 없는 때는 어느 줄이나 null 이다. 0으로 보이지 않게 그 칸을 통째로 뺀다
  const has = labels.map((_, n) => props.rows.some((row) => row.values[n] != null))
  const rows = props.rows.map(({ name, values }) => ({
    name,
    values: values.filter((_, n) => has[n]).map((value) => value ?? 0),
  }))
  const comparable = has[0] && has[1]
  const slices = has[0] ? rows.filter((row) => row.values[0]! > 0) : []
  const total = (at: number) => rows.reduce((sum, row) => sum + row.values[at]!, 0)
  const gap = comparable ? total(0) - total(1) : 0
  const more = (row: (typeof rows)[number]) => row.values[0]! - row.values[1]!
  const top = comparable ? rows.toSorted((x, y) => more(y) - more(x))[0] : undefined
  const change = (part: Partial<CostQuery>) => onChange({ ...query, ...part })

  return (
    <SidePage
      className="cost-page"
          metric={
            day ? `${monthDayWeek(date)} 하루 비용` : `${monthDay(a.from)}부터 ${monthDay(a.to)}까지 비용`
          }
          big={has[0] ? cost(total(0)) : undefined}
          title={
            !has[0]
              ? `이 ${day ? '날짜' : '기간'}에는 기록이 없습니다.`
              : !has[1]
                ? `${labels[1]}에는 기록이 없어 견줄 수 없습니다.`
                : `${labels[1]}${day || query.periods ? '' : ' 같은 날까지'}보다 ${cost(Math.abs(gap))} ` +
                  `${gap < 0 ? '적습니다' : '많습니다'}.`
          }
          sub={[
            !comparable
              ? ''
              : top && more(top) > 0
                ? `가장 많이 늘어난 곳은 ${top.name}(${costChange(more(top))})입니다.`
                : '늘어난 곳이 없습니다.',
            !day && differentLength ? '두 기간의 길이가 다릅니다.' : '',
            limited ? '다른 팀은 합계만 볼 수 있습니다.' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          picture={
            <Figure title="최근 4주의 회사 전체 하루 비용" note="막대를 누르면 그날 비용을 봅니다.">
              <DayBars
                days={days}
                picked={day ? date : null}
                onPick={(picked) => change({ mode: 'day', date: picked })}
              />
            </Figure>
          }
      >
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
            <>
              <PeriodPick
                label={labels[0]!}
                value={a}
                limit={[firstDate, baseDate]}
                onPick={(now) => change({ periods: { ...periods, now } })}
              />
              <PeriodPick
                label={labels[1]!}
                value={b}
                limit={[firstDate, baseDate]}
                onPick={(before) => change({ periods: { ...periods, before } })}
              />
              {query.periods && (
                <button type="button" className="secondary" onClick={() => change({ periods: undefined })}>
                  이번 달로
                </button>
              )}
            </>
          )}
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
        {comparable ? (
          <CompareTable
            labels={{
              name: GROUP[by],
              compare: labels[1]!,
              values: tableLabels.filter((_, n) => has[n]),
              change: `${labels[1]!} 대비`,
            }}
            rows={rows}
            highlight
          />
        ) : (
          <p className="note">견줄 기록이 없습니다.</p>
        )}
      </section>
      <div className="split">
        {heat.length > 0 && (
          <Figure title="어느 팀이 언제 늘었나">
            <HeatGrid
              rows={heatRows}
              picked={day ? date : null}
              onPick={(picked) => change({ mode: 'day', date: picked })}
            />
          </Figure>
        )}
        {slices.length > 0 && (
          <Figure title={`${day ? monthDay(date) : labels[0]} 비용을 어디에 썼나`}>
            <Donut
              label={`${GROUP[by]}별 비용`}
              slices={slices.map(({ name, values }) => ({ id: name, name, value: values[0]! }))}
            />
          </Figure>
        )}
      </div>
    </SidePage>
  )
}

type PickProps = {
  label: string
  value: Period
  limit: [string, string]
  onPick: (period: Period) => void
}

/** 기간의 첫날과 끝날. 첫날이 끝날보다 늦으면 받지 않는다 */
function PeriodPick({ label, value, limit: [first, last], onPick }: PickProps) {
  const input = (key: keyof Period, name: string, min: string, max: string) => (
    <input
      type="date"
      aria-label={`${label} ${name}`}
      min={min}
      max={max}
      value={value[key]}
      onChange={(event) => {
        if (event.target.value && event.target.validity.valid) {
          onPick({ ...value, [key]: event.target.value })
        }
      }}
    />
  )
  return (
    <span className="date" role="group" aria-label={label}>
      {label} {input('from', '첫날', first, value.to)}~{input('to', '끝날', value.from, last)}
    </span>
  )
}

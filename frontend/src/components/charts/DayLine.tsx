/** 하루 비용의 흐름을 보여 주는 선그래프. 평소 선보다 위로 벗어난 만큼을 칠한다 */
import { useState } from 'react'
import type { Grade } from '@/lib/codes'
import type { DayCost } from '@/lib/cost'
import { cost, monthDay, monthDayWeek, rate } from '@/lib/format'
import { across, DayAxis, DayNumbers } from './DayParts'

type Props = {
  /** 오래된 날부터 */
  days: DayCost[]
  /** 평소 하루 비용. 넘기면 선을 긋고 견준다 */
  usual?: number
  /** 늘기 시작한 날. 이날부터 평소를 넘은 만큼을 칠한다 */
  since?: string
  grade?: Grade
  labelPeak?: boolean
}

const NEAR = 0.05
type Spot = [x: number, y: number]
const path = (spots: Spot[]) => `M${spots.map((spot) => spot.join(' ')).join('L')}`

export function DayLine({ days, usual, since, grade = 'warning', labelPeak }: Props) {
  const [at, setAt] = useState<number | null>(null)
  if (!days.length) return null

  const last = days.length - 1
  const highest = Math.max(...days.map((day) => day.cost))
  const marked = labelPeak ? days.findIndex((day) => day.cost === highest) : last
  const max = highest * 1.2 || 1
  const x = (n: number) => (last ? (n / last) * 100 : 50)
  const y = (value: number) => 100 - (value / max) * 100
  const line = days.map((day, n): Spot => [x(n), y(day.cost)])
  const start = days.findIndex((day) => day.date === since)
  const rising = usual && start > 0 ? line.slice(start - 1) : []
  const active = at !== null && days[at] ? at : null
  const index = active ?? marked
  const shown = days[index]!
  const dot = { left: `${x(index)}%`, bottom: `${100 - y(shown.cost)}%` }
  const markedDay = days[marked]!
  const description = labelPeak
    ? `가장 높은 날은 ${monthDay(markedDay.date)} ${cost(markedDay.cost)}`
    : `마지막 날은 ${cost(markedDay.cost)}`

  return (
    <div className="day-line">
      <div
        className="plot"
        role="img"
        aria-label={`${monthDay(days[0]!.date)}부터 ${monthDay(days[last]!.date)}까지 하루 비용. ${description}`}
        onPointerMove={(event) => setAt(Math.round(across(event) * last))}
        onPointerLeave={() => setAt(null)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="under" d={`${path([[0, 100], ...line, [100, 100]])}Z`} />
          {rising.length > 0 && (
            <path
              className={`above ${grade}`}
              d={`${path([
                [rising[0]![0], y(usual!)],
                ...rising.map(([left, top]): Spot => [left, Math.min(top, y(usual!))]),
                [100, y(usual!)],
              ])}Z`}
            />
          )}
          <path className="trend" d={path(line)} />
          {rising.length > 0 && <path className={`trend ${grade}`} d={path(rising)} />}
        </svg>
        {usual && (
          <p className="usual-line" style={{ bottom: `${100 - y(usual)}%` }}>
            <span>평소 하루 {cost(usual)}</span>
          </p>
        )}
        {start > 0 && (
          <p className={`since ${grade}`} style={{ right: `${100 - x(start)}%` }}>
            {monthDay(since!)}부터 늘었습니다
          </p>
        )}
        {active !== null && <i className="cross" style={{ left: dot.left }} />}
        <i className={`dot ${start > 0 && index >= start ? grade : ''}`} style={dot} />
        {active === null ? (
          <b
            className={labelPeak ? 'end peak' : 'end'}
            style={labelPeak ? { ...dot, translate: `${-x(index)}% 0` } : { bottom: dot.bottom }}
          >
            {labelPeak && `${monthDay(shown.date)} `}
            {cost(shown.cost)}
          </b>
        ) : (
          <p className="tip" style={{ ...dot, translate: `${-x(active)}% -12px` }}>
            <b>
              {monthDayWeek(shown.date)} {cost(shown.cost)}
            </b>
            {usual &&
              (shown.cost > usual * (1 + NEAR)
                ? `평소보다 ${rate(shown.cost / usual - 1)} 많음`
                : '평소와 비슷함')}
          </p>
        )}
      </div>
      <DayAxis days={days} />
      <DayNumbers days={days} />
    </div>
  )
}

/** 목록 한 줄에 넣는 작은 선. 최근 2주가 어떻게 움직였는지만 보여 준다 */
export function SmallLine({ days, usual, grade }: { days: DayCost[]; usual: number; grade: Grade }) {
  const last = days.length - 1
  const max = Math.max(...days.map((day) => day.cost)) * 1.08
  const line = days.map((day, n): Spot => [(n / last) * 100, 100 - (day.cost / max) * 100])
  const start = days.findIndex((day) => day.cost > usual * 1.3)
  const top = 100 - (usual / max) * 100
  return (
    <span className="small-line" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <path className="usual" d={path([[0, top], [100, top]])} />
        <path className="trend" d={path(line)} />
        {start > 0 && <path className={`trend ${grade}`} d={path(line.slice(start - 1))} />}
      </svg>
      <i className={`dot ${grade}`} style={{ left: '100%', bottom: `${100 - line[last]![1]}%` }} />
    </span>
  )
}

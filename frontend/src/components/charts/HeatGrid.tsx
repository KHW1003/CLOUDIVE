/** 팀과 날짜의 표. 칸이 진할수록 평소보다 많이 쓴 날이다 */
import { useState } from 'react'
import type { DayCost } from '@/lib/cost'
import { cost, monthDay, monthDayWeek, rateChange } from '@/lib/format'
import { vars } from '@/lib/style'

export type HeatRow = { name: string; usual: number; days: DayCost[] }

/** 알림 기준과 같은 비율부터 색을 칠한다 */
const HOT = 1.3

type Props = { rows: HeatRow[]; picked?: string | null; onPick: (date: string) => void }

export function HeatGrid({ rows, picked, onPick }: Props) {
  const [at, setAt] = useState<{ row: number; day: number } | null>(null)
  const dates = rows[0]!.days.map((day) => day.date)
  const shown = at && { ...rows[at.row]!, day: rows[at.row]!.days[at.day]! }
  return (
    <div className="heat" onPointerLeave={() => setAt(null)}>
      {rows.map(({ name, usual, days }, row) => (
        <div key={name} className="heat-row">
          <span>{name}</span>
          <div>
            {days.map((day, n) => {
              const ratio = day.cost / usual
              const deep = ratio >= HOT ? Math.min(1, 0.45 + (ratio - HOT) * 0.7) : ratio * 0.17
              return (
                <button
                  key={day.date}
                  type="button"
                  className={ratio >= HOT ? 'high' : ''}
                  style={vars({ '--deep': `${Math.round(deep * 100)}%` })}
                  aria-label={`${name}, ${monthDayWeek(day.date)}, ${cost(day.cost)}, 평소보다 ${rateChange(ratio - 1)}${ratio >= HOT ? ', 알림 기준 이상' : ''}`}
                  aria-pressed={day.date === picked}
                  onPointerEnter={() => setAt({ row, day: n })}
                  onFocus={() => setAt({ row, day: n })}
                  onBlur={() => setAt(null)}
                  onClick={() => onPick(day.date)}
                />
              )
            })}
          </div>
        </div>
      ))}
      <div className="heat-row axis" aria-hidden="true">
        <span />
        <p>
          <span>{monthDay(dates[0]!)}</span>
          <span>{monthDay(dates.at(-1)!)}</span>
        </p>
      </div>
      <p className="heat-key">
        <span>
          <i className="low" aria-hidden="true" />
          <i className="deep" aria-hidden="true" />
          진할수록 평소보다 많이 썼습니다.
        </span>
        <span>
          <i className="high" aria-hidden="true" />
          빗금은 평소의 {HOT}배 이상입니다.
        </span>
      </p>
      <p className="heat-now" aria-live="off">
        {shown && (
          <>
            <b>{shown.name}</b> {monthDayWeek(shown.day.date)} {cost(shown.day.cost)}, 평소{' '}
            {cost(shown.usual)} <b>{rateChange(shown.day.cost / shown.usual - 1)}</b>
          </>
        )}
      </p>
    </div>
  )
}

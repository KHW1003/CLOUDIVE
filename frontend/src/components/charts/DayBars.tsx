/** 날짜를 고르는 하루 비용 막대. 막대 하나가 하루다 */
import { useLayoutEffect, useRef, useState } from 'react'
import type { DayCost } from '@/lib/cost'
import { cost, monthDayWeek } from '@/lib/format'
import { across, DayAxis } from './DayParts'

type Props = {
  /** 오래된 날부터 */
  days: DayCost[]
  picked: string | null
  onPick: (date: string) => void
}

export function DayBars({ days, picked, onPick }: Props) {
  const [at, setAt] = useState<number | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const selected = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    const reveal = () => {
      const area = viewport.current
      const button = selected.current
      if (!area || !button || area.scrollWidth <= area.clientWidth) return
      const frame = area.getBoundingClientRect()
      const target = button.getBoundingClientRect()
      if (target.left < frame.left || target.right > frame.right) {
        area.scrollLeft += target.left - frame.left - (area.clientWidth - target.width) / 2
      }
    }
    reveal()
    window.addEventListener('resize', reveal)
    return () => window.removeEventListener('resize', reveal)
  }, [days, picked])

  const last = days.length - 1
  const max = Math.max(...days.map((day) => day.cost)) * 1.16
  const percent = (value: number) => `${(value / max) * 100}%`
  const shown = at === null ? null : days[at]!
  return (
    <div className="day-bars" ref={viewport}>
      <div className="day-bars-inner" style={{ '--days': days.length } as object}>
        <div
          className="plot"
          role="group"
          aria-label="날짜 고르기"
          onPointerMove={(event) => setAt(Math.min(last, Math.floor(across(event) * days.length)))}
          onPointerLeave={() => setAt(null)}
          onPointerCancel={() => setAt(null)}
        >
          {days.map((day, n) => (
            <button
              key={day.date}
              ref={day.date === picked ? selected : undefined}
              type="button"
              aria-label={`${monthDayWeek(day.date)} ${cost(day.cost)}`}
              aria-pressed={day.date === picked}
              onClick={() => onPick(day.date)}
            >
              <span className={`column ${n === at ? 'on' : ''}`} style={{ height: percent(day.cost) }} />
            </button>
          ))}
          {shown && (
            <p
              className="tip"
              style={{
                left: `${((at! + 0.5) / days.length) * 100}%`,
                bottom: percent(shown.cost),
                translate: `${last > 0 ? (-at! / last) * 100 : -50}% -8px`,
              }}
            >
              <b>
                {monthDayWeek(shown.date)} {cost(shown.cost)}
              </b>
            </p>
          )}
        </div>
        <DayAxis days={days} />
      </div>
    </div>
  )
}

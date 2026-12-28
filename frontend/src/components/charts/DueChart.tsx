/** 회신 기한을 날짜 위에 놓은 그림. 보낸 날부터 기한까지가 선이고, 기한이 지나면 오늘까지 점선이 이어진다 */
import { daysBetween, dueText } from '@/lib/date'
import { monthDay } from '@/lib/format'
import { vars } from '@/lib/style'

export type DueRow = { id: string; name: string; from: string; due: string }

export function DueChart({ today, rows }: { today: string; rows: DueRow[] }) {
  const first = [today, ...rows.map((row) => row.from)].sort()[0]!
  const last = [today, ...rows.map((row) => row.due)].sort().at(-1)!
  const x = (date: string) => (daysBetween(first, date) / Math.max(1, daysBetween(first, last))) * 100
  const from = (start: string, end: string) => ({
    left: `${x(start)}%`,
    width: `${x(end) - x(start)}%`,
  })
  return (
    <div className="due-chart" style={vars({ '--today': `${x(today)}%` })}>
      <p aria-hidden="true">
        <span>
          <b>오늘 {monthDay(today)}</b>
        </span>
      </p>
      <ol>
        {rows.map(({ id, name, from: sent, due }) => {
          const late = due < today
          return (
            <li key={id} className={late ? 'late' : ''}>
              <span>{name}</span>
              <span className="track" aria-hidden="true">
                <i style={from(sent, due)} />
                {late && <i className="over-due" style={from(due, today)} />}
                <i className="end" style={{ left: `${x(due)}%` }} />
              </span>
              <span>
                <b>{dueText(today, due)}</b> <small>{monthDay(due)}</small>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

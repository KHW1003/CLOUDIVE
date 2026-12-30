/** 요청서 표의 한 줄에 넣는 날짜 막대. 보낸 날부터 회신 기한까지가 막대이고, 넘긴 날은 빨갛다 */
import { addDays, daysBetween } from '@/lib/date'
import { monthDay } from '@/lib/format'
import { vars } from '@/lib/style'
import { dueSpan, type DueScale } from './dueScale'

export function DueHead({ scale }: { scale: DueScale }) {
  const { today, first, last } = scale
  // 오늘 이름과 겹치지 않는 주마다 날짜를 적는다
  const marks = [28, 21, 14, 7, -7, -14]
    .map((ago) => addDays(today, -ago))
    .filter((date) => date >= first && date <= last && Math.abs(daysBetween(date, today)) >= 7)
  return (
    <span className="due-head">
      <span className="sr-only">보낸 날부터 기한까지</span>
      {marks.map((date) => (
        <span key={date} style={dueSpan(scale, date, date)} aria-hidden="true">
          {monthDay(date)}
        </span>
      ))}
      <b style={dueSpan(scale, today, today)} aria-hidden="true">
        오늘 {monthDay(today)}
      </b>
    </span>
  )
}

type Props = { scale: DueScale; from: string | null; due: string | null; done: boolean }

export function DueTrack({ scale, from, due, done }: Props) {
  const { today } = scale
  const late = !done && due !== null && due < today
  return (
    <span
      className="due-track"
      style={vars({ '--today': dueSpan(scale, today, today).left })}
      aria-hidden="true"
    >
      {from && due && <i className={done ? 'done' : ''} style={dueSpan(scale, from, due)} />}
      {late && <i className="late" style={dueSpan(scale, due, today)} />}
    </span>
  )
}

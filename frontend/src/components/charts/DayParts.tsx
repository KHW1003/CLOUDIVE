/** 하루 비용 그래프가 함께 쓰는 날짜 자와 숫자 목록 */
import type { PointerEvent } from 'react'
import type { DayCost } from '@/lib/cost'
import { cost, monthDay } from '@/lib/format'

export function DayAxis({ days }: { days: DayCost[] }) {
  const last = days.length - 1
  return (
    <p className="axis" aria-hidden="true">
      <span>{monthDay(days[0]!.date)}</span>
      <span>{monthDay(days[last >> 1]!.date)}</span>
      <span>{monthDay(days[last]!.date)}</span>
    </p>
  )
}

export function DayNumbers({ days }: { days: DayCost[] }) {
  return (
    <details className="numbers">
      <summary>날짜별 숫자 보기</summary>
      <ol>
        {days.map((day) => (
          <li key={day.date}>
            <span>{monthDay(day.date)}</span>
            {cost(day.cost)}
          </li>
        ))}
      </ol>
    </details>
  )
}

/** 포인터가 그림의 왼쪽에서 얼마나 떨어졌는지. 0 부터 1 */
export function across(event: PointerEvent<HTMLElement>) {
  const { left, width } = event.currentTarget.getBoundingClientRect()
  return Math.min(1, Math.max(0, (event.clientX - left) / width))
}

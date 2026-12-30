/** 요청서 표의 날짜 막대가 함께 쓰는 자 */
import { addDays, daysBetween } from '@/lib/date'

export type DueScale = { today: string; first: string; last: string }

/** 오래전에 끝난 요청서 때문에 자가 길어지지 않도록 오늘 앞뒤 4주까지만 그린다 */
const FAR = 28

export function dueScale(
  today: string,
  rows: { sentOn: string | null; dueDate: string | null }[],
): DueScale {
  const days = rows.flatMap((row) => [row.sentOn, row.dueDate]).filter((day) => day !== null)
  const sorted = [today, ...days].sort()
  const early = addDays(today, -FAR)
  const late = addDays(today, FAR)
  const first = sorted[0]! < early ? early : sorted[0]!
  const last = sorted.at(-1)! > late ? late : sorted.at(-1)!
  return { today, first: addDays(first, -2), last: addDays(last, 3) }
}

export function dueSpan({ first, last }: DueScale, from: string, to: string) {
  const long = Math.max(1, daysBetween(first, last))
  const at = (day: string) => Math.min(100, Math.max(0, (daysBetween(first, day) / long) * 100))
  return { left: `${at(from)}%`, width: `${at(to) - at(from)}%` }
}

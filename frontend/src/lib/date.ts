const DAY = 86_400_000

/** addDays("2026-06-03", 7) → "2026-06-10" */
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)

/** 앞 날짜에서 뒤 날짜까지 며칠인지 */
export const daysBetween = (from: string, to: string) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY

/** 기한까지 남은 날. "7일 남음", "오늘까지", "2일 지남" */
export function dueText(today: string, due: string) {
  const left = daysBetween(today, due)
  return left > 0 ? `${left}일 남음` : left === 0 ? '오늘까지' : `${-left}일 지남`
}

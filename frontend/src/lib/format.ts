/** 숫자 쓰는 법 (기능 명세서 4장): 비용은 정수, 비율은 소수 첫째 자리, 통화 기호 없음 */

const whole = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 })
const oneDigit = new Intl.NumberFormat('ko-KR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})
const seoul = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul',
  dateStyle: 'short',
  timeStyle: 'short',
})

type Value = number | null | undefined

export const NONE = '-'

/** 화면에 0으로 보이는 값에는 ▲▼를 붙이지 않는다 */
function withMark(value: number, text: string, isZero: boolean) {
  if (isZero) return text
  return (value > 0 ? '▲' : '▼') + text
}

/** 1284 → "1,284". 값이 없으면 "-" */
export const cost = (value: Value) => (value == null ? NONE : whole.format(value))

/** 482 → "▲482", -13 → "▼13" */
export function costChange(value: Value) {
  if (value == null) return NONE
  const text = whole.format(Math.abs(value))
  return withMark(value, text, text === '0')
}

/** 0.421 → "42.1%" */
export const rate = (value: Value) => (value == null ? NONE : `${oneDigit.format(value * 100)}%`)

/** 0.601 → "▲60.1%" */
export function rateChange(value: Value) {
  if (value == null) return NONE
  const text = oneDigit.format(Math.abs(value * 100))
  return withMark(value, `${text}%`, text === '0.0')
}

/** 서버의 UTC 시각을 한국 시각으로. "2026-11-20T00:12:00Z" → "2026-11-20 09:12" */
export const dateTime = (value: string | null | undefined) =>
  value == null ? NONE : seoul.format(new Date(value))

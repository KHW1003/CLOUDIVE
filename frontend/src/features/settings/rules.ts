/** 공용 설정의 값, 기본값, 범위 (요구사항 명세서 9.3). 비율은 화면에 보이는 % 그대로 둔다 */
import type { Rules } from '@/components/charts/RuleChart'

export type Settings = {
  warningRate: number
  warningShare: number
  cautionRate: number
  cautionShare: number
  /** 이만큼 늘지 않으면 알리지 않는다. 없으면 null */
  limit: number | null
  bundle: boolean
  hour: number
  remindDays: number
  dueDays: number
}

export const DEFAULTS: Settings = {
  warningRate: 50,
  warningShare: 10,
  cautionRate: 30,
  cautionShare: 5,
  limit: null,
  bundle: true,
  hour: 9,
  remindDays: 1,
  dueDays: 7,
}

export const SETTING_NAME: Record<keyof Settings, string> = {
  warningRate: '경고 증가율',
  warningShare: '경고 비중',
  cautionRate: '주의 증가율',
  cautionShare: '주의 비중',
  limit: '최소 증가액',
  bundle: '주의 묶어 알리기',
  hour: '알림 시각',
  remindDays: '다시 알리는 간격',
  dueDays: '회신 기한',
}

export type Problems = Partial<Record<keyof Settings, string>>

const outside = (value: number, least: number, most: number) => !(value >= least && value <= most)

/** 범위를 벗어난 칸과 그 이유. 빈칸은 NaN 이라 함께 걸린다 */
export function problemsOf(now: Settings): Problems {
  const found: Problems = {}
  if (outside(now.cautionRate, 10, 300)) found.cautionRate = '10%부터 300%까지 넣을 수 있습니다.'
  if (outside(now.warningRate, 10, 500) || now.warningRate <= now.cautionRate)
    found.warningRate = '주의보다 크고 500%를 넘지 않아야 합니다.'
  if (outside(now.cautionShare, 0, 100)) found.cautionShare = '0%부터 100%까지 넣을 수 있습니다.'
  if (outside(now.warningShare, 0, 100) || now.warningShare < now.cautionShare)
    found.warningShare = '주의보다 작지 않고 100%를 넘지 않아야 합니다.'
  if (now.limit !== null && now.limit < 0) found.limit = '0 이상의 수를 넣을 수 있습니다.'
  if (outside(now.remindDays, 1, 7)) found.remindDays = '1일부터 7일까지 넣을 수 있습니다.'
  if (outside(now.dueDays, 1, 30)) found.dueDays = '1일부터 30일까지 넣을 수 있습니다.'
  return found
}

export const changedKeys = (before: Settings, after: Settings) =>
  (Object.keys(before) as (keyof Settings)[]).filter((key) => before[key] !== after[key])

/** 이력에 적는 값. "50%", "오전 9시", "없음" */
export function settingText(key: keyof Settings, { [key]: value }: Settings) {
  if (value === null) return '없음'
  if (typeof value === 'boolean') return value ? '켬' : '끔'
  if (key === 'hour') return hourText(value)
  if (key === 'limit') return value.toLocaleString('ko-KR')
  return key === 'dueDays' || key === 'remindDays' ? `${value}일` : `${value}%`
}

export const hourText = (hour: number) =>
  `${hour < 12 ? '오전' : '오후'} ${hour % 12 === 0 ? 12 : hour % 12}시`

/** 화면에 적는 퍼센트를 계산에 쓰는 비율로 바꾼다 */
export const rulesOf = (now: Settings): Rules => ({
  warning: { rate: now.warningRate / 100, share: now.warningShare / 100 },
  caution: { rate: now.cautionRate / 100, share: now.cautionShare / 100 },
})

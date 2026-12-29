/** 시안에서 쓰는 가상 회사의 하루 비용. 모두 지어낸 값이고, 화면의 숫자는 여기서 계산한다 */
import type { CityDay } from '@/features/city/CityStage'
import type { Usage } from '@/features/city/PlaceDetail'
import type { Rules, RuleSpot } from '@/components/charts/RuleChart'
import { teamName, type DayCost, type Finding, type Measure, type Place } from '@/lib/cost'
import { addDays } from '@/lib/date'

/** 아무 일도 없는 날과, 비용이 늘어난 것을 찾는 날 */
export const QUIET_DAY = '2026-06-02'
export const FOUND_DAY = '2026-06-03'

/** base 는 평소 한 주 비용, now 는 5월 28일부터 7일의 비용. 숫자면 요일에 맞춰 나누고 배열이면 그대로 쓴다 */
type Spot = Place & { base: number; now: number | number[] }

/** 서버가 있는 곳. 여기 없는 프로젝트는 모두 서울의 Amazon Web Services 다 */
const REGION: Record<string, string[]> = {
  'pay-core': ['koreacentral'],
  'pay-batch': ['koreacentral'],
  'report-dw': ['asia-northeast3'],
  'data-lake': ['asia-northeast3'],
  'infra-log': ['ap-northeast-2', 'ap-northeast-1'],
}

const spot = (
  team: string | null,
  project: string,
  service: string,
  base: number,
  now: number | number[],
): Spot => ({
  team,
  project,
  service,
  regions: REGION[project] ?? ['ap-northeast-2'],
  base,
  now,
})

export const SPOTS: Spot[] = [
  spot('공연팀', 'stage-live', 'Compute', 3600, [520, 540, 560, 600, 860, 1060, 1800]),
  spot('공연팀', 'stage-live', 'Network', 980, 1040),
  spot('공연팀', 'stage-web', 'Compute', 1600, 1700),
  spot('채팅팀', 'chat-core', 'Network', 920, [135, 140, 150, 165, 185, 215, 260]),
  spot('채팅팀', 'chat-core', 'Compute', 2380, 2690),
  spot('채팅팀', 'chat-media', 'Storage', 900, 960),
  spot('결제팀', 'pay-core', 'Compute', 2900, 2940),
  spot('결제팀', 'pay-batch', 'Compute', 1000, 1020),
  spot('데이터팀', 'report-dw', 'Compute', 3100, 3220),
  spot('데이터팀', 'report-dw', 'Storage', 1800, 1860),
  spot('인프라팀', 'infra-base', 'Compute', 3300, 3900),
  spot('인프라팀', 'infra-base', 'Network', 1200, 1330),
  spot('인프라팀', 'infra-log', 'Storage', 800, 840),
  spot(null, 'data-lake', 'Storage', 1800, [270, 280, 290, 310, 370, 480, 790]),
]

const RISE = '2026-05-28'
const RISEN = Array.from({ length: 7 }, (_, i) => addDays(RISE, i))
/** 일요일부터 토요일까지. 더하면 7이다 */
const WEEK = [0.94, 1.02, 1.03, 1.02, 1.03, 1.01, 0.95]
/** 4월에는 조금 덜 썼다 */
const APRIL_END = '2026-04-26'
const APRIL: Record<string, number> = {
  공연팀: 0.9,
  채팅팀: 0.96,
  결제팀: 0.99,
  데이터팀: 0.95,
  인프라팀: 0.98,
}
const APRIL_NO_TEAM = 0.93

/** 한 주의 비용을 요일에 나눈다. 하루하루가 정수이고 더하면 한 주와 꼭 맞는다 */
function dayOf(week: number, date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  const until = (days: number) =>
    Math.round((Math.round(week) / 7) * WEEK.slice(0, days).reduce((all, part) => all + part, 0))
  return until(day + 1) - until(day)
}

/** 그 요일의 평소 비용 */
const usual = (at: Spot, date: string) => dayOf(at.base, date)

function costOf(at: Spot, date: string) {
  if (date < RISE) {
    const april = at.team ? APRIL[at.team]! : APRIL_NO_TEAM
    return dayOf(at.base * (date < APRIL_END ? april : 1), date)
  }
  return Array.isArray(at.now) ? at.now[RISEN.indexOf(date)]! : dayOf(at.now, date)
}

function datesBetween(from: string, to: string) {
  const dates = []
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date)
  return dates
}

export const sum = (spots: Spot[], from: string, to: string) =>
  datesBetween(from, to).reduce(
    (total, date) => total + spots.reduce((day, at) => day + costOf(at, date), 0),
    0,
  )

export const daily = (spots: Spot[], from: string, to: string): DayCost[] =>
  datesBetween(from, to).map((date) => ({ date, cost: sum(spots, date, date) }))

/** 최근 7일과, 그 앞 28일을 4로 나눈 평소 한 주 */
export function measure(spots: Spot[], today: string): Measure {
  const recent = sum(spots, addDays(today, -6), today)
  const average = sum(spots, addDays(today, -34), addDays(today, -7)) / 4
  return { recent, average, change: recent - average, rate: recent / average - 1 }
}

/** 알림 기준: 평소보다 늘어난 비율과, 회사 전체 증가액에서 차지하는 몫 */
export const RULES = {
  warning: { rate: 0.5, share: 0.1 },
  caution: { rate: 0.3, share: 0.05 },
} as const

/** 증가율과 비중을 모두 넘어야 건이 된다. 경고가 먼저, 그 안에서는 많이 늘어난 것이 먼저다 */
export function detect(today: string): Finding[] {
  const all = SPOTS.map((at) => ({ ...at, ...measure([at], today) }))
  const risen = all.reduce((total, at) => total + Math.max(0, at.change), 0)
  return all
    .flatMap<Finding>(({ project, service, team, regions, recent, average, change, rate }) => {
      const share = change / risen
      const found = { project, service, team, regions, recent, average, change, rate, share }
      const over = (grade: keyof typeof RULES) =>
        rate >= RULES[grade].rate && share >= RULES[grade].share
      const grade = over('warning') ? 'warning' : over('caution') ? 'caution' : null
      return grade ? { ...found, grade } : []
    })
    .sort((a, b) =>
      a.grade === b.grade ? b.change - a.change : a.grade === 'warning' ? -1 : 1,
    )
}

export const idOf = ({ project, service }: Place) => `${project}/${service}`

/** 최근 7일 가운데 같은 요일 평소보다 30% 넘게 쓴 첫날 */
export const since = (at: Spot, today: string) =>
  datesBetween(addDays(today, -6), today).find(
    (date) => costOf(at, date) > usual(at, date) * 1.3,
  ) ?? null

/** 서비스마다 사용량을 세는 말, 단위, 평소 단가 */
const UNIT: Record<string, [what: string, unit: string, price: number]> = {
  Compute: ['서버를 켠 시간', '시간', 3600 / 1344],
  Storage: ['저장한 양', 'TB', 5.4],
  Network: ['전송한 양', 'TB', 90],
}
/** 사용량은 그대로인데 단가만 오른 사례 */
const DEARER = 'infra-base/Compute'

export function usageOf(at: Spot, today: string): Usage {
  const id = idOf(at)
  const { recent, average } = measure([at], today)
  const [what, unit, price] = UNIT[at.service]!
  const before = average / price
  const grade = detect(today).find((found) => idOf(found) === id)?.grade ?? null
  return {
    ...at,
    id,
    grade,
    since: since(at, today),
    what,
    unit,
    before,
    after: id === DEARER ? before : recent / price,
    priceBefore: price,
    priceNow: id === DEARER ? recent / before : price,
    recent,
    average,
  }
}

/** 기준일까지 14일의 비용 도시 */
export const cityDays = (today: string): CityDay[] =>
  datesBetween(addDays(today, -13), today).map((date) => {
    const found = new Map(detect(date).map((finding) => [idOf(finding), finding.grade]))
    return {
      date,
      places: SPOTS.map((at) => {
        const { recent, average } = measure([at], date)
        const { team, project, service, regions } = at
        return { id: idOf(at), team, project, service, regions, recent, average, grade: found.get(idOf(at)) ?? null }
      }),
    }
  })

/** 팀이나 환경 태그가 없는 비용. 뒤의 두 곳은 환경 태그만 없다 */
export function tagging(today: string) {
  const recent = (spots: Spot[]) => sum(spots, addDays(today, -27), today)
  const none = recent(SPOTS.filter((at) => !at.team))
  const missing = [
    { project: 'data-lake', tag: '팀', recent: none },
    { project: 'chat-media', tag: '환경', recent: 1640 },
    { project: 'infra-log', tag: '환경', recent: 920 },
  ]
  const untagged = missing.reduce((total, row) => total + row.recent, 0)
  return { missing, byCost: 1 - untagged / recent(SPOTS), byLine: 0.898 }
}

/** 비용이 늘어난 모든 곳 */
export function spotsOf(day: string): RuleSpot[] {
  const grades = new Map(detect(day).map((finding) => [idOf(finding), finding.grade]))
  const all = SPOTS.map((at) => ({ at, ...measure([at], day) })).filter(({ change }) => change > 0)
  const total = all.reduce((sum, { change }) => sum + change, 0)
  return all.map(({ at, change, rate }) => ({
    id: idOf(at),
    name: `${at.project} ${at.service}`,
    side: teamName(at.team),
    rate,
    share: change / total,
    grade: grades.get(idOf(at)) ?? null,
  }))
}

let month: { rate: number; share: number }[][] | undefined
/** 최근 28일에 이 기준을 대 보면 몇 곳을 알렸을지. 한 곳은 가장 높은 등급으로 한 번만 센다 */
export function countOver(rules: Rules) {
  month ??= datesBetween(addDays(FOUND_DAY, -27), FOUND_DAY).map((day) => {
    const all = SPOTS.map((at) => measure([at], day))
    const total = all.reduce((risen, { change }) => risen + Math.max(0, change), 0)
    return all.map(({ change, rate }) => ({ rate, share: total ? change / total : 0 }))
  })
  const over = (grade: keyof Rules) =>
    SPOTS.map((_, n) =>
      month!.some(
        (day) => day[n]!.rate >= rules[grade].rate && day[n]!.share >= rules[grade].share,
      ),
    )
  const [warning, caution] = [over('warning'), over('caution')]
  return {
    warning: warning.filter(Boolean).length,
    caution: caution.filter((yes, n) => yes && !warning[n]).length,
  }
}

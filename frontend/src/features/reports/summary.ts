import { NO_TAG } from '@/lib/codes'
import { cost, costChange, rate } from '@/lib/format'
import { withTo } from '@/lib/particle'
import type { ReportRow } from './ReportView'

type Input = {
  /** "11월", "11월 20일까지의" 처럼 기간을 부르는 말 */
  now: string
  before: string
  rows: ReportRow[]
  /** 태그가 모두 붙은 비용의 몫 */
  tagged: number | null
}

/** 보고서의 숫자로 만드는 요약. AI 요약이 없을 때 보여 준다 */
export function writeSummary({ now, before, rows, tagged }: Input) {
  const total = (at: number) => rows.reduce((sum, row) => sum + (row.values[at] ?? 0), 0)
  const lines: string[] = []
  if (total(1) > 0) {
    const change = (row: ReportRow) => row.values[0]! - row.values[1]!
    const all = total(0) - total(1)
    const most = rows
      .filter((row) => row.name !== NO_TAG && change(row) > 0)
      .sort((a, b) => change(b) - change(a))
      .slice(0, 3)
      .map((row) => `${row.name}(${costChange(change(row))})`)
    lines.push(
      `${now} 총비용은 ${withTo(cost(total(0)))} ${before}보다 ${cost(Math.abs(all))} ${all < 0 ? '줄었습니다' : '늘었습니다'}.`,
      most.length ? `가장 많이 늘어난 팀은 ${most.join(', ')}입니다.` : '늘어난 팀은 없습니다.',
    )
  } else {
    lines.push(`${now} 총비용은 ${cost(total(0))}입니다.`)
  }
  if (tagged !== null) lines.push(`태그가 모두 붙은 비용은 ${rate(tagged)}입니다.`)
  return lines.join(' ')
}

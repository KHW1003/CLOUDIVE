/** 왜 알렸는지 보여 주는 점 그래프. 오른쪽 위로 갈수록 많이, 크게 늘어난 곳이고 칠한 칸이 알림 기준이다 */
import { useState } from 'react'
import { GRADE, type Grade } from '@/lib/codes'
import { rate } from '@/lib/format'

export type RuleSpot = {
  id: string
  name: string
  /** 팀 이름 */
  side: string
  /** 평소보다 늘어난 비율과, 회사 전체 증가액에서 차지하는 몫 */
  rate: number
  share: number
  grade: Grade | null
}
/** 등급마다 두 값을 모두 넘어야 알린다 */
export type Rules = Record<'warning' | 'caution', { rate: number; share: number }>

const round = (value: number) => Math.ceil(value * 10 + 0.4) / 10

export function RuleChart({ spots, rules }: { spots: RuleSpot[]; rules: Rules }) {
  const [at, setAt] = useState<string>()
  const wide = Math.max(round(rules.warning.share), ...spots.map((spot) => round(spot.share)))
  const high = Math.max(round(rules.warning.rate), ...spots.map((spot) => round(spot.rate)))
  const x = (share: number) => (share / wide) * 100
  const y = (up: number) => (up / high) * 100
  const ticks = (most: number, step: number, limits: number[], space: number) => {
    const marks = [...new Set(limits)].sort((a, b) => a - b)
    const regular = Array.from(
      { length: Math.floor(most / step + 0.01) + 1 },
      (_, n) => n * step,
    ).filter((value) => marks.every((mark) => Math.abs(value - mark) / most >= space))
    return [...regular, ...marks].sort((a, b) => a - b).map((value) => ({
      value,
      limit: marks.includes(value),
      offset: marks.indexOf(value) === 1 && (value - marks[0]!) / most < space,
    }))
  }
  const shares = ticks(wide, wide > 0.6 ? 0.2 : 0.1, [rules.caution.share, rules.warning.share], 0.14)
  const rates = ticks(high, high > 2 ? 1 : high > 1 ? 0.5 : 0.2, [rules.caution.rate, rules.warning.rate], 0.065)
  return (
    <div className="rule-chart">
      <p className="axis-name">평소보다 늘어난 비율</p>
      <div className="field" onPointerLeave={() => setAt(undefined)}>
        {(['caution', 'warning'] as const).map((grade) => (
          <span
            key={grade}
            className="rule-guide"
            aria-hidden="true"
            style={{ width: `${x(rules[grade].share)}%`, height: `${y(rules[grade].rate)}%` }}
          />
        ))}
        {(['caution', 'warning'] as const).map((grade) => (
          <span
            key={grade}
            className={`zone ${grade}`}
            style={{ left: `${x(rules[grade].share)}%`, bottom: `${y(rules[grade].rate)}%` }}
          >
            {GRADE[grade]}
          </span>
        ))}
        {shares.map(({ value, limit, offset }) => (
          <span
            key={value}
            className={`tick across${limit ? ' limit' : ''}${offset ? ' offset' : ''}`}
            style={{ left: `${x(value)}%` }}
          >
            {Math.round(value * 100)}%
          </span>
        ))}
        {rates.map(({ value, limit, offset }) => (
          <span
            key={value}
            className={`tick up${limit ? ' limit' : ''}${offset ? ' offset' : ''}`}
            style={{ bottom: `${y(value)}%` }}
          >
            {Math.round(value * 100)}%
          </span>
        ))}
        {spots.map((spot) => {
          const left = x(Math.max(0, spot.share))
          const named = spot.grade !== null || spot.id === at
          return (
            <span
              key={spot.id}
              tabIndex={0}
              role="img"
              aria-label={`${spot.name}, ${spot.side}, 증가율 ${rate(spot.rate)}, 몫 ${rate(spot.share)}`}
              className={`spot ${spot.grade ?? ''} ${left > 62 ? 'flip' : ''} ${spot.id === at ? 'on' : ''}`}
              style={{ left: `${left}%`, bottom: `${y(Math.max(0, spot.rate))}%` }}
              onPointerEnter={() => setAt(spot.id)}
              onFocus={() => setAt(spot.id)}
              onBlur={() => setAt(undefined)}
            >
              {named && (
                <span>
                  <b>{spot.name}</b>
                  {spot.id === at && `증가율 ${rate(spot.rate)}, 몫 ${rate(spot.share)}`}
                </span>
              )}
            </span>
          )
        })}
      </div>
      <p className="axis-name horizontal">회사 전체 증가액에서 차지하는 몫</p>
    </div>
  )
}

/** 왜 알렸는지 보여 주는 점 그래프. 오른쪽 위로 갈수록 많이, 크게 늘어난 곳이고 칠한 칸이 알림 기준이다 */
import { useLayoutEffect, useRef, useState } from 'react'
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

/** 눈금선은 원래 자리에 두고 글자만 축을 따라 옮긴다 */
function fitTicks(field: HTMLElement, vertical: boolean) {
  const length = vertical ? field.clientHeight : field.clientWidth
  const selector = vertical ? '.tick.up' : '.tick.across'
  const gap = 6
  const labels = Array.from(field.querySelectorAll<HTMLElement>(selector), (tick) => {
    const size = vertical ? tick.offsetHeight : tick.offsetWidth
    const center = vertical ? length - tick.offsetTop - size : tick.offsetLeft
    return { tick, size, start: center - size / 2, limit: tick.classList.contains('limit') }
  })
  const occupied = labels.filter((label) => label.limit)
  const [first, second] = occupied
  if (!first) return

  const min = vertical ? (labels[0] === first ? -6 : 13) : 0
  const max = length + (vertical ? 6 : 16)
  const shift = second ? Math.max(0, (first.start + first.size + gap - second.start) / 2) : 0
  const move = (label: typeof first, start: number) => {
    label.tick.style.setProperty('--shift', `${start - label.start}px`)
    label.start = start
  }
  const room = max - first.size - (second ? second.size + gap : 0)
  move(first, Math.max(min, Math.min(first.start - shift, room)))
  if (second) {
    const start = Math.max(second.start + shift, first.start + first.size + gap)
    move(second, Math.min(start, max - second.size))
  }

  for (const label of labels) {
    const crowded = !label.limit && occupied.some((other) =>
      label.start < other.start + other.size + gap && other.start < label.start + label.size + gap,
    )
    label.tick.style.visibility = crowded ? 'hidden' : ''
    if (!label.limit && !crowded) occupied.push(label)
  }
}

export function RuleChart({ spots, rules, axisNames }: {
  spots: RuleSpot[]
  /** 아직 모르는 등급의 기준은 그리지 않는다 */
  rules: Partial<Rules>
  axisNames?: { rate: string; share: string }
}) {
  const [at, setAt] = useState<string>()
  const fieldRef = useRef<HTMLDivElement>(null)
  const known = (['caution', 'warning'] as const).flatMap((grade) =>
    rules[grade] ? [{ grade, ...rules[grade] }] : [],
  )
  const limits = { rate: known.map((rule) => rule.rate), share: known.map((rule) => rule.share) }
  const wide = Math.max(...limits.share.map(round), ...spots.map((spot) => round(spot.share)))
  const high = Math.max(...limits.rate.map(round), ...spots.map((spot) => round(spot.rate)))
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
    }))
  }
  const shares = ticks(wide, wide > 0.6 ? 0.2 : 0.1, limits.share, 0.14)
  const rates = ticks(high, high > 2 ? 1 : high > 1 ? 0.5 : 0.2, limits.rate, 0.065)
  const limitKey = JSON.stringify(limits)
  useLayoutEffect(() => {
    const field = fieldRef.current
    if (!field) return
    const layout = () => {
      fitTicks(field, false)
      fitTicks(field, true)
    }
    layout()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(layout)
    observer.observe(field)
    field.querySelectorAll('.tick').forEach((tick) => observer.observe(tick))
    return () => observer.disconnect()
  }, [wide, high, limitKey])

  return (
    <div className="rule-chart">
      <div className="rule-heading">
        <p className="axis-name">{axisNames?.rate ?? '평소보다 늘어난 비율'}</p>
        {known.toReversed().map(({ grade }) => (
          <span key={grade} className={`rule-key ${grade}`}>
            {GRADE[grade]}
          </span>
        ))}
      </div>
      <div ref={fieldRef} className="field" onPointerLeave={() => setAt(undefined)}>
        {known.map(({ grade, ...rule }) => (
          <span
            key={grade}
            className="rule-guide"
            aria-hidden="true"
            style={{ width: `${x(rule.share)}%`, height: `${y(rule.rate)}%` }}
          />
        ))}
        {known.map(({ grade, ...rule }) => (
          <span
            key={grade}
            className={`zone ${grade}`}
            aria-hidden="true"
            style={{ left: `${x(rule.share)}%`, bottom: `${y(rule.rate)}%` }}
          />
        ))}
        {shares.map(({ value, limit }) => (
          <span
            key={value}
            className={`tick across${limit ? ' limit' : ''}`}
            style={{ left: `${x(value)}%` }}
          >
            {Math.round(value * 100)}%
          </span>
        ))}
        {rates.map(({ value, limit }) => (
          <span
            key={value}
            className={`tick up${limit ? ' limit' : ''}`}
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
      <p className="axis-name horizontal">{axisNames?.share ?? '회사 전체 증가액에서 차지하는 몫'}</p>
    </div>
  )
}

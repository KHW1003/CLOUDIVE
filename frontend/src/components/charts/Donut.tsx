/** 어디가 얼마나 차지하는지 보여 주는 원그래프. 가운데에는 가장 큰 곳을, 가리키면 그곳을 적는다 */
import { useLayoutEffect, useRef, useState } from 'react'
import type { Grade } from '@/lib/codes'
import { cost, rate, rateChange } from '@/lib/format'

export type Slice = {
  id: string
  name: string
  value: number
  /** 평소와 견준 비율. 넘기면 이름표에 함께 적는다 */
  change?: number
  grade?: Grade | null
}

type Props = {
  label: string
  slices: Slice[]
  changeLabel?: '평소 대비' | '지난달 대비'
  splitLegend?: boolean
  /** 가리킨 조각. 벗어나면 undefined */
  onPoint?: (id: string | undefined) => void
}

const MOST = 6
const REST = '그 밖'
const [OUT, IN] = [98, 63]

const spot = (part: number, radius: number) => {
  const angle = (part - 0.25) * Math.PI * 2
  return `${100 + Math.cos(angle) * radius} ${100 + Math.sin(angle) * radius}`
}
function ring(from: number, to: number) {
  const end = Math.min(to, from + 0.9999)
  const large = end - from > 0.5 ? 1 : 0
  return (
    `M${spot(from, OUT)}A${OUT} ${OUT} 0 ${large} 1 ${spot(end, OUT)}` +
    `L${spot(end, IN)}A${IN} ${IN} 0 ${large} 0 ${spot(from, IN)}Z`
  )
}

/** 일곱 곳이 넘으면 큰 다섯 곳만 남기고 나머지는 하나로 묶는다 */
function fold(slices: Slice[]): Slice[] {
  if (slices.length <= MOST) return slices
  const sorted = slices.toSorted((a, b) => b.value - a.value)
  const rest = sorted.slice(MOST - 1).reduce((sum, slice) => sum + slice.value, 0)
  return [...sorted.slice(0, MOST - 1), { id: REST, name: REST, value: rest }]
}

/** 두 줄의 너비가 비슷한 곳을 찾고, 가능하면 낱말 사이에서 나눈다 */
function nameBreak(text: SVGTextElement, name: string) {
  const middle = text.getComputedTextLength() / 2
  const count = text.getNumberOfChars()
  let best = 0
  let score = Infinity
  let index = 0
  for (const char of name) {
    index += char.length
    if (index >= name.length || index >= count) break
    const width = text.getSubStringLength(0, index)
    const penalty = /\s/.test(char) ? 0 : /[-_/]/.test(char) ? 6 : 16
    const distance = Math.abs(width - middle) + penalty
    if (distance < score) {
      best = index
      score = distance
    }
  }
  return best
}

function DonutName({ name, caption, share }: { name: string; caption: string; share: string }) {
  const ref = useRef<SVGTextElement>(null)
  const [split, setSplit] = useState(0)

  useLayoutEffect(() => {
    const text = ref.current
    if (!text?.getBBox) return

    const fit = () => {
      const { x, y, width, height } = text.getBBox()
      const halfWidth = Math.max(Math.abs(x), Math.abs(x + width))
      const halfHeight = Math.max(Math.abs(y), Math.abs(y + height))
      const radius = Math.hypot(halfWidth, halfHeight)
      if (!split && radius > IN - 6) {
        const at = nameBreak(text, name)
        if (at) {
          setSplit(at)
          return
        }
      }
      const scale = radius > 0 ? Math.min(1, (IN - 6) / radius) : 1
      text.setAttribute('transform', `scale(${scale})`)
    }

    fit()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(fit)
    observer.observe(text)
    return () => observer.disconnect()
  }, [name, split])

  return (
    <g transform="translate(100 100)">
      <text className="small" x="0" y={split ? -30 : -20}>
        {caption}
      </text>
      <text ref={ref} className="name" x="0" y="3">
        {split ? (
          <>
            <tspan x="0" y="-6">{name.slice(0, split).trimEnd()}</tspan>
            <tspan x="0" y="14">{name.slice(split).trimStart()}</tspan>
          </>
        ) : name}
      </text>
      <text className="share" x="0" y={split ? 39 : 27}>
        {share}
      </text>
    </g>
  )
}

export function Donut({ label, slices: all, changeLabel = '평소 대비', splitLegend, onPoint }: Props) {
  const [at, setAt] = useState<string>()
  const slices = fold(all)
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  const most = slices.reduce((a, b) => (b.value > a.value ? b : a))
  const shown = slices.find((slice) => slice.id === at) ?? most
  const hasChange = slices.some(({ change }) => change !== undefined)
  const headings = (
    <>
      <span>비용</span>
      <span>비중</span>
      {hasChange && <span>{changeLabel}</span>}
    </>
  )
  const point = (id?: string) => () => {
    setAt(id)
    onPoint?.(id)
  }
  const starts = slices.map((_, n) =>
    slices.slice(0, n).reduce((sum, slice) => sum + slice.value / total, 0),
  )
  return (
    <div className="donut" onPointerLeave={point()}>
      <svg viewBox="0 0 200 200" role="img" aria-label={`${label}. 가장 큰 곳은 ${most.name}, ${rate(most.value / total)}`}>
        {slices.map(({ id, value }, n) => (
          <g
            key={id}
            className={`tone-${n + 1} ${at !== undefined && at !== id ? 'off' : ''}`}
            onPointerEnter={point(id)}
          >
            <path d={ring(starts[n]!, starts[n]! + value / total)} />
          </g>
        ))}
        <DonutName
          key={shown.name}
          name={shown.name}
          caption={at === undefined ? '가장 많이 쓴 곳' : cost(shown.value)}
          share={rate(shown.value / total)}
        />
      </svg>
      <ul aria-label={label} className={splitLegend ? 'split-legend' : 'single-legend'}>
        <li className="donut-head" role="presentation">{headings}</li>
        {splitLegend && <li className="donut-head" aria-hidden="true">{headings}</li>}
        {slices.map(({ id, name, value, change, grade }, n) => (
          <li
            key={id}
            tabIndex={onPoint ? 0 : undefined}
            className={grade ?? ''}
            onPointerEnter={point(id)}
            onFocus={point(id)}
            onBlur={point()}
          >
            <i className={`tone-${n + 1}`} />
            <span title={name}>{name}</span>
            <b>{cost(value)}</b>
            <em
              role="img"
              aria-label={`${(total > 0 ? (value / total) * 100 : 0).toFixed(1)}%`}
            />
            {change !== undefined && <small>{rateChange(change)}</small>}
          </li>
        ))}
      </ul>
    </div>
  )
}

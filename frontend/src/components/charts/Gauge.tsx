/** 비율 하나를 보여 주는 반원과 작은 고리 */
import type { ReactNode } from 'react'
import { rate } from '@/lib/format'

/** 반원의 길이를 100 으로 친다 */
const HALF = 'M18 100A82 82 0 0 1 182 100'

export function Gauge({ value, name, children }: { value: number; name: string; children?: ReactNode }) {
  return (
    <div className="gauge">
      <svg viewBox="0 0 200 112" role="img" aria-label={`${name} ${rate(value)}`}>
        <path className="track" d={HALF} />
        <path className="value" d={HALF} pathLength={100} strokeDasharray={`${value * 100} 100`} />
        <text x="100" y="82">
          {rate(value)}
        </text>
        <text className="small" x="100" y="102">
          {name}
        </text>
      </svg>
      {children}
    </div>
  )
}

/** 숫자 옆에 두는 작은 고리 */
export function Ring({ value }: { value: number }) {
  return (
    <svg className="ring" viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="15" />
      <circle
        className="value"
        cx="20"
        cy="20"
        r="15"
        pathLength={100}
        strokeDasharray={`${value * 100} 100`}
        transform="rotate(-90 20 20)"
      />
    </svg>
  )
}

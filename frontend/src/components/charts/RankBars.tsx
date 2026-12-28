/** 큰 것부터 늘어놓은 가로 막대. 어디가 얼마나 늘었는지 한눈에 견준다 */
import type { ReactNode } from 'react'
import type { Grade } from '@/lib/codes'

export type RankRow = {
  id: string
  name: ReactNode
  /** 이름 옆의 작은 설명 */
  side?: ReactNode
  value: number
  text: string
  grade?: Grade | null
}

type Props = {
  label: string
  rows: RankRow[]
  /** 막대가 가득 차는 값. 없으면 가장 큰 값 */
  most?: number
}

export function RankBars({ label, rows, most }: Props) {
  const max = most ?? Math.max(...rows.map((row) => Math.abs(row.value)))
  return (
    <ol className="rank-bars" aria-label={label}>
      {rows.map(({ id, name, side, value, text, grade }) => (
        <li key={id} className={grade ?? ''}>
          <span>
            <b>{name}</b> {side && <small>{side}</small>}
          </span>
          <strong>{text}</strong>
          <span className="bar">
            <i
              className={grade ? `over ${grade}` : 'fill'}
              style={{ width: `${Math.max(0.6, (Math.abs(value) / max) * 100)}%` }}
            />
          </span>
        </li>
      ))}
    </ol>
  )
}

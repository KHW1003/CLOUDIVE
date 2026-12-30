import { cost, costChange } from '@/lib/format'
import { vars } from '@/lib/style'

const HOT = 0.3

/** 모든 줄의 막대와 기준선을 같은 눈금으로 그린다 */
function Bar({ now, before, max }: { now: number; before: number; max: number }) {
  const percent = (value: number) => `${(value / max) * 100}%`
  return (
    <span className="bar" style={vars({ '--usual': percent(before) })}>
      <i className="fill" style={{ width: percent(now) }} />
    </span>
  )
}

type Props = {
  labels: { name: string; values: string[]; change: string } & (
    | { compare: React.ReactNode; barHeading?: never }
    | { compare?: never; barHeading: string }
  )
  /** values 의 첫째는 지금, 둘째는 견주는 때다. 셋째부터는 참고로 보여 준다 */
  rows: { name: string; values: number[] }[]
  /** 크게 늘어난 차이를 굵게 표시한다 */
  highlight?: boolean
}

export function CompareTable({ labels, rows, highlight }: Props) {
  const total = labels.values.map((_, i) => rows.reduce((sum, row) => sum + row.values[i]!, 0))
  const max = rows.reduce((largest, { values }) => Math.max(largest, values[0]!, values[1]!), 0) || 1
  const gap = (values: number[]) => values[0]! - values[1]!
  const emphasized = (values: number[]) => highlight && gap(values) > 0 && gap(values) >= values[1]! * HOT
  const columns: (number | 'change')[] = [...labels.values.keys()]
  columns.splice(2, 0, 'change')

  const cells = (values: number[], bold = false) => columns.map((column) => {
    const value = column === 'change' ? costChange(gap(values)) : cost(values[column]!)
    return (
      <td key={column} className="n">
        {column === 'change' && bold ? <strong>{value}</strong> : value}
      </td>
    )
  })
  return (
    <>
      <table className="rows compare">
        <thead>
          <tr>
            <th>{labels.name}</th>
            <th className="wide">
              <span>{labels.barHeading ?? <>{labels.compare} 기준</>}</span>
            </th>
            {columns.map((column) => (
              <th key={column} className="n">
                {column === 'change' ? labels.change : labels.values[column]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ name, values }) => (
            <tr key={name}>
              <td>
                <b>{name}</b>
              </td>
              <td className="wide">
                <Bar now={values[0]!} before={values[1]!} max={max} />
              </td>
              {cells(values, emphasized(values))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>합계</td>
            <td className="wide" />
            {cells(total)}
          </tr>
        </tfoot>
      </table>
      {labels.barHeading === undefined && (
        <p className="note">막대의 세로선은 {labels.values[1]} 비용입니다.</p>
      )}
    </>
  )
}

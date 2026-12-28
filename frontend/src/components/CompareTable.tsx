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
  /** 첫 칸 이름, 견주는 말, 그리고 values 와 순서가 같은 숫자 칸 이름 */
  labels: { name: string; compare: string; values: string[] }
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
  return (
    <>
      <table className="rows compare">
        <thead>
          <tr>
            <th>{labels.name}</th>
            <th className="wide">{labels.compare} 기준</th>
            {labels.values.map((label) => (
              <th key={label} className="n">
                {label}
              </th>
            ))}
            <th className="n">차이</th>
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
              {values.map((value, i) => (
                <td key={labels.values[i]} className="n">
                  {cost(value)}
                </td>
              ))}
              <td className="n">
                {emphasized(values) ? <strong>{costChange(gap(values))}</strong> : costChange(gap(values))}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>합계</td>
            <td className="wide" />
            {total.map((value, i) => (
              <td key={labels.values[i]} className="n">
                {cost(value)}
              </td>
            ))}
            <td className="n">{costChange(gap(total))}</td>
          </tr>
        </tfoot>
      </table>
      <p className="note">막대의 세로선은 {labels.values[1]} 비용입니다.</p>
    </>
  )
}

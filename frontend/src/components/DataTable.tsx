import type { ReactNode } from 'react'

export type Column<Row> = {
  label: string
  /** 머리 칸에 이름 말고 다른 것을 그릴 때 */
  head?: ReactNode
  /** 숫자는 오른쪽에 맞춘다 */
  number?: boolean
  /** 휴대폰에서 첫 줄에 둘 값과 둘째 줄에 이어 적을 값 */
  mobile?: 'grade' | 'name' | 'result' | 'value' | 'detail' | 'labeled' | 'hidden'
  cell: (row: Row) => ReactNode
}

type Props<Row> = {
  /** 화면에는 보이지 않고, 화면을 읽어 주는 도구가 쓴다 */
  caption: string
  columns: Column<Row>[]
  rows: Row[]
  rowKey: (row: Row) => string | number
  /** 옆의 그림이 가리키는 줄과, 줄에 마우스나 초점이 왔을 때 */
  marked?: string | number
  onMark?: (key: string | number) => void
}

/** 휴대폰에서 열의 자리를 정한 표는 한 건을 짧게 모아 보여 준다 */
export function DataTable<Row>({ caption, columns, rows, rowKey, marked, onMark }: Props<Row>) {
  const compact = columns.some((column) => column.mobile !== undefined)
  return (
    <table className={compact ? 'data-table compact' : 'data-table'}>
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {columns.map((column) => (
            <th
              key={column.label}
              scope="col"
              data-mobile={column.mobile}
              className={column.number ? 'number' : undefined}
            >
              {column.head ?? column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={rowKey(row)}
            className={marked === rowKey(row) ? 'marked' : undefined}
            onPointerEnter={onMark && (() => onMark(rowKey(row)))}
            onFocus={onMark && (() => onMark(rowKey(row)))}
          >
            {columns.map((column) => (
              <td
                key={column.label}
                data-label={column.label}
                data-mobile={compact ? column.mobile ?? 'detail' : undefined}
                className={column.number ? 'number' : undefined}
              >
                {compact && (
                  <span className={column.mobile === 'labeled' ? 'mobile-label' : 'mobile-label sr-only'}>
                    {column.label}{' '}
                  </span>
                )}
                {column.cell(row)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

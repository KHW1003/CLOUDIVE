import type { ReactNode } from 'react'

export type Column<Row> = {
  label: string
  /** 숫자는 오른쪽에 맞춘다 */
  number?: boolean
  cell: (row: Row) => ReactNode
}

type Props<Row> = {
  /** 화면에는 보이지 않고, 화면을 읽어 주는 도구가 쓴다 */
  caption: string
  columns: Column<Row>[]
  rows: Row[]
  rowKey: (row: Row) => string | number
}

/** 휴대폰에서는 줄마다 카드로 바뀐다 (F-00-04) */
export function DataTable<Row>({ caption, columns, rows, rowKey }: Props<Row>) {
  return (
    <table className="data-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.label} scope="col" className={column.number ? 'number' : undefined}>
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            {columns.map((column) => (
              <td
                key={column.label}
                data-label={column.label}
                className={column.number ? 'number' : undefined}
              >
                {column.cell(row)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

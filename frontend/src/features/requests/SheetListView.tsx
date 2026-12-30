/** 승인함과 받은 요청서의 목록. 한 줄을 누르면 요청서를 연다 (F-07-01, F-08-01) */
import type { ReactNode } from 'react'
import type { Schema } from '@/api/client'
import { DataTable, type Column } from '@/components/DataTable'
import { RowLink } from '@/components/Filters'
import { PageHead } from '@/components/PageHead'
import { CASE_STATUS } from '@/lib/codes'
import { daysBetween, dueText } from '@/lib/date'
import { costChange, monthDay } from '@/lib/format'

export type SheetRow = Schema['RequestRowOut']
type Props = { today: string; rows: SheetRow[]; onOpen: (row: SheetRow) => void }

function SheetList({
  metric,
  count,
  title,
  caption,
  rows,
  columns,
  onOpen,
}: {
  metric: string
  count: number
  title: string
  caption: string
  rows: SheetRow[]
  columns: Column<SheetRow>[]
  onOpen: (row: SheetRow) => void
}) {
  const big: ReactNode = (
    <>
      {count}
      <small>건</small>
    </>
  )
  return (
    <>
      <PageHead metric={metric} big={big} title={title} />
      {rows.length > 0 && (
        <section className="request-list">
          <h2>{caption}</h2>
          <DataTable
            caption={caption}
            rows={rows}
            rowKey={(row) => row.id}
            columns={[
              {
                label: '요청서',
                mobile: 'name',
                cell: (row) => (
                  <RowLink onOpen={() => onOpen(row)}>
                    {row.project_id} {row.service} 비용 확인 요청
                  </RowLink>
                ),
              },
              ...columns,
            ]}
          />
        </section>
      )}
    </>
  )
}

const waited = (today: string, since: string | null) => {
  const days = since ? daysBetween(since, today) : 0
  return days > 0 ? `${days}일째` : '오늘'
}

/** S-07 승인함. 서버가 오래 기다린 것부터 준다 */
export function ApprovalListView({ today, rows, onOpen }: Props) {
  const waiting = rows.filter((row) => row.status === 'approval_wait').length
  return (
    <SheetList
      metric="승인을 기다리는 요청서"
      count={waiting}
      title={
        waiting > 0 ? '오래 기다린 것부터 보여 드립니다.' : '승인을 기다리는 요청서가 없습니다.'
      }
      caption="승인함"
      rows={rows}
      onOpen={onOpen}
      columns={[
        { label: '받는 팀', mobile: 'detail', cell: (row) => row.team.name },
        { label: '쓴 사람', mobile: 'detail', cell: (row) => row.author.name },
        {
          label: '기다린 날',
          mobile: 'detail',
          cell: (row) => (
            <span className="two-lines">
              {waited(today, row.waiting_since)}
              {row.status !== 'approval_wait' && <small>{CASE_STATUS[row.status]}</small>}
            </span>
          ),
        },
        {
          label: '늘어난 비용',
          mobile: 'value',
          number: true,
          cell: (row) => costChange(row.increase_amount),
        },
      ]}
    />
  )
}

/** S-08 받은 요청서. 서버가 회신할 것을 기한이 이른 순서로 먼저 준다 */
export function InboxListView({ today, rows, onOpen }: Props) {
  const working = (row: SheetRow) => row.status === 'delivered' || row.status === 'in_progress'
  const waiting = rows.filter(working).length
  const late = rows.filter((row) => row.is_overdue).length
  return (
    <SheetList
      metric="회신할 요청서"
      count={waiting}
      title={
        rows.length === 0
          ? '받은 요청서가 없습니다.'
          : late > 0
            ? `${late}건은 회신 기한이 지났습니다.`
            : waiting > 0
              ? '모두 회신 기한 안에 있습니다.'
              : '모두 회신했습니다.'
      }
      caption="받은 요청서"
      rows={rows}
      onOpen={onOpen}
      columns={[
        { label: '상태', mobile: 'detail', cell: (row) => CASE_STATUS[row.status] },
        {
          label: '회신 기한',
          mobile: 'value',
          cell: (row) =>
            row.due_date && (
              <span className="two-lines">
                {monthDay(row.due_date)}
                {working(row) && (
                  <small>
                    {row.is_overdue ? (
                      <b>기한 지남, {dueText(today, row.due_date)}</b>
                    ) : (
                      dueText(today, row.due_date)
                    )}
                  </small>
                )}
              </span>
            ),
        },
        {
          label: '늘어난 비용',
          mobile: 'detail',
          number: true,
          cell: (row) => costChange(row.increase_amount),
        },
      ]}
    />
  )
}

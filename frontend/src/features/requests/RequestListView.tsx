/** S-06 요청서 목록 (F-06-12). 회신을 기다리는 것을 기한이 이른 순서로 먼저 보여 준다 */
import { DataTable } from '@/components/DataTable'
import { RowLink, Seg } from '@/components/Filters'
import { Figure, PageHead } from '@/components/PageHead'
import { DueChart } from '@/components/charts/DueChart'
import { CASE_STATUS, type CaseStatus } from '@/lib/codes'
import { teamName, type Place } from '@/lib/cost'
import { dueText } from '@/lib/date'
import { monthDay } from '@/lib/format'

export type RequestRow = Place & {
  id: string
  status: CaseStatus
  turn: { label: string; mine: boolean } | null
  /** 받는 팀에 보낸 날과 회신 기한. 아직 보내지 않았으면 null */
  sentOn: string | null
  dueDate: string | null
  changedOn: string
  onOpen?: () => void
}

const GROUPS = [
  { value: 'all', label: '전체', has: [] },
  { value: 'writing', label: '쓰는 중', has: ['drafting', 'rejected', 'author_check'] },
  { value: 'waiting', label: '승인 대기', has: ['approval_wait'] },
  { value: 'working', label: '회신 대기', has: ['delivered', 'in_progress'] },
  { value: 'replied', label: '회신 옴', has: ['done_reply', 'unable_reply'] },
  { value: 'done', label: '끝남', has: ['closed', 'canceled', 'dismissed'] },
] as const satisfies { value: string; label: string; has: CaseStatus[] }[]
export type RequestGroup = (typeof GROUPS)[number]['value']

/** 주소에 적힌 묶음. 묶음 대신 상태가 적혀 있으면 그 상태가 든 묶음을 고른다 */
export const groupOf = (group: string | null, status: string | null): RequestGroup =>
  GROUPS.find(({ value, has }) =>
    group ? value === group : status !== null && (has as readonly string[]).includes(status),
  )?.value ?? 'all'

const inGroup = (group: RequestGroup, { status }: RequestRow) =>
  group === 'all' ||
  (GROUPS.find(({ value }) => value === group)!.has as readonly CaseStatus[]).includes(status)

type Props = {
  today: string
  rows: RequestRow[]
  group: RequestGroup
  onChange: (group: RequestGroup) => void
}

export function RequestListView({ today, rows, group, onChange }: Props) {
  const ordered = [...rows].sort((a, b) => {
    const dueA = inGroup('working', a) ? a.dueDate : null
    const dueB = inGroup('working', b) ? b.dueDate : null
    if (dueA !== dueB) {
      if (dueA === null) return 1
      if (dueB === null) return -1
      return dueA.localeCompare(dueB)
    }
    return b.changedOn.localeCompare(a.changedOn)
  })
  const waiting = ordered.filter((row) => inGroup('working', row))
  const late = waiting.filter((row) => row.dueDate! < today).length
  const shown = ordered.filter((row) => inGroup(group, row))
  return (
    <>
      <PageHead
        metric="회신을 기다리는 요청서"
        big={
          <>
            {waiting.length}
            <small>건</small>
          </>
        }
        title={
          late > 0
            ? `${late}건은 회신 기한이 지났습니다.`
            : waiting.length > 0
              ? '모두 회신 기한 안에 있습니다.'
              : '기다리는 회신이 없습니다.'
        }
        figure={
          waiting.length > 0 && (
            <Figure title="언제까지 회신이 와야 하나">
              <DueChart
                today={today}
                rows={waiting.map((row) => ({
                  id: row.id,
                  name: `${row.project} ${row.service}`,
                  from: row.sentOn!,
                  due: row.dueDate!,
                }))}
              />
            </Figure>
          )
        }
      />
      <section className="request-list">
        <h2>요청서 목록</h2>
        <div className="tools">
          <Seg
            label="상태"
            value={group}
            onChange={onChange}
            options={GROUPS.map(({ value, label }) => ({
              value,
              label,
              count: rows.filter((row) => inGroup(value, row)).length,
            }))}
          />
        </div>
        {shown.length === 0 ? (
          <div className="none">
            <p>{rows.length > 0 ? '이 상태의 요청서가 없습니다.' : '아직 쓴 요청서가 없습니다.'}</p>
          </div>
        ) : (
          <DataTable
            caption="요청서 목록"
            rows={shown}
            rowKey={(row) => row.id}
            columns={[
              {
                label: '요청서',
                mobile: 'name',
                cell: (row) => (
                  <RowLink onOpen={row.onOpen}>
                    {row.project} {row.service} 비용 확인 요청
                  </RowLink>
                ),
              },
              { label: '받는 팀', mobile: 'detail', cell: (row) => teamName(row.team) },
              {
                label: '상태',
                mobile: 'detail',
                cell: (row) => (
                  <span className="two-lines">
                    {CASE_STATUS[row.status]}
                    {row.turn && (
                      <small>{row.turn.mine ? <b>{row.turn.label}</b> : row.turn.label}</small>
                    )}
                  </span>
                ),
              },
              {
                label: '회신 기한',
                mobile: 'value',
                cell: (row) =>
                  row.dueDate ? (
                    <span className="two-lines mobile-split">
                      <span className={inGroup('working', row) ? 'mobile-detail' : undefined}>
                        {monthDay(row.dueDate)}
                      </span>
                      {inGroup('working', row) && (
                        <small className={row.dueDate < today ? 'past-due' : undefined}>
                          {dueText(today, row.dueDate)}
                        </small>
                      )}
                    </span>
                  ) : (
                    '-'
                  ),
              },
              { label: '바뀐 날', mobile: 'hidden', number: true, cell: (row) => monthDay(row.changedOn) },
            ]}
          />
        )}
      </section>
    </>
  )
}

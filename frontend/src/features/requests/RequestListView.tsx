/** S-06 요청서 목록 (F-06-12). 회신을 기다리는 것을 기한이 이른 순서로 먼저 보여 준다 */
import { useState } from 'react'
import { DataTable } from '@/components/DataTable'
import { RowLink, Seg } from '@/components/Filters'
import { DueHead, DueTrack } from '@/components/charts/DueTrack'
import { dueScale } from '@/components/charts/dueScale'
import { SidePage } from '@/components/SidePage'
import { Room } from '@/features/rooms/Room'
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

/** 기한까지 얼마나 남았는지. 회신을 기다리지 않으면 지금 단계를 적는다 */
const dueState = (today: string, row: RequestRow) =>
  inGroup('working', row)
    ? dueText(today, row.dueDate!)
    : inGroup('done', row)
      ? '끝남'
      : inGroup('replied', row)
        ? '회신 옴'
        : '보내기 전'

type Props = {
  today: string
  rows: RequestRow[]
  group: RequestGroup
  onChange: (group: RequestGroup) => void
}

/** 우편함은 네 칸이다 */
const BOXES = 4

export function RequestListView({ today, rows, group, onChange }: Props) {
  /** 왼쪽 그림이 가리키는 요청서 */
  const [looked, setLooked] = useState<string | null>(null)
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
  const at = shown.find((row) => row.id === looked) ?? shown[0]
  const boxes =
    at && shown.indexOf(at) >= BOXES
      ? [...shown.slice(0, BOXES - 1), at]
      : shown.slice(0, BOXES)
  // 기준일을 아직 모르면 날짜 막대를 그리지 않는다
  const scale = today ? dueScale(today, shown) : null
  return (
    <SidePage
      className="requests-page"
      metric="회신을 기다리는 요청서"
      title={
        waiting.length === 0 ? (
          '기다리는 회신이 없습니다.'
        ) : late > 0 ? (
          <>
            {waiting.length}건 가운데 <span>{late}건이 기한을 넘겼습니다.</span>
          </>
        ) : (
          <>
            {waiting.length}건이 있고 <span>모두 기한 안에 있습니다.</span>
          </>
        )
      }
      picture={
        <Room
          kind="requests"
          data={{
            items: boxes.map((row) => ({
              id: row.id,
              late: inGroup('working', row) && row.dueDate! < today,
              closed: inGroup('done', row),
            })),
            pick: at?.id,
          }}
          onHover={(id) => id && setLooked(id)}
          onPick={(id) => shown.find((row) => row.id === id)?.onOpen?.()}
        />
      }
      foot={
        at && (
          <>
            <p>
              <b>
                {at.project} {at.service}
              </b>
              <span>
                {teamName(at.team)} · {CASE_STATUS[at.status]}
              </span>
            </p>
            <p className={`side-value ${inGroup('working', at) && at.dueDate! < today ? 'warning' : ''}`}>
              {at.dueDate && <small>회신 기한 {monthDay(at.dueDate)}</small>}
              <b>{dueState(today, at)}</b>
            </p>
          </>
        )
      }
    >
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
            marked={at?.id}
            onMark={(id) => setLooked(String(id))}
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
              ...(scale
                ? [
                    {
                      label: '보낸 날부터 기한까지',
                      mobile: 'hidden' as const,
                      head: <DueHead scale={scale} />,
                      cell: (row: RequestRow) => (
                        <DueTrack
                          scale={scale}
                          from={row.sentOn}
                          due={row.dueDate}
                          done={!inGroup('working', row)}
                        />
                      ),
                    },
                  ]
                : []),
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
        {shown.some((row) => row.sentOn) && (
          <p className="note due-note">
            막대는 보낸 날부터 회신 기한까지입니다. 빨간 부분은 기한을 넘긴 날입니다.
          </p>
        )}
      </section>
    </SidePage>
  )
}

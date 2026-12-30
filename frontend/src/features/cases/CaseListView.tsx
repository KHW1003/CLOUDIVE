/** S-04 건 목록. 경고 먼저, 같은 등급이면 많이 늘어난 것부터 */
import { useId, useRef, useState } from 'react'
import { DataTable } from '@/components/DataTable'
import { RowLink, Search, Seg, Select } from '@/components/Filters'
import { GradeLabel } from '@/components/Labels'
import { Loading } from '@/components/PageState'
import { SidePage } from '@/components/SidePage'
import { TurnBoxes, type TurnRow } from '@/components/charts/TurnBoxes'
import { Room } from '@/features/rooms/Room'
import { CASE_STATUS, GRADE, type CaseKind, type CaseStatus, type Grade } from '@/lib/codes'
import { teamName, type Place } from '@/lib/cost'
import { cost, costChange, monthDay, rate } from '@/lib/format'

export type CaseRow = Place & {
  id: string
  kind: CaseKind
  grade: Grade
  /** 최근 7일 비용. 안 쓰는 곳은 늘어난 비용 대신 이 값을 보여 준다 */
  recent: number
  change: number
  /** 새로 생긴 비용이면 null */
  rate: number | null
  /** 지난 기준일부터 줄어드는 중인지 */
  falling?: boolean
  investigated: boolean
  status: CaseStatus
  /** 지금 누구 차례인지. 끝났으면 null */
  turn: { label: string; mine: boolean } | null
  foundOn: string
  onOpen?: () => void
}

export type CaseQuery = {
  state: 'open' | 'closed' | 'all'
  look: '' | Grade | 'idle'
  status: '' | CaseStatus
  team: string
  text: string
  /** 찾은 날. 화면에서 고르지 않고 알림에서 들어올 때만 채워진다 */
  foundOn: string
}
export const ALL_OPEN: CaseQuery = {
  state: 'open',
  look: '',
  status: '',
  team: '',
  text: '',
  foundOn: '',
}

type Props = {
  query: CaseQuery
  onChange: (query: CaseQuery) => void
  /** 조건에 맞는 건 */
  rows: CaseRow[]
  /** 새 조건으로 불러오는 중. 앞 조건의 건을 보여 주지 않는다 */
  loading?: boolean
  /** 거르기 전, 끝나지 않은 건의 수와 차례 */
  open: { count: number; warnings: number; turns: TurnRow[] }
  /** 고를 수 있는 팀 */
  teams: string[]
  /** 닫은 건을 표 파일로 받는다 (F-04-03) */
  onDownload?: () => void
  /** 한 쪽에 다 들어가면 비운다 */
  page?: { now: number; last: number; onMove: (page: number) => void }
}

/** 평소 한 주와 최근 7일을 견주는 막대 두 개. 숫자는 옆 칸에 있다 */
function Pair({ row }: { row: CaseRow }) {
  const usual = row.recent - row.change
  const most = Math.max(usual, row.recent) || 1
  return (
    <span className="pair" aria-hidden="true">
      <i style={{ width: `${(usual / most) * 100}%` }} />
      <i
        className={row.kind === 'idle' ? '' : row.grade}
        style={{ width: `${(row.recent / most) * 100}%` }}
      />
    </span>
  )
}

export function CaseListView({
  query,
  onChange,
  rows,
  loading = false,
  open,
  teams,
  onDownload,
  page,
}: Props) {
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [mineOnly, setMineOnly] = useState(false)
  /** 왼쪽 그림이 가리키는 건 */
  const [looked, setLooked] = useState<string | null>(null)
  // 여러 쪽이면 다른 쪽에 있는 내 건이 빠지므로 거르지 않는다
  const mine = mineOnly && !page
  const shown = mine ? rows.filter((row) => row.turn?.mine) : rows
  const at = shown.find((row) => row.id === looked) ?? shown[0]
  // 모니터는 다섯 대다. 그 뒤의 건을 보면 마지막 모니터에 띄운다
  const monitors = at && shown.indexOf(at) > 4 ? [...shown.slice(0, 4), at] : shown.slice(0, 5)
  const filtersId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  // 쪽을 넘기면 목록의 처음으로 돌아간다
  const move = (to: number) => {
    page?.onMove(to)
    heading.current?.focus()
  }
  const set = (part: Partial<CaseQuery>) => onChange({ ...query, ...part })
  const filterCount = [
    query.look,
    query.status,
    query.team,
    query.text,
    query.foundOn,
    mine,
  ].filter(Boolean).length
  const filtered = filterCount > 0
  const stateLabel = { open: '끝나지 않은 건', closed: '끝난 건', all: '전체' }[query.state]
  return (
    <SidePage
      className="case-page"
      metric="끝나지 않은 건"
      title={
        open.count === 0 ? (
          '끝나지 않은 건이 없습니다.'
        ) : open.warnings > 0 ? (
          <>
            {open.count}건 가운데 <span>{open.warnings}건이 경고입니다.</span>
          </>
        ) : (
          <>
            {open.count}건이 있고 <span>경고는 없습니다.</span>
          </>
        )
      }
      picture={
        <Room
          kind="list"
          data={{
            items: loading
              ? []
              : monitors.map((row) => ({
                  id: row.id,
                  grade: row.kind === 'idle' ? null : row.grade,
                  usual: row.recent - row.change,
                  recent: row.recent,
                })),
            pick: at?.id,
          }}
          onHover={(id) => id && setLooked(id)}
          onPick={(id) => shown.find((row) => row.id === id)?.onOpen?.()}
        />
      }
      foot={
        at &&
        !loading && (
          <>
            <p>
              <b>
                {at.project} {at.service}
              </b>
              <span>
                {teamName(at.team)} · {CASE_STATUS[at.status]}
              </span>
            </p>
            <p className={`side-value ${at.kind === 'idle' ? '' : at.grade}`}>
              <small>{at.kind === 'idle' ? '최근 7일 비용' : '최근 7일 증가액'}</small>
              <b>{at.kind === 'idle' ? cost(at.recent) : costChange(at.change)}</b>
            </p>
          </>
        )
      }
    >
      {open.count > 0 && <TurnBoxes rows={open.turns} />}
      <section className="case-list">
        <h2 ref={heading} tabIndex={-1}>
          건 목록
        </h2>
        <button
          type="button"
          className="case-filter-toggle"
          aria-expanded={filtersOpen}
          aria-controls={filtersId}
          onClick={() => setFiltersOpen((value) => !value)}
        >
          <span>{stateLabel}</span>
          <b>필터{filterCount > 0 && ` ${filterCount}`}</b>
        </button>
        <div className="tools" id={filtersId}>
          <Seg
            label="끝났는지"
            value={query.state}
            onChange={(state) => set({ state })}
            options={[
              { value: 'open', label: '끝나지 않은 건' },
              { value: 'closed', label: '끝난 건' },
              { value: 'all', label: '전체' },
            ]}
          />
          <Select
            label="등급"
            value={query.look}
            onChange={(look) => set({ look })}
            options={[
              { value: '', label: '모든 등급' },
              { value: 'warning', label: GRADE.warning },
              { value: 'caution', label: GRADE.caution },
              { value: 'idle', label: '안 쓰는 곳' },
            ]}
          />
          <Select
            label="상태"
            value={query.status}
            onChange={(status) => set({ status })}
            options={[
              { value: '', label: '모든 상태' },
              ...Object.entries(CASE_STATUS).map(([value, label]) => ({
                value: value as CaseStatus,
                label,
              })),
            ]}
          />
          <Select
            label="팀"
            value={query.team}
            onChange={(team) => set({ team })}
            options={[
              { value: '', label: '모든 팀' },
              ...teams.map((team) => ({ value: team, label: team })),
            ]}
          />
          <Search label="프로젝트 이름 찾기" value={query.text} onChange={(text) => set({ text })} />
          {query.foundOn && (
            <button type="button" className="small-button" onClick={() => set({ foundOn: '' })}>
              {monthDay(query.foundOn)}에 찾은 건만 보는 중, 모두 보기
            </button>
          )}
          {!page && (
            <button
              type="button"
              className="small-button case-mine"
              aria-pressed={mineOnly}
              onClick={() => setMineOnly((value) => !value)}
            >
              내 차례만
            </button>
          )}
          {onDownload && query.state === 'closed' && (
            <button type="button" className="small-button last" onClick={onDownload}>
              표 파일로 받기
            </button>
          )}
        </div>
        {loading ? (
          <Loading />
        ) : shown.length === 0 ? (
          <div className="none">
            <p role="status">
              {filtered
                ? '조건에 맞는 건이 없습니다.'
                : {
                    open: '끝나지 않은 건이 없습니다.',
                    closed: '끝난 건이 없습니다.',
                    all: '건이 없습니다.',
                  }[query.state]}
            </p>
            {filtered && (
              <button
                type="button"
                className="small-button"
                onClick={() => {
                  setMineOnly(false)
                  onChange({ ...ALL_OPEN, state: query.state })
                }}
              >
                조건 지우기
              </button>
            )}
          </div>
        ) : (
          <DataTable
            caption="건 목록"
            rows={shown}
            rowKey={(row) => row.id}
            marked={at?.id}
            onMark={(id) => setLooked(String(id))}
            columns={[
              {
                label: '등급',
                mobile: 'grade',
                cell: (row) => <GradeLabel grade={row.grade} kind={row.kind} />,
              },
              {
                label: '프로젝트와 서비스',
                mobile: 'name',
                cell: (row) => (
                  <span className="two-lines mobile-split">
                    <span>
                      <RowLink onOpen={row.onOpen}>
                        {row.project} {row.service}
                      </RowLink>
                    </span>
                    <small className="mobile-detail">
                      <span className="sr-only">팀 </span>
                      {teamName(row.team)}
                    </small>
                  </span>
                ),
              },
              {
                label: '평소와 최근 7일',
                mobile: 'hidden',
                cell: (row) => <Pair row={row} />,
              },
              {
                label: '늘어난 비용',
                number: true,
                mobile: 'value',
                cell: (row) =>
                  row.kind === 'idle' ? (
                    <span className="two-lines idle-cost">
                      <span>-</span>
                      <small>
                        <span>7일 동안</span> <span>{cost(row.recent)}</span>
                      </small>
                    </span>
                  ) : (
                    <span className="two-lines mobile-split">
                      <b>{costChange(row.change)}</b>
                      <small className="mobile-detail">
                        {row.rate === null
                          ? '새 비용'
                          : `${rate(Math.abs(row.rate))} ${row.rate < 0 ? '감소' : '증가'}`}
                        {row.falling && ', 줄어드는 중'}
                      </small>
                    </span>
                  ),
              },
              { label: '조사', mobile: 'labeled', cell: (row) => (row.investigated ? '마침' : '아직') },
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
              { label: '찾은 날', mobile: 'detail', number: true, cell: (row) => monthDay(row.foundOn) },
            ]}
          />
        )}
        {page && !loading && (
          <nav className="tools" aria-label="쪽 넘기기" style={{ marginTop: 18 }}>
            <button
              type="button"
              className="small-button"
              disabled={page.now === 1}
              onClick={() => move(page.now - 1)}
            >
              이전
            </button>
            <span>
              {page.last}쪽 가운데 {page.now}쪽
            </span>
            <button
              type="button"
              className="small-button"
              disabled={page.now === page.last}
              onClick={() => move(page.now + 1)}
            >
              다음
            </button>
          </nav>
        )}
      </section>
    </SidePage>
  )
}

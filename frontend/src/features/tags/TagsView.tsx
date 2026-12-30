/** S-10 태그 현황의 모양: 태그가 없는 비용과 확인 부서 지정 */
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import { Gauge } from '@/components/charts/Gauge'
import { RankBars } from '@/components/charts/RankBars'
import { ConfirmDialog } from '@/components/Dialog'
import { DataTable } from '@/components/DataTable'
import { RowLink } from '@/components/Filters'
import { Decide, Figure } from '@/components/PageHead'
import { SidePage } from '@/components/SidePage'
import { Room } from '@/features/rooms/Room'
import { teamName } from '@/lib/cost'
import { cost, costChange, monthDay, rate } from '@/lib/format'

export type TeamPick = { team: string; confidence: number; reason?: string }

/** 관리자가 확인 부서를 지정할 때만 넘긴다 */
type Assign = {
  /** rate 가 null 이면 새로 생긴 비용이다 */
  finding: { project: string; service: string; recent: number; rate: number | null }
  /** 태그 추천. 추천 기능이 없으면 비운다 */
  picks?: TeamPick[]
  teams?: string[]
  /** 정한 팀. 아직이면 null */
  team: string | null
  pending?: boolean
  onAssign: (team: string) => void
  onBack: () => void
}

/** 확인 부서를 기다리는 건 (F-10-03) */
export type Waiting = {
  id: number
  project: string
  service: string
  change: number
  foundOn: string
  onOpen: () => void
}

type Props = {
  /** 팀과 환경 태그가 둘 다 있는 비용의 비율과, 줄 수로 센 비율 */
  byCost: number
  byLine: number
  /** 최근 28일의 태그 없는 비용. 큰 곳부터 */
  missing: { project: string; tag: string; recent: number }[]
  assign?: Assign
  /** 관리자에게만 보여 준다. 오래된 것부터 */
  waiting?: Waiting[]
}

/** 1순위 확신도가 이보다 낮으면 추천하지 않는다 */
const SURE = 0.8

export function TagsView({ byCost, byLine, missing, assign, waiting }: Props) {
  const none = missing.reduce((total, row) => total + row.recent, 0)
  const table = missing.length === 0 ? (
    <p className="note">모든 비용에 태그가 붙어 있습니다.</p>
  ) : (
    <RankBars
      label="태그가 없는 비용이 큰 곳부터"
      rows={missing.map((row) => ({
        id: row.project,
        name: row.project,
        side: `${row.tag} 태그 없음`,
        value: row.recent,
        text: cost(row.recent),
      }))}
    />
  )
  const tagged = (
    <Figure title="태그가 모두 붙은 비율" note="빈 쪽이 태그가 없는 비용입니다.">
      <Gauge value={byCost} name="비용으로 세면">
        <p>
          줄 수로 세면 <b>{rate(byLine)}</b>
        </p>
      </Gauge>
    </Figure>
  )
  if (assign) {
    return (
      <AssignTeam {...assign}>
        <div className="split even assigning">
          <Figure title="태그가 없는 비용">{table}</Figure>
          {tagged}
        </div>
      </AssignTeam>
    )
  }
  return (
    <SidePage
      className="tags-page"
      metric="최근 28일의 비용"
      title={missing.length === 0 ? '모두 태그가 있습니다.' : `${cost(none)}에 태그가 없습니다.`}
      sub="태그는 비용에 붙이는 이름표입니다. 팀과 환경 이름표가 모두 있어야 붙은 것으로 셉니다."
      picture={<Room kind="tags" data={{ assigned: missing.length === 0 }} />}
      foot={
        <p className="side-value huge">
          <small>태그가 모두 붙은 비용</small>
          <b>{rate(byCost)}</b>
        </p>
      }
    >
      {waiting && <WaitingList rows={waiting} />}
      <Figure title="태그가 없는 비용">{table}</Figure>
      {tagged}
    </SidePage>
  )
}

function WaitingList({ rows }: { rows: Waiting[] }) {
  const title = '확인 부서를 지정할 건'
  return (
    <section className="request-list">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="note">확인 부서를 지정할 건이 없습니다.</p>
      ) : (
        <DataTable
          caption={title}
          rows={rows}
          rowKey={(row) => row.id}
          columns={[
            {
              label: '건',
              mobile: 'name',
              cell: (row) => (
                <RowLink onOpen={row.onOpen}>
                  {row.project} {row.service}
                </RowLink>
              ),
            },
            { label: '찾은 날', mobile: 'detail', cell: (row) => monthDay(row.foundOn) },
            {
              label: '늘어난 비용',
              mobile: 'value',
              number: true,
              cell: (row) => costChange(row.change),
            },
          ]}
        />
      )}
    </section>
  )
}

/** 비용이 어떻게 바뀌었는지. 기다리는 동안 줄었을 수도 있다 */
const changed = (value: number | null) =>
  value === null
    ? '새 비용이 생겼지만'
    : value > 0
      ? `비용이 ${rate(value)} 늘었지만`
      : '지금은 비용이 줄었지만'

function AssignTeam({
  finding,
  picks,
  teams,
  team,
  pending,
  onAssign,
  onBack,
  children,
}: Assign & { children: ReactNode }) {
  const first = picks?.[0]
  const recommend = first && first.confidence >= SURE
  const [selection, setSelection] = useState('')
  const [asking, setAsking] = useState(false)
  const chosen = team ?? (selection || (recommend ? first.team : ''))
  const choosing = !team && recommend
  const listed = choosing && picks!.some((pick) => pick.team === chosen)
  const { project } = finding
  const assignButton = (
    <Button primary disabled={!chosen} pending={pending} onClick={() => setAsking(true)}>
      {chosen ? `${teamName(chosen)}으로 지정하기` : '확인 부서로 지정하기'}
    </Button>
  )
  return (
    <>
      <SidePage
        className="tags-page assign-page"
        asName
        metric="태그 없음"
        title={`${project} ${finding.service}`}
        sub={team ? teamName(team) : '확인 부서 미정'}
        picture={<Room kind="tags" data={{ assigned: team !== null }} />}
        foot={
          <p className="side-value huge">
            <small>최근 7일 비용</small>
            <b>{cost(finding.recent)}</b>
          </p>
        }
      >
        <h1>
          {team
            ? `${project} 비용의 확인 부서를 ${teamName(team)}으로 지정했습니다.`
            : `${changed(finding.rate)} 누구에게 물어볼지 모릅니다.`}
        </h1>
        <p className="lead">
          {team
            ? '작성자에게 알렸습니다. 원래 태그와 태그가 모두 붙은 비율은 그대로입니다.'
            : '팀 태그(비용에 붙이는 팀 이름표)가 비어 있습니다. 확인 부서를 지정하면 작성자가 요청서를 쓸 수 있습니다.'}
        </p>
          <Figure
            title={picks ? '확인 부서 추천' : '확인 부서'}
            note={recommend ? '1순위가 점선 기준보다 낮으면 추천하지 않습니다.' : undefined}
          >
            {recommend ? (
              <div className="picks" role="radiogroup" aria-label="확인 부서">
                <span className="pick-heading" aria-hidden="true">확신도</span>
                <span className="pick-limit" style={{ left: `${SURE * 100}%` }}>
                  <span>{SURE * 100}%</span>
                </span>
                {picks.map((pick, index) => (
                  <label key={pick.team} className={index === 0 ? 'first' : undefined}>
                    <input
                      type="radio"
                      name="team"
                      value={pick.team}
                      checked={chosen === pick.team}
                      disabled={team !== null}
                      onChange={() => setSelection(pick.team)}
                    />
                    <span className="pick-team">
                      <span>
                        <b>{teamName(pick.team)}</b>
                        {choosing && index === 0 && <small>추천</small>}
                      </span>
                      {pick.reason && <small>{pick.reason}</small>}
                    </span>
                    <span className="bar sure" aria-hidden="true">
                      <i className="fill" style={{ width: `${pick.confidence * 100}%` }} />
                    </span>
                    <strong>
                      <span className="pick-prefix">확신도 </span>
                      {(pick.confidence * 100).toFixed(1)}%
                    </strong>
                  </label>
                ))}
              </div>
            ) : (
              <>
                {picks && <p>추천을 보류했습니다.</p>}
                {picks && !teams?.length && picks.length > 0 && (
                  <div className="manual-teams" role="radiogroup" aria-label="확인 부서">
                    {picks.map((pick) => (
                      <label key={pick.team}>
                        <input
                          type="radio"
                          name="team"
                          value={pick.team}
                          checked={chosen === pick.team}
                          disabled={team !== null}
                          onChange={() => setSelection(pick.team)}
                        />
                        {teamName(pick.team)}
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
            {teams && teams.length > 0 && (
              <label className="team-select">
                전체 팀에서 고르기
                <select
                  value={!listed && teams.includes(chosen) ? chosen : ''}
                  disabled={team !== null}
                  onChange={(event) => setSelection(event.target.value)}
                >
                  <option value="" disabled>{choosing ? '다른 팀 고르기' : '팀을 고르십시오'}</option>
                  {teams.map((name) => (
                    <option key={name} value={name}>{teamName(name)}</option>
                  ))}
                </select>
              </label>
            )}
            {choosing && <div className="pick-action">{assignButton}</div>}
          </Figure>
      </SidePage>
      {children}
      {team ? (
        <Decide text="이 지정은 이 건에만 쓰입니다.">
          <Button onClick={onBack}>기준일로 돌아가기</Button>
        </Decide>
      ) : !recommend && (
        <Decide text="확인 부서를 고르십시오.">
          {assignButton}
        </Decide>
      )}
      {asking && chosen && (
        <ConfirmDialog
          title={`${teamName(chosen)}으로 지정합니까?`}
          actionLabel="지정합니다"
          onClose={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false)
            onAssign(chosen)
          }}
        >
          <p style={{ overflowWrap: 'anywhere' }}>
            <b>{project} {finding.service}</b>
          </p>
          <p>작성자에게 바로 알립니다. 원래 데이터의 태그는 바꾸지 않습니다.</p>
        </ConfirmDialog>
      )}
    </>
  )
}

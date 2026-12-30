/** S-05 건 상세의 모양: AI 조사 결과와 근거 */
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import { DayLine } from '@/components/charts/DayLine'
import { Ring } from '@/components/charts/Gauge'
import { RankBars } from '@/components/charts/RankBars'
import { Units } from '@/components/charts/Units'
import { DataTable } from '@/components/DataTable'
import { ConfirmDialog } from '@/components/Dialog'
import { GradeLabel } from '@/components/Labels'
import { Decide, Figure } from '@/components/PageHead'
import { SidePage } from '@/components/SidePage'
import { showToast } from '@/components/toastStore'
import { Room } from '@/features/rooms/Room'
import { whereIs } from '@/lib/cloud'
import { CASE_STATUS, GRADE, NO_TAG, type CaseKind, type CaseStatus } from '@/lib/codes'
import { teamName, type DayCost, type Finding } from '@/lib/cost'
import { cost, monthDay, rate, rateChange } from '@/lib/format'

/** "이상 아님으로 닫기"의 이유 (F-05-05) */
const REASONS = ['계획된 증가', '일시적 증가', '잘못 찾음', '기타']

export type Investigation = {
  /** 한 문장으로 쓴 원인과 그 설명 */
  title: string
  cause: string
  servers: { before: number; after: number }
  evidence: {
    value: string
    title: string
    body: string
    source: string
    table?: {
      columns: string[]
      rows: (string | number)[][]
      /** 비교한 행의 인덱스. 첫 행은 0 */
      compared?: number[]
    }
  }[]
  /** 다른 원인이 아닌 이유 */
  others: { cause: string; reason: string }[]
  /** 확인 부서에 물어볼 것 */
  questions: string[]
}

/** 새로 생긴 비용은 증가율이, 안 쓰는 곳은 평소와 비중도 없다 */
type CaseFinding = Omit<Finding, 'average' | 'rate' | 'share'> & {
  [Key in 'average' | 'rate' | 'share']: number | null
}

type Props = {
  finding: CaseFinding
  kind?: CaseKind
  /** 등급의 기준 아래로 내려온 건 */
  falling?: boolean
  days: DayCost[]
  since?: string
  /** 탐지가 예상한 한 주 비용과 범위 */
  expected?: { cost: number; low: number; high: number }
  /** 등급을 정할 때 쓴 기준. 최소 증가액은 정했을 때만 있다 */
  criteria?: { rate: number; share: number; limit: number | null }
  /** 안 쓰는 곳: 같은 sku 의 중앙값과 견준 비율 */
  ratios?: { usage: number; cost: number }
  /** 켜 둔 리소스 수. 기록이 없으면 비운다 */
  resources?: { before: number; after: number }
  /** 팀마다 늘어난 비용. 태그가 없는 몫이면 팀이 null */
  shares?: { team: string | null; change: number }[]
  investigation?: Investigation
  /** 조사 결과가 없을 때 그 자리에 적는 말 */
  investigationNote?: string
  status: CaseStatus
  foundOn?: string
  /** 처리 이력 (F-05-06) */
  history?: ReactNode
  /** 요청서를 만드는 동안 */
  pending?: boolean
  /** 아래 넷은 할 수 있을 때만 넘긴다. 없으면 버튼도 없다 */
  onWrite?: () => void
  onDismiss?: (reason: string) => void
  onRequest?: () => void
  /** 관리자가 부서를 지정하러 갈 때 */
  onAssign?: () => void
  onHome: () => void
  /** 작성자가 아닌 사람이 볼 때. 처리하는 버튼 대신 목록으로 돌아가는 버튼만 둔다 */
  onList?: () => void
}

function revealEvidence(panel: HTMLDivElement | null) {
  if (!panel || window.innerWidth <= 700 || !panel.scrollIntoView) return

  const decision = panel.closest('main')?.querySelector('.decide')
  const height = decision?.getBoundingClientRect().height ?? 0
  panel.style.setProperty('--case-decision-height', `${height}px`)
  if (panel.getBoundingClientRect().bottom <= window.innerHeight - height) return

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? true
  panel.scrollIntoView({
    block: 'nearest',
    inline: 'nearest',
    behavior: reduced ? 'instant' : 'smooth',
  })
}

function EvidenceRow({ item }: { item: Investigation['evidence'][number] }) {
  const [open, setOpen] = useState(false)
  const { table } = item
  const content = (
    <>
      <strong>{item.value}</strong>
      <span className="evidence-text">
        <b>{item.title}</b>
        <span> {item.body}</span>
        <small>조회: {item.source}</small>
      </span>
      {table && <span aria-hidden="true">{open ? '−' : '+'}</span>}
    </>
  )

  return (
    <li>
      {table ? (
        <button
          type="button"
          className="evidence-line"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {content}
        </button>
      ) : (
        <div className="evidence-line">{content}</div>
      )}
      {table && open && (
        <div className="evidence-table" ref={revealEvidence}>
          <DataTable<{ cells: (string | number)[], index: number }>
            caption={`${item.title} 조회 결과`}
            rows={table.rows.map((cells, index) => ({ cells, index }))}
            rowKey={(row) => row.index}
            columns={table.columns.map((label, index) => ({
              label,
              number: table.rows.length > 0 && table.rows.every((row) => typeof row[index] === 'number'),
              cell: (row) =>
                table.compared?.includes(row.index) ? <b>{row.cells[index]}</b> : row.cells[index],
            }))}
          />
        </div>
      )}
    </li>
  )
}

/** AI 조사 결과가 없을 때의 제목. 알림의 문구와 같다 (명세서 5.4) */
function headline(kind: CaseKind, value: number | null) {
  if (kind === 'idle') return '쓰지 않는데 비용이 나가는 곳이 있습니다.'
  if (value === null) return '새 비용이 생겼습니다.'
  return `비용이 지난 4주 평균보다 ${rate(Math.abs(value))} ${value < 0 ? '줄었습니다' : '늘었습니다'}.`
}

function Basis({ finding, expected, criteria, ratios }: Pick<Props, 'finding' | 'expected' | 'criteria' | 'ratios'>) {
  const limits = criteria && [
    // 새로 생긴 비용은 비중으로만 등급을 정한다 (명세서 5.1)
    finding.rate !== null && `증가율 ${rate(criteria.rate)} 이상`,
    `비중 ${rate(criteria.share)} 이상`,
    criteria.limit !== null && `증가액 ${cost(criteria.limit)} 이상`,
  ]
  return (
    <section>
      <h2>이렇게 찾았습니다</h2>
      <dl className="ruled">
        {expected && (
          <div>
            <dt>예상한 한 주 비용</dt>
            <dd>
              {cost(expected.cost)} (예상 범위 {cost(expected.low)} ~ {cost(expected.high)})
            </dd>
          </div>
        )}
        {limits && (
          <div>
            <dt>{GRADE[finding.grade]} 기준</dt>
            <dd>{limits.filter(Boolean).join(', ')}</dd>
          </div>
        )}
        {ratios && (
          <>
            <div>
              <dt>사용량</dt>
              <dd>같은 sku 중앙값의 {rate(ratios.usage)}</dd>
            </div>
            <div>
              <dt>비용</dt>
              <dd>같은 sku 중앙값의 {rate(ratios.cost)}</dd>
            </div>
          </>
        )}
      </dl>
    </section>
  )
}

export function CaseView({
  finding,
  kind = 'increase',
  falling = false,
  days,
  since,
  expected,
  criteria,
  ratios,
  resources,
  shares = [],
  investigation,
  investigationNote,
  status,
  foundOn,
  history,
  pending,
  ...on
}: Props) {
  const questions = investigation?.questions ?? []
  const team = teamName(finding.team)
  const isIdle = kind === 'idle'
  const units = resources ?? investigation?.servers
  const unitName = resources ? '리소스' : '서버'
  const [reason, setReason] = useState<string | null>(null)
  const [otherReason, setOtherReason] = useState('')
  const [invalidReason, setInvalidReason] = useState(false)

  const closeReason = () => {
    setReason(null)
    setOtherReason('')
    setInvalidReason(false)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(questions.join('\n'))
      showToast(`질문 ${questions.length}개를 복사했습니다.`)
    } catch {
      showToast('복사하지 못했습니다. 문장을 직접 골라 복사해 주십시오.')
    }
  }

  return (
    <>
      <SidePage
        className="case-overview"
        asName
        metric={
          <span className="case-meta">
            <GradeLabel grade={finding.grade} kind={kind} />
            <span>{CASE_STATUS[status]}</span>
            {falling && <span>줄어드는 중</span>}
            {foundOn && (
              <span>
                찾은 날 {/^(\d{4})-\d{2}-\d{2}$/.test(foundOn) ? monthDay(foundOn) : foundOn}
              </span>
            )}
          </span>
        }
        title={`${finding.project} ${finding.service}`}
        sub={[team, whereIs(finding.regions)].filter(Boolean).join(' · ')}
        picture={
          <Room
            kind="case"
            data={{
              grade: isIdle ? null : finding.grade,
              grown: units !== undefined && units.after > units.before,
            }}
          />
        }
        foot={
          <p className={`side-value huge ${isIdle ? '' : finding.grade}`}>
            <small>{isIdle ? '안 쓰는 곳의 최근 7일 비용' : '최근 7일 증가액'}</small>
            <b>
              {!isIdle && <i aria-hidden="true">{finding.change < 0 ? '▼' : '▲'}</i>}
              {cost(Math.abs(finding.change))}
            </b>
          </p>
        }
      >
        <h1>{investigation?.title ?? headline(kind, finding.rate)}</h1>
        {investigation && (
          <p className="lead">
            {investigation.cause} <span className="by">AI 추정</span>
          </p>
        )}
        {days.length > 0 && (
          <Figure title="최근 5주의 하루 비용">
            <DayLine
              days={days}
              usual={finding.average ? finding.average / 7 : undefined}
              since={since}
              grade={finding.grade}
            />
          </Figure>
        )}
        <dl className="figures">
          <div>
            <dt>평소 한 주</dt>
            <dd>{cost(finding.average)}</dd>
          </div>
          <div>
            <dt>최근 7일</dt>
            <dd>{cost(finding.recent)}</dd>
          </div>
          <div>
            <dt>평소보다</dt>
            <dd className={finding.rate === null || finding.rate > 0 ? 'hot' : undefined}>
              {finding.rate === null && !isIdle ? '새 비용' : rateChange(finding.rate)}
            </dd>
          </div>
          <div>
            <dt>회사 전체 증가액 중</dt>
            <dd>
              {rate(finding.share)}
              {finding.share !== null && <Ring value={finding.share} />}
            </dd>
          </div>
        </dl>
      </SidePage>
      <div className="split even">
        <div>
          {units && (
            <Figure
              title={`켜 둔 ${unitName}`}
              note={
                investigation &&
                '숫자는 코드가 계산했고, 설명 문장은 AI가 썼습니다. 서비스는 비용 데이터를 읽기만 합니다.'
              }
            >
              {units.after > units.before ? (
                <Units {...units} unit={resources ? '개' : '대'} name={unitName} />
              ) : (
                <p>
                  평소 {units.before}개, 지금 {units.after}개입니다.
                </p>
              )}
            </Figure>
          )}
          {investigation && (
            <section>
              <h2>다른 원인이 아닌 이유</h2>
              <dl className="ruled">
                {investigation.others.map((other) => (
                  <div key={other.cause}>
                    <dt>{other.cause}</dt>
                    <dd>{other.reason}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {(expected || criteria || ratios) && (
            <Basis finding={finding} expected={expected} criteria={criteria} ratios={ratios} />
          )}
        </div>
        <div>
          {investigation ? (
            <>
              <section>
                <h2>이렇게 판단했습니다</h2>
                <ol className="evidence">
                  {investigation.evidence.map((item) => (
                    <EvidenceRow key={item.title} item={item} />
                  ))}
                </ol>
              </section>
              <section>
                <h2>{team}에 물어볼 것</h2>
                <ol className="ask">
                  {questions.map((question) => (
                    <li key={question}>{question}</li>
                  ))}
                </ol>
                <button type="button" className="small-button" onClick={() => void copy()}>
                  질문 복사하기
                </button>
              </section>
            </>
          ) : (
            <section>
              <h2>AI 조사 결과</h2>
              <p>{investigationNote}</p>
            </section>
          )}
          {shares.length > 0 && (
            <section>
              <h2>팀별 몫</h2>
              <RankBars
                label="팀마다 늘어난 비용"
                rows={shares.map((share) => ({
                  id: share.team ?? NO_TAG,
                  name: share.team ?? NO_TAG,
                  value: share.change,
                  text: cost(share.change),
                }))}
              />
            </section>
          )}
        </div>
      </div>
      {history}
      {reason && (
        <ConfirmDialog
          title="이상 아님으로 닫습니까?"
          actionLabel="닫습니다"
          onClose={closeReason}
          onConfirm={() => {
            const value = reason === '기타' ? otherReason.trim() : reason
            if (!value) {
              setInvalidReason(true)
              return
            }
            closeReason()
            on.onDismiss?.(value)
          }}
        >
          {reason === '기타' ? (
            <>
              <label className="dismiss-reason">
                기타 이유
                <input
                  type="text"
                  value={otherReason}
                  aria-invalid={invalidReason}
                  aria-describedby={invalidReason ? 'dismiss-error' : undefined}
                  onChange={(event) => {
                    setOtherReason(event.target.value)
                    setInvalidReason(false)
                  }}
                />
              </label>
              {invalidReason && (
                <p id="dismiss-error" role="alert">이유를 적어 주십시오.</p>
              )}
              <p>비용이 20% 넘게 더 커지면 다시 알립니다.</p>
            </>
          ) : (
            <p>
              이유는 "{reason}"입니다. 비용이 20% 넘게 더 커지면 다시 알립니다.
            </p>
          )}
        </ConfirmDialog>
      )}
      {on.onList ? (
        <Decide text={`작성자가 처리하는 건입니다. 지금 상태는 ${CASE_STATUS[status]}입니다.`}>
          <Button onClick={on.onList}>건 목록으로 가기</Button>
        </Decide>
      ) : status === 'dismissed' ? (
        <Decide text="이상 아님으로 닫았습니다. 비용이 20% 넘게 더 커지면 다시 알립니다.">
          <Button onClick={on.onHome}>홈으로 가기</Button>
        </Decide>
      ) : status === 'new' || status === 'checked' ? (
        <Decide
          text={
            finding.team
              ? `확인 부서는 ${team}입니다. ${on.onDismiss ? '요청서를 쓰거나, 이유를 골라 닫으십시오.' : '요청서를 써서 확인을 요청하십시오.'}`
              : '확인 부서가 미정입니다. 요청서 쓰기를 누르면 관리자에게 지정을 요청합니다.'
          }
        >
          {on.onDismiss && (
            <details className="pop">
              <summary>이상 아님으로 닫기</summary>
              <div>
                {REASONS.map((item) => (
                  <button key={item} type="button" onClick={() => setReason(item)}>
                    {item}
                  </button>
                ))}
              </div>
            </details>
          )}
          {on.onWrite && (
            <Button primary pending={pending} onClick={on.onWrite}>
              요청서 쓰기
            </Button>
          )}
        </Decide>
      ) : on.onAssign ? (
        <Decide text="확인 부서가 미정입니다. 부서를 지정해 주십시오.">
          <Button primary onClick={on.onAssign}>
            부서 지정
          </Button>
        </Decide>
      ) : status === 'team_wait' ? (
        <Decide text="확인 부서를 지정해야 합니다. 관리자에게 알렸습니다.">
          <Button onClick={on.onHome}>홈으로 가기</Button>
        </Decide>
      ) : (
        <Decide text={`이 건의 요청서는 지금 ${CASE_STATUS[status]} 상태입니다.`}>
          {on.onRequest && (
            <Button primary onClick={on.onRequest}>
              요청서 보기
            </Button>
          )}
        </Decide>
      )}
    </>
  )
}

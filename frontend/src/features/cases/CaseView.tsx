/** S-05 건 상세의 모양: AI 조사 결과와 근거 */
import { useState } from 'react'
import { Button } from '@/components/Button'
import { DayLine } from '@/components/charts/DayLine'
import { Ring } from '@/components/charts/Gauge'
import { Units } from '@/components/charts/Units'
import { DataTable } from '@/components/DataTable'
import { ConfirmDialog } from '@/components/Dialog'
import { Decide, Figure, PageHead } from '@/components/PageHead'
import { showToast } from '@/components/toastStore'
import { whereIs } from '@/lib/cloud'
import { CASE_STATUS, type CaseStatus } from '@/lib/codes'
import { teamName, type DayCost, type Finding } from '@/lib/cost'
import { cost, monthDay, rate } from '@/lib/format'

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
    table?: { columns: string[]; rows: (string | number)[][] }
  }[]
  /** 다른 원인이 아닌 이유 */
  others: { cause: string; reason: string }[]
  /** 담당 팀에 물어볼 것 */
  questions: string[]
}

type Props = {
  finding: Finding
  days: DayCost[]
  since: string
  investigation: Investigation
  status: CaseStatus
  foundOn?: string
  onWrite: () => void
  onDismiss: (reason: string) => void
  onRequest: () => void
  onHome: () => void
  /** 작성자가 아닌 사람이 볼 때. 처리하는 버튼 대신 목록으로 돌아가는 버튼만 둔다 */
  onList?: () => void
}

function EvidenceRow({
  item,
  servers,
}: {
  item: Investigation['evidence'][number]
  servers: Investigation['servers']
}) {
  const [open, setOpen] = useState(false)
  const { table } = item
  const counts = `${item.value} ${item.title} ${item.body}`
    .replaceAll(',', '')
    .match(/\d+(?=\s*대)/g)
  const compact = counts?.some((count) =>
    [servers.before, servers.after].includes(Number(count)),
  )
  const content = (
    <>
      {!compact && <strong>{item.value}</strong>}
      <span className="evidence-text">
        <b>{item.title}</b>
        {!compact && ` ${item.body}`}
        <small>조회: {item.source}</small>
      </span>
      {table && <span aria-hidden="true">{open ? '−' : '+'}</span>}
    </>
  )

  return (
    <li className={compact ? 'compact' : undefined}>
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
        <div className="evidence-table">
          <DataTable<{ cells: (string | number)[], index: number }>
            caption={`${item.title} 조회 결과`}
            rows={table.rows.map((cells, index) => ({ cells, index }))}
            rowKey={(row) => row.index}
            columns={table.columns.map((label, index) => ({
              label,
              number: table.rows.length > 0 && table.rows.every((row) => typeof row[index] === 'number'),
              cell: (row) => row.cells[index],
            }))}
          />
        </div>
      )}
    </li>
  )
}

export function CaseView({ finding, days, since, investigation, status, foundOn, ...on }: Props) {
  const { title, cause, servers, evidence, others, questions } = investigation
  const team = teamName(finding.team)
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
      <PageHead
        metric={['최근 7일 증가액', `${finding.project} ${finding.service}`, team, whereIs(finding.regions)]
          .filter(Boolean)
          .join(' · ')}
        big={
          <>
            <span className="case-meta">
              <span className={finding.grade}>
                <span aria-hidden="true">⚠︎</span> {finding.grade === 'warning' ? '경고' : '주의'}
              </span>
              <span>{CASE_STATUS[status]}</span>
              {foundOn && (
                <span>
                  찾은 날 {/^(\d{4})-\d{2}-\d{2}$/.test(foundOn) ? monthDay(foundOn) : foundOn}
                </span>
              )}
            </span>
            <span className={finding.grade}>
              <small>▲</small>
              {cost(finding.change)}
            </span>
          </>
        }
        title={title}
        sub={
          <>
            {cause} <span className="by">AI 추정</span>
          </>
        }
        figure={
          <Figure title="최근 5주의 하루 비용">
            <DayLine days={days} usual={finding.average / 7} since={since} grade={finding.grade} />
          </Figure>
        }
      />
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
          <dd className="hot">▲{rate(finding.rate)}</dd>
        </div>
        <div>
          <dt>회사 전체 증가액 중</dt>
          <dd>
            {rate(finding.share)}
            <Ring value={finding.share} />
          </dd>
        </div>
      </dl>
      <div className="split even">
        <div>
          <Figure
            title="켜 둔 서버"
            note="숫자는 코드가 계산했고, 설명 문장은 AI가 썼습니다. 서비스는 비용 데이터를 읽기만 합니다."
          >
            <Units {...servers} unit="대" name="서버" />
          </Figure>
          <section>
            <h2>다른 원인이 아닌 이유</h2>
            <dl className="ruled">
              {others.map((other) => (
                <div key={other.cause}>
                  <dt>{other.cause}</dt>
                  <dd>{other.reason}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
        <div>
          <section>
            <h2>이렇게 판단했습니다</h2>
            <ol className="evidence">
              {evidence.map((item) => (
                <EvidenceRow key={item.title} item={item} servers={servers} />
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
        </div>
      </div>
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
            on.onDismiss(value)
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
        <Decide text={`담당 팀은 ${team}입니다. 요청서를 쓰거나, 이유를 골라 닫으십시오.`}>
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
          <Button primary onClick={on.onWrite}>
            요청서 쓰기
          </Button>
        </Decide>
      ) : (
        <Decide text={`이 건의 요청서는 지금 ${CASE_STATUS[status]} 상태입니다.`}>
          <Button primary onClick={on.onRequest}>
            요청서 보기
          </Button>
        </Decide>
      )}
    </>
  )
}

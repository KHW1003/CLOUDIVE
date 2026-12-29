/** 요청서, 승인함, 받은 요청서가 함께 쓰는 조각 */
import type { ReactNode } from 'react'
import { TwoBars } from '@/components/charts/TwoBars'
import type { CaseStatus, Grade } from '@/lib/codes'
import { teamName, type Measure, type Place } from '@/lib/cost'
import { addDays } from '@/lib/date'
import { monthDay, monthDayWeek } from '@/lib/format'

/** 조치 요청서. 숫자는 요청서를 만든 기준일의 값으로 고정된다 */
export type ActionRequest = Place &
  Measure & {
    grade: Grade
    /** 최근 7일의 첫날과 마지막 날 */
    from: string
    to: string
    cause: string
    task: string
    dueDays: number
    dueDate: string
    evidence?: { value: string; sentence: string }[]
  }

/** 이 요청서를 맡은 사람 이름 */
export type People = { writer: string; approver: string; receiver: string }

export type HistoryItem = { status: CaseStatus; who: string; date: string; note: string }

/** 네 사람 가운데 지금 누구 차례인지. 4는 모두 끝난 것이다 */
const TURN: Partial<Record<CaseStatus, number>> = {
  new: 0,
  checked: 0,
  drafting: 0,
  rejected: 0,
  author_check: 0,
  approval_wait: 1,
  delivered: 2,
  in_progress: 2,
  done_reply: 3,
  unable_reply: 3,
  closed: 4,
}

/** 결재란: 누가 어디까지 했는지, 지금 누구 차례인지 */
function Stamps({ status, people }: { status: CaseStatus; people: People }) {
  const turn = TURN[status] ?? 0
  const steps = [
    ['작성', people.writer],
    ['승인', people.approver],
    ['처리', people.receiver],
    ['확인', people.writer],
  ]
  return (
    <ol className="stamps" aria-label="진행 단계">
      {steps.map(([name, person], n) => (
        <li
          key={name}
          className={n < turn ? 'done' : ''}
          aria-current={n === turn ? 'step' : undefined}
        >
          <b>{name}</b>
          <span>{person}</span>
          <small>{n < turn ? '마침' : n === turn ? '지금 차례' : '기다림'}</small>
        </li>
      ))}
    </ol>
  )
}

type LetterProps = {
  request: ActionRequest
  status: CaseStatus
  people: People
  taskField?: ReactNode
  causeField?: ReactNode
  compact?: boolean
  remainingDays?: number
  children?: ReactNode
}

/** 조치 요청서 한 장. 네 사람이 같은 문서를 본다 */
export function Letter({
  request,
  status,
  people,
  taskField,
  causeField,
  compact = false,
  remainingDays,
  children,
}: LetterProps) {
  const { project, service, team, recent, average, grade, evidence } = request
  const increase = recent - average
  const rate = average > 0 ? ((increase / average) * 100).toFixed(1) : undefined
  const direction = increase > 0 ? '▲' : increase < 0 ? '▼' : ''

  const due = children ?? (
    <p className="due">
      회신 기한{' '}
      {remainingDays === undefined ? (
        <b>{monthDayWeek(request.dueDate)}</b>
      ) : (
        <time dateTime={request.dueDate} title={monthDayWeek(request.dueDate)}>
          {remainingDays}일 남음
        </time>
      )}
    </p>
  )

  const details = (
    <>
      <dl className="letter-facts">
        <div>
          <dt>받는 팀</dt>
          <dd>{teamName(team)}</dd>
        </div>
        <div>
          <dt>기간</dt>
          <dd>
            {monthDay(request.from)}부터 {monthDay(request.to)}까지
          </dd>
        </div>
      </dl>
      <TwoBars
        label={`${project} ${service} 비용`}
        before={{ name: '지난 4주 평균', value: average }}
        now={{ name: '최근 7일', value: recent }}
        grade={grade}
      />
      {causeField ? (
        <label>
          추정 원인과 근거 <span>AI 추정</span>
          {causeField}
        </label>
      ) : (
        <>
          <h3>추정 원인 <span className="by">AI 추정</span></h3>
          <p>{request.cause}</p>
        </>
      )}
      {evidence && evidence.length > 0 && (
        <ul className="letter-evidence" aria-label="추정 근거">
          {evidence.slice(0, 2).map(({ value, sentence }, index) => (
            <li key={index}>
              <b>{value}</b> {sentence}
            </li>
          ))}
        </ul>
      )}
    </>
  )

  return (
    <article className={compact ? 'letter letter-compact' : 'letter'}>
      <div className="letter-top">
        <p>
          조치 요청서
          <time dateTime={request.to}>{monthDayWeek(request.to)}</time>
        </p>
        {compact ? due : <Stamps status={status} people={people} />}
      </div>
      <h2>
        {project} {service} 비용 확인 요청
      </h2>
      <div className={`letter-increase ${increase > 0 ? grade : ''}`}>
        <span>{increase < 0 ? '줄어든 비용' : '늘어난 비용'}</span>
        <strong>
          {direction && <span>{direction}</span>}
          {Math.abs(increase).toLocaleString('ko-KR')}
        </strong>
        {rate !== undefined && <b>{rate}%</b>}
      </div>
      {taskField ?? (
        <>
          <h3>요청할 일</h3>
          <p>{request.task}</p>
        </>
      )}
      {compact ? (
        <details className="letter-details">
          <summary>요청서 상세</summary>
          <Stamps status={status} people={people} />
          {details}
        </details>
      ) : (
        <>
          {details}
          {due}
        </>
      )}
    </article>
  )
}

const HISTORY_ACTION: Partial<Record<CaseStatus, string>> = {
  checked: '원인 확인함',
  drafting: '요청서 씀',
  approval_wait: '승인 요청함',
  delivered: '승인함',
  rejected: '반려함',
  author_check: '문구 고침',
  in_progress: '처리 시작함',
  done_reply: '회신함',
  unable_reply: '회신함',
  closed: '닫음',
}

type HistoryProps = {
  items: HistoryItem[]
  shownReply?: string
}

export function History({ items, shownReply }: HistoryProps) {
  const actions = items.filter((item) => HISTORY_ACTION[item.status] !== undefined)

  return (
    <section className="history">
      <h2>처리 이력</h2>
      {actions.length > 0 ? (
        <ol>
          {actions.map((item, i) => {
            const isReply = item.status === 'done_reply' || item.status === 'unable_reply'
            const repeated = isReply && item.note.trim() === shownReply?.trim()

            return (
              <li key={i}>
                <b>{HISTORY_ACTION[item.status]}</b>
                <time dateTime={item.date}>{monthDay(item.date)}</time>
                <span>{item.who}</span>
                {item.note && !repeated && <p>{item.note}</p>}
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="empty">아직 처리한 일이 없습니다.</p>
      )}
    </section>
  )
}

/** 회신 기한까지 남은 날을 자로 보여 준다 */
export function DueRuler({ request }: { request: ActionRequest }) {
  const { dueDays, to, dueDate } = request
  const step = Math.ceil(dueDays / 7)
  return (
    <section className="due-ruler">
      <h2>회신까지 {dueDays}일 남았습니다</h2>
      <ol aria-hidden="true">
        {Array.from({ length: dueDays + 1 }, (_, n) => (
          <li key={n} className={n === 0 ? 'now' : n === dueDays ? 'end' : ''}>
            {(n % step === 0 || n === dueDays) && +addDays(to, n).slice(8)}
          </li>
        ))}
      </ol>
      <p className="note">
        오늘 {monthDayWeek(to)}, 기한 {monthDayWeek(dueDate)}
      </p>
    </section>
  )
}

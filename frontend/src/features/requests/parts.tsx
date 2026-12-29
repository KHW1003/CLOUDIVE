/** 요청서, 승인함, 받은 요청서가 함께 쓰는 조각 */
import { useSyncExternalStore, type ReactNode } from 'react'
import { TwoBars } from '@/components/charts/TwoBars'
import type { CaseStatus, Grade } from '@/lib/codes'
import { teamName, type Measure, type Place } from '@/lib/cost'
import { addDays, daysBetween, dueText } from '@/lib/date'
import { cost, costChange, dateTime, monthDay, monthDayWeek } from '@/lib/format'

const desktop =
  typeof window === 'undefined'
    ? undefined
    : window.matchMedia?.('screen and (min-width: 701px)')

function subscribe(notify: () => void) {
  desktop?.addEventListener?.('change', notify)
  return () => desktop?.removeEventListener?.('change', notify)
}

export function useRequestDesktop() {
  return useSyncExternalStore(
    subscribe,
    () => desktop?.matches ?? true,
    () => false,
  )
}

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
    /** 승인하기 전에는 아직 정해지지 않아 null 이다 */
    dueDate: string | null
    /** 작성자가 확인한 실제 이유. 쓰지 않아도 된다 */
    actual?: string
    /** AI 초안에서 시작했는지. 직접 쓴 글에는 AI 표시를 붙이지 않는다 */
    byAi?: boolean
    /** 여러 팀이 섞였을 때 다른 팀의 몫 */
    others?: { team: string | null; amount: number }[]
    evidence?: { value: string; sentence: string }[]
  }

/** 이 요청서를 맡은 사람 이름 */
export type People = { writer: string; approver: string; receiver: string }

export type HistoryItem = {
  status: CaseStatus
  who: string
  date: string
  note: string
  /** 상태만으로 알 수 없는 일의 이름. 예: 거둬들임 */
  action?: string
  /** 실제로 한 시각. date 는 그때의 기준일이다 */
  at?: string
}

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
          <span>{person || '-'}</span>
          <small>{n < turn ? '마침' : n === turn ? '지금 차례' : '기다림'}</small>
        </li>
      ))}
    </ol>
  )
}

export function RequestCosts({ request }: { request: ActionRequest }) {
  return (
    <TwoBars
      label={`${request.project} ${request.service} 비용`}
      before={{ name: '지난 4주 평균', value: request.average }}
      now={{ name: '최근 7일', value: request.recent }}
      grade={request.grade}
    />
  )
}

export function RequestEvidence({ request }: { request: ActionRequest }) {
  const { evidence } = request
  if (!evidence?.length) return null

  return (
    <ul className="letter-evidence" aria-label="추정 근거">
      {evidence.slice(0, 2).map(({ value, sentence }, index) => (
        <li key={index}>
          <b>{value}</b> {sentence}
        </li>
      ))}
    </ul>
  )
}

type LetterProps = {
  request: ActionRequest
  status: CaseStatus
  people: People
  taskField?: ReactNode
  causeField?: ReactNode
  actualField?: ReactNode
  comparisonAside?: boolean
  dueInFacts?: boolean
  compact?: boolean
  remainingDays?: number
  /** 넘기면 remainingDays 대신 이 날부터 세어 지난 것까지 알려 준다 */
  today?: string
  children?: ReactNode
}

/** 조치 요청서 한 장. 네 사람이 같은 문서를 본다 */
export function Letter({
  request,
  status,
  people,
  taskField,
  causeField,
  actualField,
  comparisonAside = false,
  dueInFacts = false,
  compact = false,
  remainingDays,
  today,
  children,
}: LetterProps) {
  const { project, service, team, recent, average, grade, dueDate, byAi = true } = request
  const increase = recent - average
  const rate = average > 0 ? ((increase / average) * 100).toFixed(1) : undefined
  const direction = increase > 0 ? '▲' : increase < 0 ? '▼' : ''

  const due = children ?? (
    <p className="due">
      회신 기한{' '}
      {dueDate === null ? (
        <b>전달한 날부터 {request.dueDays}일</b>
      ) : today !== undefined ? (
        <time dateTime={dueDate}>
          {monthDayWeek(dueDate)}, {dueText(today, dueDate)}
        </time>
      ) : remainingDays === undefined ? (
        <b>{monthDayWeek(dueDate)}</b>
      ) : (
        <time dateTime={dueDate} title={monthDayWeek(dueDate)}>
          {remainingDays}일 남음
        </time>
      )}
    </p>
  )

  const facts = (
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
      {dueInFacts && (
        <div className="approval-due">
          <dt>회신 기한</dt>
          <dd>
            {dueDate === null ? (
              `전달한 날부터 ${request.dueDays}일`
            ) : (
              <time dateTime={dueDate}>{monthDayWeek(dueDate)}</time>
            )}
          </dd>
        </div>
      )}
    </dl>
  )

  const details = (
    <>
      {!comparisonAside && (
        <>
          {facts}
          <RequestCosts request={request} />
        </>
      )}
      {causeField ? (
        <label>
          추정 원인과 근거 {byAi && <span>AI 추정</span>}
          {causeField}
        </label>
      ) : (
        <>
          <h3>추정 원인 {byAi && <span className="by">AI 추정</span>}</h3>
          <p>{request.cause}</p>
        </>
      )}
      {!comparisonAside && <RequestEvidence request={request} />}
      {actualField ??
        (request.actual && (
          <>
            <h3>확인한 실제 이유</h3>
            <p>{request.actual}</p>
          </>
        ))}
      {request.others && request.others.length > 0 && (
        <>
          <h3>다른 팀의 몫</h3>
          <p>
            {request.others.map(({ team: name, amount }) => `${teamName(name)} ${costChange(amount)}`).join(', ')}
          </p>
        </>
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
          {cost(Math.abs(increase))}
        </strong>
        {rate !== undefined && <b>{rate}%</b>}
      </div>
      {comparisonAside && facts}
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
          {!dueInFacts && due}
        </>
      )}
    </article>
  )
}

const HISTORY_ACTION: Partial<Record<CaseStatus, string>> = {
  checked: '원인 확인함',
  team_wait: '확인 부서 지정 요청함',
  drafting: '요청서 씀',
  approval_wait: '승인 요청함',
  delivered: '승인함',
  canceled: '취소함',
  dismissed: '이상 아님으로 닫음',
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
  const actions = items.filter((item) => item.action ?? HISTORY_ACTION[item.status])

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
                <b>{item.action ?? HISTORY_ACTION[item.status]}</b>
                <time dateTime={item.date}>{monthDay(item.date)}</time>
                <span>{item.who}</span>
                {item.at && <time dateTime={item.at}>{dateTime(item.at)} 기록</time>}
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

/** 회신 기한까지 남은 날을 자로 보여 준다. today 를 비우면 요청서를 만든 날부터 센다 */
export function DueRuler({ request, today }: { request: ActionRequest; today?: string }) {
  const { to, dueDate } = request
  if (dueDate === null) return null
  const now = today ?? to
  const left = daysBetween(now, dueDate)
  const step = Math.max(1, Math.ceil(left / 7))
  return (
    <section className="due-ruler">
      <h2>
        {left > 0
          ? `회신까지 ${left}일 남았습니다`
          : left === 0
            ? '오늘까지 회신을 받습니다'
            : `회신 기한이 ${-left}일 지났습니다`}
      </h2>
      {left > 0 && (
        <ol aria-hidden="true">
          {Array.from({ length: left + 1 }, (_, n) => (
            <li key={n} className={n === 0 ? 'now' : n === left ? 'end' : ''}>
              {(n % step === 0 || n === left) && +addDays(now, n).slice(8)}
            </li>
          ))}
        </ol>
      )}
      <p className="note">
        오늘 {monthDayWeek(now)}, 기한 {monthDayWeek(dueDate)}
      </p>
    </section>
  )
}

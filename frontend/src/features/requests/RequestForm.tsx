import { useRef, useState } from 'react'
import { Button } from '@/components/Button'
import { SidePage } from '@/components/SidePage'
import { Room } from '@/features/rooms/Room'
import { teamName } from '@/lib/cost'
import { addDays } from '@/lib/date'
import { monthDayWeek } from '@/lib/format'
import {
  History,
  Letter,
  RequestCosts,
  RequestEvidence,
  useRequestDesktop,
  type ActionRequest,
  type HistoryItem,
  type People,
} from './parts'

export type RequestVersion = {
  by: string
  at: string
  cause: string
  task: string
}

export type Draft = Pick<ActionRequest, 'cause' | 'task' | 'dueDays' | 'actual'>

/** 다른 글과 견주어 달라진 문장에 줄을 긋는다 */
export function changedSentences(text: string, other: string) {
  const separator = /((?<=[.!?。！？])\s+|\n+)/
  const sentences = other.split(separator).map((sentence) => sentence.trim())

  return text.split(separator).map((sentence, index) => {
    const value = sentence.trim()
    if (!value) return sentence
    const match = sentences.indexOf(value)
    if (match === -1) return <u key={index}>{sentence}</u>
    sentences.splice(match, 1)
    return sentence
  })
}

/** 글의 버전 두 개를 나란히 놓고 달라진 문장에 줄을 긋는다 (F-06-11) */
export function VersionCompare({ versions = [] }: { versions?: RequestVersion[] }) {
  const [open, setOpen] = useState(false)
  const [left, setLeft] = useState(versions.length - 2)
  const [right, setRight] = useState(versions.length - 1)

  if (versions.length < 2) return null

  return (
    <div className="version-compare">
      <button
        type="button"
        className="version-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        버전 보기
      </button>
      {open && (
        <div className="version-columns">
          {[left, right].map((selected, side) => {
            const version = versions[selected]
            const other = versions[side === 0 ? right : left]
            if (!version || !other) return null

            return (
              <div className="version-column" key={side}>
                <select
                  aria-label={side === 0 ? '첫 번째 버전' : '두 번째 버전'}
                  value={selected}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    if (side === 0) {
                      if (next === right) setRight(left)
                      setLeft(next)
                    } else {
                      if (next === left) setLeft(right)
                      setRight(next)
                    }
                  }}
                >
                  {versions.map(({ by, at }, index) => (
                    <option key={index} value={index}>
                      {index + 1}차 · {by} · {at}
                    </option>
                  ))}
                </select>
                <h4>추정 원인</h4>
                <p>{changedSentences(version.cause, other.cause)}</p>
                <h4>요청할 일</h4>
                <p>{changedSentences(version.task, other.task)}</p>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

const DUE = { min: 1, max: 30 }

type Props = {
  request: ActionRequest
  people: People
  history: HistoryItem[]
  versions?: RequestVersion[]
  /** 반려된 요청서면 그 이유 */
  rejected?: string
  /** 계산에서 나온 숫자. 여기에 없는 숫자를 쓰면 막지 않고 알려 준다 (F-06-02) */
  knownNumbers?: string[]
  /** 서버가 찾은 숫자. 넘기면 knownNumbers 로 다시 세지 않는다 */
  oddNumbers?: string[]
  onChange: (draft: Draft) => void
  onSubmit: () => void
  /** 넘기지 않으면 저장 버튼이 없다 */
  onSave?: () => void
  pending?: boolean
}

/** 요청서 쓰기와 반려된 요청서 고치기 */
export function RequestForm(props: Props) {
  const { request, people, history, rejected, knownNumbers = [], onChange, onSubmit } = props
  const form = useRef<HTMLFormElement>(null)
  const desktop = useRequestDesktop()
  const [due, setDue] = useState(String(request.dueDays))
  const team = teamName(request.team)
  const { cause, task, dueDays, actual, byAi = true } = request
  const change = (part: Partial<Draft>) => onChange({ cause, task, dueDays, ...(actual !== undefined && { actual }), ...part })
  const dueOk = Number.isInteger(+due) && +due >= DUE.min && +due <= DUE.max
  const odd =
    props.oddNumbers ??
    (cause.match(/\d[\d,]*/g) ?? []).filter((found) => !knownNumbers.includes(found))

  const requestApproval = () => {
    const sheet = form.current
    if (!sheet) return
    for (const field of sheet.querySelectorAll<HTMLTextAreaElement>('textarea[required]')) {
      if (field.value.trim()) continue
      field.setCustomValidity('꼭 써야 하는 칸입니다.')
      field.focus()
      field.reportValidity()
      return
    }
    if (sheet.reportValidity() && dueOk) onSubmit()
  }
  // 쓰는 중에는 빈칸이 있어도 저장할 수 있다. 회신 기한만 맞는지 본다
  const save = () => {
    if (dueOk) props.onSave?.()
    else form.current?.querySelector<HTMLInputElement>('input[type=number]')?.reportValidity()
  }

  const days = (
    <div className="days">
      <label htmlFor="request-days">회신 기한</label>{' '}
      <input
        id="request-days"
        form="form"
        type="number"
        {...DUE}
        required
        value={due}
        aria-invalid={!dueOk || undefined}
        aria-describedby="request-due-date"
        onChange={(event) => {
          setDue(event.target.value)
          const days = event.target.valueAsNumber
          if (event.target.validity.valid) change({ dueDays: days })
        }}
      />
      일
      <output id="request-due-date" htmlFor="request-days" aria-live="polite">
        {dueOk
          ? request.dueDate
            ? `${monthDayWeek(addDays(request.to, +due))}까지`
            : '승인되어 전달한 날부터 셉니다.'
          : `${DUE.min}일부터 ${DUE.max}일까지 고를 수 있습니다.`}
      </output>
    </div>
  )

  return (
    <>
      <SidePage
        className="request-page"
        picture={<Room kind="request" data={{ workflow: 'draft' }} />}
        title={
          rejected === undefined
            ? byAi
              ? `${team}에 보낼 요청서 초안을 준비했습니다.`
              : `${team}에 보낼 요청서를 써 주십시오.`
            : '요청서가 반려되었습니다. 이유를 확인해 주십시오.'
        }
        foot={
          <p>
            {rejected ??
              `숫자는 기준일 값으로 고정했습니다. 원인과 요청할 일을 ${byAi ? '확인하고 고치십시오.' : '적어 주십시오.'}`}
          </p>
        }
      >
      <form
        id="form"
        className="split paper-side request-sheet"
        ref={form}
        onInput={(event) => {
          if (event.target instanceof HTMLTextAreaElement) event.target.setCustomValidity('')
        }}
        onSubmit={(event) => event.preventDefault()}
      >
        <Letter
          request={request}
          status={rejected === undefined ? 'drafting' : 'rejected'}
          people={people}
          comparisonAside={desktop}
          taskField={
            <label>
              요청할 일 {byAi && <span>AI 초안</span>}
              <textarea
                rows={4}
                required
                value={task}
                onChange={(event) => change({ task: event.target.value })}
              />
            </label>
          }
          causeField={
            <textarea
              rows={4}
              required
              value={cause}
              onChange={(event) => change({ cause: event.target.value })}
            />
          }
          actualField={
            actual !== undefined && (
              <label>
                확인한 실제 이유 (쓰지 않아도 됩니다)
                <textarea
                  rows={2}
                  value={actual}
                  onChange={(event) => change({ actual: event.target.value })}
                />
              </label>
            )
          }
        >
          {!desktop && days}
          <p className="warn" hidden={odd.length === 0}>
            계산한 값과 다른 숫자가 있습니다: {odd.join(', ')}
          </p>
          {props.versions && props.versions.length >= 2 && (
            <VersionCompare key={props.versions.length} versions={props.versions} />
          )}
        </Letter>
        {desktop ? (
          <div className="draft-side">
            <section>
              <h2>비용 비교</h2>
              <RequestCosts request={request} />
              <RequestEvidence request={request} />
            </section>
            <History items={history} />
          </div>
        ) : (
          <History items={history} />
        )}
      </form>
      </SidePage>
      <div className="decide draft-decision">
        {desktop && days}
        <p>승인받기 전에는 {team}에 보이지 않습니다.</p>
        <div>
          {props.onSave && (
            <Button pending={props.pending} onClick={save}>
              저장하기
            </Button>
          )}
          <Button primary pending={props.pending} onClick={requestApproval}>
            승인 요청하기
          </Button>
        </div>
      </div>
    </>
  )
}

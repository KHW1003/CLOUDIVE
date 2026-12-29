import { useRef, useState } from 'react'
import { Button } from '@/components/Button'
import { Decide, PageHead } from '@/components/PageHead'
import { teamName } from '@/lib/cost'
import { addDays } from '@/lib/date'
import { monthDayWeek } from '@/lib/format'
import {
  History,
  Letter,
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

export type Draft = Pick<ActionRequest, 'cause' | 'task' | 'dueDays'>

function changedSentences(text: string, other: string) {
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

function VersionCompare({ versions = [] }: { versions?: RequestVersion[] }) {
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
  knownNumbers: string[]
  onChange: (draft: Draft) => void
  onSubmit: () => void
}

/** 요청서 쓰기와 반려된 요청서 고치기 */
export function RequestForm(props: Props) {
  const { request, people, history, rejected, knownNumbers, onChange, onSubmit } = props
  const form = useRef<HTMLFormElement>(null)
  const [due, setDue] = useState(String(request.dueDays))
  const team = teamName(request.team)
  const { cause, task, dueDays } = request
  const dueOk = Number.isInteger(+due) && +due >= DUE.min && +due <= DUE.max
  const odd = (cause.match(/\d[\d,]*/g) ?? []).filter((found) => !knownNumbers.includes(found))

  const requestApproval = () => {
    const sheet = form.current
    if (!sheet) return
    for (const field of sheet.querySelectorAll('textarea')) {
      if (field.value.trim()) continue
      field.setCustomValidity('내용을 적어 주십시오.')
      field.focus()
      field.reportValidity()
      return
    }
    if (sheet.reportValidity()) onSubmit()
  }

  return (
    <>
      <PageHead
        title={
          rejected === undefined
            ? `${team}에 보낼 요청서 초안을 준비했습니다.`
            : '요청서가 반려되었습니다. 이유를 확인해 주십시오.'
        }
        sub={
          rejected ??
          '숫자는 기준일 값으로 고정했습니다. 원인과 요청할 일을 확인하고 고치십시오.'
        }
      />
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
          taskField={
            <label>
              요청할 일 <span>AI 초안</span>
              <textarea
                rows={4}
                required
                value={task}
                onChange={(event) => onChange({ cause, task: event.target.value, dueDays })}
              />
            </label>
          }
          causeField={
            <textarea
              rows={4}
              required
              value={cause}
              onChange={(event) => onChange({ cause: event.target.value, task, dueDays })}
            />
          }
        >
          <label className="days">
            회신 기한{' '}
            <input
              type="number"
              {...DUE}
              required
              value={due}
              onChange={(event) => {
                setDue(event.target.value)
                const days = event.target.valueAsNumber
                if (event.target.validity.valid) onChange({ cause, task, dueDays: days })
              }}
            />
            일
            <output>
              {dueOk
                ? `${monthDayWeek(addDays(request.to, +due))}까지`
                : `${DUE.min}일부터 ${DUE.max}일까지 정할 수 있습니다.`}
            </output>
          </label>
          <p className="warn" hidden={odd.length === 0}>
            계산한 값에 없는 숫자가 있습니다: {odd.join(', ')}
          </p>
          {props.versions && props.versions.length >= 2 && (
            <VersionCompare key={props.versions.length} versions={props.versions} />
          )}
        </Letter>
        <History items={history} />
      </form>
      <Decide text={`승인받기 전에는 ${team}에 보이지 않습니다.`}>
        <Button primary onClick={requestApproval}>
          승인 요청하기
        </Button>
      </Decide>
    </>
  )
}

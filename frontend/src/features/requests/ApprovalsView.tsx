/** S-07 승인함의 모양. 문서 한 장을 읽고 바로 결정한다 */
import { useState } from 'react'
import { Button } from '@/components/Button'
import { ConfirmDialog } from '@/components/Dialog'
import { Decide, PageHead } from '@/components/PageHead'
import { showToast } from '@/components/toastStore'
import type { CaseStatus } from '@/lib/codes'
import { teamName } from '@/lib/cost'
import { monthDayWeek } from '@/lib/format'
import {
  History,
  Letter,
  useRequestDesktop,
  type ActionRequest,
  type HistoryItem,
  type People,
} from './parts'
import { ReasonBox } from './ReasonBox'
import { VersionCompare, type RequestVersion } from './RequestForm'

type Props = {
  request: ActionRequest
  status: CaseStatus
  people: People
  history: HistoryItem[]
  onApprove: () => void
  onReject: (reason: string) => void
  /** 요청할 일의 문장만 고칠 수 있다 (F-07-04, 2단계). 넘기지 않으면 버튼이 없다 */
  onEdit?: (task: string) => void
  /** 고치던 문장이 있는지 알려 준다. 나갈 때 묻는 데 쓴다 */
  onDirty?: (dirty: boolean) => void
  versions?: RequestVersion[]
  /** 서버가 알려 준 할 수 있는 일. 비우면(시안) 상태에 맞는 버튼을 모두 보여 준다 */
  allowed?: string[]
  pending?: boolean
  /** 목록에서 골라 들어왔을 때 돌아가는 버튼 */
  onList?: () => void
}

const NOTHING: Partial<Record<CaseStatus, string>> = {
  rejected: '작성자에게 반려 이유를 전했습니다.',
}

export function ApprovalsView({ request, status, people, history, versions, allowed, pending, onList, ...on }: Props) {
  const [asking, setAsking] = useState<'approve' | 'reject' | null>(null)
  const [reason, setReason] = useState('')
  const [missed, setMissed] = useState(0)
  const [task, setText] = useState(request.task)
  const setTask = (text: string) => {
    setText(text)
    on.onDirty?.(text.trim() !== request.task.trim())
  }
  const [editing, setEditing] = useState(false)
  const desktop = useRequestDesktop()
  const team = teamName(request.team)
  const back = onList && <Button onClick={onList}>승인함으로 가기</Button>
  const can = (action: string) => !allowed || allowed.includes(action)

  // 작성자가 고친 문구에 동의하기를 기다린다. 승인 버튼은 꺼 둔다 (F-07-04)
  const checking = status === 'author_check'
  if (status !== 'approval_wait' && status !== 'delivered' && !checking) {
    return (
      <>
        <PageHead
          title="지금 승인할 요청서가 없습니다."
          sub={NOTHING[status] ?? '새 요청이 오면 알려 드립니다.'}
        />
        <History items={history} />
        {back && <Decide text="이 요청서는 볼 수만 있습니다.">{back}</Decide>}
      </>
    )
  }
  const waiting = status === 'approval_wait'
  const reject = () => {
    if (reason.trim()) {
      on.onReject(reason.trim())
      setAsking(null)
      setReason('')
      setMissed(0)
      return
    }
    setMissed(missed + 1)
    showToast('이유를 써 주십시오.')
  }
  const sendEdit = () => {
    const edited = task.trim()
    if (!edited) return showToast('요청할 일은 꼭 써야 하는 칸입니다.')
    if (edited === request.task.trim()) {
      return showToast('고친 곳이 없습니다. 문장을 고친 뒤 보내 주십시오.')
    }
    on.onEdit?.(edited)
  }

  return (
    <>
      <PageHead
        title={
          checking
            ? '작성자의 확인을 기다리고 있습니다.'
            : waiting
            ? onList
              ? '요청서를 확인하고 결정해 주십시오.'
              : '승인을 기다리는 요청서가 1건 있습니다.'
            : `승인했습니다. ${team}에 전달했습니다.`
        }
        sub={
          checking
            ? `${people.writer} 님이 고친 문구에 동의하면 승인할 수 있습니다.`
            : waiting
            ? `${people.writer} 님이 승인을 요청했습니다. ${
                on.onEdit
                  ? '숫자와 받는 팀은 고칠 수 없습니다.'
                  : '고칠 것이 있으면 이유를 적어 반려해 주십시오.'
              }`
            : request.dueDate && `${monthDayWeek(request.dueDate)}까지 회신을 받습니다.`
        }
      />
      <div className="split paper-side request-sheet">
        <Letter
          request={request}
          status={status}
          people={people}
          dueInFacts={waiting && desktop}
          taskField={
            editing ? (
              <label>
                요청할 일
                <textarea
                  rows={4}
                  autoFocus
                  value={task}
                  onChange={(event) => setTask(event.target.value)}
                />
              </label>
            ) : undefined
          }
        />
        <div>
          <History items={history} />
          <VersionCompare key={versions?.length} versions={versions} />
        </div>
      </div>
      {waiting &&
        (editing ? (
          <Decide text="고친 문구는 작성자가 동의해야 승인할 수 있습니다.">
            <Button
              onClick={() => {
                setTask(request.task)
                setEditing(false)
              }}
            >
              고치지 않기
            </Button>
            <Button primary pending={pending} onClick={sendEdit}>
              작성자에게 보내기
            </Button>
          </Decide>
        ) : (
          <Decide text={`승인하면 바로 ${team}에 전달됩니다.`}>
            {back}
            {can('reject') && (
              <Button pending={pending} onClick={() => setAsking('reject')}>
                반려하기
              </Button>
            )}
            {on.onEdit && can('approver_edit') && <Button onClick={() => setEditing(true)}>문구 고치기</Button>}
            {can('approve') && (
              <Button primary pending={pending} onClick={() => setAsking('approve')}>
                승인하기
              </Button>
            )}
          </Decide>
        ))}
      {checking && (
        <Decide text="작성자의 확인을 기다리고 있습니다.">
          {back}
          <Button primary disabled>
            승인하기
          </Button>
        </Decide>
      )}
      {!waiting && !checking && back && <Decide text={`${team}의 회신을 기다립니다.`}>{back}</Decide>}
      {asking === 'approve' && (
        <ConfirmDialog
          title="이 요청서를 승인합니까?"
          actionLabel="승인합니다"
          onClose={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null)
            on.onApprove()
          }}
        >
          <p>{team}에 바로 전달되고, 승인한 뒤에는 되돌릴 수 없습니다.</p>
        </ConfirmDialog>
      )}
      {asking === 'reject' && (
        <ConfirmDialog
          title="이 요청서를 반려합니까?"
          actionLabel="반려합니다"
          onClose={() => setAsking(null)}
          onConfirm={reject}
        >
          <ReasonBox
            className="field"
            label="반려하는 이유"
            rows={4}
            placeholder="작성자가 고칠 수 있게 적어 주십시오."
            value={reason}
            onChange={setReason}
            missed={missed}
          />
        </ConfirmDialog>
      )}
    </>
  )
}

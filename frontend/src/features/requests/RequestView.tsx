/** S-06 요청서의 모양 (작성자가 보는 화면) */
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import { ConfirmDialog } from '@/components/Dialog'
import { Decide, PageHead } from '@/components/PageHead'
import { SidePage } from '@/components/SidePage'
import { Room } from '@/features/rooms/Room'
import type { CaseStatus } from '@/lib/codes'
import { teamName } from '@/lib/cost'
import { monthDayWeek } from '@/lib/format'
import {
  DueRuler,
  History,
  Letter,
  type ActionRequest,
  type HistoryItem,
  type People,
} from './parts'
import { ReasonBox } from './ReasonBox'
import { BeforeEdit } from './BeforeEdit'
import { changedSentences, RequestForm, VersionCompare, type Draft, type RequestVersion } from './RequestForm'

type Props = {
  request: ActionRequest
  status: CaseStatus
  people: People
  history: HistoryItem[]
  versions?: RequestVersion[]
  /** 받는 팀이 회신한 글, 또는 승인자가 반려한 이유 */
  answer: string
  knownNumbers?: string[]
  /** 서버가 찾은, 계산한 값과 다른 숫자 */
  oddNumbers?: string[]
  /** 서버가 알려 준 할 수 있는 일. 비우면(시안) 상태에 맞는 버튼을 모두 보여 준다 */
  allowed?: string[]
  /** 오늘로 치는 기준일 */
  today?: string
  pending?: boolean
  onChange: (draft: Draft) => void
  onSubmit: () => void
  onSave?: () => void
  onTakeBack: () => void
  /** 승인자가 고친 문구에 동의하거나 다시 고친다 (F-06-06) */
  onAgree: () => void
  onRewrite: () => void
  onAgain: () => void
  onClose: () => void
  /** 전달한 요청서를 이유를 적어 취소한다 (F-06-08) */
  onCancel?: (reason: string) => void
  /** 처리 불가 회신을 받고 다른 확인 부서를 지정하게 한다 (F-06-13) */
  onReassign?: () => void
  onCase: () => void
  onHome: () => void
}

type Scene = {
  title: string
  sub?: string
  reply?: string
  next: string
  buttons?: ReactNode
}

/** 왼쪽 방 그림이 보여 줄 단계 */
const STEP: Partial<Record<CaseStatus, 'approval' | 'sent' | 'finished'>> = {
  approval_wait: 'approval',
  author_check: 'approval',
  delivered: 'sent',
  in_progress: 'sent',
  done_reply: 'finished',
  unable_reply: 'finished',
  closed: 'finished',
}

export function RequestView(props: Props) {
  const { request, status, people, history, answer, allowed } = props
  const [closing, setClosing] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const [reason, setReason] = useState('')
  const [missed, setMissed] = useState(0)
  const writing = allowed ? allowed.includes('save') : status === 'drafting' || status === 'rejected'
  if (writing) {
    // 반려된 것을 고쳐 쓰는 동안에도 이유가 보인다 (F-06-07)
    const rejected = allowed ? answer || undefined : status === 'rejected' ? answer : undefined
    return <RequestForm {...props} rejected={rejected} />
  }
  const scene = sceneOf({ ...props, onClose: () => setClosing(true) }, () => setCanceling(true))
  if (!scene) {
    return (
      <>
        <PageHead
          title="아직 쓰고 있는 요청서가 없습니다."
          sub="원인을 확인한 뒤 요청서를 쓸 수 있습니다."
        />
        <Decide text="조사 결과를 먼저 확인하십시오.">
          <Button primary onClick={props.onCase}>
            조사 결과 보기
          </Button>
        </Decide>
      </>
    )
  }
  const waiting = status === 'delivered' || status === 'in_progress'
  // 승인자가 고친 곳을 요청할 일 바로 아래에서 고치기 전과 견주어 본다 (F-06-06)
  const checking = status === 'author_check'
  const old = props.versions?.at(-2)?.task
  const compare = allowed && (
    <VersionCompare key={props.versions?.length} versions={props.versions} />
  )
  return (
    <>
      <SidePage
        className="request-page"
        title={scene.title}
        picture={<Room kind="request" data={{ workflow: STEP[status] ?? 'draft' }} />}
        foot={scene.sub && <p>{scene.sub}</p>}
      >
      {scene.reply && <blockquote className="request-reply">{scene.reply}</blockquote>}
      <div className="split paper-side request-sheet">
        <Letter
          request={request}
          status={status}
          people={people}
          taskField={
            checking && old !== undefined ? (
              <>
                <h3>요청할 일</h3>
                <p>{changedSentences(request.task, old)}</p>
                <BeforeEdit key={old} text={old} next={request.task} />
              </>
            ) : undefined
          }
        />
        <div>
          {waiting && <DueRuler request={request} today={props.today} />}
          <History items={history} shownReply={scene.reply} />
          {compare}
        </div>
      </div>
      </SidePage>
      {closing && (
        <ConfirmDialog
          title="이 건을 마칩니까?"
          actionLabel="마칩니다"
          onClose={() => setClosing(false)}
          onConfirm={() => {
            setClosing(false)
            props.onClose()
          }}
        >
          <p>마친 뒤에는 요청서와 회신을 고칠 수 없습니다.</p>
        </ConfirmDialog>
      )}
      {canceling && (
        <ConfirmDialog
          title="이 요청서를 취소합니까?"
          actionLabel="취소합니다"
          onClose={() => setCanceling(false)}
          onConfirm={() => {
            if (!reason.trim()) return setMissed(missed + 1)
            setCanceling(false)
            props.onCancel?.(reason.trim())
          }}
        >
          <ReasonBox
            className="field"
            label="취소하는 이유"
            rows={4}
            placeholder="받는 팀과 승인자가 볼 수 있게 적어 주십시오."
            value={reason}
            onChange={setReason}
            missed={missed}
          />
          {missed > 0 && !reason.trim() && <p role="alert">이유를 써 주십시오.</p>}
        </ConfirmDialog>
      )}
      <Decide text={scene.next}>{scene.buttons}</Decide>
    </>
  )
}

/** 상태마다 다른 제목, 설명, 할 일 */
function sceneOf(props: Props, onAskCancel: () => void): Scene | undefined {
  const { request, people, answer, allowed, pending } = props
  const team = teamName(request.team)
  const due = request.dueDate ? monthDayWeek(request.dueDate) : ''
  const can = (action: string) => !allowed || allowed.includes(action)
  /** 서버가 할 수 있다고 한 버튼만 남긴다 */
  const button = (action: string, label: string, onClick: () => void, primary = false) =>
    can(action) && (
      <Button key={action} primary={primary} pending={pending} onClick={onClick}>
        {label}
      </Button>
    )
  const again = (primary = false) => button('write_request', '새로 요청하기', props.onAgain, primary)
  const finish = [again(), button('close', '확인하고 닫기', props.onClose, true)]
  const cancel = props.onCancel && button('cancel', '요청서 취소하기', onAskCancel)
  const reassign =
    props.onReassign && button('reassign', '확인 부서 다시 지정하기', props.onReassign)
  /** 볼 수만 있는 사람에게는 할 일을 시키지 않는다 */
  const ask = (actions: string[], text: string) =>
    actions.some(can) ? text : '이 요청서는 볼 수만 있습니다.'

  const scenes: Partial<Record<CaseStatus, Scene>> = {
    drafting: {
      title: '작성자가 요청서를 쓰고 있습니다.',
      sub: `승인받기 전에는 ${team}에 보이지 않습니다.`,
      next: '승인을 요청하면 승인자에게 알립니다.',
    },
    rejected: {
      title: '요청서가 반려되었습니다. 이유를 확인해 주십시오.',
      reply: answer,
      next: ask(['revise'], '이유를 확인하고 고쳐 쓰십시오.'),
      buttons: button('revise', '고쳐 쓰기', props.onRewrite, true),
    },
    approval_wait: {
      title: '승인을 기다리고 있습니다.',
      sub: `승인자${people.approver && ` ${people.approver} 님`}에게 알렸습니다. 승인되면 바로 ${team}에 전달됩니다.`,
      next: ask(['withdraw'], '고칠 것이 있으면 거둬들일 수 있습니다.'),
      buttons: button('withdraw', '거둬들이기', props.onTakeBack),
    },
    author_check: {
      title: '승인자가 문구를 고쳤습니다.',
      sub: '고친 문구에 동의하면 다시 승인을 기다립니다.',
      next: ask(['agree', 'revise'], '바뀐 내용을 확인하십시오.'),
      buttons: [
        button('revise', '다시 고칩니다', props.onRewrite),
        button('agree', '동의합니다', props.onAgree, true),
      ],
    },
    delivered: {
      title: `${team}에 요청서를 전달했습니다.`,
      sub: `${due}까지 회신을 받습니다. 기한이 지나면 다시 알려 드립니다.`,
      next: `${team}의 회신을 기다립니다.`,
      buttons: cancel,
    },
    in_progress: {
      title: `${team}이 처리를 시작했습니다.`,
      sub: `회신 기한은 ${due}입니다.`,
      next: `${team}의 회신을 기다립니다.`,
      buttons: cancel,
    },
    done_reply: {
      title: `${team}이 처리를 마쳤다고 회신했습니다.`,
      reply: answer,
      next: ask(['close'], '회신 내용을 확인했으면 닫으십시오.'),
      buttons: finish,
    },
    unable_reply: {
      title: `${team}이 처리할 수 없다고 회신했습니다.`,
      reply: answer,
      next: ask(
        ['close'],
        reassign
          ? '다른 부서의 비용이면 확인 부서를 다시 지정하십시오.'
          : '닫거나 새로 요청하십시오.',
      ),
      buttons: [reassign, ...finish],
    },
    canceled: {
      title: '요청서를 취소했습니다.',
      sub: `${team}과 승인자에게 알렸습니다.`,
      reply: answer,
      next: ask(['write_request'], '다시 확인할 일이 있으면 새로 요청하십시오.'),
      buttons: again(true),
    },
    dismissed: {
      title: '이상 아님으로 닫았습니다.',
      next: '모든 과정이 이력에 남았습니다.',
    },
    closed: {
      title: '이 건을 마쳤습니다.',
      sub: '같은 비용이 20% 넘게 더 커지면 다시 보고드립니다.',
      next: '모든 과정이 이력에 남았습니다.',
      buttons: (
        <Button primary onClick={props.onHome}>
          홈으로 가기
        </Button>
      ),
    },
  }
  return scenes[props.status]
}

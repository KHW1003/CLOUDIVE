/** S-06 요청서의 모양 (작성자가 보는 화면) */
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import { ConfirmDialog } from '@/components/Dialog'
import { Decide, PageHead } from '@/components/PageHead'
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
import { RequestForm, type Draft, type RequestVersion } from './RequestForm'

type Props = {
  request: ActionRequest
  status: CaseStatus
  people: People
  history: HistoryItem[]
  versions?: RequestVersion[]
  /** 받는 팀이 회신한 글, 또는 승인자가 반려한 이유 */
  answer: string
  knownNumbers: string[]
  onChange: (draft: Draft) => void
  onSubmit: () => void
  onTakeBack: () => void
  /** 승인자가 고친 문구에 동의하거나 다시 고친다 (F-06-06) */
  onAgree: () => void
  onRewrite: () => void
  onAgain: () => void
  onClose: () => void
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

export function RequestView(props: Props) {
  const { request, status, people, history, answer } = props
  const [closing, setClosing] = useState(false)
  const scene = sceneOf({ ...props, onClose: () => setClosing(true) })
  if (status === 'drafting' || status === 'rejected') {
    return <RequestForm {...props} rejected={status === 'rejected' ? answer : undefined} />
  }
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
  return (
    <>
      <PageHead title={scene.title} sub={scene.sub ?? ''} />
      {scene.reply && <blockquote className="request-reply">{scene.reply}</blockquote>}
      <div className="split paper-side request-sheet">
        <Letter request={request} status={status} people={people} />
        <div>
          {waiting && <DueRuler request={request} />}
          <History items={history} shownReply={scene.reply} />
        </div>
      </div>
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
      <Decide text={scene.next}>{scene.buttons}</Decide>
    </>
  )
}

/** 상태마다 다른 제목, 설명, 할 일 */
function sceneOf(props: Props): Scene | undefined {
  const { request, people, answer } = props
  const team = teamName(request.team)
  const due = monthDayWeek(request.dueDate)
  const finish = (
    <>
      <Button onClick={props.onAgain}>새로 요청하기</Button>
      <Button primary onClick={props.onClose}>
        확인하고 닫기
      </Button>
    </>
  )
  const scenes: Partial<Record<CaseStatus, Scene>> = {
    approval_wait: {
      title: '승인을 기다리고 있습니다.',
      sub: `승인자 ${people.approver} 님에게 알렸습니다. 승인되면 바로 ${team}에 전달됩니다.`,
      next: '고칠 것이 있으면 거둬들일 수 있습니다.',
      buttons: <Button onClick={props.onTakeBack}>거둬들이기</Button>,
    },
    author_check: {
      title: '승인자가 문구를 고쳤습니다.',
      sub: '고친 문구에 동의하면 다시 승인을 기다립니다.',
      next: '바뀐 내용을 확인하십시오.',
      buttons: (
        <>
          <Button onClick={props.onRewrite}>다시 고치기</Button>
          <Button primary onClick={props.onAgree}>
            동의하기
          </Button>
        </>
      ),
    },
    delivered: {
      title: `${team}에 요청서를 전달했습니다.`,
      sub: `${due}까지 회신을 받습니다. 기한이 지나면 다시 알려 드립니다.`,
      next: `${team}의 회신을 기다립니다.`,
    },
    in_progress: {
      title: `${team}이 처리를 시작했습니다.`,
      sub: `회신 기한은 ${due}입니다.`,
      next: `${team}의 회신을 기다립니다.`,
    },
    done_reply: {
      title: `${team}이 처리를 마쳤다고 회신했습니다.`,
      reply: answer,
      next: '회신 내용을 확인했으면 닫으십시오.',
      buttons: finish,
    },
    unable_reply: {
      title: `${team}이 처리할 수 없다고 회신했습니다.`,
      reply: answer,
      next: '닫거나 새로 요청하십시오.',
      buttons: finish,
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

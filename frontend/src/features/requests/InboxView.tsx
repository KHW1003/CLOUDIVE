/** S-08 받은 요청서의 모양 (받는 팀이 보는 화면) */
import { useState } from 'react'
import { Button } from '@/components/Button'
import { ConfirmDialog } from '@/components/Dialog'
import { TwoBars } from '@/components/charts/TwoBars'
import { Decide, Figure, PageHead } from '@/components/PageHead'
import { hideToast, showToast } from '@/components/toastStore'
import type { CaseStatus } from '@/lib/codes'
import { Letter, useRequestDesktop, type ActionRequest, type HistoryItem, type People } from './parts'
import { ReasonBox } from './ReasonBox'

type Props = {
  request: ActionRequest
  status: CaseStatus
  people: People
  history?: HistoryItem[]
  onStart: () => void
  onDone: (answer: string) => void
  onUnable: (reason: string) => void
  /** 오늘로 치는 기준일. 비우면(시안) 남은 날을 dueDays 로 보여 준다 */
  today?: string
  /** 이미 보낸 회신, 또는 취소한 이유 */
  sent?: string
  pending?: boolean
  /** 쓰던 글이 있는지 알려 준다. 나갈 때 묻는 데 쓴다 */
  onDirty?: (dirty: boolean) => void
  /** 목록에서 골라 들어왔을 때 돌아가는 버튼 */
  onList?: () => void
}

function focusReason(element: HTMLDivElement | null) {
  element?.querySelector('textarea')?.focus()
}

export function InboxView(props: Props) {
  const { request, status, people, today, sent, pending, onStart, onDone, onUnable, onList } = props
  const [answer, setAnswer] = useState('')
  const [reason, setReason] = useState('')
  const write = (text: string) => {
    if (reasonOpen) setReason(text)
    else setAnswer(text)
    props.onDirty?.((text + (reasonOpen ? answer : reason)).trim() !== '')
  }
  const [reasonOpen, setReasonOpen] = useState(false)
  const desktop = useRequestDesktop()
  const [missed, setMissed] = useState(0)
  /** 보내기 전에 한 번 더 묻는 회신 */
  const [sending, setSending] = useState<'done' | 'unable' | null>(null)
  const heads: Partial<Record<CaseStatus, [title: string, sub: string]>> = {
    delivered: [
      '새 조치 요청서가 도착했습니다.',
      '내용을 보고 처리를 시작하거나, 처리할 수 없으면 이유를 적어 주십시오.',
    ],
    in_progress: [
      '처리하고 있는 요청서입니다.',
      '한 일을 적어 회신하거나, 처리할 수 없으면 이유를 적어 주십시오.',
    ],
    done_reply: ['회신을 보냈습니다.', '작성자가 확인하면 마칩니다.'],
    unable_reply: ['처리 불가로 회신했습니다.', '작성자가 다음 일을 정합니다.'],
    closed: ['이 요청은 끝났습니다.', '작성자가 회신을 확인했습니다.'],
    canceled: ['요청서가 취소되었습니다.', '이 요청은 처리하지 않아도 됩니다.'],
    dismissed: ['이 요청은 끝났습니다.', '이상 아님으로 닫았습니다.'],
  }
  const head = heads[status]
  if (!head) {
    return (
      <PageHead title="받은 요청서가 없습니다." sub="승인된 요청서만 이곳에 나타납니다." />
    )
  }

  const arrived = status === 'delivered'
  const working = arrived || status === 'in_progress'
  const message = (reasonOpen ? reason : answer).trim()
  const send = () => {
    if (message) return setSending(reasonOpen ? 'unable' : 'done')
    setMissed(missed + 1)
    showToast(reasonOpen ? '처리할 수 없는 이유를 써 주십시오.' : '한 일을 써 주십시오.')
  }
  const start = () => {
    setReason('')
    props.onDirty?.(answer.trim() !== '')
    setReasonOpen(false)
    setMissed(0)
    hideToast()
    onStart()
  }
  const toggleReason = () => {
    setReasonOpen(!reasonOpen)
    setMissed(0)
    hideToast()
  }
  const sendButton = (
    <Button primary pending={pending} onClick={send}>
      {reasonOpen ? '처리 불가 사유 보내기' : '처리 완료 회신 보내기'}
    </Button>
  )
  const replyBox = (
    <div
      className={reasonOpen ? 'unable-reason' : undefined}
      ref={reasonOpen ? focusReason : undefined}
    >
      <ReasonBox
        label={reasonOpen ? '처리할 수 없을 때만 이유를 적습니다.' : '한 일'}
        rows={4}
        placeholder={
          reasonOpen
            ? '예: 다른 팀이 관리하는 서버입니다.'
            : '예: 밤에는 서버 17대를 끄도록 예약했습니다.'
        }
        value={reasonOpen ? reason : answer}
        onChange={write}
        missed={missed}
      />
      {arrived && reasonOpen && <div className="acts">{sendButton}</div>}
    </div>
  )

  return (
    <>
      <PageHead title={head[0]}>
        {sent && (
          <blockquote
            className="request-reply inbox-sent"
            aria-label={status === 'canceled' ? '취소한 이유' : '보낸 회신'}
          >
            {sent}
          </blockquote>
        )}
        <p className="lead">{head[1]}</p>
      </PageHead>
      <div className={arrived ? 'inbox-reply delivered' : working ? 'inbox-reply' : undefined}>
        <Letter
          request={request}
          status={status}
          people={people}
          compact={working}
          remainingDays={working ? request.dueDays : undefined}
          today={working ? today : undefined}
        />
        {working && (
          <section className="answer">
            <h2>{arrived ? '처리할 수 있습니까?' : '회신 쓰기'}</h2>
            {!arrived && replyBox}
            <div className="acts">
              <Button pending={pending} aria-expanded={reasonOpen} onClick={toggleReason}>
                {reasonOpen ? '취소' : '처리 불가로 회신'}
              </Button>
              {arrived ? (
                <Button primary={!desktop || !reasonOpen} pending={pending} onClick={start}>
                  처리 시작하기
                </Button>
              ) : (
                sendButton
              )}
            </div>
            {arrived && reasonOpen && replyBox}
          </section>
        )}
        {arrived && (
          <Figure title="평소와 견준 비용">
            <TwoBars
              label={`${request.project} ${request.service} 비용`}
              before={{ name: '지난 4주 평균', value: request.average }}
              now={{ name: '최근 7일', value: request.recent }}
              grade={request.grade}
            />
            <p className="inbox-cause">
              <span className="by">{request.byAi === false ? '추정 원인' : 'AI 추정'}</span>{' '}
              {request.cause}
            </p>
          </Figure>
        )}
      </div>
      {onList && (
        <Decide text="다른 요청서도 확인할 수 있습니다.">
          <Button onClick={onList}>받은 요청서로 가기</Button>
        </Decide>
      )}
      {sending && (
        <ConfirmDialog
          title={sending === 'done' ? '완료로 회신합니까?' : '처리 불가로 회신합니까?'}
          actionLabel="회신합니다"
          onClose={() => setSending(null)}
          onConfirm={() => {
            setSending(null)
            if (sending === 'done') onDone(message)
            else onUnable(message)
          }}
        >
          <p>{people.writer} 님에게 바로 전달되고, 보낸 뒤에는 고칠 수 없습니다.</p>
          <blockquote>{message}</blockquote>
        </ConfirmDialog>
      )}
    </>
  )
}

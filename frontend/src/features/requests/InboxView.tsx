/** S-08 받은 요청서의 모양 (받는 팀이 보는 화면) */
import { useState } from 'react'
import { Button } from '@/components/Button'
import { ConfirmDialog } from '@/components/Dialog'
import { PageHead } from '@/components/PageHead'
import { showToast } from '@/components/toastStore'
import type { CaseStatus } from '@/lib/codes'
import { Letter, type ActionRequest, type HistoryItem, type People } from './parts'
import { ReasonBox } from './ReasonBox'

type Props = {
  request: ActionRequest
  status: CaseStatus
  people: People
  history?: HistoryItem[]
  onStart: () => void
  onDone: (answer: string) => void
  onUnable: (reason: string) => void
}

export function InboxView({ request, status, people, onStart, onDone, onUnable }: Props) {
  const [answer, setAnswer] = useState('')
  const [missed, setMissed] = useState(0)
  /** 보내기 전에 한 번 더 묻는 회신 */
  const [sending, setSending] = useState<'done' | 'unable' | null>(null)
  const heads: Partial<Record<CaseStatus, [title: string, sub: string]>> = {
    delivered: [
      '새 조치 요청서가 도착했습니다.',
      '한 일을 적어 회신하거나, 처리할 수 없으면 이유를 적어 주십시오.',
    ],
    in_progress: [
      '처리하고 있는 요청서입니다.',
      '한 일을 적어 회신하거나, 처리할 수 없으면 이유를 적어 주십시오.',
    ],
    done_reply: ['회신을 보냈습니다.', '작성자가 확인하면 마칩니다.'],
    unable_reply: ['처리 불가로 회신했습니다.', '작성자가 다음 일을 정합니다.'],
    closed: ['이 요청은 끝났습니다.', '작성자가 회신을 확인했습니다.'],
  }
  const head = heads[status]
  if (!head) {
    return (
      <PageHead title="받은 요청서가 없습니다." sub="승인된 요청서만 이곳에 나타납니다." />
    )
  }

  const send = (kind: 'done' | 'unable', message: string) => () => {
    if (answer.trim()) return setSending(kind)
    setMissed(missed + 1)
    showToast(message)
  }
  const refuse = (
    <Button onClick={send('unable', '처리할 수 없는 이유를 적어 주십시오.')}>
      처리 불가로 회신
    </Button>
  )
  const working = status === 'delivered' || status === 'in_progress'

  return (
    <>
      <PageHead title={head[0]} sub={head[1]} />
      <div className={working ? 'inbox-reply' : undefined}>
        <Letter
          request={request}
          status={status}
          people={people}
          compact={working}
          remainingDays={working ? request.dueDays : undefined}
        />
        {working && (
          <section className="answer">
            <h2>회신 쓰기</h2>
            <ReasonBox
              label="한 일이나 처리할 수 없는 이유"
              rows={4}
              placeholder="예: 밤에는 서버 17대를 끄도록 예약했습니다."
              value={answer}
              onChange={setAnswer}
              missed={missed}
            />
            <div className="acts">
              {status === 'delivered' && (
                <Button onClick={onStart}>처리 시작하기</Button>
              )}
              {refuse}
              <Button primary onClick={send('done', '한 일을 적어 주십시오.')}>
                회신 보내기
              </Button>
            </div>
          </section>
        )}
      </div>
      {sending && (
        <ConfirmDialog
          title={sending === 'done' ? '완료로 회신합니까?' : '처리 불가로 회신합니까?'}
          actionLabel="회신합니다"
          onClose={() => setSending(null)}
          onConfirm={() => {
            setSending(null)
            if (sending === 'done') onDone(answer.trim())
            else onUnable(answer.trim())
          }}
        >
          <p>{people.writer} 님에게 바로 전달되고, 보낸 뒤에는 고칠 수 없습니다.</p>
          <blockquote>{answer.trim()}</blockquote>
        </ConfirmDialog>
      )}
    </>
  )
}

/** 서버가 준 요청서와 이력을 화면의 모양으로 바꾼다. 요청서, 승인함, 받은 요청서가 함께 쓴다 */
import type { Schema } from '@/api/client'
import { NO_TAG, type CaseStatus, type Role } from '@/lib/codes'
import { dateTime } from '@/lib/format'
import type { ActionRequest, HistoryItem, People } from './parts'
import type { RequestVersion } from './RequestForm'

export type RequestData = Schema['RequestOut']

export function toRequest(data: RequestData): ActionRequest {
  const { numbers, versions } = data
  const last = versions.at(-1)
  return {
    project: data.project_id,
    service: data.service,
    team: data.team.name,
    grade: data.grade,
    recent: numbers.recent_cost,
    // 전에 없던 비용이면 견줄 값이 없다
    average: numbers.baseline_cost ?? 0,
    change: numbers.increase_amount,
    rate: numbers.increase_rate ?? 0,
    from: data.period_from,
    to: data.period_to,
    cause: last?.cause_text ?? '',
    task: last?.action_text ?? '',
    actual: last?.actual_reason ?? '',
    byAi: versions[0]?.written_by === 'ai',
    dueDays: data.due_days,
    dueDate: data.due_date,
    // 확인 부서를 정한 뒤에도 태그 없는 몫은 남는다
    others: data.other_shares?.map((share) => ({
      team: share.team ?? NO_TAG,
      amount: share.increase_amount,
    })),
  }
}

/** 받는 팀은 누가 처리하는지 따로 정하지 않아 팀 이름을 쓴다 */
export const toPeople = ({ author, approver, team }: RequestData): People => ({
  writer: author.name,
  approver: approver?.name ?? '',
  receiver: team.name,
})

const WRITER = { ai: 'AI 초안', writer: '작성자', approver: '승인자' } as const

export const toVersions = ({ versions }: RequestData): RequestVersion[] =>
  versions.map((version) => ({
    by: version.user_name ?? WRITER[version.written_by],
    at: dateTime(version.created_at),
    cause: version.cause_text,
    task: version.action_text,
  }))

/** 같은 "작성 중"이라도 어디에서 왔는지에 따라 한 일이 다르다 */
const BACK_TO_DRAFT: Partial<Record<CaseStatus, string>> = {
  approval_wait: '거둬들임',
  rejected: '고쳐 쓰기 시작함',
  author_check: '다시 고침',
  done_reply: '새로 요청함',
  unable_reply: '새로 요청함',
  canceled: '새로 요청함',
}

/** 상태가 바뀌지 않는 일의 이름. 상태가 바뀐 일은 History 가 상태로 이름을 붙인다 */
const EVENT_ACTION: Partial<Record<Schema['EventOut']['event_type'], string>> = {
  found: '비용 변화를 찾음',
  grade_up: '경고로 올라감',
  team_set: '확인 부서 지정함',
}

export const toHistory = (events: Schema['EventOut'][]): HistoryItem[] =>
  events.map(({ event_type, from_status, to_status, actor, base_date, created_at, reason }) => ({
    status: to_status ?? 'new',
    who: actor?.name ?? '자동',
    date: base_date,
    at: created_at,
    note: reason ?? '',
    action:
      EVENT_ACTION[event_type] ??
      (from_status === 'author_check' && to_status === 'approval_wait'
        ? '고친 문구에 동의함'
        : undefined) ??
      (to_status === 'drafting' && from_status ? BACK_TO_DRAFT[from_status] : undefined),
  }))

/** 반려하거나 취소한 이유, 또는 받는 팀의 회신 */
export const toAnswer = ({ status, cancel_reason, reply_note, reject_reason }: RequestData) =>
  (status === 'canceled' ? cancel_reason : (reply_note ?? reject_reason)) ?? ''

/** 요청서가 지금 누구 차례인지. 끝난 것은 null 이다 */
export function whoseTurn(status: CaseStatus): Role | null {
  if (status === 'approval_wait') return 'approver'
  if (status === 'delivered' || status === 'in_progress') return 'receiver'
  return status === 'closed' || status === 'dismissed' ? null : 'writer'
}

/** 지금 누가 할 차례인지 (명세서 3장). 홈과 건 목록이 함께 쓴다 */
import { ROLE, type CaseStatus, type Role } from '@/lib/codes'

/** 끝났으면 null */
export const TURN: Record<CaseStatus, Role | null> = {
  new: 'writer',
  checked: 'writer',
  team_wait: 'admin',
  drafting: 'writer',
  approval_wait: 'approver',
  author_check: 'writer',
  rejected: 'writer',
  delivered: 'receiver',
  in_progress: 'receiver',
  done_reply: 'writer',
  unable_reply: 'writer',
  canceled: 'writer',
  closed: null,
  dismissed: null,
}

export const whose = (status: CaseStatus, role: Role | undefined) => {
  const who = TURN[status]
  return who && { label: who === role ? '내 차례' : `${ROLE[who]} 차례`, mine: who === role }
}

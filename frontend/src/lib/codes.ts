/** 서버의 영어 코드를 화면의 한국어로 바꾸는 유일한 곳 */

export const ROLE = {
  writer: '작성자',
  approver: '승인자',
  receiver: '받는 팀',
  admin: '관리자',
} as const
export type Role = keyof typeof ROLE

export const DATA_KIND = { synthetic: '가상 데이터', provided: '제공 데이터' } as const

export const GRADE = { warning: '경고', caution: '주의' } as const
export type Grade = keyof typeof GRADE

export const CASE_KIND = { increase: '늘어난 비용', idle: '안 쓰는 곳' } as const
export type CaseKind = keyof typeof CASE_KIND

export const CASE_STATUS = {
  new: '확인 전',
  checked: '확인함',
  team_wait: '팀 지정 대기',
  drafting: '작성 중',
  approval_wait: '승인 대기',
  author_check: '작성자 확인 대기',
  rejected: '반려됨',
  delivered: '전달됨',
  in_progress: '처리 중',
  done_reply: '완료 회신',
  unable_reply: '처리 불가 회신',
  canceled: '취소됨',
  closed: '종료',
  dismissed: '이상 아님',
} as const
export type CaseStatus = keyof typeof CASE_STATUS

export const CAUSE = {
  usage_up: '사용량 증가',
  new_resource: '새 리소스 추가',
  pricier_sku: '비싼 사양으로 변경',
  idle: '안 쓰는데 켜져 있음',
  moved: '다른 프로젝트에서 옮겨 옴',
} as const

export const NO_TEAM = '담당 팀 모름'
export const NO_TAG = '태그 없음'

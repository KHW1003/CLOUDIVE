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
  team_wait: '부서 지정 대기',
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

/** 품질 점검 항목과, 걸린 줄을 어떻게 했는지 (명세서 4.3) */
export const QUALITY_CHECK: Record<string, { name: string; result: string }> = {
  required_missing: { name: '꼭 있어야 할 칸이 비어 있음', result: '빼고 계산' },
  unreadable: { name: '날짜나 숫자로 읽을 수 없음', result: '빼고 계산' },
  negative_usage: { name: '사용량이 0보다 작음', result: '빼고 계산' },
  duplicate_id: { name: '같은 줄이 겹침', result: '첫 줄만 사용' },
  negative_cost: { name: '비용이 0보다 작음', result: '환불이나 할인으로 보고 사용' },
  month_mismatch: { name: '청구한 달과 사용한 달이 다름', result: '사용한 날짜로 계산' },
  tag_missing: { name: '팀이나 환경 태그가 비어 있음', result: '"태그 없음"으로 사용' },
  cost_mismatch: { name: '두 파일의 비용이 맞지 않는 조합', result: '확인 필요' },
}

export const TAG = { team: '팀', env: '환경' } as const

export const RUN_STATUS = { running: '실행 중', done: '끝남', failed: '실패' } as const

export const NO_TEAM = '확인 부서 미정'
export const NO_TAG = '태그 없음'

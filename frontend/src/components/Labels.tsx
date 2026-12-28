import { CASE_KIND, CASE_STATUS, GRADE, type CaseKind, type CaseStatus, type Grade } from '@/lib/codes'
import { Icon } from './Icon'

/** 등급은 색, 모양, 글자로 함께 구분한다. 안 쓰는 곳은 등급 대신 종류를 보여 준다 */
export function GradeLabel({ grade, kind = 'increase' }: { grade: Grade; kind?: CaseKind }) {
  const look = kind === 'idle' ? 'unused' : grade
  return (
    <span className={`grade ${look}`}>
      <Icon name={look} />
      {kind === 'idle' ? CASE_KIND.idle : GRADE[grade]}
    </span>
  )
}

export function StatusLabel({ status }: { status: CaseStatus }) {
  return <span className="status-label">{CASE_STATUS[status]}</span>
}

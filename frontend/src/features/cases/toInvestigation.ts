/** 서버가 준 조사 결과를 CaseView 의 모양으로 바꾼다 (F-05-03) */
import type { Schema } from '@/api/client'
import { CAUSE } from '@/lib/codes'
import { monthDay, NONE } from '@/lib/format'
import type { Investigation } from './CaseView'

type Result = Schema['InvestigationOut']
type Evidence = Schema['EvidenceOut']

const QUERY: Record<Evidence['query_name'], string> = {
  trend: '기간별 추이',
  sku_change: 'sku별 변화',
  resource_count: '리소스 수 변화',
  project_move: '프로젝트 간 이동',
  tag_status: '태그 현황',
}

const cell = (value: string | number | null) => {
  if (value === null) return NONE
  if (typeof value === 'number') return value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? monthDay(value) : value
}

export function toInvestigation(
  result: Result,
  resources: Schema['ResourceCount'] | null,
): Investigation | undefined {
  if (result.status !== 'done' || !result.cause_code) return undefined
  return {
    title: result.summary ?? '',
    cause: CAUSE[result.cause_code],
    // 리소스 기록이 없으면 비워 둔다. CaseView 는 비어 있으면 그리지 않는다
    servers: (resources ?? undefined)!,
    evidence: result.evidence.map(({ value, sentence, query_name, table }) => ({
      value,
      title: sentence,
      body: '',
      source: QUERY[query_name],
      table: { columns: table.columns, rows: table.rows.map((row) => row.map(cell)) },
    })),
    others: result.other_causes.map(({ cause_code, reason }) => ({ cause: CAUSE[cause_code], reason })),
    questions: result.check_points,
  }
}

/** 공통 부품 보기 (개발할 때만). 이름과 숫자는 모두 지어낸 것이다 */
import { useState } from 'react'
import { ApiProblem } from '@/api/client'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { ConfirmDialog } from '@/components/Dialog'
import { GradeLabel, StatusLabel } from '@/components/Labels'
import { Empty, Failed, Forbidden, Loading } from '@/components/PageState'
import { showToast } from '@/components/toastStore'
import { UnsavedGuard } from '@/components/UnsavedGuard'
import { CASE_STATUS, type CaseKind, type CaseStatus, type Grade } from '@/lib/codes'
import { cost, costChange, rateChange } from '@/lib/format'

type Row = {
  id: number
  name: string
  grade: Grade
  kind: CaseKind
  status: CaseStatus
  recent: number
  change: number
  changeRate: number | null
}

const ROWS: Row[] = [
  { id: 12, name: '결제 / Compute', grade: 'warning', kind: 'increase', status: 'checked', recent: 1284, change: 482, changeRate: 0.601 },
  { id: 13, name: '검색 / Storage', grade: 'caution', kind: 'increase', status: 'new', recent: 356, change: 94, changeRate: 0.359 },
  { id: 14, name: '분석 / Database', grade: 'caution', kind: 'idle', status: 'team_wait', recent: 128, change: 0, changeRate: null },
]

const COLUMNS: Column<Row>[] = [
  { label: '프로젝트와 서비스', cell: (row) => row.name },
  { label: '등급', cell: (row) => <GradeLabel grade={row.grade} kind={row.kind} /> },
  { label: '상태', cell: (row) => <StatusLabel status={row.status} /> },
  { label: '최근 7일 비용', number: true, cell: (row) => cost(row.recent) },
  { label: '증가액', number: true, cell: (row) => costChange(row.change) },
  { label: '증가율', number: true, cell: (row) => rateChange(row.changeRate) },
]

export function PartsPage() {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  return (
    <div className="parts">
      <section>
        <h2>버튼과 안내</h2>
        <div className="row">
          <Button primary onClick={() => setOpen(true)}>승인</Button>
          <Button onClick={() => showToast('저장했습니다.')}>저장</Button>
          <Button pending>처리 중</Button>
        </div>
      </section>
      <section>
        <h2>표</h2>
        <DataTable caption="건 목록 예시" columns={COLUMNS} rows={ROWS} rowKey={(row) => row.id} />
      </section>
      <section>
        <h2>상태 이름</h2>
        <div className="row">
          {(Object.keys(CASE_STATUS) as CaseStatus[]).map((status) => (
            <StatusLabel key={status} status={status} />
          ))}
        </div>
      </section>
      <section>
        <h2>글 쓰는 칸</h2>
        <label className="field">
          요청할 일
          <textarea rows={3} value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <UnsavedGuard dirty={text !== ''} />
      </section>
      <section>
        <h2>네 가지 상태</h2>
        <Loading lines={2} />
        <Empty reason="새로 찾은 건이 없습니다." />
        <Failed
          error={new ApiProblem(500, 'server_error', '잠시 문제가 생겼습니다. 다시 시도해 주십시오.')}
          onRetry={() => showToast('다시 불러옵니다.')}
        />
        <Forbidden />
      </section>
      {open && (
        <ConfirmDialog
          title="이 요청서를 승인합니까?"
          actionLabel="승인합니다"
          onClose={() => setOpen(false)}
          onConfirm={() => {
            setOpen(false)
            showToast('승인했습니다.')
          }}
        >
          <p>승인하면 결제팀에 바로 전달됩니다.</p>
        </ConfirmDialog>
      )}
    </div>
  )
}

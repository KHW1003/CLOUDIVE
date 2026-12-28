/** 모든 화면이 쓰는 네 가지 상태 (F-00-03) */
import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiProblem } from '@/api/client'
import { Button } from './Button'

export function Loading({ lines = 4 }: { lines?: number }) {
  return (
    <div className="page-state" role="status" aria-label="불러오는 중입니다.">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="skeleton" />
      ))}
    </div>
  )
}

/** 왜 비었는지와 다음에 할 일을 함께 적는다 */
export function Empty({ reason, children }: { reason: string; children?: ReactNode }) {
  return (
    <div className="page-state">
      <p className="page-state-title">{reason}</p>
      {children}
    </div>
  )
}

const HomeLink = () => (
  <Link to="/" className="outline-button link-button">
    홈으로 가기
  </Link>
)

export function Forbidden() {
  return (
    <Empty reason="이 화면을 볼 권한이 없습니다.">
      <HomeLink />
    </Empty>
  )
}

export function Failed({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const code = error instanceof ApiProblem ? error.code : ''
  if (code === 'forbidden') return <Forbidden />
  return (
    <div className="page-state" role="alert">
      <p className="page-state-title">{error.message}</p>
      {code === 'not_found' ? <HomeLink /> : <Button onClick={onRetry}>다시 시도</Button>}
    </div>
  )
}

/** 불러오는 중과 오류를 대신 처리한다. 예: <QueryView query={cases}>{(data) => ...}</QueryView> */
export function QueryView<Data>({
  query,
  children,
}: {
  query: UseQueryResult<Data>
  children: (data: Data) => ReactNode
}) {
  if (query.isPending) return <Loading />
  if (query.isError) return <Failed error={query.error} onRetry={() => void query.refetch()} />
  return children(query.data)
}

/** S-11 데이터 관리의 모양: 기준일 넘기기와 데이터 점검 */
import { useRef, useState, type ReactNode, type Ref } from 'react'
import { CityJump } from '@/components/CityJump'
import { Button } from '@/components/Button'
import { DataTable } from '@/components/DataTable'
import { ConfirmDialog } from '@/components/Dialog'
import { cost } from '@/lib/format'

export type QualityCheck = {
  name: string
  count: number
  /** 그 줄을 어떻게 했는지 */
  result: string
  /** 그대로 씀, 뺌, 사람이 봐야 함 */
  kind: 'ok' | 'cut' | 'look'
}

/** 파일 하나를 점검한 결과 */
export type CheckedFile = { title: string; checks: QualityCheck[] }

type Props = {
  baseDate: string
  /** 새로 찾은 건과, 그 가운데 확인 부서가 미정인 건. 기준일을 넘긴 적이 없으면 null */
  found: number | null
  noTeam: number
  /** 전에 찾은 주의 가운데 그날 경고로 올라간 건 */
  raised?: number
  /** 마지막 탐지가 실패해 기준일을 넘기지 못했다 (F-11-04) */
  failed?: boolean
  files: CheckedFile[]
  /** 데이터의 종류와 기간, 두 파일의 합계, 마지막 탐지 */
  facts?: { label: string; value: string }[]
  /** 비용 도시. 핵심 한 문장을 넣어 돌려준다 */
  city: (headline: ReactNode) => ReactNode
  /** 마지막 날이면 넘길 수 없다. 비운 버튼은 나오지 않는다 */
  onNextDay?: () => void
  onTags?: () => void
  onReset?: () => void
}

export function DataView(props: Props) {
  const { found, noTeam, raised = 0, failed, files, facts, city, onNextDay, onTags, onReset } = props
  const [resetting, setResetting] = useState(false)
  const checkHeading = useRef<HTMLHeadingElement>(null)
  const pending = files.map(({ checks }) =>
    checks.reduce((sum, check) => sum + (check.kind === 'look' ? check.count : 0), 0),
  )
  const pendingCount = pending.reduce((sum, count) => sum + count, 0)
  const firstPending = pending.findIndex((count) => count > 0)
  return (
    <>
      {city(
        <>
          {found ? (
            <>
              <h1>평소보다 많이 쓴 곳 {found}건을 찾았습니다.</h1>
              <p className="lead">
                작성자에게 알렸습니다. {noTeam}건은 확인 부서가 미정입니다.
                {raised > 0 && ` 전에 찾은 ${raised}건은 경고로 올라갔습니다.`}
              </p>
            </>
          ) : raised > 0 ? (
            <>
              <h1>새로 찾은 건은 없고, {raised}건이 경고로 올라갔습니다.</h1>
              <p className="lead">작성자에게 알렸습니다.</p>
            </>
          ) : (
            <h1 className="check-headline">
              {failed
                ? '탐지에 실패해 기준일을 넘기지 않았습니다.'
                : found === null
                  ? '아직 넘긴 날이 없습니다.'
                  : '새로 찾은 건이 없습니다.'}
            </h1>
          )}
          {pendingCount > 0 && (
            <CityJump target={checkHeading}>
              데이터 점검 · 확인 필요 {cost(pendingCount)}건
              <span className="sr-only"> 점검표로 이동</span>
            </CityJump>
          )}
          <div className="acts">
            {onNextDay ? (
              <Button primary onClick={onNextDay}>
                다음 날로 넘기기
              </Button>
            ) : (
              <>
                {onTags && (
                  <Button primary onClick={onTags}>
                    확인 부서 지정하기
                  </Button>
                )}
                {onReset && <Button onClick={() => setResetting(true)}>되돌리기</Button>}
              </>
            )}
          </div>
        </>,
      )}
      {files.map((file, index) => (
        <CheckTable
          key={file.title}
          {...file}
          headingRef={index === firstPending ? checkHeading : undefined}
        />
      ))}
      {facts && (
        <section>
          <h2>적재한 데이터</h2>
          <DataTable
            caption="적재한 데이터"
            rows={facts}
            rowKey={(fact) => fact.label}
            columns={[
              { label: '항목', cell: (fact) => fact.label },
              { label: '내용', cell: (fact) => fact.value },
            ]}
          />
        </section>
      )}
      {resetting && (
        <ConfirmDialog
          title="처음 상태로 되돌립니까?"
          actionLabel="되돌리기"
          onClose={() => setResetting(false)}
          onConfirm={() => {
            setResetting(false)
            onReset?.()
          }}
        >
          <p>건, 요청서, 알림과 시작일부터의 탐지 결과와 월간 요약이 모두 지워집니다.</p>
        </ConfirmDialog>
      )}
    </>
  )
}

function CheckTable({
  title,
  checks,
  headingRef,
}: CheckedFile & { headingRef?: Ref<HTMLHeadingElement> }) {
  const most = Math.max(0, ...checks.map((check) => check.count))
  const total = checks.find((check) => check.name.includes('전체'))
    ?? checks.find((check) => check.kind === 'ok' && check.count === most)
  const count = total?.count ?? most
  const rows = checks
    .filter((check) => check !== total)
    .toSorted((a, b) => Number(b.kind === 'look') - Number(a.kind === 'look'))
  const share = (check: QualityCheck) => (
    <span className="bar line-share" aria-hidden="true">
      <i
        className="fill"
        style={{
          width: `${count > 0 ? (check.count / count) * 100 : 0}%`,
          minWidth: check.count > 0 ? '2px' : 0,
        }}
      />
    </span>
  )
  const result = (check: QualityCheck) =>
    check.kind === 'look' ? <b>{check.result}</b> : check.result
  return (
    <section>
      <h2 ref={headingRef} className="city-jump-target" tabIndex={headingRef ? -1 : undefined}>
        {title} <span className="check-total">전체 {cost(count)}줄</span>
      </h2>
      <div className="check-table">
        <DataTable
          caption={title}
          rows={rows}
          rowKey={(check) => check.name}
          columns={[
            { label: '점검한 것', cell: (check) => check.name },
            { label: '줄 수', number: true, cell: (check) => cost(check.count) },
            { label: '전체에서 차지하는 크기', cell: share },
            { label: '처리', cell: result },
          ]}
        />
      </div>
      {/* 폭이 좁으면 표 대신 카드로 보여 준다 */}
      <ul className="check-cards">
        {rows.map((check) => (
          <li key={check.name}>
            <h3>{check.name}</h3>
            <b className="check-count">{cost(check.count)}줄</b>
            <p>{result(check)}</p>
          </li>
        ))}
      </ul>
      <p className="note">줄 수만 보여 주고 원본 값은 보여 주지 않습니다.</p>
    </section>
  )
}

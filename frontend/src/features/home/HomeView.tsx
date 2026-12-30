/** S-02 홈의 모양. 값을 받아서 그리기만 한다 */
import { useRef, type ReactNode } from 'react'
import { CityJump } from '@/components/CityJump'
import { SmallLine } from '@/components/charts/DayLine'
import { RuleChart, type Rules, type RuleSpot } from '@/components/charts/RuleChart'
import { Button } from '@/components/Button'
import { GradeLabel } from '@/components/Labels'
import { Figure } from '@/components/PageHead'
import { CASE_STATUS, type CaseStatus } from '@/lib/codes'
import { teamName, type DayCost, type Finding } from '@/lib/cost'
import { fixOf, type Cause } from '@/lib/fixes'
import { cost, costChange, rate } from '@/lib/format'
import { withTo } from '@/lib/particle'

export type HomeItem = Omit<Finding, 'average' | 'rate' | 'share'> & {
  /** 지난 4주 평균과 늘어난 비율. 새로 생긴 비용이면 null */
  average: number | null
  rate: number | null
  /** 왜 먼저 볼 비용인지 한 문장. 모르면 빈 글자 */
  why: string
  /** 조사에서 찾은 원인. 조사하지 않았거나 판단을 보류하면 null */
  cause: Cause | null
  status: CaseStatus
  /** 최근 14일의 하루 비용 */
  days: DayCost[]
  /** 지금 누가 할 차례인지. 끝난 건은 null */
  turn: { label: string; mine: boolean } | null
  onOpen?: () => void
}

type Props = {
  /** 먼저 볼 비용 */
  items: HomeItem[]
  /** 확인할 비용 전체의 수. items 보다 많으면 목록으로 보낸다 */
  total?: number
  onList?: () => void
  /** 비용이 늘어난 모든 곳과 알림 기준 */
  spots: RuleSpot[]
  rules: Partial<Rules>
  /** 지금 할 일 하나 */
  action?: ReactNode
  /** 비용 도시. 핵심 한 문장을 넣어 돌려준다 */
  city: (headline: ReactNode) => ReactNode
}

export function HomeView({ items, total = items.length, spots, rules, action, city, onList }: Props) {
  const listHeading = useRef<HTMLHeadingElement>(null)
  const top = items[0]
  if (!top) {
    return city(
      <>
        <h1>알림 기준을 넘은 곳이 없습니다.</h1>
        <p className="lead">비용이 알림 기준을 넘으면 이곳에서 알려 드립니다.</p>
      </>,
    )
  }
  return (
    <>
      {city(
        <>
          <h1 className="home-headline">
            {top.rate === null ? (
              `${top.project}에 새 비용이 생겼습니다.`
            ) : (
              <>
                {top.project} 비용이 <em className={top.grade}>{rate(top.rate)}</em> 늘었습니다.
              </>
            )}
          </h1>
          <p className="lead">
            {top.team && `${teamName(top.team)}의 `}
            {top.service} 비용이{' '}
            {top.average === null
              ? `최근 7일에 ${cost(top.recent)} 나왔습니다.`
              : `한 주 ${cost(top.average)}에서 ${withTo(cost(top.recent))} 늘었습니다.`}
          </p>
          <div className="acts">
            {action}
            <CityJump target={listHeading}>
              확인할 비용 {total}건
              <span className="sr-only"> 목록과 알림 기준 그래프로 이동</span>
            </CityJump>
          </div>
        </>,
      )}
      <div className="split">
        <section>
          <h2 ref={listHeading} className="city-jump-target" tabIndex={-1}>
            확인할 비용 {total}건
          </h2>
          <ol className="todo">
            {items.map((item) => (
              <li key={`${item.project}/${item.service}`}>
                <Item item={item} />
                <Fix item={item} />
              </li>
            ))}
          </ol>
          {onList && (
            <p className="acts">
              <Button onClick={onList}>건 목록에서 모두 보기</Button>
            </p>
          )}
        </section>
        {(rules.warning ?? rules.caution) && (
          <Figure
            title={`왜 이 ${total}건을 알렸나`}
            note="두 값이 모두 기준을 넘은 곳만 알립니다. 점을 가리키면 이름과 값이 나옵니다."
          >
            <RuleChart spots={spots} rules={rules} />
          </Figure>
        )}
      </div>
    </>
  )
}

/** 누르면 펼쳐지는 해결 방법 */
function Fix({ item }: { item: HomeItem }) {
  const { kind, steps } = fixOf(item.team, item.cause)
  return (
    <details className="fix">
      <summary>
        <span className="sr-only">
          {item.project} {item.service}{' '}
        </span>
        해결 방법
      </summary>
      <p>
        <b>{kind}</b>
      </p>
      <ol>
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="note">유형마다 미리 정한 방법입니다. 확인 부서의 답을 받은 뒤에 적용합니다.</p>
    </details>
  )
}

function Item({ item }: { item: HomeItem }) {
  const inside = (
    <>
      <span className="what">
        <GradeLabel grade={item.grade} />
        <b>
          {item.project} {item.service}
          {item.onOpen && <span aria-hidden="true">&nbsp;→</span>}
        </b>
        <small>{teamName(item.team)}</small>
      </span>
      <b className={`sum ${item.grade}`}>{costChange(item.change)}</b>
      {item.days.length > 1 ? (
        <SmallLine days={item.days} usual={(item.average ?? 0) / 7} grade={item.grade} />
      ) : (
        <span className="small-line" />
      )}
      <span className="why">{item.why}</span>
      <span className="state">
        <b>{item.turn?.label ?? '끝난 건'}</b> {CASE_STATUS[item.status]}
      </span>
    </>
  )
  return item.onOpen ? (
    <button type="button" className="item" onClick={item.onOpen}>
      {inside}
    </button>
  ) : (
    <div className="item">{inside}</div>
  )
}

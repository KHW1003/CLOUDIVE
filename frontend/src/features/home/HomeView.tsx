/** S-02 홈의 모양. 값을 받아서 그리기만 한다 */
import type { ReactNode } from 'react'
import { SmallLine } from '@/components/charts/DayLine'
import { RuleChart, type Rules, type RuleSpot } from '@/components/charts/RuleChart'
import { GradeLabel } from '@/components/Labels'
import { Figure } from '@/components/PageHead'
import { CASE_STATUS, type CaseStatus } from '@/lib/codes'
import { teamName, type DayCost, type Finding } from '@/lib/cost'
import { cost, costChange, rate } from '@/lib/format'
import { withTo } from '@/lib/particle'

export type HomeItem = Finding & {
  /** 왜 먼저 볼 비용인지 한 문장 */
  why: string
  status: CaseStatus
  /** 최근 14일의 하루 비용 */
  days: DayCost[]
  /** 지금 누가 할 차례인지. 끝난 건은 null */
  turn: { label: string; mine: boolean } | null
  onOpen?: () => void
}

type Props = {
  items: HomeItem[]
  /** 비용이 늘어난 모든 곳과 알림 기준 */
  spots: RuleSpot[]
  rules: Rules
  /** 지금 할 일 하나 */
  action?: ReactNode
  /** 비용 도시. 핵심 한 문장을 넣어 돌려준다 */
  city: (headline: ReactNode) => ReactNode
}

export function HomeView({ items, spots, rules, action, city }: Props) {
  const top = items[0]
  if (!top) {
    return city(
      <>
        <h1>알림 기준을 넘은 곳이 없습니다.</h1>
        <p className="lead">비용이 평소의 1.3배를 넘으면 이곳에서 알려 드립니다.</p>
      </>,
    )
  }
  return (
    <>
      {city(
        <>
          <h1 className="home-headline">
            {top.project} 비용이 <em className={top.grade}>{rate(top.rate)}</em> 늘었습니다.
          </h1>
          <p className="lead">
            {top.team && `${teamName(top.team)}의 `}
            {top.service} 비용이 한 주 {cost(top.average)}에서 {withTo(cost(top.recent))} 늘었습니다.
          </p>
          {action && <div className="acts">{action}</div>}
        </>,
      )}
      <div className="split">
        <section>
          <h2>확인할 비용 {items.length}건</h2>
          <ol className="todo">
            {items.map((item) => (
              <li key={`${item.project}/${item.service}`}>
                <Item item={item} />
              </li>
            ))}
          </ol>
        </section>
        <Figure
          title={`왜 이 ${items.length}건을 알렸나`}
          note="두 값이 모두 기준을 넘은 곳만 알립니다. 점을 가리키면 이름과 값이 나옵니다."
        >
          <RuleChart spots={spots} rules={rules} />
        </Figure>
      </div>
    </>
  )
}

function Item({ item }: { item: HomeItem }) {
  const inside = (
    <>
      <span className="what">
        <GradeLabel grade={item.grade} />
        <b>
          {item.project} {item.service}
        </b>
        <small>{teamName(item.team)}</small>
      </span>
      <b className={`sum ${item.grade}`}>{costChange(item.change)}</b>
      <SmallLine days={item.days} usual={item.average / 7} grade={item.grade} />
      <span className="why">{item.why}</span>
      <span className="state">
        <b>{item.turn?.label ?? '끝난 건'}</b> {CASE_STATUS[item.status]}
      </span>
    </>
  )
  return item.onOpen ? (
    <button type="button" className="item" onClick={item.onOpen}>
      {inside}
      <span className="item-arrow" aria-hidden="true">→</span>
    </button>
  ) : (
    <div className="item">{inside}</div>
  )
}

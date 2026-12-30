/** 받는 팀의 홈 (S-02). 우리 팀의 비용과 할 일만 보여 준다 */
import { DayLine } from '@/components/charts/DayLine'
import { Donut, type Slice } from '@/components/charts/Donut'
import { Figure, PageHead } from '@/components/PageHead'
import type { DayCost, Measure } from '@/lib/cost'
import { cost, monthDay, rate } from '@/lib/format'
import { Todos, type Todo } from './Todos'

type Props = {
  team: string
  baseDate: string
  /** 최근 7일과 지난 4주 평균 */
  week: Omit<Measure, 'rate'> & { rate: number | null }
  days: DayCost[]
  /** 우리 팀이 비용을 쓴 프로젝트와 서비스 */
  slices: Slice[]
  todos: Todo[]
}

export function TeamHomeView({ team, baseDate, week, days, slices, todos }: Props) {
  const more = week.change >= 0
  return (
    <>
      <PageHead
        metric={`${monthDay(baseDate)}까지 7일 동안 ${team}이 쓴 비용`}
        big={cost(week.recent)}
        title={
          week.rate === null
            ? '지난 4주에는 쓴 비용이 없습니다.'
            : `평소보다 ${rate(Math.abs(week.rate))} ${more ? '많습니다' : '적습니다'}.`
        }
        sub={`지난 4주 평균은 한 주에 ${cost(week.average)}입니다.`}
        figure={
          <Figure title="최근 4주의 하루 비용">
            <DayLine days={days} usual={week.average / 7} />
          </Figure>
        }
      >
        <Todos items={todos} />
      </PageHead>
      <div className="team-home">
        <Figure title="최근 7일 비용을 어디에 썼나">
          <Donut label="프로젝트와 서비스별 비용" slices={slices} />
        </Figure>
      </div>
    </>
  )
}

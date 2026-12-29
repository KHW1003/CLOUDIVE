/** 시안의 상태를 각 화면에 넘긴다. 진짜 화면은 같은 자리에 서버의 값을 넣는다 */
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import { showToast } from '@/components/toastStore'
import { CityStage } from '@/features/city/CityStage'
import { PlaceDetail } from '@/features/city/PlaceDetail'
import { CaseView, type Investigation } from '@/features/cases/CaseView'
import { CostsView, type CostGroup, type CostQuery } from '@/features/costs/CostsView'
import { DataView, type QualityCheck } from '@/features/data/DataView'
import { HomeView } from '@/features/home/HomeView'
import { ReportView } from '@/features/reports/ReportView'
import { ApprovalsView } from '@/features/requests/ApprovalsView'
import { InboxView } from '@/features/requests/InboxView'
import type { ActionRequest } from '@/features/requests/parts'
import { RequestView } from '@/features/requests/RequestView'
import { TagsView } from '@/features/tags/TagsView'
import { NO_TAG, type CaseStatus } from '@/lib/codes'
import { teamName } from '@/lib/cost'
import { addDays, daysBetween } from '@/lib/date'
import { cost, costChange, monthDay, quantity, rate, unitPrice } from '@/lib/format'
import { withTo } from '@/lib/particle'
import {
  cityDays,
  daily,
  detect,
  FOUND_DAY,
  idOf,
  measure,
  RULES,
  since,
  spotsOf,
  SPOTS,
  sum,
  tagging,
  usageOf,
} from './data'
import { Calls, Cases, Common, Login, Notices, Requests, TeamHome } from './lists'
import {
  check,
  DRAFT,
  move,
  nextDay,
  open,
  PEOPLE,
  reset,
  TURN,
  type Story,
} from './story'

export type Act = (change: (story: Story) => Story, toast?: string) => void
type Props = { story: Story; act: Act }

const TOP = SPOTS[0]!
const [TOP_FINDING, NO_TEAM_FINDING] = detect(FOUND_DAY) as [
  ReturnType<typeof detect>[number],
  ReturnType<typeof detect>[number],
]
const NAMES = {
  writer: PEOPLE.writer.name,
  approver: PEOPLE.approver.name,
  receiver: PEOPLE.receiver.name,
}

export function DemoView({ story, act }: Props) {
  switch (story.view) {
    case 'home':
      return story.role === 'receiver' ? (
        <TeamHome story={story} act={act} />
      ) : (
        <Home story={story} act={act} />
      )
    case 'data':
      return <Data story={story} act={act} />
    case 'case':
      return <Case story={story} act={act} />
    case 'request':
      return <Request story={story} act={act} />
    case 'approvals':
      return <Approvals story={story} act={act} />
    case 'inbox':
      return <Inbox story={story} act={act} />
    case 'tags':
      return <Tags story={story} act={act} />
    case 'costs':
      return <Costs story={story} act={act} />
    case 'reports':
      return <MonthReport story={story} />
    case 'cases':
      return <Cases story={story} act={act} />
    case 'requests':
      return <Requests story={story} act={act} />
    case 'notices':
      return <Notices story={story} act={act} />
    case 'settings':
      return <Common story={story} act={act} />
    case 'calls':
      return <Calls story={story} />
    case 'login':
      return <Login act={act} />
  }
}

const openCase = (story: Story) => open(check(story), 'case')
const askTeam = (story: Story) => open({ ...story, asked: true }, 'tags')

function City({ story, act, headline }: Props & { headline: ReactNode }) {
  const { day, role, picked } = story
  const spot = SPOTS.find((at) => idOf(at) === picked)
  const usage = spot ? usageOf(spot, day) : null
  const pick = (id: string | null) => act((now) => ({ ...now, picked: id }))
  return (
    <CityStage
      days={cityDays(day)}
      picked={picked}
      onPick={pick}
      detail={
        usage && (
          <PlaceDetail
            usage={usage}
            onClose={() => pick(null)}
            action={
              usage.grade && usage.id === idOf(TOP) && role === 'writer' ? (
                <Button primary onClick={() => act(openCase)}>
                  원인 보기
                </Button>
              ) : usage.grade && !usage.team && role === 'admin' ? (
                <Button primary onClick={() => act(askTeam)}>
                  담당 팀 정하기
                </Button>
              ) : null
            }
          />
        )
      }
    >
      {headline}
    </CityStage>
  )
}

const WHY = [
  '서버가 24대에서 41대로 늘었습니다.',
  '담당 팀을 먼저 정해야 합니다.',
  '사진 전송량이 늘었습니다.',
]
const CAUSES = ['new_resource', null, 'usage_up'] as const

function Home({ story, act }: Props) {
  const { day, role, status, asked, assigned } = story
  const waiting = asked && !assigned
  const states: CaseStatus[] = [status, assigned ? 'checked' : waiting ? 'team_wait' : 'new', 'new']
  const turns = [
    TURN[status] === undefined ? 'writer' : TURN[status],
    waiting ? 'admin' : 'writer',
    'writer',
  ] as const
  return (
    <HomeView
      items={detect(day).map((finding, i) => {
        const who = turns[i]
        return {
          ...finding,
          team: finding.team ?? assigned,
          why: i === 1 && assigned ? '담당 팀을 정했습니다. 원인을 조사할 차례입니다.' : WHY[i]!,
          cause: CAUSES[i]!,
          status: states[i]!,
          days: daily(
            SPOTS.filter((at) => idOf(at) === idOf(finding)),
            addDays(day, -13),
            day,
          ),
          turn: who
            ? { label: who === role ? '내 차례' : `${PEOPLE[who].role} 차례`, mine: who === role }
            : null,
          onOpen: i === 0 && role === 'writer' ? () => act(openCase) : undefined,
        }
      })}
      spots={spotsOf(day)}
      rules={RULES}
      action={
        role === 'writer' ? (
          <Button primary onClick={() => act(openCase)}>
            원인 보기
          </Button>
        ) : (
          status === 'approval_wait' && (
            <Button primary onClick={() => act((now) => open(now, 'approvals'))}>
              승인할 요청서 보기
            </Button>
          )
        )
      }
      city={(headline) => <City story={story} act={act} headline={headline} />}
    />
  )
}

const CHECKS: QualityCheck[] = [
  { name: '적재한 줄', count: 48210, result: '모두 사용', kind: 'ok' },
  { name: '날짜나 숫자로 읽을 수 없음', count: 3, result: '빼고 계산', kind: 'cut' },
  { name: '같은 줄이 겹침', count: 5, result: '첫 줄만 사용', kind: 'cut' },
  { name: '팀이나 환경 태그가 비어 있음', count: 4917, result: '"태그 없음"으로 사용', kind: 'ok' },
  { name: '두 파일의 비용이 맞지 않는 조합', count: 1, result: '확인 필요', kind: 'look' },
]

function Data({ story, act }: Props) {
  const found = detect(story.day)
  const next = detect(addDays(story.day, 1)).length
  return (
    <DataView
      baseDate={story.day}
      found={found.length}
      noTeam={found.filter((finding) => !finding.team).length}
      files={[{ title: '데이터 점검', checks: CHECKS }]}
      city={(headline) => <City story={story} act={act} headline={headline} />}
      onNextDay={
        story.day < FOUND_DAY
          ? () => act(nextDay, `새로 확인할 비용 ${next}건을 찾아 작성자에게 알렸습니다.`)
          : undefined
      }
      onTags={() => act(askTeam)}
      onReset={() => act(reset, '처음 상태로 되돌렸습니다.')}
    />
  )
}

/** 승인자에게도 보여 줄 근거 두 줄 */
const REASONS = [
  { value: '24대, 41대', sentence: '서버 대수가 17대 늘었습니다.' },
  { value: '하루 17시간', sentence: '늘린 서버는 밤에도 켜져 있습니다.' },
]

function investigate(cause: string): Investigation {
  const { before, after, priceNow } = usageOf(TOP, FOUND_DAY)
  const price = unitPrice(priceNow)
  return {
    title: '서버가 늘어난 것이 원인으로 보입니다.',
    cause,
    servers: { before: 24, after: 41 },
    evidence: [
      {
        value: '24대, 41대',
        title: '서버 대수가 17대 늘었습니다.',
        body: '5월 27일과 6월 3일을 비교했습니다.',
        source: '리소스 수 변화',
        table: {
          columns: ['날짜', '서버 수'],
          rows: [-3, -2, -1, 0].map((n) => [
            monthDay(addDays(FOUND_DAY, n)),
            n < -2 ? '24대' : '41대',
          ]),
        },
      },
      {
        value: '84.6%',
        title: '늘어난 비용은 대부분 표준 서버 사용료입니다.',
        body: `${cost(TOP_FINDING.change)} 중 1,980입니다.`,
        source: 'sku별 변화',
        table: {
          columns: ['서버 종류', '늘어난 비용'],
          rows: [
            ['표준 서버', cost(1980)],
            ['고성능 서버', cost(TOP_FINDING.change - 1980)],
          ],
        },
      },
      {
        value: `하루 ${Math.round((after - before) / 17 / 3)}시간`,
        title: '늘린 서버는 밤에도 켜져 있습니다.',
        body: `원래 있던 서버는 하루 ${Math.round(before / 24 / 7)}시간만 켰습니다.`,
        source: '기간별 추이',
        table: {
          columns: ['날짜', '서버를 켠 시간'],
          rows: daily([TOP], addDays(FOUND_DAY, -6), FOUND_DAY).map((one) => [
            monthDay(one.date),
            `${quantity(one.cost / priceNow)}시간`,
          ]),
        },
      },
    ],
    others: [
      { cause: '단가가 올랐다', reason: `1시간당 ${withTo(price)} 평소와 같습니다.` },
      { cause: '하루만 튀었다', reason: '6월 1일부터 사흘 동안 계속 늘었습니다.' },
      { cause: '다른 프로젝트에서 옮겨 왔다', reason: '줄어든 프로젝트가 없습니다.' },
      { cause: '안 쓰는 서버다', reason: '사용 시간이 함께 늘어 쓰고 있는 서버입니다.' },
    ],
    questions: [
      '예매 시작일이 언제인가요?',
      '늘린 서버 17대는 언제까지 필요한가요?',
      '예매가 없는 밤에도 켜 두어야 하나요?',
    ],
  }
}

function Case({ story, act }: Props) {
  return (
    <CaseView
      finding={TOP_FINDING}
      days={daily([TOP], addDays(FOUND_DAY, -34), FOUND_DAY)}
      since={since(TOP, FOUND_DAY)!}
      investigation={investigate(story.cause)}
      foundOn={FOUND_DAY}
      status={story.status}
      onWrite={() => act((now) => open(move(check(now), 'drafting', 'writer'), 'request'))}
      onDismiss={(reason) => act((now) => move(check(now), 'dismissed', 'writer', reason))}
      onRequest={() => act((now) => open(now, 'request'))}
      onHome={() => act((now) => open(now, 'home'))}
      onList={story.role === 'writer' ? undefined : () => act((now) => open(now, 'cases'))}
    />
  )
}

const requestOf = ({ cause, task, dueDays }: Story): ActionRequest => ({
  ...TOP_FINDING,
  from: addDays(FOUND_DAY, -6),
  to: FOUND_DAY,
  cause,
  task,
  dueDays,
  dueDate: addDays(FOUND_DAY, dueDays),
  evidence: REASONS,
})

/** AI 초안과, 작성자나 승인자가 고친 글 */
const versionsOf = ({ cause, task, day }: Story) => [
  { by: 'AI 초안', at: FOUND_DAY, ...DRAFT },
  ...(cause === DRAFT.cause && task === DRAFT.task ? [] : [{ by: '고친 글', at: day, cause, task }]),
]

function Request({ story, act }: Props) {
  const { status, history, answer } = story
  return (
    <RequestView
      request={requestOf(story)}
      status={status}
      people={NAMES}
      history={history}
      answer={answer}
      knownNumbers={['24', '41', '17']}
      versions={versionsOf(story)}
      onChange={(draft) => act((now) => ({ ...now, ...draft }))}
      onSubmit={() =>
        act((now) => {
          const draft = now.status === 'rejected' ? move(now, 'drafting', 'writer') : now
          return move(draft, 'approval_wait', 'writer')
        }, '승인자에게 알렸습니다.')
      }
      onTakeBack={() => act((now) => move(now, 'drafting', 'writer', '거둬들임'))}
      onAgree={() => act((now) => move(now, 'approval_wait', 'writer', '고친 문구에 동의'))}
      onRewrite={() => act((now) => move(now, 'drafting', 'writer'))}
      onAgain={() => act((now) => move(now, 'drafting', 'writer', '새로 요청'))}
      onClose={() => act((now) => move(now, 'closed', 'writer'))}
      onCase={() => act(openCase)}
      onHome={() => act((now) => open(now, 'home'))}
    />
  )
}

function Approvals({ story, act }: Props) {
  return (
    <ApprovalsView
      request={requestOf(story)}
      status={story.status}
      people={NAMES}
      history={story.history}
      onApprove={() =>
        act(
          (now) => move(now, 'delivered', 'approver'),
          '승인했습니다. 공연팀에 전달했습니다.',
        )
      }
      onReject={(reason) =>
        act((now) => ({ ...move(now, 'rejected', 'approver', reason), answer: reason }))
      }
    />
  )
}

function Inbox({ story, act }: Props) {
  return (
    <InboxView
      request={requestOf(story)}
      status={story.status}
      people={NAMES}
      history={story.history}
      onStart={() => act((now) => move(now, 'in_progress', 'receiver'))}
      onDone={(answer) =>
        act(
          (now) => ({ ...move(now, 'done_reply', 'receiver', answer), answer }),
          '작성자에게 회신했습니다.',
        )
      }
      onUnable={(answer) =>
        act((now) => ({ ...move(now, 'unable_reply', 'receiver', answer), answer }))
      }
    />
  )
}

const TEAMS = [...new Set(SPOTS.flatMap(({ team }) => team ?? []))]

const PICKS = [
  {
    team: '데이터팀',
    confidence: 0.91,
    reason: '같은 이름 규칙을 쓰는 프로젝트 3곳이 데이터팀입니다.',
  },
  { team: '인프라팀', confidence: 0.06 },
  { team: '공연팀', confidence: 0.03 },
]

function Tags({ story, act }: Props) {
  return (
    <TagsView
      {...tagging(FOUND_DAY)}
      assign={
        story.role === 'admin'
          ? {
              finding: NO_TEAM_FINDING,
              picks: PICKS,
              teams: TEAMS,
              team: story.assigned,
              onAssign: (team) =>
                act(
                  (now) => ({ ...now, assigned: team }),
                  '담당 팀을 정하고 작성자에게 알렸습니다.',
                ),
              onBack: () => act((now) => open(now, 'data')),
            }
          : undefined
      }
    />
  )
}

/** 같은 이름끼리 묶어서 비용이 큰 것부터 */
function groupBy(spots: typeof SPOTS, by: CostGroup, values: (part: typeof SPOTS) => number[]) {
  const nameOf = (at: (typeof SPOTS)[number]) => at[by] ?? NO_TAG
  return [...new Set(spots.map(nameOf))]
    .map((name) => ({ name, values: values(spots.filter((at) => nameOf(at) === name)) }))
    .sort((a, b) => b.values[0]! - a.values[0]!)
}

function Costs({ story, act }: Props) {
  const { day, role } = story
  const query: CostQuery = {
    ...story.costs,
    date: story.costs.date > day ? day : story.costs.date,
  }
  const limited = role === 'receiver'
  const { date } = query
  const [now, before] = [day.slice(0, 7), addDays(`${day.slice(0, 7)}-01`, -1).slice(0, 7)].map(
    (month) => ({ from: `${month}-01`, to: `${month}${day.slice(7)}` }),
  )
  const picked = query.periods ?? { now: now!, before: before! }
  const periods =
    query.mode === 'day'
      ? [date, addDays(date, -1), addDays(date, -7)].map((at) => [at, at] as const)
      : [picked.now, picked.before].map(({ from, to }) => [from, to] as const)
  const visible =
    limited && query.by !== 'team' ? SPOTS.filter((at) => at.team === TOP.team) : SPOTS
  return (
    <CostsView
      query={query}
      baseDate={day}
      periods={picked}
      differentLength={
        daysBetween(picked.now.from, picked.now.to) !== daysBetween(picked.before.from, picked.before.to)
      }
      firstDate="2026-05-08"
      days={daily(SPOTS, addDays(day, -27), day)}
      heat={groupBy(SPOTS, 'team', (part) => [sum(part, date, date)]).map(({ name }) => {
        const part = SPOTS.filter((at) => (at.team ?? NO_TAG) === name)
        return {
          name: name === NO_TAG ? name : teamName(name),
          usual: measure(part, day).average / 7,
          days: daily(part, addDays(day, -27), day),
        }
      })}
      rows={groupBy(visible, query.by, (part) =>
        periods.map(([from, to]) => sum(part, from, to)),
      )}
      limited={limited}
      onChange={(costs) => act((now) => ({ ...now, costs }))}
    />
  )
}

type Month = {
  value: string
  label: string
  now: [string, string]
  before: [string, string]
  madeOn: string
  month: number
}

const MONTHS: Month[] = [
  {
    value: '2026-05',
    label: '2026년 5월',
    now: ['2026-05-01', '2026-05-31'],
    before: ['2026-04-01', '2026-04-30'],
    madeOn: '2026-06-01',
    month: 5,
  },
  {
    value: '2026-04',
    label: '2026년 4월',
    now: ['2026-04-01', '2026-04-30'],
    before: ['2026-03-01', '2026-03-31'],
    madeOn: '2026-05-01',
    month: 4,
  },
]

function MonthReport({ story }: { story: Story }) {
  const [picked, setPicked] = useState('2026-05')
  const { now: may, before: april, madeOn, month } = MONTHS.find(({ value }) => value === picked)!
  const rows = groupBy(SPOTS, 'team', (part) => [sum(part, ...may), sum(part, ...april)])
  const total = (at: number) => rows.reduce((all, row) => all + row.values[at]!, 0)
  const change = (row: (typeof rows)[number]) => row.values[0]! - row.values[1]!
  const most = rows
    .filter((row) => row.name !== NO_TAG && change(row) > 0)
    .sort((a, b) => change(b) - change(a))
    .slice(0, 3)
    .map((row) => `${row.name}(${costChange(change(row))})`)
  const untagged = rows.find((row) => row.name === NO_TAG)!.values[0]! + 2320
  return (
    <ReportView
      month={month}
      madeOn={madeOn}
      months={MONTHS.map(({ value, label }) => ({ value, label }))}
      onMonth={setPicked}
      days={daily(SPOTS, ...may)}
      rows={rows}
      summary={
        `${month}월 총비용은 ${withTo(cost(total(0)))} ${month - 1}월보다 ${cost(Math.abs(total(0) - total(1)))} ` +
        `${total(0) < total(1) ? '줄었습니다' : '늘었습니다'}. ` +
        (most.length ? `가장 많이 늘어난 팀은 ${most.join(', ')}입니다. ` : '늘어난 팀은 없습니다. ') +
        `태그가 모두 붙은 비용은 ${rate(1 - untagged / total(0))}입니다.`
      }
      onRemake={
        story.role === 'writer'
          ? () => showToast('요약을 다시 만들었습니다. 이전 요약도 남아 있습니다.')
          : undefined
      }
    />
  )
}

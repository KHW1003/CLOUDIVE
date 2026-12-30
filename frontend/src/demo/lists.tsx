/** 시안의 목록 화면들: 로그인, 알림, 건 목록, 요청서 목록, 설정, AI 호출 기록, 받는 팀 홈 */
import { useState } from 'react'
import { showToast } from '@/components/toastStore'
import { LlmCallsView, type CallQuery, type LlmCall } from '@/features/ai/LlmCallsView'
import { LoginView } from '@/features/auth/LoginView'
import { ALL_OPEN, CaseListView, type CaseRow } from '@/features/cases/CaseListView'
import { TeamHomeView } from '@/features/home/TeamHomeView'
import { NoticesView, type Notice } from '@/features/notices/NoticesView'
import { RequestListView, type RequestGroup } from '@/features/requests/RequestListView'
import { rulesOf } from '@/features/settings/rules'
import { SettingsView } from '@/features/settings/SettingsView'
import type { CaseStatus, Role } from '@/lib/codes'
import { teamName } from '@/lib/cost'
import { addDays } from '@/lib/date'
import type { Theme } from '@/lib/theme'
import { countOver, daily, detect, FOUND_DAY, idOf, measure, SPOTS, spotsOf } from './data'
import type { Act } from './DemoView'
import { check, open, PEOPLE, TURN, type Story, type View } from './story'

type Props = { story: Story; act: Act }

const whoseTurn = (status: CaseStatus) => (TURN[status] === undefined ? 'writer' : TURN[status]!)
const ROLE_NAME: Record<Role, string> = {
  writer: '작성자',
  approver: '승인자',
  receiver: '받는 팀',
  admin: '관리자',
}
const turnOf = (status: CaseStatus, role: Role) => {
  const who = status === 'team_wait' ? 'admin' : whoseTurn(status)
  return who && { label: who === role ? '내 차례' : `${ROLE_NAME[who]} 차례`, mine: who === role }
}

/** 전부터 있던 건 */
type Old = Omit<CaseRow, 'turn' | 'onOpen'> & {
  sentOn?: string
  dueDate?: string
  changedOn: string
}
const OLD: Old[] = [
  {
    id: 'pay-batch/Compute',
    project: 'pay-batch',
    service: 'Compute',
    team: '결제팀',
    kind: 'increase',
    grade: 'caution',
    recent: 1020,
    change: 310,
    rate: 0.41,
    falling: true,
    investigated: true,
    status: 'in_progress',
    foundOn: '2026-05-24',
    sentOn: '2026-05-25',
    dueDate: '2026-06-01',
    changedOn: '2026-05-27',
  },
  {
    id: 'infra-log/Storage',
    project: 'infra-log',
    service: 'Storage',
    team: '인프라팀',
    kind: 'idle',
    grade: 'caution',
    recent: 230,
    change: 0,
    rate: null,
    investigated: false,
    status: 'delivered',
    foundOn: '2026-05-29',
    sentOn: '2026-05-30',
    dueDate: '2026-06-06',
    changedOn: '2026-05-30',
  },
  {
    id: 'report-dw/Compute',
    project: 'report-dw',
    service: 'Compute',
    team: '데이터팀',
    kind: 'increase',
    grade: 'caution',
    recent: 3220,
    change: 980,
    rate: 0.34,
    investigated: true,
    status: 'closed',
    foundOn: '2026-05-12',
    sentOn: '2026-05-13',
    dueDate: '2026-05-20',
    changedOn: '2026-05-19',
  },
  {
    id: 'stage-web/Compute',
    project: 'stage-web',
    service: 'Compute',
    team: '공연팀',
    kind: 'increase',
    grade: 'warning',
    recent: 1700,
    change: 860,
    rate: 0.55,
    investigated: true,
    status: 'dismissed',
    foundOn: '2026-05-08',
    changedOn: '2026-05-08',
  },
]

function casesOf({ day, status, asked, assigned, role }: Story, onOpen: () => void): CaseRow[] {
  const states: CaseStatus[] = [status, assigned ? 'checked' : asked ? 'team_wait' : 'new', 'new']
  const found = detect(day).map<Omit<CaseRow, 'turn'>>((finding, n) => ({
    ...finding,
    id: idOf(finding),
    kind: 'increase',
    team: finding.team ?? assigned,
    investigated: finding.grade === 'warning',
    status: states[n]!,
    foundOn: FOUND_DAY,
    onOpen: n === 0 ? onOpen : undefined,
  }))
  return [...found, ...OLD]
    .map((row) => ({ ...row, turn: turnOf(row.status, role) }))
    .sort((a, b) => (a.grade === b.grade ? b.change - a.change : a.grade === 'warning' ? -1 : 1))
}

const openCase = (story: Story) => open(story.role === 'writer' ? check(story) : story, 'case')

export function Cases({ story, act }: Props) {
  const [query, setQuery] = useState(ALL_OPEN)
  const all = casesOf(story, () => act(openCase))
  const open = all.filter((row) => row.turn)
  return (
    <CaseListView
      query={query}
      onChange={setQuery}
      rows={all.filter(
        (row) =>
          (query.state === 'all' || (query.state === 'open') === Boolean(row.turn)) &&
          (!query.look ||
            (query.look === 'idle'
              ? row.kind === 'idle'
              : row.kind !== 'idle' && row.grade === query.look)) &&
          (!query.status || row.status === query.status) &&
          (!query.team || teamName(row.team) === query.team) &&
          row.project.includes(query.text.trim()),
      )}
      open={{
        count: open.length,
        warnings: open.filter((row) => row.grade === 'warning').length,
        turns: (Object.keys(ROLE_NAME) as Role[]).map((who) => ({
          name: ROLE_NAME[who],
          mine: who === story.role,
          items: open
            .filter((row) => (row.status === 'team_wait' ? 'admin' : whoseTurn(row.status)) === who)
            .map((row) => ({
              id: row.id,
              name: `${row.project} ${row.service}`,
              grade: row.kind === 'idle' ? null : row.grade,
            })),
        })),
      }}
      teams={[...new Set(SPOTS.map((at) => teamName(at.team)))]}
      onDownload={
        story.role === 'approver' ? undefined : () => showToast('시안이라 파일은 받지 않습니다.')
      }
    />
  )
}

export function Requests({ story, act }: Props) {
  const [group, setGroup] = useState<RequestGroup>('all')
  const { status, role, dueDays, history, day } = story
  const [top] = casesOf(story, () => {})
  const written = !['new', 'checked', 'dismissed'].includes(status)
  const sent = history.some((item) => item.status === 'delivered')
  const mine = {
    ...top!,
    sentOn: sent ? FOUND_DAY : null,
    dueDate: sent ? addDays(FOUND_DAY, dueDays) : null,
    changedOn: FOUND_DAY,
    onOpen: () => act((now) => open(now, role === 'approver' ? 'approvals' : 'request')),
  }
  const old = OLD.filter((row) => row.sentOn).map((row) => ({
    ...row,
    sentOn: row.sentOn!,
    dueDate: row.dueDate!,
    turn: turnOf(row.status, role),
  }))
  return (
    <RequestListView
      today={day}
      rows={written ? [mine, ...old] : old}
      group={group}
      onChange={setGroup}
    />
  )
}

type Sent = Omit<Notice, 'read' | 'onOpen'> & { to: View }
function noticesOf({ role, status, asked, assigned, history }: Story): Sent[] {
  const about = 'stage-live Compute'
  const reached = (step: CaseStatus) => history.some((item) => item.status === step)
  const all: Record<Role, (Sent | false)[]> = {
    writer: [
      reached('done_reply') && {
        id: 'reply',
        kind: 'reply',
        text: '공연팀이 회신했습니다.',
        about,
        date: FOUND_DAY,
        to: 'request',
      },
      reached('rejected') && {
        id: 'returned',
        kind: 'returned',
        text: '승인자가 요청서를 반려했습니다.',
        about,
        date: FOUND_DAY,
        to: 'request',
      },
      {
        id: 'warning',
        kind: 'warning',
        text: '비용이 65.0% 늘었습니다.',
        about: `${about}, 공연팀`,
        date: FOUND_DAY,
        to: 'case',
      },
      {
        id: 'warning-2',
        kind: 'warning',
        text: '비용이 55.0% 늘었습니다.',
        about: 'data-lake Storage, 확인 부서 미정',
        date: FOUND_DAY,
        to: 'cases',
      },
      {
        id: 'caution',
        kind: 'caution',
        text: '주의가 1건 있습니다.',
        about: 'chat-core Network',
        date: FOUND_DAY,
        to: 'cases',
      },
      {
        id: 'overdue',
        kind: 'overdue',
        text: '회신 기한이 지났습니다.',
        about: 'pay-batch Compute, 결제팀',
        date: '2026-06-02',
        to: 'requests',
      },
      {
        id: 'old-reply',
        kind: 'reply',
        text: '데이터팀이 회신했습니다.',
        about: 'report-dw Compute',
        date: '2026-05-19',
        to: 'requests',
      },
    ],
    approver: [
      status === 'approval_wait' && {
        id: 'approval',
        kind: 'approval',
        text: '승인할 요청서가 있습니다.',
        about,
        date: FOUND_DAY,
        to: 'approvals',
      },
    ],
    receiver: [
      reached('delivered') && {
        id: 'request',
        kind: 'request',
        text: '새 요청서를 받았습니다.',
        about,
        date: FOUND_DAY,
        to: 'inbox',
      },
    ],
    admin: [
      asked &&
        !assigned && {
          id: 'team',
          kind: 'team',
          text: '확인 부서를 지정해 주십시오.',
          about: 'data-lake Storage',
          date: FOUND_DAY,
          to: 'tags',
        },
    ],
  }
  return all[role].filter((item) => item !== false)
}

export const unreadOf = (story: Story) =>
  noticesOf(story).filter((item) => !story.read.includes(item.id)).length

export function Notices({ story, act }: Props) {
  const items = noticesOf(story)
  const read = (now: Story, ids: string[]) => ({ ...now, read: [...now.read, ...ids] })
  return (
    <NoticesView
      items={items.map(({ to, ...item }) => ({
        ...item,
        read: story.read.includes(item.id),
        onOpen: () =>
          act((now) => {
            const next = read(now, [item.id])
            return to === 'case' ? openCase(next) : open(next, to)
          }),
      }))}
      onReadAll={() =>
        act((now) =>
          read(
            now,
            items.map((item) => item.id),
          ),
        )
      }
    />
  )
}

const applyTheme = (theme: Theme) => {
  const dark =
    theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme === 'dark'
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

export function Common({ story, act }: Props) {
  const [theme, setTheme] = useState<Theme>('system')
  const [draft, setDraft] = useState(story.settings)
  return (
    <SettingsView
      theme={theme}
      onTheme={(next) => {
        applyTheme(next)
        setTheme(next)
      }}
      common={
        story.role === 'writer'
          ? {
              saved: story.settings,
              changes: story.changes,
              spots: spotsOf(FOUND_DAY),
              counts: {
                current: countOver(rulesOf(story.settings)),
                next: countOver(rulesOf(draft)),
              },
              onEdit: setDraft,
              onSave: (after) =>
                act(
                  (now) => ({
                    ...now,
                    settings: after,
                    changes: [
                      { who: PEOPLE.writer.name, date: now.day, before: now.settings, after },
                      ...now.changes,
                    ],
                  }),
                  '저장했습니다. 다음 탐지부터 씁니다.',
                ),
            }
          : undefined
      }
    />
  )
}

const USES: [use: string, prompt: string, tokens: number, cost: number, seconds: number][] = [
  ['원인 조사', 'investigate v3', 6240, 38, 11.4],
  ['요청서 초안', 'draft v2', 1810, 11, 4.2],
  ['오늘의 브리핑', 'briefing v2', 2360, 14, 5.1],
  ['원인 조사', 'investigate v3', 5480, 33, 9.8],
]

/** 하루에 부른 기록. 날마다 횟수가 조금씩 다르다 */
function callsOf(date: string): LlmCall[] {
  const n = Number(date.slice(8))
  return Array.from({ length: 4 + ((n * 3) % 5) + (date === FOUND_DAY ? 2 : 0) }, (_, i) => {
    const [use, prompt, tokens, cost, seconds] = USES[(i + n) % USES.length]!
    const ok = !(date === FOUND_DAY && i === 1)
    return {
      id: `${date}-${i}`,
      at: `${date}T0${Math.floor(i / 2)}:${String(4 + i * 5).padStart(2, '0')}:00Z`,
      use,
      model: 'sample-llm-1',
      prompt,
      seconds: ok ? seconds : 30,
      ok,
      tokens: ok ? tokens : 900,
      cost: ok ? cost : 3,
      sent: 'stage-live Compute의 최근 7일 비용은 5,940, 지난 4주 평균은 3,600입니다. 서버는 24대에서 41대가 되었습니다. 원인을 한 문장으로 쓰십시오.',
      received: ok
        ? '서버를 늘린 뒤 밤에도 계속 켜 둔 것으로 보입니다.'
        : '30초 안에 답이 오지 않아 멈췄습니다. 같은 요청을 다시 보내 성공했습니다.',
    }
  }).reverse()
}

export function Calls({ story }: { story: Story }) {
  const [query, setQuery] = useState<CallQuery>({ date: story.day, use: '', result: 'all' })
  const all = callsOf(query.date)
  const total = (calls: LlmCall[], key: 'tokens' | 'cost') =>
    calls.reduce((sum, call) => sum + call[key], 0)
  return (
    <LlmCallsView
      query={query}
      onChange={setQuery}
      baseDate={story.day}
      total={{
        calls: all.length,
        failed: all.filter((call) => !call.ok).length,
        tokens: total(all, 'tokens'),
        cost: total(all, 'cost'),
      }}
      days={Array.from({ length: 14 }, (_, i) => addDays(story.day, i - 13)).map((date) => ({
        date,
        cost: total(callsOf(date), 'cost'),
      }))}
      uses={[...new Set(USES.map(([use]) => use))]}
      rows={all.filter(
        (call) =>
          (!query.use || call.use === query.use) &&
          (query.result === 'all' || (query.result === 'ok') === call.ok),
      )}
    />
  )
}

export const Login = ({ act }: { act: Act }) => (
  <LoginView onLogin={() => act((now) => open(now, 'home', 'writer'))} />
)

export function TeamHome({ story, act }: Props) {
  const { day, status } = story
  const spots = SPOTS.filter((at) => at.team === '공연팀')
  const count = (...steps: CaseStatus[]) => (steps.includes(status) ? 1 : 0)
  const inbox = () => act((now) => open(now, 'inbox'))
  const grades = new Map(detect(day).map((finding) => [idOf(finding), finding.grade]))
  return (
    <TeamHomeView
      team="공연팀"
      baseDate={day}
      week={measure(spots, day)}
      days={daily(spots, addDays(day, -27), day)}
      slices={spots.map((at) => {
        const { recent, rate } = measure([at], day)
        return {
          id: idOf(at),
          name: `${at.project} ${at.service}`,
          value: recent,
          change: rate,
          grade: grades.get(idOf(at)) ?? null,
        }
      })}
      todos={[
        { name: '새 요청서', count: count('delivered'), onOpen: inbox },
        { name: '처리 중인 요청서', count: count('in_progress'), onOpen: inbox },
      ]}
    />
  )
}

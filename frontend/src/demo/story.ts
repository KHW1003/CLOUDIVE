/** 시안의 흐름: 네 사람이 한 건을 처리하는 동안의 상태. 서버 없이 화면만 넘겨 본다 */
import type { CostQuery } from '@/features/costs/CostsView'
import type { HistoryItem } from '@/features/requests/parts'
import { DEFAULTS, type Settings } from '@/features/settings/rules'
import type { SettingChange } from '@/features/settings/SettingsView'
import type { CaseStatus, Role } from '@/lib/codes'
import { addDays } from '@/lib/date'
import { FOUND_DAY, QUIET_DAY } from './data'

export type View =
  | 'login'
  | 'home'
  | 'data'
  | 'case'
  | 'cases'
  | 'request'
  | 'requests'
  | 'approvals'
  | 'inbox'
  | 'tags'
  | 'costs'
  | 'reports'
  | 'notices'
  | 'calls'
  | 'settings'

/** 메뉴는 실제 서비스와 같은 표(app/menu.ts)를 쓰고, 주소만 화면 이름으로 바꾼다 */
export const VIEW_AT: Record<string, View> = {
  '/': 'home',
  '/approvals': 'approvals',
  '/inbox': 'inbox',
  '/cases': 'cases',
  '/requests': 'requests',
  '/costs': 'costs',
  '/tags': 'tags',
  '/reports': 'reports',
  '/data': 'data',
  '/llm-calls': 'calls',
  '/settings': 'settings',
}

export const PEOPLE: Record<Role, { name: string; role: string }> = {
  admin: { name: '문가온', role: '관리자' },
  writer: { name: '윤서진', role: '작성자' },
  approver: { name: '한도윤', role: '승인자' },
  receiver: { name: '오하람', role: '공연팀' },
}

/** 지금 누구 차례인지. 적지 않은 상태는 작성자 차례다 */
export const TURN: Partial<Record<CaseStatus, Role | null>> = {
  approval_wait: 'approver',
  delivered: 'receiver',
  in_progress: 'receiver',
  closed: null,
  dismissed: null,
}
type Scene = {
  name: string
  role: Role
  view: View
  /** 이 장면에 들어오면 만들어 둘 상태 */
  at?: 'start' | 'tag' | CaseStatus
}

export const SCENES: Scene[] = [
  { name: '하루 넘기기', role: 'admin', view: 'data', at: 'start' },
  { name: '보고 받기', role: 'writer', view: 'home', at: 'new' },
  { name: '원인 확인', role: 'writer', view: 'case', at: 'checked' },
  { name: '요청서 쓰기', role: 'writer', view: 'request', at: 'drafting' },
  { name: '승인', role: 'approver', view: 'approvals', at: 'approval_wait' },
  { name: '처리와 회신', role: 'receiver', view: 'inbox', at: 'delivered' },
  { name: '확인하고 종료', role: 'writer', view: 'request', at: 'done_reply' },
  { name: '부서 지정', role: 'admin', view: 'tags', at: 'tag' },
  { name: '비용 조회', role: 'writer', view: 'costs' },
  { name: '월간 보고서', role: 'writer', view: 'reports' },
  { name: '로그인', role: 'writer', view: 'login' },
  { name: '알림', role: 'writer', view: 'notices', at: 'new' },
  { name: '건 목록', role: 'writer', view: 'cases', at: 'approval_wait' },
  { name: '요청서 목록', role: 'writer', view: 'requests', at: 'in_progress' },
  { name: '설정', role: 'writer', view: 'settings' },
  { name: 'AI 호출 기록', role: 'admin', view: 'calls' },
  { name: '받는 팀 홈', role: 'receiver', view: 'home', at: 'delivered' },
]

/** 막히지 않고 끝까지 갔을 때 지나는 상태와, 그 상태로 바꾸는 사람 */
const PATH: [CaseStatus, Role][] = [
  ['checked', 'writer'],
  ['drafting', 'writer'],
  ['approval_wait', 'writer'],
  ['delivered', 'approver'],
  ['in_progress', 'receiver'],
  ['done_reply', 'receiver'],
  ['closed', 'writer'],
]
const ANSWER = '밤 10시부터 아침 8시까지 서버 17대를 끄도록 예약했습니다.'

/** 회신이 온 뒤의 요청서는 "확인하고 종료" 장면이다 */
const REPLIED: CaseStatus[] = ['done_reply', 'unable_reply', 'closed']

/** 한 건의 진행 */
type Progress = {
  day: string
  status: CaseStatus
  history: HistoryItem[]
  cause: string
  task: string
  dueDays: number
  /** 받은 팀의 회신이나 승인자의 반려 이유 */
  answer: string
  /** 태그가 없는 비용의 확인 부서와, 확인 부서를 지정해 달라고 했는지 */
  assigned: string | null
  asked: boolean
}

export type Story = Progress & {
  role: Role
  view: View
  scene: number
  /** 화면을 옮긴 횟수. 같은 화면에 다시 들어와도 새로 그리게 한다 */
  visit: number
  /** 누른 기둥 */
  picked: string | null
  costs: CostQuery
  /** 읽은 알림 */
  read: string[]
  settings: Settings
  changes: SettingChange[]
}

/** AI가 쓴 초안 */
export const DRAFT = {
  cause:
    '새 공연 예매를 앞두고 서버를 24대에서 41대로 늘린 뒤, 늘린 서버가 밤에도 계속 켜져 있는 것으로 보입니다.',
  task: '예매가 몰리는 시간이 아닐 때 켜져 있는 서버 17대가 필요한지 확인하고, 필요 없는 서버는 꺼 주십시오.',
}

const fresh = (): Progress => ({
  day: QUIET_DAY,
  status: 'new',
  history: [],
  ...DRAFT,
  dueDays: 7,
  answer: '',
  assigned: null,
  asked: false,
})

/** 상태를 바꾸고 이력에 남긴다 */
export function move<Part extends Progress>(story: Part, status: CaseStatus, by: Role, note = '') {
  const { name, role } = PEOPLE[by]
  const item: HistoryItem = { status, who: `${name} (${role})`, date: story.day, note }
  return { ...story, status, history: [...story.history, item] }
}

/** 장면으로 건너뛸 때, 그 앞까지 이미 진행된 것으로 만든다 */
function until(story: Story, status: CaseStatus): Story {
  if (story.status === status && story.day === FOUND_DAY) return story
  let next: Story = { ...story, ...fresh(), day: FOUND_DAY, assigned: story.assigned }
  const last = PATH.findIndex(([step]) => step === status)
  for (const [step, by] of PATH.slice(0, last + 1)) {
    const answer = step === 'done_reply' ? ANSWER : ''
    next = { ...move(next, step, by, answer), answer: answer || next.answer }
  }
  return next
}

const enter = (story: Story, role: Role, view: View, scene: number): Story => ({
  ...story,
  role,
  view,
  scene,
  visit: story.visit + 1,
  picked: null,
})

export function goScene(story: Story, scene: number): Story {
  const { role, view, at } = SCENES[scene]!
  const next = enter(story, role, view, scene)
  if (at === 'start') return { ...next, ...fresh() }
  if (at === 'tag') return { ...next, day: FOUND_DAY, asked: true, assigned: null }
  return at ? until(next, at) : { ...next, day: FOUND_DAY }
}

/** 메뉴나 버튼으로 옮긴다. 맞는 장면이 있으면 저니 줄도 함께 옮긴다 */
export function open(story: Story, view: View, role = story.role): Story {
  const replied = REPLIED.includes(story.status)
  const scene = SCENES.findIndex(
    (item) =>
      item.role === role &&
      item.view === view &&
      (view !== 'request' || (item.at === 'done_reply') === replied),
  )
  return enter(story, role, view, scene < 0 ? story.scene : scene)
}

export const nextDay = (story: Story): Story => ({
  ...story,
  day: addDays(story.day, 1),
  picked: null,
})

export const reset = (story: Story): Story => ({ ...story, ...fresh(), picked: null })

/** 처음 여는 순간 새 건은 "확인함"이 된다 (F-05-01) */
export const check = (story: Story) =>
  story.status === 'new' ? move(story, 'checked', 'writer') : story

export const begin = (scene: number): Story =>
  goScene(
    {
      ...fresh(),
      role: 'admin',
      view: 'data',
      scene,
      visit: 0,
      picked: null,
      costs: { mode: 'day', by: 'team', date: FOUND_DAY },
      read: ['old-reply'],
      settings: DEFAULTS,
      changes: [],
    },
    scene,
  )

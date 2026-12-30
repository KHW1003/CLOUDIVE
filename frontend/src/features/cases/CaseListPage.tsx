/** S-04 건 목록 (담당 세환) */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { api, take, type Schema } from '@/api/client'
import { QueryView } from '@/components/PageState'
import { useMe } from '@/features/auth/useMe'
import { CASE_KIND, CASE_STATUS, GRADE, ROLE, type CaseStatus, type Grade, type Role } from '@/lib/codes'
import { CaseListView, type CaseQuery } from './CaseListView'

/** 지금 누가 할 차례인지. 끝났으면 null (명세서 3장) */
const TURN: Record<CaseStatus, Role | null> = {
  new: 'writer',
  checked: 'writer',
  team_wait: 'admin',
  drafting: 'writer',
  approval_wait: 'approver',
  author_check: 'writer',
  rejected: 'writer',
  delivered: 'receiver',
  in_progress: 'receiver',
  done_reply: 'writer',
  unable_reply: 'writer',
  canceled: 'writer',
  closed: null,
  dismissed: null,
}
/** 찾는 글자를 다 칠 때까지 기다리는 시간(밀리초) */
const TYPING = 300
/** 이 화면이 스스로 바꾼 주소라는 표시 */
const OWN = 'case-list'

/** 서버가 받는 만큼만 남긴다 */
const cleanText = (text: string) => text.replaceAll('\0', '').slice(0, 100)

const isDate = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const keyIn = <Key extends string>(names: Record<Key, unknown>, value: string | null) =>
  value !== null && Object.hasOwn(names, value) ? (value as Key) : ''

/** 거른 조건은 주소에 남는다. 이름은 서버가 받는 것과 같다. 모르는 값은 거르지 않는다 */
function readQuery(params: URLSearchParams, teams: Schema['NamedRef'][]): CaseQuery {
  const state = params.get('state')
  const foundOn = params.get('found_date') ?? ''
  return {
    state: state === 'closed' || state === 'all' ? state : 'open',
    look: params.get('kind') === 'idle' ? 'idle' : keyIn(GRADE, params.get('grade')),
    status: keyIn(CASE_STATUS, params.get('status')),
    team: teams.find((team) => String(team.id) === params.get('team_id'))?.name ?? '',
    text: cleanText(params.get('q') ?? ''),
    foundOn: isDate(foundOn) ? foundOn : '',
  }
}

const toParams = (query: CaseQuery, teams: Schema['NamedRef'][]) => ({
  state: query.state === 'open' ? undefined : query.state,
  grade: query.look === 'idle' || !query.look ? undefined : (query.look satisfies Grade),
  kind: query.look === 'idle' ? query.look : undefined,
  status: query.status || undefined,
  team_id: teams.find((team) => team.name === query.team)?.id,
  q: query.text || undefined,
  found_date: query.foundOn || undefined,
})

/** 처음 값과 1쪽은 주소에 적지 않는다 */
const toSearch = (query: CaseQuery, teams: Schema['NamedRef'][], page = 1) =>
  new URLSearchParams(
    Object.entries({ ...toParams(query, teams), page: page > 1 ? page : undefined }).flatMap(
      ([name, value]) => (value === undefined ? [] : [[name, String(value)]]),
    ),
  )

const whose = (status: CaseStatus, role: Role | undefined) => {
  const who = TURN[status]
  return who && { label: who === role ? '내 차례' : `${ROLE[who]} 차례`, mine: who === role }
}

/** 건수만큼 네모를 만든다. 안 쓰는 곳은 등급 대신 null */
const boxes = ({ status, kind, grade, count }: Schema['OpenCount']) =>
  Array.from({ length: count }, (_, n) => ({
    id: `${status}-${kind}-${grade}-${n}`,
    name: `${kind === 'idle' ? CASE_KIND.idle : GRADE[grade]}, ${CASE_STATUS[status]}`,
    grade: kind === 'idle' ? null : grade,
  }))

function CaseList({ teams }: { teams: Schema['NamedRef'][] }) {
  const role = useMe().data?.user.role
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { key, state } = useLocation()
  const saved = readQuery(params, teams)
  // 치는 동안에는 여기에만 두고, 멈추면 주소에 옮긴다. 글자마다 서버를 부르지 않는다
  const [typed, setTyped] = useState<string | null>(null)
  const [seen, setSeen] = useState(key)
  if (key !== seen) {
    setSeen(key)
    // 메뉴를 눌러 주소가 바뀌었으면 치던 글자를 버린다
    if (state !== OWN) setTyped(null)
  }
  if (typed === saved.text) setTyped(null)
  useEffect(() => {
    if (typed === null) return
    const timer = setTimeout(
      () =>
        setParams(toSearch({ ...readQuery(params, teams), text: typed }, teams), {
          replace: true,
          state: OWN,
        }),
      TYPING,
    )
    return () => clearTimeout(timer)
  }, [typed, params, setParams, teams])

  const query = { ...saved, text: typed ?? saved.text }
  const page = /^[1-9]\d{0,5}$/.test(params.get('page') ?? '') ? Number(params.get('page')) : 1
  const filter = { ...toParams(saved, teams), page }
  const cases = useQuery({
    queryKey: ['cases', filter],
    queryFn: () => take(api.GET('/api/cases', { params: { query: filter } })),
    placeholderData: keepPreviousData,
  })

  return (
    <QueryView query={cases}>
      {(data) => {
        const last = Math.max(1, Math.ceil(data.total / data.size))
        // 건이 줄어 없어진 쪽을 열면 마지막 쪽으로 보낸다
        if (data.page > last && !cases.isPlaceholderData)
          return <Navigate replace to={{ search: toSearch(saved, teams, last).toString() }} />
        const counts = data.open_counts
        return (
          <CaseListView
            query={query}
            onChange={(changed) => {
              const next = { ...changed, text: cleanText(changed.text) }
              setTyped(next.text)
              // 글자만 바뀌었으면 다 칠 때까지 기다린다
              const others = toSearch({ ...next, text: saved.text }, teams)
              if (next.text === query.text || String(others) !== String(toSearch(saved, teams)))
                setParams(toSearch(next, teams), { replace: true, state: OWN })
            }}
            loading={cases.isPlaceholderData}
            rows={data.items.map((row) => ({
              id: String(row.id),
              kind: row.kind,
              grade: row.grade,
              project: row.project_id,
              service: row.service,
              team: row.team?.name ?? null,
              recent: row.recent_cost,
              change: row.increase_amount,
              rate: row.increase_rate,
              falling: row.is_declining,
              investigated: ['done', 'held'].includes(row.investigation_status),
              status: row.status,
              turn: whose(row.status, role),
              foundOn: row.found_date,
              onOpen: () => void navigate(`/cases/${row.id}`),
            }))}
            open={{
              count: counts.reduce((sum, one) => sum + one.count, 0),
              warnings: counts
                .filter((one) => one.grade === 'warning')
                .reduce((sum, one) => sum + one.count, 0),
              turns: (Object.keys(ROLE) as Role[]).map((who) => ({
                name: ROLE[who],
                mine: who === role,
                items: counts.filter((one) => TURN[one.status] === who).flatMap(boxes),
              })),
            }}
            teams={teams.map((team) => team.name)}
            // 표 파일로 받기(onDownload)는 /api/cases/closed-file 이 올라온 다음에 잇는다
            page={
              last > 1
                ? {
                    now: data.page,
                    last,
                    onMove: (to) =>
                      setParams(toSearch(saved, teams, to), { replace: true, state: OWN }),
                  }
                : undefined
            }
          />
        )
      }}
    </QueryView>
  )
}

export function CaseListPage() {
  const teams = useQuery({ queryKey: ['teams'], queryFn: () => take(api.GET('/api/teams')) })
  return <QueryView query={teams}>{({ items }) => <CaseList teams={items} />}</QueryView>
}

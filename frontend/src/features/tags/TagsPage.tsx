/** S-10 태그 현황과 부서 지정 (담당 목산) */
import { useMutation, useQuery } from '@tanstack/react-query'
import type { ComponentProps } from 'react'
import { api, take, type Schema } from '@/api/client'
import { Empty, QueryView } from '@/components/PageState'
import { showToast } from '@/components/toastStore'
import { useMe } from '@/features/auth/useMe'
import { useChosen } from '@/features/requests/useChosen'
import { useRefresh } from '@/features/requests/useRequest'
import { TAG } from '@/lib/codes'
import { TagsView } from './TagsView'

type Tags = Pick<ComponentProps<typeof TagsView>, 'byCost' | 'byLine' | 'missing'>

export function TagsPage() {
  const isAdmin = useMe().data?.user.role === 'admin'
  const tags = useQuery({
    queryKey: ['tags', 'compliance'],
    queryFn: () => take(api.GET('/api/tags/compliance')),
  })
  return (
    <QueryView query={tags}>
      {({ by_cost: byCost, by_line: byLine, projects }) => {
        if (byCost === null || byLine === null)
          return <Empty reason="최근 28일에 비용 기록이 없습니다." />
        const shown = {
          byCost,
          byLine,
          missing: projects.map((row) => ({
            project: row.project_id,
            tag: row.missing.map((tag) => TAG[tag]).join(', '),
            recent: row.recent_cost,
          })),
        }
        return isAdmin ? <AdminTags {...shown} /> : <TagsView {...shown} />
      }}
    </QueryView>
  )
}

/** 관리자는 기다리는 건을 보고, 하나를 골라 확인 부서를 지정한다 (F-10-03, F-10-04) */
function AdminTags(tags: Tags) {
  const { id, choose, clear } = useChosen()
  // shortcut: 오래된 100건까지만 보인다. 앞의 것을 지정하면 다음 것이 나온다
  const query = { status: 'team_wait', sort: 'oldest', size: 100 } as const
  const cases = useQuery({
    queryKey: ['cases', query],
    queryFn: () => take(api.GET('/api/cases', { params: { query } })),
  })
  return (
    <QueryView query={cases}>
      {({ items }) => {
        const picked = items.find((row) => row.id === id)
        return picked ? (
          <AssignOne key={picked.id} picked={picked} tags={tags} onDone={clear} />
        ) : (
          <TagsView
            {...tags}
            waiting={items.map((row) => ({
              id: row.id,
              project: row.project_id,
              service: row.service,
              change: row.increase_amount,
              foundOn: row.found_date,
              onOpen: () => choose(row.id),
            }))}
          />
        )
      }}
    </QueryView>
  )
}

function AssignOne({
  picked,
  tags,
  onDone,
}: {
  picked: Schema['CaseItem']
  tags: Tags
  onDone: () => void
}) {
  const refresh = useRefresh()
  const teams = useQuery({ queryKey: ['teams'], queryFn: () => take(api.GET('/api/teams')) })
  const assign = useMutation({
    mutationFn: (teamId: number) =>
      take(
        api.POST('/api/cases/{case_id}/team', {
          params: { path: { case_id: picked.id } },
          body: { version: picked.version, team_id: teamId },
        }),
      ),
    onSuccess: () => {
      onDone()
      refresh()
      showToast('확인 부서를 지정하고 작성자에게 알렸습니다.')
    },
  })
  return (
    <QueryView query={teams}>
      {({ items }) => (
        <TagsView
          {...tags}
          assign={{
            finding: {
              project: picked.project_id,
              service: picked.service,
              recent: picked.recent_cost,
              rate: picked.increase_rate,
            },
            // 추천(picks)은 해원의 tag-suggestions 가 올라온 다음에 잇는다
            teams: items.map((team) => team.name),
            team: null,
            pending: assign.isPending,
            onAssign: (name) => assign.mutate(items.find((team) => team.name === name)!.id),
            onBack: onDone,
          }}
        />
      )}
    </QueryView>
  )
}

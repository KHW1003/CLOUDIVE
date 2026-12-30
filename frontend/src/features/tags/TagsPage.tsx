/** S-10 태그 현황과 부서 지정 (담당 목산) */
import { useQuery } from '@tanstack/react-query'
import { api, take } from '@/api/client'
import { Empty, QueryView } from '@/components/PageState'
import { TAG } from '@/lib/codes'
import { TagsView } from './TagsView'

export function TagsPage() {
  const tags = useQuery({
    queryKey: ['tags', 'compliance'],
    queryFn: () => take(api.GET('/api/tags/compliance')),
  })
  return (
    <QueryView query={tags}>
      {({ by_cost: byCost, by_line: byLine, projects }) =>
        byCost === null || byLine === null ? (
          <Empty reason="최근 28일에 비용 기록이 없습니다." />
        ) : (
          // 확인 부서 지정(assign)은 change_status 가 올라온 다음에 잇는다
          <TagsView
            byCost={byCost}
            byLine={byLine}
            missing={projects.map((row) => ({
              project: row.project_id,
              tag: row.missing.map((tag) => TAG[tag]).join(', '),
              recent: row.recent_cost,
            }))}
          />
        )
      }
    </QueryView>
  )
}

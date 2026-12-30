/** S-03 알림 목록 (담당 세환) */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { api, take, type Schema } from '@/api/client'
import { QueryView } from '@/components/PageState'
import { monthDay } from '@/lib/format'
import { NoticesView, type Notice } from './NoticesView'

type NoticeData = Schema['NoticeOut']

/** 알림의 종류마다 보여 줄 모양 */
const LOOK: Record<NoticeData['kind'], Notice['kind']> = {
  warning: 'warning',
  reminder: 'warning',
  caution_group: 'caution',
  team_needed: 'team',
  team_set: 'team',
  approval_needed: 'approval',
  rejected: 'returned',
  edited: 'returned',
  delivered: 'request',
  replied: 'reply',
  canceled: 'returned',
  overdue: 'overdue',
  system_failed: 'system',
}
const SIZE = 100

/** 건 하나에 대한 알림이 아니면 서버가 이름을 주지 않는다 */
const aboutOf = ({ about, kind, base_date }: NoticeData) =>
  about ?? (kind === 'caution_group' ? `${monthDay(base_date)}에 찾은 주의` : '자동 탐지')

/** 읽지 않은 건수를 화면이 세므로 모두 부른다 */
async function takeAll() {
  const items: NoticeData[] = []
  for (let page = 1; ; page++) {
    const part = await take(
      api.GET('/api/notifications', { params: { query: { page, size: SIZE } } }),
    )
    items.push(...part.items)
    if (part.items.length < SIZE || items.length >= part.total) return items
  }
}

export function NoticesPage() {
  const navigate = useNavigate()
  const client = useQueryClient()
  // 목록과 위쪽 종의 숫자를 함께 새로 부른다. 그새 지워진 알림이어도 목록을 맞춘다
  const onSettled = () => client.invalidateQueries({ queryKey: ['notices'] })
  const notices = useQuery({
    queryKey: ['notices', 'list'],
    queryFn: takeAll,
    refetchInterval: 60_000,
  })
  const read = useMutation({
    mutationFn: (id: number) =>
      take(
        api.POST('/api/notifications/{notice_id}/read', { params: { path: { notice_id: id } } }),
      ),
    onSettled,
  })
  const readAll = useMutation({
    mutationFn: () => take(api.POST('/api/notifications/read-all')),
    onSettled,
  })
  return (
    <QueryView query={notices}>
      {(items) => (
        <NoticesView
          items={items.map((item) => ({
            id: String(item.id),
            kind: LOOK[item.kind],
            text: item.text,
            about: aboutOf(item),
            date: item.base_date,
            read: item.is_read,
            onOpen: () => {
              if (!item.is_read) read.mutate(item.id)
              void navigate(item.link)
            },
          }))}
          onReadAll={() => readAll.mutate()}
        />
      )}
    </QueryView>
  )
}

/** 요청서 하나를 불러오고 바꾸는 일. 요청서, 승인함, 받은 요청서가 함께 쓴다 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, take, type Schema } from '@/api/client'
import { showToast } from '@/components/toastStore'
import type { RequestData } from './toRequest'

const requestKey = (id: number) => ['requests', 'one', id]

export const useRequest = (id: number) =>
  useQuery({
    queryKey: requestKey(id),
    queryFn: () =>
      take(api.GET('/api/requests/{request_id}', { params: { path: { request_id: id } } })),
  })

const SIZE = 100
type ListQuery = { sort: 'due' | 'oldest'; status?: string }

/** 상태별 건수를 화면이 세므로 모두 부른다. 받는 팀에게는 서버가 자기 팀에 전달된 것만 준다 */
export const useRequestList = (query: ListQuery) =>
  useQuery({
    queryKey: ['requests', 'list', query],
    queryFn: async () => {
      const items: Schema['RequestRowOut'][] = []
      for (let page = 1; ; page++) {
        const part = await take(
          api.GET('/api/requests', { params: { query: { ...query, page, size: SIZE } } }),
        )
        items.push(...part.items)
        if (part.items.length < SIZE || items.length >= part.total) return items
      }
    },
  })

/** 건의 이력. 받는 팀은 볼 수 없으므로 부르지 않는다 */
export const useEvents = (caseId: number | undefined) =>
  useQuery({
    queryKey: ['cases', caseId, 'events'],
    queryFn: () =>
      take(api.GET('/api/cases/{case_id}/events', { params: { path: { case_id: caseId! } } })),
    enabled: caseId !== undefined,
  })

/** 바꾼 뒤에는 서버가 준 새 요청서를 바로 넣고, 목록과 이력과 홈은 다시 부른다 */
export function useRefresh() {
  const client = useQueryClient()
  return (data?: RequestData) => {
    if (data) client.setQueryData(requestKey(data.id), data)
    void client.invalidateQueries({
      predicate: ({ queryKey }) => queryKey[0] !== 'me' && !(data && queryKey[2] === data.id),
    })
  }
}

type Action =
  | 'withdraw'
  | 'revise'
  | 'agree'
  | 'cancel'
  | 'close'
  | 'reassign'
  | 'approve'
  | 'reject'
  | 'start'
  | 'complete'
  | 'unable'
type Act = { action: Action; reason?: string; done?: string }

/** 버튼 하나로 끝나는 일. 예: act.mutate({ action: 'approve', done: '승인했습니다.' }) */
export function useAct(request: RequestData) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ action, reason }: Act) =>
      take(
        api.POST(`/api/requests/{request_id}/${action}`, {
          params: { path: { request_id: request.id } },
          body: { version: request.version, reason: reason ?? null },
        }),
      ),
    onSuccess: (data, { done }) => {
      refresh(data)
      if (done) showToast(done)
    },
  })
}

export type SaveBody = Omit<Schema['SaveIn'], 'version'>

const target = (id: number) => ({ params: { path: { request_id: id } } })

/** 글을 저장하고, submit 이면 이어서 승인을 요청한다. body 가 없으면 고친 것이 없다는 뜻이다 */
export function useWrite(request: RequestData) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async ({ body, submit }: { body?: SaveBody; submit?: boolean }) => {
      let latest = request
      if (body) {
        latest = await take(
          api.POST('/api/requests/{request_id}/versions', {
            ...target(request.id),
            body: { ...body, version: request.version },
          }),
        )
        // 승인 요청이 실패해도 저장한 것은 남는다
        refresh(latest)
      }
      if (!submit) return latest
      return take(
        api.POST('/api/requests/{request_id}/submit', {
          ...target(request.id),
          body: { version: latest.version },
        }),
      )
    },
    onSuccess: (data, { submit }) => {
      refresh(data)
      showToast(submit ? '승인자에게 알렸습니다.' : '저장했습니다.')
    },
  })
}

/** 승인자가 요청할 일의 문장을 고쳐 작성자에게 보낸다 (F-07-04) */
export function useEdit(request: RequestData) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (task: string) =>
      take(
        api.POST('/api/requests/{request_id}/approver-edit', {
          ...target(request.id),
          body: { version: request.version, action_text: task },
        }),
      ),
    onSuccess: (data) => {
      refresh(data)
      showToast('작성자에게 확인을 부탁했습니다.')
    },
  })
}

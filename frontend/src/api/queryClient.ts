import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { showToast } from '@/components/toastStore'
import { ApiProblem } from './client'

const isProblem = (error: unknown, code: string) => error instanceof ApiProblem && error.code === code

/** 로그인이 끊기면 내 정보를 비운다. Shell 이 보고 로그인 화면으로 보낸다 */
function onLostLogin(error: unknown) {
  if (isProblem(error, 'login_required')) queryClient.setQueryData(['me'], null)
}

export const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // 4xx 는 다시 불러도 같다
      retry: (count, error) => count < 2 && error instanceof ApiProblem && error.status >= 502,
    },
  },
  queryCache: new QueryCache({ onError: onLostLogin }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _result, mutation) => {
      onLostLogin(error)
      // 칸 옆에 직접 보여 줄 때는 useMutation 에 meta: { silent: true } 를 넣는다
      if (!mutation.meta?.silent) showToast(error.message)
      // 다른 사람이 먼저 처리했으면 화면을 새로 고친다 (F-00-06)
      if (isProblem(error, 'already_handled')) void queryClient.invalidateQueries()
    },
  }),
})

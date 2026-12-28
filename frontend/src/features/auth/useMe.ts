import { useQuery } from '@tanstack/react-query'
import { ApiProblem, api, take, type Schema } from '@/api/client'

export type Me = Schema['MeOut']

/** 내 정보와 위쪽 표시에 쓰는 값. 로그인하지 않았으면 null 이다 */
export function useMe() {
  return useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await take(api.GET('/api/me'))
      } catch (error) {
        if (error instanceof ApiProblem && error.code === 'login_required') return null
        throw error
      }
    },
  })
}

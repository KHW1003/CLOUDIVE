/** S-01 로그인 (담당 채은). 지금은 개발용 임시 로그인만 있다 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Navigate } from 'react-router'
import { api, take } from '@/api/client'
import { Button } from '@/components/Button'
import { BrandMark } from '@/components/Icon'
import { Toast } from '@/components/Toast'
import { ROLE, type Role } from '@/lib/codes'
import { useMe } from './useMe'

export function LoginPage() {
  const me = useMe()
  const client = useQueryClient()
  const login = useMutation({
    mutationFn: (role: Role) => take(api.POST('/api/dev/login', { body: { role } })),
    // 다른 사람으로 들어올 때 앞사람이 보던 내용이 남지 않게 모두 비운다
    onSuccess: () => client.resetQueries(),
  })
  if (me.data) return <Navigate to="/" replace />
  return (
    <main className="login">
      <h1 className="brand">
        <BrandMark />
        비용 조사관
      </h1>
      {import.meta.env.DEV ? (
        <section aria-labelledby="dev-login">
          <h2 id="dev-login">개발용 임시 로그인</h2>
          <p>들어갈 역할을 골라 주십시오.</p>
          <div className="login-roles">
            {(Object.keys(ROLE) as Role[]).map((role) => (
              <Button key={role} pending={login.isPending} onClick={() => login.mutate(role)}>
                {ROLE[role]}
              </Button>
            ))}
          </div>
        </section>
      ) : (
        <p>로그인 화면을 준비하고 있습니다.</p>
      )}
      <Toast />
    </main>
  )
}

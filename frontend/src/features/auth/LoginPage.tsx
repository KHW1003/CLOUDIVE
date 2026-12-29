/** S-01 로그인 (담당 채은) */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Navigate } from 'react-router'
import { api, take } from '@/api/client'
import { Button } from '@/components/Button'
import { Toast } from '@/components/Toast'
import { ROLE, type Role } from '@/lib/codes'
import { LoginView } from './LoginView'
import { useMe } from './useMe'

export function LoginPage() {
  const me = useMe()
  const client = useQueryClient()
  const login = useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      take(api.POST('/api/auth/login', { body })),
    // 다른 사람으로 들어올 때 앞사람이 보던 내용이 남지 않게 모두 비운다
    onSuccess: () => client.resetQueries(),
    // 틀렸다는 문구는 입력 칸 아래에 보여 준다
    meta: { silent: true },
  })

  useEffect(() => {
    document.title = '로그인 | CLOUDIVE'
  }, [])

  if (me.data) return <Navigate to="/" replace />
  return (
    <>
      <LoginView
        pending={login.isPending}
        error={login.error?.message}
        onLogin={(email, password) => login.mutate({ email, password })}
      >
        {import.meta.env.DEV && <DevLogin />}
      </LoginView>
      <Toast />
    </>
  )
}

/** 비밀번호 없이 역할만 골라 들어간다. 배포한 서비스에는 들어가지 않는다 */
function DevLogin() {
  const client = useQueryClient()
  const login = useMutation({
    mutationFn: (role: Role) => take(api.POST('/api/dev/login', { body: { role } })),
    onSuccess: () => client.resetQueries(),
  })
  return (
    <details>
      <summary>개발용 임시 로그인</summary>
      <div className="login-roles">
        {(Object.keys(ROLE) as Role[]).map((role) => (
          <Button key={role} pending={login.isPending} onClick={() => login.mutate(role)}>
            {ROLE[role]}
          </Button>
        ))}
      </div>
    </details>
  )
}

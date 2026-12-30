/** S-01 로그인. 왼쪽에 무슨 서비스인지, 오른쪽에 입력 칸 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import { Brand } from '@/components/Icon'

type Props = {
  pending?: boolean
  /** 서버가 돌려준 문구. 비밀번호가 틀렸거나 잠겼을 때 */
  error?: string
  onLogin: (email: string, password: string) => void
  /** 로그인 버튼 아래에 더 보여 줄 것 */
  children?: ReactNode
}

export function LoginView({ pending, error, onLogin, children }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (email.trim() && password) onLogin(email.trim(), password)
  }
  const emailMissing = submitted && !email.trim()
  const passwordMissing = submitted && !password
  const serverError = !emailMissing && !passwordMissing && !!error
  const emailInvalid = emailMissing || serverError
  const passwordInvalid = passwordMissing || serverError
  const problem = emailMissing && passwordMissing
    ? '이메일과 비밀번호를 적어 주십시오.'
    : emailMissing
      ? '이메일을 적어 주십시오.'
      : passwordMissing
        ? '비밀번호를 적어 주십시오.'
        : error
  return (
    <main className="login-page">
      <div>
        <p className="logo">
          <Brand />
        </p>
        <p className="login-intro">
          클라우드 비용이 갑자기 늘면
          <br />
          원인을 찾아 확인 부서에 알립니다.
        </p>
        <p className="note">
          모의 데이터로 만든 서비스이며 실제 의사결정에 사용할 수 없습니다.
        </p>
      </div>
      <form onSubmit={submit} noValidate>
        <h1>로그인</h1>
        <label className="field">
          이메일
          <input
            type="email"
            autoComplete="username"
            value={email}
            aria-invalid={emailInvalid || undefined}
            aria-describedby={emailInvalid ? 'login-error' : undefined}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="field">
          비밀번호
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            aria-invalid={passwordInvalid || undefined}
            aria-describedby={passwordInvalid ? 'login-error' : undefined}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {problem && (
          <p id="login-error" className="field-error" role="alert">
            {problem}
          </p>
        )}
        <Button primary type="submit" pending={pending}>
          로그인
        </Button>
        {children}
      </form>
    </main>
  )
}

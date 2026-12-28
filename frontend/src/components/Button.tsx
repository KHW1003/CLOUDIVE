import type { ComponentProps } from 'react'

type Props = ComponentProps<'button'> & {
  /** 화면마다 가장 중요한 일 하나에만 primary 를 쓴다 */
  primary?: boolean
  /** 처리하는 동안 두 번 눌리지 않게 막는다 */
  pending?: boolean
}

export function Button({ primary, pending, disabled, className = '', ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      className={`${primary ? 'primary' : 'outline-button'} ${className}`.trim()}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
    />
  )
}

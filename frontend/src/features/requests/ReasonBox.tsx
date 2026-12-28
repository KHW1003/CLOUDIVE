import { useEffect, useRef, type ReactNode } from 'react'

type Props = {
  className?: string
  label: ReactNode
  rows: number
  placeholder?: string
  value: string
  onChange: (value: string) => void
  /** 비운 채로 누른 횟수. 늘어날 때마다 이 칸으로 옮겨 알려 준다 */
  missed: number
}

/** 꼭 써야 하는 이유나 회신 */
export function ReasonBox({ className, label, rows, placeholder, value, onChange, missed }: Props) {
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (missed > 0) box.current?.focus()
  }, [missed])
  return (
    <label className={className}>
      {label}
      <textarea
        ref={box}
        rows={rows}
        placeholder={placeholder}
        value={value}
        aria-invalid={(missed > 0 && !value.trim()) || undefined}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

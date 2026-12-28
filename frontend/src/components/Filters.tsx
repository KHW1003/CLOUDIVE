/** 목록 위에서 조건을 고르는 조각 */
import type { ReactNode } from 'react'

type Option<Value extends string> = { value: Value; label: string; count?: number }
type Props<Value extends string> = {
  label: string
  value: Value
  options: Option<Value>[]
  onChange: (value: Value) => void
}

/** 몇 개 가운데 하나. 한눈에 다 보여 준다 */
export function Seg<Value extends string>({ label, value, options, onChange }: Props<Value>) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label} {option.count !== undefined && <small>{option.count}</small>}
        </button>
      ))}
    </div>
  )
}

/** 고를 것이 많을 때. 첫 항목은 "모든 등급"처럼 거르지 않는 것으로 둔다 */
export function Select<Value extends string>({ label, value, options, onChange }: Props<Value>) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as Value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

export function Search({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <input
      type="search"
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

/** 표에서 한 줄 전체를 누르게 한다. 열 수 없는 줄은 글자만 보인다 */
export function RowLink({ onOpen, children }: { onOpen?: () => void; children: ReactNode }) {
  return onOpen ? (
    <button type="button" className="row-link" onClick={onOpen}>
      {children}
    </button>
  ) : (
    <b>{children}</b>
  )
}

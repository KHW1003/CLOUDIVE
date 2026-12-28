export type IconName =
  | 'home' | 'list' | 'file' | 'chart' | 'tag' | 'report' | 'settings' | 'sun' | 'moon' | 'bell'
  | 'user' | 'cube' | 'info' | 'table' | 'rotate' | 'reset' | 'play' | 'pause' | 'up' | 'down'
  | 'right' | 'warning' | 'caution' | 'unused' | 'return' | 'edit' | 'reply' | 'clock' | 'x'
  | 'menu' | 'stamp' | 'check' | 'left'

/** 뜻은 옆의 글자가 전한다. 글자 없이 쓰는 버튼에는 aria-label 을 붙인다 */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" aria-hidden="true">
      <use href={`/icons.svg#${name}`} />
    </svg>
  )
}

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 36" fill="none" aria-hidden="true">
      <path d="M2 11 16 3l14 8-14 8z" fill="currentColor" />
      <path
        d="m2 16 14 8 14-8M2 21l14 8 14-8M2 26l14 8 14-8"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
    </svg>
  )
}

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

/** 서비스 표시와 이름 */
export function Brand() {
  return (
    <>
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="20" />
        <g transform="rotate(-45 20 20)">
          <circle cx="12.5" cy="20" r="4.7" />
          <path d="M17.2 20H32M25.5 20v4.5M30.7 20v6" />
        </g>
      </svg>
      CLOUDIVE
    </>
  )
}

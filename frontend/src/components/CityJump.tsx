import type { ReactNode, RefObject } from 'react'

type Props = {
  target: RefObject<HTMLHeadingElement | null>
  children: ReactNode
}

export function CityJump({ target, children }: Props) {
  function jump() {
    const heading = target.current
    if (!heading) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    heading.focus({ preventScroll: true })
    heading.scrollIntoView({
      block: 'start',
      behavior: reduced ? 'instant' : 'smooth',
    })
  }

  return (
    <button type="button" className="city-jump" onClick={jump}>
      {children} <span aria-hidden="true">↓</span>
    </button>
  )
}

/** 그림이 따라가는 세 가지: 화면 모드, "움직임 끄기", 도시 그래픽 */
import { useSyncExternalStore } from 'react'

/** 도시에 선 건물의 3D 모델 강도 */
export type Graphic = 'weak' | 'middle' | 'strong'
export type Look = { theme: 'light' | 'dark'; motion: boolean; graphic: Graphic }

/** 도시 그래픽은 기기의 성능을 따라 고르므로 계정이 아니라 브라우저에 기억한다. 고른 적이 없으면 강함이다 */
const GRAPHIC = 'city-graphic'
function savedGraphic(): Graphic {
  try {
    const saved = localStorage.getItem(GRAPHIC)
    return saved === 'weak' || saved === 'middle' ? saved : 'strong'
  } catch {
    return 'strong'
  }
}

let motion = true
let graphic = savedGraphic()
const listeners = new Set<() => void>()

function onChange(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setMotion(on: boolean) {
  motion = on
  listeners.forEach((listener) => listener())
}

export function setGraphic(next: Graphic) {
  graphic = next
  try {
    localStorage.setItem(GRAPHIC, next)
  } catch {
    // 저장을 막은 브라우저에서는 이 화면을 여는 동안만 쓴다
  }
  listeners.forEach((listener) => listener())
}

export const useMotion = () => useSyncExternalStore(onChange, () => motion)
export const useGraphic = () => useSyncExternalStore(onChange, () => graphic)

let able: boolean | undefined
/** 3D 를 그릴 수 있는 브라우저인지. 없으면 강함 대신 중간으로 그린다 */
export function has3D() {
  if (able === undefined) {
    const context = document.createElement('canvas').getContext('webgl2')
    able = context !== null
    context?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return able
}

export const look = {
  read: (): Look => ({
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    motion,
    graphic,
  }),
  subscribe(listener: () => void) {
    const offChange = onChange(listener)
    const root = new MutationObserver(listener)
    root.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    return () => {
      offChange()
      root.disconnect()
    }
  },
}

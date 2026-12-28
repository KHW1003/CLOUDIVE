/** 그림이 따라가는 두 가지: 화면 모드와 "움직임 끄기" */
import { useSyncExternalStore } from 'react'

export type Look = { theme: 'light' | 'dark'; motion: boolean }

let motion = true
const listeners = new Set<() => void>()

function onMotion(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setMotion(on: boolean) {
  motion = on
  listeners.forEach((listener) => listener())
}

export const useMotion = () => useSyncExternalStore(onMotion, () => motion)

export const look = {
  read: (): Look => ({
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    motion,
  }),
  subscribe(listener: () => void) {
    const offMotion = onMotion(listener)
    const root = new MutationObserver(listener)
    root.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    return () => {
      offMotion()
      root.disconnect()
    }
  },
}

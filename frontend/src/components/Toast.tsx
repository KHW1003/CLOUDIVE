import { useSyncExternalStore } from 'react'
import { toastStore } from './toastStore'

export function Toast() {
  const { text, on } = useSyncExternalStore(toastStore.subscribe, toastStore.read)
  return (
    <div id="toast" role="status" aria-live="polite" className={on ? 'on' : ''}>
      {text}
    </div>
  )
}

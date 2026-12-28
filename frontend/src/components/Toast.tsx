import { useSyncExternalStore } from 'react'
import { toastStore } from './toastStore'

export function Toast() {
  const message = useSyncExternalStore(toastStore.subscribe, toastStore.read)
  return (
    <div role="status" className={message ? 'toast' : 'sr-only'}>
      {message}
    </div>
  )
}

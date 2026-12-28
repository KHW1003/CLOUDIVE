import { useEffect } from 'react'
import { useBlocker } from 'react-router'
import { ConfirmDialog } from './Dialog'

/** 쓰던 글이 있을 때 나가려고 하면 묻는다 (F-00-08). 예: <UnsavedGuard dirty={text !== saved} /> */
export function UnsavedGuard({ dirty }: { dirty: boolean }) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  )
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [dirty])
  if (blocker.state !== 'blocked') return null
  return (
    <ConfirmDialog
      title="저장하지 않은 내용이 있습니다."
      actionLabel="저장하지 않고 나갑니다"
      onConfirm={() => blocker.proceed()}
      onClose={() => blocker.reset()}
    >
      <p>이 화면을 나가면 쓰던 내용이 사라집니다.</p>
    </ConfirmDialog>
  )
}

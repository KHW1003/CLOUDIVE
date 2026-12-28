import { Icon } from '@/components/Icon'

/** 위쪽 줄의 알림. 읽지 않은 수를 함께 보여 준다 (F-03-03) */
export function Bell({ unread = 0 }: { unread?: number }) {
  return (
    <>
      <Icon name="bell" />
      알림 {unread > 0 && <em>{unread}</em>}
    </>
  )
}

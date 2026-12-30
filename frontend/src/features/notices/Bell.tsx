import { useQuery } from '@tanstack/react-query'
import { api, take } from '@/api/client'
import { Icon } from '@/components/Icon'

/** 위쪽 줄의 알림. 읽지 않은 수를 함께 보여 준다 (F-03-03). unread 를 넘기지 않으면 서버에 묻는다 */
export function Bell({ unread }: { unread?: number }) {
  return (
    <>
      <Icon name="bell" />
      알림 {unread === undefined ? <Unread /> : <Count value={unread} />}
    </>
  )
}

const Count = ({ value }: { value: number }) => value > 0 && <em>{value}</em>

/** 화면을 켜 두면 1분마다 다시 센다. 못 세면 숫자만 빼고, 다음 1분에 다시 묻는다 */
function Unread() {
  const found = useQuery({
    queryKey: ['notices', 'unread'],
    queryFn: () => take(api.GET('/api/notifications/unread-count')),
    refetchInterval: 60_000,
  })
  return <Count value={found.data?.count ?? 0} />
}

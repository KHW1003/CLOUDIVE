/** S-03 알림 목록. 읽지 않은 것을 먼저 보여 주고, 누르면 그 화면으로 간다 */
import { Button } from '@/components/Button'
import { Icon, type IconName } from '@/components/Icon'
import { PageHead } from '@/components/PageHead'
import { Empty } from '@/components/PageState'
import { monthDay } from '@/lib/format'

const LOOK = {
  warning: 'warning',
  caution: 'caution',
  team: 'tag',
  approval: 'stamp',
  request: 'file',
  returned: 'return',
  reply: 'reply',
  overdue: 'clock',
  system: 'table',
} as const satisfies Record<string, IconName>

export type Notice = {
  id: string
  kind: keyof typeof LOOK
  text: string
  /** 무엇에 대한 알림인지 */
  about: string
  date: string
  read: boolean
  onOpen: () => void
}

function noticeText({ kind, text }: Notice) {
  const pattern =
    kind === 'warning' || kind === 'caution'
      ? /\d+(?:,\d{3})*(?:\.\d+)?%/
      : kind === 'overdue'
        ? /회신 기한이 지났습니다\.?/
        : null
  const match = pattern?.exec(text)
  if (!match) return text
  return (
    <>
      {text.slice(0, match.index)}
      <strong>{match[0]}</strong>
      {text.slice(match.index + match[0].length)}
    </>
  )
}

function List({ title, items }: { title: string; items: Notice[] }) {
  if (items.length === 0) return null
  return (
    <section>
      <h2>{title}</h2>
      <ul className="notices">
        {items.map((item) => (
          <li key={item.id} className={item.read ? 'read' : ''}>
            <button type="button" onClick={item.onOpen}>
              <span className={`grade ${item.kind}`}>
                <Icon name={LOOK[item.kind]} />
              </span>
              <span>
                <b>{item.about}</b>
                <small>{noticeText(item)}</small>
              </span>
              <time dateTime={item.date}>{monthDay(item.date)}</time>
              <Icon name="right" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function NoticesView({ items, onReadAll }: { items: Notice[]; onReadAll: () => void }) {
  const unread = items.filter((item) => !item.read)
  if (items.length === 0) return <Empty reason="아직 받은 알림이 없습니다." />
  return (
    <>
      <PageHead
        title={
          unread.length > 0
            ? `읽지 않은 알림이 ${unread.length}건 있습니다.`
            : '알림을 모두 읽었습니다.'
        }
      >
        {unread.length > 0 && (
          <div className="acts">
            <Button onClick={onReadAll}>모두 읽음</Button>
          </div>
        )}
      </PageHead>
      <List title="읽지 않은 알림" items={unread} />
      <List title="읽은 알림" items={items.filter((item) => item.read)} />
    </>
  )
}

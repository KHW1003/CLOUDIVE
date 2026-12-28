/** 할 일: 건수와 바로 가기 (F-02-01). 없는 일은 보여 주지 않는다 */
import { Icon } from '@/components/Icon'

export type Todo = { name: string; count: number; onOpen: () => void }

export function Todos({ items }: { items: Todo[] }) {
  const left = items.filter((item) => item.count > 0)
  return (
    <section>
      <h2>할 일</h2>
      {left.length === 0 ? (
        <p className="empty">지금 처리할 일이 없습니다.</p>
      ) : (
        <ul className="todos">
          {left.map(({ name, count, onOpen }) => (
            <li key={name}>
              <button type="button" onClick={onOpen}>
                <b>{count}</b>
                {name}
                <Icon name="right" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

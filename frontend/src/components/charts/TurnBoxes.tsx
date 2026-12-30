/** 지금 누구 차례인지. 네모 하나가 건 하나다 */
import { GRADE, type Grade } from '@/lib/codes'

export type TurnRow = {
  name: string
  mine: boolean
  /** 안 쓰는 곳은 등급 대신 null */
  items: { id: string; name: string; grade: Grade | null }[]
}

const KINDS = [
  { grade: 'warning', name: GRADE.warning },
  { grade: 'caution', name: GRADE.caution },
  { grade: null, name: '안 쓰는 곳' },
] as const
const look = (grade: Grade | null) => (grade ? `over ${grade}` : 'fill')

export function TurnBoxes({ rows }: { rows: TurnRow[] }) {
  return (
    <div className="turns">
      <ol>
        {rows.map(({ name, mine, items }) => (
          <li key={name} className={mine ? 'mine' : ''}>
            <span>
              {name} {mine && <em>내 차례</em>}
            </span>
            <span className="boxes" aria-hidden="true">
              {items.map((item) => (
                <i key={item.id} className={look(item.grade)} title={item.name} />
              ))}
            </span>
            <b>{items.length}건</b>
          </li>
        ))}
      </ol>
      <p className="key">
        {KINDS.map(({ grade, name }) => (
          <span key={name}>
            <i className={look(grade)} /> {name}
          </span>
        ))}
      </p>
    </div>
  )
}

/** 평소와 지금을 견주는 가로 막대. 줄마다 재는 것이 달라서 평소를 같은 자리에 맞추고, 넘은 만큼만 칠한다 */
import type { Grade } from '@/lib/codes'
import { rateChange } from '@/lib/format'
import { vars } from '@/lib/style'

type Row = { name: string; now: number; usual: number; text: (value: number) => string }
type Props = { rows: Row[]; grade: Grade | null }

/** 평소 선의 자리. 오른쪽에 넘친 만큼이 들어갈 자리를 남긴다 */
const USUAL = 58

export function UsualBars({ rows, grade }: Props) {
  return (
    <dl className={`usual-bars ${grade ?? ''}`}>
      {rows.map(({ name, now, usual, text }) => {
        const ratio = now / usual
        return (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              <b>{text(now)}</b>
              <small>{Math.abs(ratio - 1) < 0.0005 ? '평소와 같음' : rateChange(ratio - 1)}</small>
            </dd>
            <span className="bar" style={vars({ '--usual': `${USUAL}%` })}>
              <i className="fill" style={{ width: `${Math.min(1, ratio) * USUAL}%` }} />
              {ratio > 1 && (
                <i
                  className={grade ? 'over' : 'more'}
                  style={{ left: `${USUAL}%`, width: `${Math.min(100 - USUAL, (ratio - 1) * USUAL)}%` }}
                />
              )}
            </span>
          </div>
        )
      })}
      <p>세로선이 평소입니다.</p>
    </dl>
  )
}

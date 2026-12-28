/** 앞과 지금을 견주는 막대 두 줄. 0에서 시작하고, 늘어난 만큼만 진하게 칠한다 */
import type { Grade } from '@/lib/codes'
import { cost, costChange, rate } from '@/lib/format'

type Bar = { name: string; value: number }
type Props = { label: string; before: Bar; now: Bar; grade?: Grade | null }

export function TwoBars({ label, before, now, grade }: Props) {
  const most = Math.max(before.value, now.value)
  const share = (value: number) => `${(value / most) * 100}%`
  const change = now.value - before.value
  return (
    <div className={`two-bars ${grade ?? ''}`} role="group" aria-label={label}>
      <dl>
        <div>
          <dt>{before.name}</dt>
          <dd>{cost(before.value)}</dd>
          <span className="bar">
            <i className="fill" style={{ width: share(before.value) }} />
          </span>
        </div>
        <div>
          <dt>{now.name}</dt>
          <dd>{cost(now.value)}</dd>
          <span className="bar">
            <i className="fill" style={{ width: share(Math.min(before.value, now.value)) }} />
            {change !== 0 && (
              <i
                className={change < 0 ? 'blank' : grade ? 'over' : 'more'}
                style={{ left: share(Math.min(before.value, now.value)), right: 0 }}
              />
            )}
          </span>
        </div>
      </dl>
      {change !== 0 && (
        <p>
          {change < 0 ? '줄어든' : '늘어난'} 비용{' '}
          <b>
            {costChange(change)} ({rate(Math.abs(change / before.value))})
          </b>
        </p>
      )}
    </div>
  )
}

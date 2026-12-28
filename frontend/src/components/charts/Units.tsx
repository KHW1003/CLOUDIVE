/** 하나하나 세는 그림. 원래 있던 것과 새로 늘어난 것을 나눠 보여 준다 */
type Props = { before: number; after: number; unit: string; name: string }

export function Units({ before, after, unit, name }: Props) {
  const added = after - before
  return (
    <div className="units">
      <div role="img" aria-label={`${name} ${before}${unit}에서 ${after}${unit}`}>
        {Array.from({ length: after }, (_, n) => (
          <i key={n} className={n < before ? 'fill' : 'over'} />
        ))}
      </div>
      <p>
        <span>
          <i className="fill" /> 원래 있던 {name} <b>{before}{unit}</b>
        </span>
        <span>
          <i className="over" /> 늘어난 {name} <b>{added}{unit}</b>
        </span>
      </p>
    </div>
  )
}

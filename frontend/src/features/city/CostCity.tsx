/** 비용 도시 (F-02-03): 건물 높이는 최근 7일 비용이고, 경비원이 돌아다니며 살펴본다 */
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@/components/Icon'
import { GRADE } from '@/lib/codes'
import { whereIs } from '@/lib/cloud'
import { teamName } from '@/lib/cost'
import { cost, costChange, rate, rateChange } from '@/lib/format'
import { createCity, type City, type CityPlace } from './engine'

type Props = {
  /** 팀끼리 이어지게, 팀 안에서는 큰 비용부터 넣는다 */
  places: CityPlace[]
  /** 견주는 동안 가장 컸던 값. 가장 높은 건물의 기준이다 */
  most: number
  picked: string | null
  onPick: (id: string | null) => void
  /** 또렷하게 볼 팀. undefined 면 모두 본다 */
  pointed?: string | null
  /** 돌리는 버튼 옆에 놓는 버튼 */
  tools?: ReactNode
  /** 도시 아래에 놓는 안내 */
  children?: ReactNode
}

const growth = ({ recent, average }: CityPlace) => (average > 0 ? recent / average - 1 : null)
/** 견줄 비용이 없으면 새로 생긴 것이다 */
const growthText = (place: CityPlace) =>
  growth(place) === null ? '새 비용' : rateChange(growth(place))

export function CostCity({ places, most, picked, onPick, pointed, tools, children }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const city = useRef<City>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [turned, setTurned] = useState(false)
  const pick = useEffectEvent(onPick)
  const start = useEffectEvent((made: City | null) => made?.update(places, most))

  useEffect(() => {
    const made = createCity(box.current!, {
      most: 1,
      onPick: (id) => pick(id),
      onHover: setHovered,
      onTurn: setTurned,
    })
    city.current = made
    start(made)
    return () => {
      made?.destroy()
      city.current = null
    }
  }, [])
  // 값이 같으면 건물이 다시 자라지 않게 내용으로 견준다
  const now = JSON.stringify([places, most])
  const last = useRef(now)
  useEffect(() => {
    if (last.current === now) return
    last.current = now
    city.current?.update(...(JSON.parse(now) as [CityPlace[], number]))
  }, [now])
  useEffect(() => city.current?.pick(picked), [picked])
  useEffect(() => city.current?.point(pointed), [pointed])

  const teams = [...new Set(places.map((place) => place.team))]
  const tip = hovered === picked ? undefined : places.find((place) => place.id === hovered)
  return (
    <div className="city-view">
      <div className="city" ref={box}>
        <canvas className="city-still" aria-hidden="true" />
        {teams.map((team) => (
          <span key={team} className="city-team" data-team={String(team)}>
            {teamName(team)}
          </span>
        ))}
        <canvas className="city-live" aria-hidden="true" />
        {places.map((place) => (
          <button
            key={place.id}
            type="button"
            className="city-hit"
            data-hit={place.id}
            aria-pressed={place.id === picked}
            aria-label={[
              place.project,
              place.service,
              whereIs(place.regions),
              growthText(place),
              place.grade ? GRADE[place.grade] : '정상',
              teamName(place.team),
            ]
              .filter(Boolean)
              .join(', ')}
            onClick={() => onPick(place.id)}
            onFocus={(event) =>
              event.target.matches(':focus-visible') && city.current?.focus(place.id)
            }
            onBlur={() => city.current?.focus(null)}
          />
        ))}
        {places.map(
          (place) =>
            place.grade && (
              <button
                key={place.id}
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                className={`city-label ${place.grade}`}
                data-label={place.id}
                onClick={() => onPick(place.id)}
              >
                <b>
                  <Icon name={place.grade} />
                  {GRADE[place.grade]} {growthText(place)}
                </b>
                <span>
                  <i>{teamName(place.team)} </i>
                  {place.project}<span className="city-service"> {place.service}</span>
                </span>
              </button>
            ),
        )}
        <p className="city-tip" hidden={!tip}>
          {tip && (
            <>
              <b>
                {tip.project} {tip.service}
              </b>
              {tip.regions && <span className="where">{whereIs(tip.regions)}</span>}
              최근 7일 {cost(tip.recent)}, 평소 {cost(tip.average)}
              <strong>
                {costChange(tip.recent - tip.average)} {growth(tip) !== null && ` (${rate(Math.abs(growth(tip)!))})`}
              </strong>
            </>
          )}
        </p>
      </div>
      <div className="city-tools" data-over-city>
        {tools}
        {turned && (
          <button type="button" className="small-button" onClick={() => city.current?.straighten()}>
            처음 방향
          </button>
        )}
        <span className="city-turns">
        <button type="button" className="small-button" aria-label="왼쪽으로 돌리기" onClick={() => city.current?.rotate(-1)}>
          <Icon name="reset" />
        </button>
        <button type="button" className="small-button" aria-label="오른쪽으로 돌리기" onClick={() => city.current?.rotate(1)}>
          <Icon name="reset" />
        </button>
        </span>
      </div>
      {children}
    </div>
  )
}

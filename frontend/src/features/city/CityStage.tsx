/** 비용 도시가 있는 첫 장면. 왼쪽 위에 총액, 오른쪽 위에 할 일을 둔다. 홈과 데이터 관리가 함께 쓴다 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Donut } from '@/components/charts/Donut'
import { DataTable } from '@/components/DataTable'
import { Icon } from '@/components/Icon'
import { GradeLabel } from '@/components/Labels'
import { whereIs } from '@/lib/cloud'
import { teamName } from '@/lib/cost'
import { cost, costChange, monthDay, rateChange } from '@/lib/format'
import { vars } from '@/lib/style'
import { CostCity } from './CostCity'
import type { CityPlace } from './engine'

/** 하루의 도시. 숫자는 그날까지 7일의 합이다 */
export type CityDay = { date: string; places: CityPlace[] }

type Props = {
  /** 오래된 날부터. 마지막이 기준일이다 */
  days: CityDay[]
  picked: string | null
  onPick: (id: string | null) => void
  /** 고른 건물의 설명. 없으면 회사 전체를 보여 준다 */
  detail?: ReactNode
  /** 회사 전체 숫자 아래의 핵심 한 문장과 할 일 */
  children: ReactNode
}

const PLAY = 900
/** 평소 비용이 큰 팀과 건물부터. 날짜를 넘겨도 자리가 바뀌지 않게 기준일의 평소 비용으로 정한다 */
function inOrder(places: CityPlace[]) {
  const tallest = (team: string | null) =>
    Math.max(...places.filter((place) => place.team === team).map((place) => place.average))
  return places
    .toSorted((a, b) => tallest(b.team) - tallest(a.team) || b.average - a.average)
    .map((place) => place.id)
}

const NO_TEAM = ''
/** 견줄 비용이 없으면 null */
const growth = (recent: number, average: number) => (average > 0 ? recent / average - 1 : null)
/** 팀마다 더한 비용 */
function byTeam(places: CityPlace[]) {
  return [...new Set(places.map((place) => place.team))].map((team) => {
    const own = places.filter((place) => place.team === team)
    return {
      id: team ?? NO_TEAM,
      name: teamName(team),
      value: add(own, 'recent'),
      change: growth(add(own, 'recent'), add(own, 'average')) ?? undefined,
    }
  })
}

const add = (places: CityPlace[], key: 'recent' | 'average') =>
  places.reduce((sum, place) => sum + place[key], 0)

export function CityStage({ days, picked, onPick, detail, children }: Props) {
  const last = days.length - 1
  const [back, setBack] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [table, setTable] = useState(false)
  const viewButton = useRef<HTMLButtonElement>(null)
  const focusAfterChange = useRef(false)

  useLayoutEffect(() => {
    if (!focusAfterChange.current) return
    focusAfterChange.current = false
    viewButton.current?.focus()
  }, [table])
  const [pointed, setPointed] = useState<string | null>()
  const ruler = useRef<HTMLDivElement>(null)
  const index = Math.max(0, last - back)
  const day = days[index]!

  useLayoutEffect(() => {
    const viewport = ruler.current
    if (!viewport) return
    const reveal = () => {
      const selected = viewport.querySelector<HTMLElement>('.days-line .on')
      if (!selected || !viewport.clientWidth || viewport.scrollWidth <= viewport.clientWidth) return
      const frame = viewport.getBoundingClientRect()
      const cell = selected.getBoundingClientRect()
      if (cell.left < frame.left) viewport.scrollLeft += cell.left - frame.left
      else if (cell.right > frame.right) viewport.scrollLeft += cell.right - frame.right
    }
    reveal()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', reveal)
      return () => window.removeEventListener('resize', reveal)
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [index, last, day.date])

  const chooseDay = (n: number) => {
    setPlaying(false)
    setBack(last - n)
  }
  const order = inOrder(days[last]!.places)
  const places = day.places.toSorted((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  const most = Math.max(...days.flatMap(({ places }) => places.map((place) => place.recent)))
  const [recent, average] = [add(day.places, 'recent'), add(day.places, 'average')]

  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => {
      setBack((now) => Math.max(0, now - 1))
      if (index >= last - 1) setPlaying(false)
    }, PLAY)
    return () => clearInterval(timer)
  }, [playing, index, last])

  const play = () => {
    if (!playing && back === 0) setBack(last)
    setPlaying(!playing)
  }

  const change = (
    <button
      ref={viewButton}
      type="button"
      className="small-button"
      onClick={() => {
        focusAfterChange.current = true
        setTable(!table)
      }}
    >
      <Icon name={table ? 'cube' : 'table'} />
      {table ? '도시로 보기' : '표로 보기'}
    </button>
  )
  // 원그래프의 차례는 기준일에 많이 쓴 팀부터. 날짜를 넘겨도 자리와 색이 바뀌지 않는다
  const teams = byTeam(days[last]!.places).toSorted((a, b) => b.value - a.value).map(({ id }) => id)
  const slices = byTeam(places).toSorted((a, b) => teams.indexOf(a.id) - teams.indexOf(b.id))

  return (
    <section className="city-stage" aria-label="비용 도시">
      <div className="city-text" data-over-city>
        <p className="metric">{monthDay(day.date)}까지 7일 비용</p>
        <strong className="big" style={vars({ '--long': cost(recent).length })}>
          {cost(recent)}
        </strong>
        <p className="metric-rate">
          지난 4주 평균보다 <b>{rateChange(growth(recent, average))}</b>
        </p>
      </div>
      <div className="city-task" data-over-city>
        {detail ??
          (back === 0 ? (
            children
          ) : (
            <div className="acts">
              <button type="button" className="small-button" onClick={() => setBack(0)}>
                기준일로 돌아가기
              </button>
            </div>
          ))}
      </div>
      {table ? (
        <div className="city-table">
          {change}
          <DataTable
            caption={`${monthDay(day.date)}까지 7일 비용`}
            rows={places}
            rowKey={(place) => place.id}
            columns={[
              { label: '프로젝트와 서비스', cell: (place) => `${place.project} ${place.service}` },
              { label: '팀', cell: (place) => teamName(place.team) },
              { label: '클라우드', cell: (place) => whereIs(place.regions) },
              { label: '최근 7일', number: true, cell: (place) => cost(place.recent) },
              { label: '지난 4주 평균', number: true, cell: (place) => cost(place.average) },
              { label: '차이', number: true, cell: (place) => costChange(place.recent - place.average) },
              { label: '비율', number: true, cell: (place) => rateChange(growth(place.recent, place.average)) },
              { label: '등급', cell: (place) => place.grade && <GradeLabel grade={place.grade} /> },
            ]}
          />
        </div>
      ) : (
        <CostCity places={places} most={most} picked={picked} onPick={onPick} pointed={pointed} tools={change}>
          <h2 className="city-name">
            <Icon name="cube" />
            비용 도시 <small>높이는 최근 7일 비용입니다. 끌면 돌아갑니다.</small>
          </h2>
          <p className="city-key">
            <span>
              <i className="warning" />
              경고
            </span>
            <span>
              <i className="caution" />
              주의
            </span>
            <span>
              <i />
              평소의 1.3배
            </span>
          </p>
        </CostCity>
      )}
      <div className="ruler">
        <button type="button" className="play" aria-label={playing ? '멈추기' : '날짜 재생하기'} onClick={play}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <b>{+days[0]!.date.slice(5, 7)}월</b>
        <div className="days-scroll" ref={ruler}>
          <div className="days-line">
            {days.map(({ date, places }, n) => (
              <span
                key={date}
                className={[n === index && 'on', places.some((place) => place.grade) && 'found'].filter(Boolean).join(' ')}
                style={vars({ '--day-position': n / Math.max(1, last) })}
              >
                <b>{+date.slice(8)}</b>
                {n > 0 && date.endsWith('-01') && <small>{+date.slice(5, 7)}월</small>}
                <button
                  type="button"
                  className="day-pick"
                  aria-label={monthDay(date)}
                  aria-pressed={n === index}
                  onClick={() => chooseDay(n)}
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'mouse' && event.buttons === 1) chooseDay(n)
                  }}
                />
              </span>
            ))}
            <input
              type="range"
              aria-label="날짜"
              aria-valuetext={monthDay(day.date)}
              min={0}
              max={last}
              value={index}
              onChange={(event) => chooseDay(event.target.valueAsNumber)}
            />
          </div>
        </div>
      </div>
      <div className="city-share">
        <h3>팀별 최근 7일 비용</h3>
        <Donut
          label="팀별 최근 7일 비용"
          splitLegend
          slices={slices}
          onPoint={(id) => setPointed(id === undefined ? undefined : id === NO_TEAM ? null : id)}
        />
      </div>
    </section>
  )
}

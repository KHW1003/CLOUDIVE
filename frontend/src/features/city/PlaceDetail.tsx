/** 고른 건물의 설명. 비용 = 사용량 × 단가로 나눠서, 더 써서 늘었는지 비싸져서 늘었는지 보여 준다 */
import { useEffect, useEffectEvent, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import { UsualBars } from '@/components/charts/UsualBars'
import type { Grade } from '@/lib/codes'
import { whereIs } from '@/lib/cloud'
import { teamName, type Place } from '@/lib/cost'
import { cost, monthDay, quantity, rate, unitPrice } from '@/lib/format'

export type Usage = Place & {
  id: string
  grade: Grade | null
  /** 늘기 시작한 날 */
  since: string | null
  /** 사용량을 세는 말과 단위. 예: "서버를 켠 시간", "시간" */
  what: string
  unit: string
  before: number
  after: number
  priceBefore: number
  priceNow: number
  recent: number
  average: number
}

/** 이보다 적게 달라졌으면 평소와 같다고 본다 */
const NEAR = 0.05

type Props = { usage: Usage; action?: ReactNode; onClose: () => void }

export function PlaceDetail({ usage, action, onClose }: Props) {
  const { what, unit, before, after, priceBefore, priceNow, grade } = usage
  const close = useEffectEvent(onClose)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const more = after / before - 1
  const dearer = priceNow / priceBefore - 1
  const change = usage.recent / usage.average - 1
  return (
    <div className="place" aria-live="polite">
      <p className="metric">
        {[teamName(usage.team), whereIs(usage.regions)].filter(Boolean).join(', ')}
      </p>
      <h2>
        {usage.project} {usage.service}
      </h2>
      <p className="lead">
        {grade ? (
          <>
            {monthDay(usage.since!)}부터 {what}이 <b>{rate(more)}</b> 늘었습니다. 단가는 그대로라,
            비싸진 것이 아니라 더 많이 쓴 것입니다.
          </>
        ) : change < -NEAR ? (
          `비용이 평소보다 ${rate(-change)} 줄었습니다.`
        ) : dearer > NEAR ? (
          `사용량은 그대로인데 단가가 ${rate(dearer)} 올랐습니다. 알림 기준은 넘지 않았습니다.`
        ) : more > NEAR ? (
          `${what}이 ${rate(more)} 많지만 알림 기준은 넘지 않았습니다. 단가는 그대로입니다.`
        ) : (
          '사용량도 단가도 평소와 비슷합니다. 이상 없습니다.'
        )}
      </p>
      <UsualBars
        grade={grade}
        rows={[
          { name: what, now: after, usual: before, text: (value) => quantity(value) + unit },
          { name: `1${unit}당 단가`, now: priceNow, usual: priceBefore, text: unitPrice },
          { name: '최근 7일 비용', now: usage.recent, usual: usage.average, text: cost },
        ]}
      />
      <div className="acts">
        {action}
        <Button onClick={onClose}>전체 보기</Button>
      </div>
    </div>
  )
}

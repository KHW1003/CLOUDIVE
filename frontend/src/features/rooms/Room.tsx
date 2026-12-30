/** 화면 왼쪽의 방 그림. 같은 내용이 옆에 글로 있으므로 화면을 읽어 주는 도구에는 알리지 않는다 */
import { useEffect, useEffectEvent, useRef } from 'react'
import type { Room as Drawing, RoomData, RoomKind } from './interior.js'

type Props = {
  kind: RoomKind
  data: RoomData
  onPick?: (id: string) => void
  onHover?: (id: string | null) => void
}

export function Room({ kind, data, onPick, onHover }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const drawing = useRef<Drawing>(null)
  const pick = useEffectEvent((id: string) => onPick?.(id))
  const hover = useEffectEvent((id: string | null) => onHover?.(id))
  const read = useEffectEvent(() => data)

  useEffect(() => {
    let left = false
    // 그림은 화면의 글보다 늦게 와도 된다
    void import('./interior.js').then(({ createRoom }) => {
      if (left || !box.current) return
      drawing.current = createRoom(box.current, kind, read(), {
        onPick: (id) => pick(id),
        onHover: (id) => hover(id),
      })
    })
    return () => {
      left = true
      drawing.current?.destroy()
      drawing.current = null
    }
  }, [kind])
  const now = JSON.stringify(data)
  useEffect(() => drawing.current?.update(JSON.parse(now) as RoomData), [now])

  return <div className="room" ref={box} aria-hidden="true" />
}

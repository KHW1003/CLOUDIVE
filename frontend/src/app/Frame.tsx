/** 모든 화면의 틀: 위쪽 줄, 왼쪽 메뉴, 본문, 아래쪽 안내 */
import { useEffect, type ReactNode } from 'react'
import { Toast } from '@/components/Toast'
import { setMotion, useMotion } from '@/lib/look'

/** 펼친 목록은 바깥을 누르면 닫는다 */
function useCloseOutside() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      for (const list of document.querySelectorAll<HTMLDetailsElement>('.badge[open], .pop[open]')) {
        if (!list.contains(event.target as Node)) list.open = false
      }
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])
}

function MotionButton() {
  const motion = useMotion()
  return (
    <button type="button" id="motion" onClick={() => setMotion(!motion)}>
      {motion ? '움직임 끄기' : '움직임 켜기'}
    </button>
  )
}

type Props = {
  logo: ReactNode
  menu: ReactNode
  /** 데이터 종류와 기준일 */
  basis: ReactNode
  tools?: ReactNode
  /** 이름과 역할. 누르면 list 가 펼쳐진다 */
  person: { name: string; role: string; list: ReactNode }
  children: ReactNode
}

export function Frame({ logo, menu, basis, tools, person, children }: Props) {
  useCloseOutside()
  return (
    <>
      <div className="product">
        <header className="top">
          {logo}
          <p className="basis">{basis}</p>
          {tools}
          <details className="badge">
            <summary>
              <b>{person.name}</b> {person.role}
            </summary>
            <div className="badge-list">
              {person.list}
              <MotionButton />
            </div>
          </details>
        </header>
        <nav className="menu" aria-label="메뉴">
          {menu}
        </nav>
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <footer>
          <b>CLOUDIVE</b> 모의 데이터로 만든 서비스이며 실제 의사결정에 사용할 수 없습니다.
        </footer>
      </div>
      <Toast />
    </>
  )
}

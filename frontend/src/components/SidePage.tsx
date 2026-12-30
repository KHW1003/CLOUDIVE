/** 왼쪽에 제목과 그림을 붙박아 두고 오른쪽에 내용을 놓는 화면 */
import type { ReactNode } from 'react'

type Props = {
  /** 제목 위의 작은 글 */
  metric?: ReactNode
  /** 제목 위의 큰 숫자 */
  big?: ReactNode
  title: ReactNode
  /** 화면 제목이 오른쪽에 따로 있으면 왼쪽 글은 이름으로만 적는다 */
  asName?: boolean
  sub?: ReactNode
  /** 방 그림 */
  picture?: ReactNode
  /** 그림 아래에 붙는 글과 숫자 */
  foot?: ReactNode
  /** 화면마다 다르게 꾸밀 때 쓰는 이름 */
  className?: string
  children: ReactNode
}

export function SidePage({ metric, big, title, sub, picture, foot, asName, className = '', children }: Props) {
  return (
    <div className={`side-page ${className}`}>
      <header className="side">
        <div className="side-in">
          <div className="side-head">
            {metric && <div className="metric">{metric}</div>}
            {big && <p className="big">{big}</p>}
            {asName ? <p className="side-name">{title}</p> : <h1>{title}</h1>}
            {sub && <p className="side-sub">{sub}</p>}
          </div>
          {picture}
          {foot && <div className="side-foot">{foot}</div>}
        </div>
      </header>
      <div className="side-main">{children}</div>
    </div>
  )
}

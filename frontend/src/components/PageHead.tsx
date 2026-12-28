/** 화면 머리: 왼쪽에 핵심 숫자와 한 문장, 오른쪽에 그것을 보여 주는 그래프 하나 */
import type { ReactNode } from 'react'

type Props = {
  /** 큰 숫자가 무엇인지 */
  metric?: string
  /** 그 화면에서 가장 중요한 숫자 하나 */
  big?: ReactNode
  title: ReactNode
  sub?: ReactNode
  figure?: ReactNode
  children?: ReactNode
}

export function PageHead({ metric, big, title, sub, figure, children }: Props) {
  return (
    <header className={`page-head ${figure ? 'two' : ''}`}>
      <div>
        {metric && <p className="metric">{metric}</p>}
        {big && <strong className="big">{big}</strong>}
        <h1>{title}</h1>
        {sub && <p className="lead">{sub}</p>}
        {children}
      </div>
      {figure}
    </header>
  )
}

type FigureProps = { title: string; note?: ReactNode; children: ReactNode }

/** 보고서의 그림: 위에 제목, 아래에 읽는 법 */
export function Figure({ title, note, children }: FigureProps) {
  return (
    <figure className="figure">
      <figcaption>{title}</figcaption>
      {children}
      {note && <p className="note">{note}</p>}
    </figure>
  )
}

/** 결정 줄: 화면 아래쪽에 붙어 지금 할 일을 알려 준다 */
export function Decide({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="decide">
      <p>{text}</p>
      <div>{children}</div>
    </div>
  )
}

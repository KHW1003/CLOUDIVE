/** 휴대폰의 아래쪽 메뉴 (F-00-04). 앞의 네 개와 "더 보기"를 보여 준다 */
import { useState, type ReactNode } from 'react'
import { Dialog } from '@/components/Dialog'
import { Icon, type IconName } from '@/components/Icon'

export type Tab = {
  key: string
  icon: IconName
  label: string
  /** 링크나 버튼으로 감싼다 */
  wrap: (children: ReactNode) => ReactNode
}

const TAB_COUNT = 4

export function TabBar({ tabs, extra }: { tabs: Tab[]; extra?: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <nav className="tabbar" aria-label="아래쪽 메뉴">
        {tabs.slice(0, TAB_COUNT).map((tab) => (
          <span key={tab.key}>
            {tab.wrap(
              <>
                <Icon name={tab.icon} />
                {tab.label}
              </>,
            )}
          </span>
        ))}
        <span>
          <button type="button" onClick={() => setOpen(true)}>
            <Icon name="menu" />더 보기
          </button>
        </span>
      </nav>
      {open && (
        <Dialog title="모든 메뉴" onClose={() => setOpen(false)}>
          <nav className="all-menu" aria-label="모든 메뉴">
            {tabs.map((tab) => (
              <span key={tab.key}>{tab.wrap(tab.label)}</span>
            ))}
            {extra && <span>{extra}</span>}
          </nav>
        </Dialog>
      )}
    </>
  )
}

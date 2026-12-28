import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { api, take } from '@/api/client'
import { BrandMark, Icon } from '@/components/Icon'
import { Forbidden, QueryView } from '@/components/PageState'
import { Toast } from '@/components/Toast'
import { useMe, type Me } from '@/features/auth/useMe'
import { DATA_KIND, ROLE } from '@/lib/codes'
import { useTheme } from '@/lib/theme'
import { menuAt, menuFor, type MenuItem } from './menu'

const TAB_COUNT = 4

/** 로그인한 사람에게만 화면을 보여 준다 */
export function Shell() {
  const me = useMe()
  return (
    <QueryView query={me}>
      {(data) => (data ? <Layout me={data} /> : <Navigate to="/login" replace />)}
    </QueryView>
  )
}

function MenuLink({ item, className }: { item: MenuItem; className?: string }) {
  return (
    <NavLink to={item.path} end={item.path === '/'} className={className}>
      <Icon name={item.icon} />
      {item.label}
    </NavLink>
  )
}

function useLogout() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => take(api.POST('/api/auth/logout')),
    onSuccess: () => {
      // 내 정보를 먼저 비워야 Shell 이 알아차리고 로그인 화면으로 보낸다
      client.setQueryData(['me'], null)
      // 다음 사람에게 앞사람이 보던 내용이 남지 않게 나머지도 지운다
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' })
    },
  })
}

function Layout({ me }: { me: Me }) {
  const logout = useLogout()
  const { pathname } = useLocation()
  // 메뉴를 연 주소를 기억한다. 다른 화면으로 가면 저절로 닫힌다
  const [openedAt, setOpenedAt] = useState<string | null>(null)
  const open = openedAt === pathname
  const close = () => setOpenedAt(null)
  useTheme(me.user.theme)

  const menu = menuFor(me.user.role)
  const current = menuAt(pathname)
  const title = pathname === '/notifications' ? '알림' : (current?.label ?? '비용 조사관')
  const allowed = !current || current.roles.includes(me.user.role)

  useEffect(() => {
    document.title = title === '비용 조사관' ? title : `${title} | 비용 조사관`
  }, [title])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpenedAt(null)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <a href="#main" className="skip">
        본문으로 이동
      </a>
      <div className={`rail-shade ${open ? 'open' : ''}`} onClick={close} aria-hidden="true" />
      <aside className={`rail ${open ? 'open' : ''}`} id="rail" aria-label="주 메뉴">
        <div className="brand">
          <BrandMark />
          비용 조사관
        </div>
        <nav className="nav">
          {menu.map((item, index) => (
            <div key={item.path} className="nav-slot">
              {index > 0 && menu[index - 1]?.group !== item.group && <div className="nav-divider" />}
              <MenuLink item={item} className="nav-item" />
            </div>
          ))}
        </nav>
        {/* 휴대폰에서는 위쪽이 좁아 로그아웃을 여기에 둔다 */}
        <div className="rail-bottom phone-only">
          <button type="button" className="nav-item" onClick={() => logout.mutate()}>
            <Icon name="return" />
            로그아웃
          </button>
        </div>
      </aside>
      <div className="shell" inert={open}>
        <TopBar
          me={me}
          title={title}
          open={open}
          onMenu={() => setOpenedAt(pathname)}
          onLogout={() => logout.mutate()}
        />
        <main className="content" id="main" tabIndex={-1}>
          {allowed ? <Outlet /> : <Forbidden />}
          <footer>모의 데이터로 만든 서비스이며 실제 의사결정에 사용할 수 없습니다.</footer>
        </main>
      </div>
      <nav className="tabbar" aria-label="아래쪽 메뉴" inert={open}>
        {menu.slice(0, TAB_COUNT).map((item) => (
          <MenuLink key={item.path} item={item} />
        ))}
        <button type="button" onClick={() => setOpenedAt(pathname)}>
          <Icon name="menu" />더 보기
        </button>
      </nav>
      <Toast />
    </>
  )
}

type TopBarProps = {
  me: Me
  title: string
  open: boolean
  onMenu: () => void
  onLogout: () => void
}

/** 위쪽 표시 (F-00-01) */
function TopBar({ me, title, open, onMenu, onLogout }: TopBarProps) {
  const { user, app } = me
  return (
    <header className="topbar">
      <div className="top-left">
        <button
          type="button"
          className="icon-button mobile-menu"
          aria-label="메뉴 열기"
          aria-expanded={open}
          aria-controls="rail"
          onClick={onMenu}
        >
          <Icon name="menu" />
        </button>
        <h1>{title}</h1>
        {app.data_kind && <span className="simulated">{DATA_KIND[app.data_kind]}</span>}
      </div>
      <div className="top-right">
        {app.base_date && (
          <div className="base-date">
            <span>기준일</span>
            <time className="mono" dateTime={app.base_date}>
              {app.base_date}
            </time>
          </div>
        )}
        <span className="bar-divider" />
        {/* 읽지 않은 수는 세환이 /notifications/unread-count 로 채운다 (F-03-03) */}
        <Link to="/notifications" className="icon-button notification" aria-label="알림">
          <Icon name="bell" />
        </Link>
        <span className="bar-divider" />
        <span className="profile">
          <span className="avatar">
            <Icon name="user" />
          </span>
          <span className="profile-name">{user.name}</span>
          <span className="role">{user.team?.name ?? ROLE[user.role]}</span>
        </span>
        <button type="button" className="outline-button wide-only" onClick={onLogout}>
          로그아웃
        </button>
      </div>
    </header>
  )
}

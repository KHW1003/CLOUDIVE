import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { api, take } from '@/api/client'
import { Brand, Icon } from '@/components/Icon'
import { Forbidden, QueryView } from '@/components/PageState'
import { useMe, type Me } from '@/features/auth/useMe'
import { DATA_KIND, ROLE } from '@/lib/codes'
import { monthDayWeek } from '@/lib/format'
import { useTheme } from '@/lib/theme'
import { Frame } from './Frame'
import { Bell } from '@/features/notices/Bell'
import { menuAt, menuFor, startsGroup } from './menu'
import { TabBar } from './TabBar'

/** 로그인한 사람에게만 화면을 보여 준다 */
export function Shell() {
  const me = useMe()
  return (
    <QueryView query={me}>
      {(data) => (data ? <Layout me={data} /> : <Navigate to="/login" replace />)}
    </QueryView>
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

function Layout({ me: { user, app } }: { me: Me }) {
  const logout = useLogout()
  const { pathname } = useLocation()
  useTheme(user.theme)

  const menu = menuFor(user.role)
  const settings = menu.find((item) => item.path === '/settings')
  const current = menuAt(pathname)
  const title = pathname === '/notifications' ? '알림' : (current?.label ?? 'CLOUDIVE')
  const allowed = !current || current.roles.includes(user.role)

  useEffect(() => {
    document.title = title === 'CLOUDIVE' ? title : `${title} | CLOUDIVE`
  }, [title])

  const logoutButton = (
    <button type="button" disabled={logout.isPending} onClick={() => logout.mutate()}>
      로그아웃
    </button>
  )

  return (
    <>
      <a href="#main" className="skip">
        본문으로 이동
      </a>
      <Frame
        logo={
          <Link className="logo" to="/">
            <Brand />
          </Link>
        }
        menu={menu.filter((item) => item !== settings).map((item, i, shown) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === '/'}
            className={startsGroup(shown, i) ? 'apart' : undefined}
          >
            <Icon name={item.icon} />
            {item.label}
          </NavLink>
        ))}
        basis={
          <>
            {app.data_kind && <span>{DATA_KIND[app.data_kind]}</span>}
            {app.base_date && (
              <>
                , <time dateTime={app.base_date}>{monthDayWeek(app.base_date)}</time> 기준
              </>
            )}
          </>
        }
        // 읽지 않은 수는 세환이 /notifications/unread-count 로 채운다 (F-03-03)
        tools={
          <>
            <Link to="/notifications" className="theme bell">
              <Bell />
            </Link>
            {settings && (
              <Link to={settings.path} className="theme gear">
                <Icon name="settings" />
                {settings.label}
              </Link>
            )}
          </>
        }
        person={{
          name: user.name,
          role: user.team?.name ?? ROLE[user.role],
          list: logoutButton,
        }}
      >
        {allowed ? <Outlet /> : <Forbidden />}
      </Frame>
      <TabBar
        key={pathname}
        tabs={menu.map(({ path, icon, label }) => ({
          key: path,
          icon,
          label,
          wrap: (children) => (
            <NavLink to={path} end={path === '/'}>
              {children}
            </NavLink>
          ),
        }))}
        extra={logoutButton}
      />
    </>
  )
}

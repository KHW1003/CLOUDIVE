/** 시안을 넘겨 보는 화면 (개발할 때만). 이름과 숫자는 모두 지어낸 것이다 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useNavigate } from 'react-router'
import { Frame } from '@/app/Frame'
import { menuFor, startsGroup } from '@/app/menu'
import { TabBar } from '@/app/TabBar'
import { Brand, Icon } from '@/components/Icon'
import { hideToast, showToast } from '@/components/toastStore'
import { Bell } from '@/features/notices/Bell'
import type { Role } from '@/lib/codes'
import { monthDayWeek } from '@/lib/format'
import { look } from '@/lib/look'
import './demo.css'
import { DemoView, type Act } from './DemoView'
import { unreadOf } from './lists'
import { begin, goScene, open, PEOPLE, SCENES, VIEW_AT, type View } from './story'

/** 앞의 장면은 줄에 이어서 놓고, 나머지 화면은 고르는 칸에 모은다 */
const STORY = 10

const sceneInUrl = () => {
  const scene = Number(location.hash.slice(1)) - 1
  return SCENES[scene] ? scene : 0
}

/** 고른 메뉴나 장면이 줄의 가운데에 오게 한다 */
function centerCurrent(line: HTMLElement | null) {
  const current = line?.querySelector<HTMLElement>('[aria-current]')
  if (!line || !current) return
  line.scrollLeft =
    current.offsetLeft - line.offsetLeft - (line.clientWidth - current.offsetWidth) / 2
}

function ThemeButton() {
  const dark = useSyncExternalStore(look.subscribe, () => look.read().theme) === 'dark'
  const change = () => {
    document.documentElement.dataset.theme = dark ? 'light' : 'dark'
  }
  return (
    <button
      type="button"
      className="theme"
      id="theme"
      role="switch"
      aria-checked={dark}
      onClick={change}
    >
      {dark ? '밝게 보기' : '어둡게 보기'}
    </button>
  )
}

export function DemoPage() {
  const [story, setStory] = useState(() => begin(sceneInUrl()))
  const navigate = useNavigate()
  const scenes = useRef<HTMLOListElement>(null)
  const { role, view, scene, visit, day, status } = story
  const person = PEOPLE[role]
  const menu = menuFor(role)
  // 상세 화면은 목록의 메뉴를 따른다
  const current = view === 'case' ? 'cases' : view === 'request' ? 'requests' : view

  const act: Act = (change, toast) => {
    const next = change(story)
    setStory(next)
    if (next.scene !== scene) void navigate(`#${next.scene + 1}`)
    if (toast) showToast(toast)
  }

  const jump = (to: number) => {
    hideToast()
    act((now) => goScene(now, to))
  }

  const go = (to: View) => act((now) => open(now, to))
  const link = (path: string, children: ReactNode) => (
    <button
      type="button"
      aria-current={VIEW_AT[path] === current ? 'page' : undefined}
      onClick={() => go(VIEW_AT[path]!)}
    >
      {children}
      {((path === '/approvals' && status === 'approval_wait') ||
        (path === '/inbox' && status === 'delivered')) && <em>1</em>}
    </button>
  )
  const screen = <DemoView key={visit} story={story} act={act} />

  // 뒤로 가기를 누르면 앞 장면으로 간다
  useEffect(() => {
    const back = () => {
      hideToast()
      setStory((now) => goScene(now, sceneInUrl()))
    }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [])

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    centerCurrent(scenes.current)
    centerCurrent(document.querySelector('.menu'))
  }, [visit])

  return (
    <>
      <nav className="journey" aria-label="저니 장면">
        <ol ref={scenes}>
          {SCENES.slice(0, STORY).map((item, i) => (
            <li key={item.name}>
              <button
                type="button"
                aria-current={i === scene ? 'step' : undefined}
                onClick={() => jump(i)}
              >
                <i>{i + 1}</i>
                {item.name}
              </button>
            </li>
          ))}
        </ol>
        <select
          aria-label="다른 화면"
          value={scene < STORY ? '' : scene}
          onChange={(event) => jump(Number(event.target.value))}
        >
          <option value="" disabled>
            다른 화면 {SCENES.length - STORY}개
          </option>
          {SCENES.slice(STORY).map((item, i) => (
            <option key={item.name} value={i + STORY}>
              {i + STORY + 1} {item.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          id="nextScene"
          disabled={scene === SCENES.length - 1}
          onClick={() => jump(scene + 1)}
        >
          다음 장면
        </button>
      </nav>
      {view === 'login' ? (
        screen
      ) : (
        <>
          <Frame
            logo={
              <a
                className="logo"
                href="#1"
                onClick={(event) => {
                  event.preventDefault()
                  jump(0)
                }}
              >
                <Brand />
              </a>
            }
            menu={menu
              .filter(({ path }) => path !== '/settings')
              .map(({ path, label, icon }, i, shown) => (
                <span key={path} className={startsGroup(shown, i) ? 'apart' : undefined}>
                  {link(
                    path,
                    <>
                      <Icon name={icon} />
                      {label}
                    </>,
                  )}
                </span>
              ))}
            basis={`가상 데이터, ${monthDayWeek(day)} 기준`}
            tools={
              <>
                <button
                  type="button"
                  className="theme bell"
                  aria-current={view === 'notices' ? 'page' : undefined}
                  onClick={() => go('notices')}
                >
                  <Bell unread={unreadOf(story)} />
                </button>
                <button type="button" className="theme gear" onClick={() => go('settings')}>
                  <Icon name="settings" />
                  설정
                </button>
                <ThemeButton />
              </>
            }
            person={{
              ...person,
              list: (
                <>
                  <p>다른 출입증으로 보기</p>
                  {(Object.keys(PEOPLE) as Role[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={key === role}
                      onClick={(event) => {
                        event.currentTarget.closest('details')!.open = false
                        act((now) => open(now, 'home', key))
                      }}
                    >
                      <b>{PEOPLE[key].name}</b> {PEOPLE[key].role}
                    </button>
                  ))}
                </>
              ),
            }}
          >
            {screen}
          </Frame>
          <TabBar
            key={visit}
            tabs={menu.map(({ path, icon, label }) => ({
              key: path,
              icon,
              label,
              wrap: (children) => link(path, children),
            }))}
          />
        </>
      )}
    </>
  )
}

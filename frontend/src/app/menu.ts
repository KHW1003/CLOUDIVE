import type { IconName } from '@/components/Icon'
import type { Role } from '@/lib/codes'

export type MenuItem = { path: string; label: string; icon: IconName; roles: Role[]; group: number }

const ALL: Role[] = ['writer', 'approver', 'receiver', 'admin']

/** 기능 명세서 3장의 표. 메뉴를 숨기는 것과 별개로 권한은 서버가 API 마다 확인한다 */
export const MENU: MenuItem[] = [
  { path: '/', label: '홈', icon: 'home', roles: ALL, group: 1 },
  { path: '/approvals', label: '승인함', icon: 'stamp', roles: ['approver'], group: 1 },
  { path: '/inbox', label: '받은 요청서', icon: 'file', roles: ['receiver'], group: 1 },
  { path: '/cases', label: '건 목록', icon: 'list', roles: ['writer', 'approver', 'admin'], group: 1 },
  { path: '/requests', label: '요청서', icon: 'file', roles: ['writer', 'approver', 'admin'], group: 1 },
  { path: '/costs', label: '비용 조회', icon: 'chart', roles: ALL, group: 2 },
  { path: '/tags', label: '태그 현황', icon: 'tag', roles: ['writer', 'admin'], group: 2 },
  { path: '/reports', label: '월간 보고서', icon: 'report', roles: ALL, group: 2 },
  { path: '/data', label: '데이터 관리', icon: 'table', roles: ['admin'], group: 3 },
  { path: '/llm-calls', label: 'AI 호출 기록', icon: 'clock', roles: ['admin'], group: 3 },
  { path: '/settings', label: '설정', icon: 'settings', roles: ALL, group: 4 },
]

export const menuFor = (role: Role) => MENU.filter((item) => item.roles.includes(role))

/** 앞의 메뉴와 묶음이 다르면 사이에 가는 줄을 긋는다 */
export const startsGroup = (menu: MenuItem[], i: number) => i > 0 && menu[i - 1]!.group !== menu[i]!.group

/** 상세 화면은 목록의 메뉴를 따른다. 예: /cases/12 → 건 목록 */
export const menuAt = (pathname: string) =>
  MENU.find(({ path }) => pathname === path || (path !== '/' && pathname.startsWith(`${path}/`)))

import type { Grade } from '@/lib/codes'

export type RoomKind = 'list' | 'case' | 'tags' | 'request' | 'requests'

/** 모니터 한 대. 평소와 최근 7일을 막대 두 개로 그린다. 안 쓰는 곳은 등급이 null */
export type RoomCase = { id: string; grade: Grade | null; usual: number; recent: number }
/** 우편함 한 칸 */
export type RoomMail = { id: string; late: boolean; closed: boolean }

export type RoomData = {
  /** 관제실은 앞의 다섯 건, 우편실은 넘긴 만큼 */
  items?: (RoomCase | RoomMail)[]
  /** 지금 보고 있는 항목 */
  pick?: string
  /** 서버실: 건의 등급과, 켜 둔 서버가 늘었는지 */
  grade?: Grade | null
  grown?: boolean
  /** 창고: 상자에 팀을 붙였는지 */
  assigned?: boolean
  /** 사무실: 쓰는 중, 승인을 기다림, 전달함, 끝남 */
  workflow?: 'draft' | 'approval' | 'sent' | 'finished'
}

export type Room = { update(data: RoomData): void; destroy(): void }

export function createRoom(
  slot: HTMLElement,
  kind: RoomKind,
  start: RoomData,
  on?: { onPick?: (id: string) => void; onHover?: (id: string | null) => void },
): Room

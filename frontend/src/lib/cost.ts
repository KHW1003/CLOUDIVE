/** 여러 화면이 함께 쓰는 비용의 모양 */
import { NO_TEAM, type Grade } from './codes'

/** 비용을 재는 한 곳: 프로젝트와 서비스 */
export type Place = {
  project: string
  service: string
  /** 확인 부서 이름. 서버가 준 그대로 쓴다. 예: 결제팀. 팀 태그가 없으면 null */
  team: string | null
  /** 서버가 있는 리전 코드. 데이터에 없으면 비워 둔다 */
  regions?: string[]
}

/** 최근 7일과, 견주는 값인 지난 4주 평균 */
export type Measure = { recent: number; average: number; change: number; rate: number }

export type Finding = Place & Measure & { share: number; grade: Grade }

export type DayCost = { date: string; cost: number }

export const teamName = (team: string | null) => team || NO_TEAM

/** 등급을 그림과 줄의 색 이름으로 바꾼다. 색은 경고에만 쓴다 */
export const tone = (grade: Grade | null) => (grade === 'warning' ? 'alert' : (grade ?? 'calm'))

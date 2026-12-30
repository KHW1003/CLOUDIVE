import type { Grade } from '@/lib/codes'
import type { Node3D, Paint, Shape } from './three.js'

/** 다 쓴 뒤 지울 모양과 재료 */
export type Resources = { geometries: Set<Shape>; materials: Set<Paint> }
/** 높이의 단위는 터의 반 변이다. h 는 지금, base 는 평소, limit 는 투명한 상자의 높이 */
type Place = { service: string; h: number; base: number; limit: number; grade: Grade | null }

export function raise(resources: Resources, place: Place, index: number, dark: boolean): Node3D

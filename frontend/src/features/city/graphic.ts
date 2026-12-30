/** 도시 그래픽의 세 강도(F-14-05). 약함은 층을 쌓은 도면, 중간은 면으로 지은 건물, 강함은 3D 로 그린 데이터 센터다.
    건물만 바뀌고 자리, 높이, 이름표, 누르기는 엔진의 것을 그대로 쓴다 */
import { look, type Graphic } from '@/lib/look'
import { drawBuilding, drawEdges, fade, VEIL, type Palette, type Pen, type Standing, type View } from './draw'
import { drawMiddle, edgeMiddle, fadeMiddle } from './middle'
import type { Sprites } from './strong'

/** onReady 는 3D 를 다 불러와서 다시 그려야 할 때 부른다 */
export function createGraphic(onReady: () => void) {
  let level: Graphic = 'weak'
  let sprites: Sprites | null = null
  let loading = false
  /** 3D 를 쓸 수 없는 브라우저나 그림이 끊긴 뒤에는 중간으로 그린다 */
  let broken = false
  let closed = false
  let dark = false
  let air = 0
  /** 건물 한 채를 먼저 그려 두는 장. 면끼리 겹쳐 비치지 않게 한 채를 통째로 옅게 옮긴다 */
  const sheet = document.createElement('canvas')
  const sheetPen = sheet.getContext('2d')

  const release = () => {
    sprites?.destroy()
    sprites = null
  }
  // 3D 는 강함을 골랐을 때만 불러온다
  async function load() {
    loading = true
    try {
      const { createSprites } = await import('./strong')
      if (!closed && level === 'strong') sprites = createSprites()
      broken = !closed && level === 'strong' && !sprites
    } catch {
      broken = true
    }
    loading = false
    if (!closed) onReady()
  }

  function whole(pen: Pen, palette: Palette, building: Standing, most: number, view: View, focus: boolean, dim: boolean) {
    if (level === 'weak') {
      drawBuilding(pen, palette, building, most, view, focus, 1 - air, dark)
      if (dim) fade(pen, palette, building)
    } else if (level === 'middle' || broken) {
      drawMiddle(pen, palette, building, most, view, focus, dark, 1 - air)
      if (dim) fadeMiddle(pen, palette, building)
    } else {
      sprites?.stamp(pen, palette, building.id, focus)
      if (dim) sprites?.fade(pen, palette, building.id)
    }
  }

  return {
    /** 건물을 그리기 바로 전에 한 번 부른다. moving 은 높이가 바뀌는 중인지,
        turning 은 도시가 도는 중인 정도(0~1). 1 이면 건물이 옅어지고 외곽선만 또렷하다 */
    prepare(standing: Standing[], most: number, view: View, dpr: number, moving: boolean, turning: number) {
      const now = look.read()
      air = turning
      dark = now.theme === 'dark'
      if (now.graphic !== level) {
        level = now.graphic
        broken = false
        if (level !== 'strong') release()
      }
      if (level !== 'strong' || broken || standing.length === 0) return
      if (!sprites) {
        if (!loading) void load()
      } else if (!sprites.draw(standing, most, view, dpr, dark, moving)) {
        release()
        broken = true
      }
    },
    /** dim 은 다른 팀을 볼 때 이 건물을 흐리게 할지 */
    draw(pen: Pen, palette: Palette, building: Standing, most: number, view: View, focus: boolean, dim: boolean) {
      if (air === 0 || !sheetPen) return whole(pen, palette, building, most, view, focus, dim)
      const { width, height } = pen.canvas
      if (sheet.width !== width || sheet.height !== height) {
        sheet.width = width
        sheet.height = height
      }
      // 건물이 차지한 자리만 지우고 옮긴다. 3D 는 옆으로 조금 더 넓다
      const now = pen.getTransform()
      const { base, box } = building
      const room = (base[1].x - base[3].x) * 0.5 + 12
      const left = Math.max(0, Math.floor((base[3].x - room) * now.a))
      const top = Math.max(0, Math.floor((box[0].y - room) * now.d))
      const w = Math.min(width, Math.ceil((base[1].x + room) * now.a)) - left
      const h = Math.min(height, Math.ceil((base[2].y + room) * now.d)) - top
      if (w <= 0 || h <= 0) return
      const clean = () => {
        sheetPen.setTransform(1, 0, 0, 1, 0, 0)
        sheetPen.clearRect(left, top, w, h)
        sheetPen.setTransform(now)
        sheetPen.lineJoin = sheetPen.lineCap = 'round'
      }
      const move = (opacity: number) => {
        pen.save()
        pen.setTransform(1, 0, 0, 1, 0, 0)
        pen.globalAlpha = opacity
        pen.drawImage(sheet, left, top, w, h, left, top, w, h)
        pen.restore()
      }
      clean()
      whole(sheetPen, palette, building, most, view, focus, dim)
      move(1 - (1 - VEIL) * air)
      const sharp = air * (dim ? 0.35 : 1)
      if (level === 'weak') drawEdges(pen, palette, building, most, view, focus, sharp)
      else if (level === 'middle' || broken) edgeMiddle(pen, palette, building, focus, sharp)
      else if (sprites) {
        clean()
        sprites.rim(sheetPen, palette, building.id, focus)
        move(sharp)
      }
    },
    destroy() {
      closed = true
      release()
    },
  }
}

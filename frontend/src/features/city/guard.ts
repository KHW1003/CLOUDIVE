/** 두 바퀴를 탄 경비원. 3D 로 작게 그린 그림을 도시 위에 옮겨 놓는다 */
import type { Node3D, Paint, Shape } from './three.js'
import THREE from './three.js'
import type { Guard } from './patrol'
import { GUARD } from './size'

/** 밝은 화면과 어두운 화면의 색 */
const COLORS = {
  skin: [0xf3ece6, 0xf3ece6],
  coat: [0x2b2c30, 0x5b5d63],
  trim: [0x111213, 0x1b1c1e],
  boot: [0x161718, 0x3a3a40],
  ink: [0x161718, 0x161718],
  white: [0xffffff, 0xffffff],
  lamp: [0xffe9b0, 0xffe9b0],
  metal: [0xc9ccc6, 0x9da09b],
} as const
type Color = keyof typeof COLORS

const { PI, sin, abs, max } = Math
const WHEEL = 25
/** 한 칸을 가는 동안 바퀴가 도는 각도 */
const ROLL = 354 / WHEEL

export function createGuard(tilt: number) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!context) return null
  const renderer = new THREE.Renderer({ canvas, context, alpha: true, antialias: true })
  const scene = new THREE.Scene()
  const { width, height, foot } = GUARD
  const camera = new THREE.Camera(-width / 2, width / 2, height - foot, -foot, 1, 2000)
  camera.position.z = 1000

  const paints = new Map<Color, Paint>()
  const shapes: Shape[] = []
  const paint = (color: Color) => {
    const made = paints.get(color) ?? new THREE.Material({ color: COLORS[color][0] })
    paints.set(color, made)
    return made
  }
  const group = (parent: Node3D, x = 0, y = 0, z = 0) => {
    const made = new THREE.Group()
    made.position.set(x, y, z)
    parent.add(made)
    return made
  }
  const part = (parent: Node3D, shape: Shape, color: Color, x: number, y: number, z: number) => {
    const made = new THREE.Mesh(shape, paint(color))
    made.position.set(x, y, z)
    parent.add(made)
    shapes.push(shape)
    return made
  }
  type Place = [x: number, y: number, z: number]
  const ball = (parent: Node3D, color: Color, at: Place, size: Place) => {
    const made = part(parent, new THREE.Sphere(1, 40, 24), color, ...at)
    made.scale.set(...size)
    return made
  }
  const tube = (parent: Node3D, color: Color, at: Place, size: Place, flat = 1) => {
    const made = part(parent, new THREE.Cylinder(...size, 40), color, ...at)
    made.scale.z = flat
    return made
  }
  const pill = (parent: Node3D, color: Color, at: Place, radius: number, length: number) =>
    part(parent, new THREE.Capsule(radius, length, 8, 20), color, ...at)
  const turned = (parent: Node3D, flat: number, line: [number, number][]) => {
    const points = line.map(([x, y]) => new THREE.Point(x, y))
    part(parent, new THREE.Lathe(points, 48), 'coat', 0, 0, 0).scale.z = flat
  }

  scene.add(new THREE.SkyLight(0xfffbf4, 0xe9e2d8, 2.3))
  for (const [strength, x, y, z] of [[1.7, -4, 7, 5], [3, 4, 3, -4]] as const) {
    const light = new THREE.SunLight(0xfffaf2, strength)
    light.position.set(x, y, z)
    scene.add(light)
  }

  // 위에서 내려다보게 앞으로 기울인 받침 위에 세운다
  const stand = group(scene)
  stand.rotation.x = tilt
  const whole = group(stand)

  // 순찰용 두 바퀴: 바퀴, 발판, 손잡이
  const box = (parent: Node3D, color: Color, at: Place, size: Place) => {
    const made = part(parent, new THREE.Box(), color, ...at)
    made.scale.set(...size)
    return made
  }
  const wheels = [-1, 1].map((side) => {
    const wheel = group(whole, side * 45, WHEEL, 0)
    const turned = group(wheel)
    turned.rotation.z = PI / 2
    tube(turned, 'boot', [0, 0, 0], [WHEEL, WHEEL, 13])
    tube(turned, 'metal', [0, 0, 0], [WHEEL * 0.62, WHEEL * 0.62, 15])
    for (const turn of [0, PI / 3, -PI / 3]) {
      box(wheel, 'trim', [0, 0, 0], [16.5, WHEEL * 1.2, 4]).rotation.x = turn
    }
    return wheel
  })
  box(whole, 'trim', [0, WHEEL, 2], [76, 9, 46])
  box(whole, 'metal', [0, WHEEL + 5, 2], [58, 3, 42])
  const post = group(whole, 0, WHEEL + 4, 24)
  post.rotation.x = 0.2
  tube(post, 'metal', [0, 34, 0], [3.6, 4.6, 70])
  box(post, 'white', [0, 34, 5], [30, 34, 5])
  box(post, 'trim', [0, 47, 6], [30, 7, 5])
  ball(post, 'lamp', [0, 32, 8], [7, 7, 4])
  const bar = tube(post, 'trim', [0, 70, 0], [4.4, 4.4, 84])
  bar.rotation.z = PI / 2

  const rider = group(whole, 0, WHEEL + 6, -4)
  const body = group(rider)
  turned(body, 0.79, [[0, 31], [26, 31], [32, 33], [35, 37], [36, 44], [34, 75], [32, 87], [28, 94], [19, 99], [0, 100]])
  tube(body, 'trim', [0, 49, 0], [35.7, 36.6, 8], 0.795)
  ball(body, 'white', [0, 85, 26], [6, 6, 4])
  tube(body, 'white', [0, 72, 27], [3, 7, 18], 0.5)
  tube(body, 'white', [0, 60, 27], [7, 0, 6], 0.5)

  const head = group(rider, 0, 137, 0)
  ball(head, 'skin', [0, 0, 0], [52, 44, 45])
  turned(head, 0.84, [[0, 19], [50, 19], [53, 21], [58, 41], [58, 47], [56, 52], [51, 56], [42, 59], [24, 62], [0, 63]])
  tube(head, 'trim', [0, 24, 0], [56, 54, 10], 0.855)
  ball(head, 'trim', [0, 19, 31], [51, 4.6, 27])
  ball(head, 'white', [0, 40, 48], [12, 12, 3])
  const badge = group(head, 0, 40, 51.4)
  badge.rotation.z = PI / 4
  part(badge, new THREE.Torus(3.1, 1.15, 12, 32), 'ink', -4.2, 0, 0)
  for (const [x, y, wide, tall] of [[3.4, 0, 8.6, 2.1], [3.4, -2, 2, 3.4], [6.7, -2.5, 2, 4.6]] as const) {
    part(badge, new THREE.Box(), 'ink', x, y, 0).scale.set(wide, tall, 1.5)
  }

  const eyes: Node3D[] = []
  for (const side of [-1, 1]) {
    const leg = group(rider, side * 18, 36, 0)
    pill(leg, 'coat', [0, -10, 0], 13, 19)
    ball(leg, 'boot', [side, -25, 6], [17, 11, 23])
    eyes.push(ball(head, 'ink', [side * 14, -7, 42.6], [3.8, 7.1, 2.6]))
    const brow = pill(head, 'ink', [side * 15, 7, 42.8], 2.25, 11)
    brow.rotation.set(0, side * 0.24, side * 0.18 - PI / 2)
  }

  const leftArm = group(rider)
  leftArm.scale.x = -1
  pill(leftArm, 'coat', [-3, -19, 4], 11, 20).rotation.z = 0.26
  ball(leftArm, 'skin', [3, -38, 12], [11, 11, 11])
  const rightArm = pill(rider, 'coat', [0, 0, 0], 11, 20)
  const hand = ball(rider, 'skin', [0, 0, 0], [11, 11, 11])
  const lamp = group(rider)
  lamp.rotation.x = PI / 2
  tube(lamp, 'trim', [0, 4, 0], [10, 10, 38])
  tube(lamp, 'coat', [0, 26, 0], [14, 12, 15])
  tube(lamp, 'lamp', [0, 34, 0], [12, 12, 3])

  return {
    canvas,
    setDark(dark: boolean) {
      for (const [color, made] of paints) made.color.setHex(COLORS[color][dark ? 1 : 0])
    },
    setSize(pixels: number) {
      renderer.setSize(Math.round(pixels), Math.round((pixels * height) / width), false)
    },
    /** time 은 초. 숨 쉬고 눈을 깜박이는 데 쓴다 */
    draw({ angle, rolled, pace, light, lean }: Guard, time: number) {
      // 달릴 때는 잔잔하게 떨리고, 서 있을 때는 숨을 쉰다
      const bob = sin(time * 1.9) * 1.1 * (1 - pace) + sin(rolled * 9) * 1.2 * pace
      const blink = max(0, 1 - abs((time % 4.13) - 3.18) / 0.095)
      for (const eye of eyes) eye.scale.y = 7.1 * (1 - 0.96 * blink)
      for (const wheel of wheels) wheel.rotation.x = (rolled * ROLL) % (PI * 2)

      whole.rotation.set(lean, angle, 0)
      body.position.y = bob
      body.rotation.y = 0.18 * light
      head.position.y = 137 + bob
      head.rotation.y = light * (0.12 + 0.18 * sin(time * 2.1))
      head.rotation.x = light * (-0.06 + 0.1 * sin(time * 1.3)) - lean * 0.6
      leftArm.position.set(-41, 85 + bob, 0)
      leftArm.rotation.x = -0.98

      // 달릴 때는 손잡이를 잡고, 살펴볼 때는 손전등을 앞으로 내민다
      const x = 37 + 5 * light
      const y = 71 + 9 * light + bob
      const z = 40 + 6 * light
      const long = Math.hypot(x - 32, y - 85 - bob, z - 8)
      rightArm.position.set((32 + x) / 2, (85 + y + bob) / 2, (8 + z) / 2)
      rightArm.rotation.x = -PI / 2 + Math.atan2(85 + bob - y, z - 8)
      rightArm.scale.y = max(0.6, long / 39)
      hand.position.set(x, y, z)
      lamp.position.set(x, y, z + 4)
      lamp.scale.setScalar(max(0.01, light))
      lamp.visible = light > 0.02

      renderer.render(scene, camera)
      return canvas
    },
    destroy() {
      for (const shape of shapes) shape.dispose()
      for (const made of paints.values()) made.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
export type GuardModel = NonNullable<ReturnType<typeof createGuard>>

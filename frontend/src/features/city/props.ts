/** 도시의 소품: 경비원과 같은 3D 장난감 모양으로 만든 나무, 수풀, 꽃, 의자, 가로등과 납작한 잔디판.
    작은 그림으로 구워 두고 도시 위에 옮겨 놓는다. 빨강과 노랑은 알림 색이라 쓰지 않는다 */
import THREE from './three.js'
import { TILT, type Fit, type Point, type Standing, type View } from './draw'
import type { Cell, Land } from './plan'

const COLORS = {
  leaf: [0x8fb573, 0x5f8252], leafDeep: [0x73a05f, 0x4c7046], leafSoft: [0xacca8a, 0x769a62],
  pine: [0x5f9070, 0x43694f], pineDeep: [0x4f7d61, 0x385a45], grass: [0x88b36a, 0x5e8450],
  trunk: [0x8a705a, 0x6f5b4b], wood: [0xb79b7e, 0x8b7560], stone: [0xc4c7bf, 0x7f837b], stoneDeep: [0xa9ada4, 0x686c65],
  white: [0xffffff, 0xe9ebe2], cream: [0xffedc0, 0xffedc0], dark: [0x2b2c30, 0x5b5d63],
  duck: [0xfbfaf4, 0xe6e6dd], wing: [0xe3e2d8, 0xc4c5bb], drake: [0xb9aa98, 0x978b7c], mallard: [0x4f7d61, 0x4b7a5d], beak: [0xe9a66c, 0xd99a64], chick: [0xf6e6b4, 0xe5d6a6], eye: [0x161718, 0x161718],
} as const
type Color = keyof typeof COLORS
/** 그림 한 장이 담는 크기(경비원의 키가 200). foot 은 발밑 여백 */
const W = 300, H = 380, FOOT = 70
const TURNS = 36, TAU = Math.PI * 2
/** 시드가 같으면 언제나 같은 자리에 같은 소품이 놓인다 */
const chance = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x) }

type Kind = 'round' | 'pine' | 'tall' | 'bush' | 'tuft' | 'flowers' | 'rock' | 'bench' | 'lamp' | 'reeds' | 'stump' | 'duck' | 'drake' | 'chick'
const SHADOW: Record<Kind, number> = { round: 74, pine: 66, tall: 46, bush: 56, tuft: 20, flowers: 24, rock: 34, bench: 60, lamp: 20, reeds: 22, stump: 30, duck: 0, drake: 0, chick: 0 }
type Prop = { kind: Kind; at: Cell; size: number; spin: number; team?: string | null; screen: Point }
/** a, b 는 두 방향의 반지름, square 가 클수록 네모에 가깝고 wave 가 클수록 울퉁불퉁하다 */
type Blob = { at: Cell; a: number; b: number; seed: number; square: number; wave: number }
type Lawn = Blob & { look: 'mow' | 'cross' | 'meadow' | 'clover'; tone: number; team?: string | null }
type Duck = { kind: 'duck' | 'drake' | 'chick'; size: number; pace: number; from: number; far: number }
type Pond = Blob & { ducks: Duck[] }
/** 오리는 연못을 천천히 돌고, 가운데로 조금씩 들락거린다 */
const paddle = (pond: Pond, duck: Duck, time: number): Cell =>
  rim(
    pond,
    duck.from + duck.pace * time + 0.35 * Math.sin(time * 0.45),
    Math.max(0.25, Math.min(0.75, duck.far + 0.07 * Math.sin(time * 0.31 + duck.from))),
  )

/** 땅 위의 둥근 모양. 씨앗마다 다르게 생긴다 */
const rim = ({ at, a, b, seed, square, wave }: Blob, way: number, part = 1): Cell => {
  const [c, z] = [Math.cos(way), Math.sin(way)]
  const base = (Math.abs(c) ** square + Math.abs(z) ** square) ** (-1 / square)
  const far = base * part * (1 + wave * (0.55 * Math.cos(2 * way + seed) + 0.4 * Math.cos(3 * way + seed * 2.3) + 0.2 * Math.cos(5 * way + seed * 4.1)))
  return { i: at.i + c * a * far, j: at.j + z * b * far }
}

function createToys() {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true })
  if (!context) return null
  const renderer = new THREE.Renderer({ canvas, context, alpha: true, antialias: true })
  const scene = new THREE.Scene()
  const camera = new THREE.Camera(-W / 2, W / 2, H - FOOT, -FOOT, 1, 2000)
  camera.position.z = 1000
  scene.add(new THREE.SkyLight(0xfffbf4, 0xd9dccb, 2.2))
  for (const [strength, x, y, z] of [[1.75, -4, 7, 5], [2.2, 4, 3, -4]] as const) {
    const light = new THREE.SunLight(0xfffaf2, strength)
    light.position.set(x, y, z)
    scene.add(light)
  }
  const stand = new THREE.Group()
  stand.rotation.x = TILT
  scene.add(stand)

  const paints = new Map<Color, InstanceType<typeof THREE.Material>>()
  const paint = (color: Color) => {
    const made = paints.get(color) ?? new THREE.Material({ color: COLORS[color][0] })
    paints.set(color, made)
    return made
  }
  type Three = [number, number, number]
  type Node = InstanceType<typeof THREE.Group>
  const part = (to: Node, shape: ConstructorParameters<typeof THREE.Mesh>[0], color: Color, at: Three, size?: Three) => {
    const made = new THREE.Mesh(shape, paint(color))
    made.position.set(...at)
    if (size) made.scale.set(...size)
    to.add(made)
    return made
  }
  const sphere = new THREE.Sphere(1, 32, 20), cube = new THREE.Box()
  const ball = (to: Node, color: Color, at: Three, size: Three) => part(to, sphere, color, at, size)
  const box = (to: Node, color: Color, at: Three, size: Three) => part(to, cube, color, at, size)
  const tube = (to: Node, color: Color, at: Three, top: number, bottom: number, tall: number) => part(to, new THREE.Cylinder(top, bottom, tall, 28), color, at)
  const lathe = (to: Node, color: Color, y: number, line: [number, number][]) => part(to, new THREE.Lathe(line.map(([x, z]) => new THREE.Point(x, z)), 40), color, [0, y, 0])
  const trunk = (to: Node, tall: number, wide: number) => {
    lathe(to, 'trunk', 0, [[0, 0], [wide * 1.75, 0], [wide * 1.25, 7], [wide, 20], [wide * 0.82, tall], [0, tall]])
  }
  /** 잎 사이의 작은 흰 꽃 */
  const blossom = (to: Node, spots: Three[], size: number) => spots.forEach((at) => ball(to, 'white', at, [size, size, size]))
  const blades = (to: Node, count: number, tall: number, far: number) => {
    for (let n = 0; n < count; n++) {
      const way = (n / count) * TAU, long = tall * (0.7 + chance(n + count) * 0.45)
      const root = new THREE.Group()
      root.position.set(Math.sin(way) * far * 0.35, 0, Math.cos(way) * far * 0.35)
      root.rotation.set(Math.cos(way) * 0.42, 0, -Math.sin(way) * 0.42)
      part(root, new THREE.Cylinder(0.6, 5.2, long, 10), n % 3 === 0 ? 'leafSoft' : 'grass', [0, long / 2, 0])
      to.add(root)
    }
  }

  const make = {
    round(to: Node) {
      trunk(to, 104, 12)
      const branch = part(to, new THREE.Capsule(5, 34, 6, 14), 'trunk', [17, 88, 4])
      branch.rotation.z = -0.8
      ball(to, 'leafDeep', [0, 140, 0], [66, 50, 64])
      ball(to, 'leaf', [-26, 164, 12], [48, 44, 46])
      ball(to, 'leaf', [32, 160, -8], [44, 41, 44])
      ball(to, 'leaf', [4, 158, 34], [42, 38, 34])
      ball(to, 'leafSoft', [-4, 197, 2], [42, 35, 40])
      blossom(to, [[-52, 180, 42], [-6, 178, 64], [44, 176, 26], [22, 214, 28], [-34, 210, 14], [58, 142, 26], [-22, 140, 58], [16, 196, -38], [-44, 176, -28], [50, 180, -34]], 5.4)
    },
    pine(to: Node) {
      trunk(to, 60, 11)
      const skirt = (y: number, wide: number, tall: number, color: Color) =>
        lathe(to, color, y, [[0, 6], [wide * 0.78, 1], [wide * 0.96, 3], [wide, 10], [wide * 0.92, 18], [wide * 0.5, tall * 0.6], [wide * 0.13, tall * 0.96], [0, tall]])
      skirt(38, 62, 100, 'pineDeep')
      skirt(94, 50, 88, 'pine')
      skirt(146, 37, 80, 'pine')
      ball(to, 'leafSoft', [0, 226, 0], [7, 8, 7])
    },
    tall(to: Node) {
      trunk(to, 50, 9)
      ball(to, 'leafDeep', [0, 108, 0], [40, 66, 40])
      ball(to, 'leaf', [-3, 142, 5], [36, 68, 35])
      ball(to, 'leafSoft', [-6, 178, 7], [23, 38, 23])
    },
    bush(to: Node) {
      ball(to, 'leafDeep', [24, 20, -6], [34, 27, 31])
      ball(to, 'leaf', [-22, 24, 2], [37, 32, 34])
      ball(to, 'leafSoft', [4, 33, 14], [30, 26, 26])
      blossom(to, [[-40, 40, 20], [-14, 54, 14], [12, 56, 26], [36, 40, 14], [-20, 32, 34], [28, 26, 24], [-34, 44, -14], [18, 46, -20]], 5)
    },
    tuft(to: Node) { blades(to, 7, 36, 26) },
    flowers(to: Node) {
      blades(to, 5, 24, 30)
      for (const [x, z, tall] of [[-13, 7, 38], [12, 11, 31], [4, -12, 46]] as const) {
        tube(to, 'grass', [x, tall / 2, z], 1.8, 2.4, tall)
        for (let n = 0; n < 5; n++) ball(to, 'white', [x + Math.sin((n / 5) * TAU) * 6.4, tall + 2, z + Math.cos((n / 5) * TAU) * 6.4], [5.2, 3.4, 5.2])
        ball(to, 'cream', [x, tall + 4.5, z], [4.4, 3.4, 4.4])
      }
    },
    rock(to: Node) {
      ball(to, 'stone', [-7, 11, 0], [28, 19, 23])
      ball(to, 'stoneDeep', [21, 7, 9], [16, 12, 14])
      ball(to, 'grass', [-14, 27, -2], [13, 4.5, 11])
    },
    bench(to: Node) {
      for (const x of [-38, 38]) {
        box(to, 'dark', [x, 13, 10], [6, 26, 6]); box(to, 'dark', [x, 28, -13], [6, 56, 6]); box(to, 'dark', [x, 25, -1], [6, 5, 30])
      }
      for (const z of [-7, 3, 13]) box(to, 'wood', [0, 30, z], [98, 5, 8])
      for (const y of [42, 54]) box(to, 'wood', [0, y, -10], [98, 9, 4])
    },
    lamp(to: Node) {
      lathe(to, 'dark', 0, [[0, 0], [13, 0], [13, 6], [7, 11], [4.6, 22], [3.8, 142], [9, 146], [9, 150], [0, 150]])
      ball(to, 'cream', [0, 164, 0], [15, 16, 15])
      lathe(to, 'dark', 172, [[0, 0], [18, 0], [17, 4], [7, 12], [3, 17], [0, 18]])
      tube(to, 'white', [0, 78, 0], 5.6, 5.6, 7)
    },
  }
  Object.assign(make, {
    reeds(to: Node) {
      blades(to, 6, 62, 20)
      for (const [x, z, tall] of [[-8, 4, 84], [7, -3, 100], [2, 10, 70]] as const) {
        tube(to, 'grass', [x, tall / 2, z], 1.6, 2.4, tall)
        part(to, new THREE.Capsule(4.6, 15, 6, 14), 'trunk', [x, tall, z])
      }
    },
    stump(to: Node) {
      lathe(to, 'trunk', 0, [[0, 0], [29, 0], [22, 7], [20, 27], [0, 27]])
      tube(to, 'wood', [0, 28, 0], 19, 19, 3); tube(to, 'trunk', [0, 29.4, 0], 11, 11, 1.4); tube(to, 'wood', [0, 30, 0], 8, 8, 1.4)
      ball(to, 'leafSoft', [16, 9, 14], [10, 7, 9])
    },
    ...Object.fromEntries((['duck', 'drake', 'chick'] as const).map((kind) => [kind, (to: Node) => {
      const [body, wing, head]: [Color, Color, Color] = kind === 'duck' ? ['duck', 'wing', 'duck'] : kind === 'drake' ? ['drake', 'wing', 'mallard'] : ['chick', 'chick', 'chick']
      ball(to, body, [0, 13, -3], [25, 19, 34])
      const tail = ball(to, body, [0, 24, -34], [10, 6, 14]); tail.rotation.x = 0.6
      for (const side of [-1, 1]) {
        const fold = ball(to, wing, [side * 22, 19, -7], [7, 11, 22]); fold.rotation.x = 0.18
        ball(to, 'eye', [side * 12.6, 54, 32], [2.9, 4.4, 2.9])
      }
      ball(to, head, [0, 34, 17], [12, 17, 12])
      if (kind === 'drake') ball(to, 'white', [0, 33, 17], [13.4, 3.4, 13.4])
      ball(to, head, [0, 51, 20], [19, 17.5, 18])
      ball(to, 'beak', [0, 47, 41], [9, 3.6, 10])
    }])),
  })
  const toys = {} as Record<Kind, Node>
  const makers = make as unknown as Record<Kind, (to: Node) => void>
  for (const kind of Object.keys(makers) as Kind[]) {
    const toy = new THREE.Group()
    makers[kind](toy)
    toy.visible = false
    stand.add(toy)
    toys[kind] = toy
  }

  // 그림을 큰 종이 한 장에 모은다. 조각마다 종이를 따로 두면 한 장면을 그릴 때마다 브라우저가 종이를 바꾸느라 끊긴다
  const baked = new Map<string, number>()
  const sheet = document.createElement('canvas'), sheetPen = sheet.getContext('2d')!
  const COLS = TURNS, rows = Object.keys(makers)
  // 다 구운 종이는 바뀌지 않는 그림으로 굳힌다. 그래야 그래픽카드에 한 번만 올라간다
  let still: ImageBitmap | null = null, freezing = 0, asked = false
  let budget = 0, wide = 0
  let disposed = false
  const melt = () => {
    // 그리는 쪽에서 먼저 떼어 내고 닫는다. 굳히는 중이던 그림도 무효로 한다
    const previous = still
    still = null
    asked = false
    freezing++
    previous?.close()
  }
  const freeze = () => {
    if (disposed || still || asked || !baked.size || !wide) return
    const turn = ++freezing
    asked = true
    createImageBitmap(sheet).then((made) => {
      if (disposed || turn !== freezing) {
        made.close()
        return
      }
      still = made
      asked = false
    }, () => {
      // 굳히기에 실패해도 원래 종이를 계속 쓰고 다음에 다시 시도한다
      if (turn === freezing) asked = false
    })
  }
  const fresh = () => {
    melt()
    baked.clear()
    if (!wide || disposed) return
    const w = canvas.width * COLS, h = canvas.height * rows.length
    if (sheet.width !== w || sheet.height !== h) {
      sheet.width = w
      sheet.height = h
    } else {
      sheetPen.clearRect(0, 0, w, h)
    }
  }
  return {
    setDark(dark: boolean) {
      for (const [color, made] of paints) made.color.setHex(COLORS[color][dark ? 1 : 0])
      fresh()
    },
    /** pixels 는 그림 한 장의 너비 */
    setSize(pixels: number) {
      const next = Math.max(24, Math.ceil(pixels))
      // 도는 동안 크기가 조금씩 달라져도 저장한 그림을 버리지 않는다. 커지거나 많이 작아질 때만 새로 굽는다
      if (wide && next <= wide && next > wide * 0.6) return
      wide = Math.ceil(next * 1.12)
      renderer.setSize(wide, Math.round((wide * H) / W), false)
      fresh()
    },
    /** 한 번 그릴 때 새로 굽는 그림의 수. 도는 동안 끊기지 않게 나눠 굽는다 */
    refill(count: number) { budget = count },
    /** 도시가 멈춰 있는 동안 지금 방향에서 가까운 것부터 미리 굽는다 */
    warm(kinds: Kind[], angle: number, count: number) {
      if (!wide || still || asked || disposed) return
      // 세 방향을 함께 굽기 때문에 각 방향의 양옆 여섯 칸이면 한 바퀴가 채워진다
      for (let near = 0; near <= TURNS / 6; near++) for (const side of near ? [near, -near] : [0]) for (const third of [0, 1, 2]) for (const kind of kinds) {
        const at = angle + (side / TURNS + third / 3) * TAU
        const step = ((Math.round((at / TAU) * TURNS) % TURNS) + TURNS) % TURNS
        if (baked.has(kind + step)) continue
        budget = 1
        this.picture(null, kind, at)
        if (--count <= 0) return
      }
      freeze()
    },
    destroy() {
      disposed = true
      melt()
      baked.clear()
      wide = 0
    },
    picture(pen: CanvasRenderingContext2D | null, kind: Kind, angle: number, left = 0, top = 0, width = 0, height = 0) {
      if (disposed || !wide) return
      const step = ((Math.round((angle / TAU) * TURNS) % TURNS) + TURNS) % TURNS, key = kind + step
      let found = baked.get(key)
      for (let n = 1; found === undefined && budget <= 0 && n <= TURNS / 2; n++) found = baked.get(kind + ((step + n) % TURNS)) ?? baked.get(kind + ((step - n + TURNS) % TURNS))
      const w = canvas.width, h = canvas.height, y = rows.indexOf(kind) * h
      if (found === undefined) {
        // 새 종이에 이 종류의 그림이 하나도 없으면 남은 횟수와 관계없이 먼저 굽는다
        budget = Math.max(0, budget - 1)
        const toy = toys[kind]
        toy.visible = true
        toy.rotation.set(0, (step / TURNS) * TAU, 0)
        try {
          renderer.render(scene, camera)
        } finally {
          toy.visible = false
        }
        if (still || asked) melt()
        sheetPen.drawImage(canvas, step * w, y)
        // 실제로 종이에 옮긴 칸만 사용할 수 있게 한다
        baked.set(key, step)
        found = step
      }
      // 옆 그림이 비치지 않게 가장자리 반 점은 뺀다
      if (pen) {
        const source = still ?? sheet
        pen.drawImage(source, found * w + 0.5, y + 0.5, w - 1, h - 1, left, top, width, height)
      }
    },
  }
}

export function createProps() {
  const toys = createToys()
  let paintedAt = 0
  let lawns: Lawn[] = [], ponds: Pond[] = [], props: Prop[] = [], homes = new Map<string, Cell>(), dark = false, unit = 0, slots: Prop[][] = []
  let heading = 0
  let warmKinds: Kind[] = []
  let flock: { pond: Pond; duck: Duck }[] = []
  let biggestDuck = 1
  let planned: Land | undefined
  let water = new Set<string>()
  const spotOf = (at: Cell, view: View) => view.on(at)
  const seen = (team: string | null | undefined, only: string | null | undefined) => (only === undefined || only === team ? 1 : 0.32)

  /** 화면에서 그 자리가 건물보다 앞인지: 보이는 두 면의 바깥이면 앞이다 */
  const isBehind = (at: Cell, building: Standing, view: View) => {
    const home = homes.get(building.id)
    if (!home) return false
    return (at.i - home.i) * (Math.sign(view.u.y) || 1) < 0.425 && (at.j - home.j) * (Math.sign(view.v.y) || 1) < 0.425
  }
  /** 지면은 한 칸을 100으로 잡아 미리 그린다. 회전할 때는 그림과 풀잎의 뿌리만 옮긴다 */
  type Sprout = { x: number; y: number; h: number; lean: number }
  type Terrain = { image: HTMLCanvasElement; sprouts: Sprout[]; dark: boolean }
  const terrain = new WeakMap<Blob, Terrain>()

  const bakeGround = (item: Lawn | Pond): Terrain => {
    const cached = terrain.get(item)
    if (cached && cached.dark === dark) return cached

    const a = item.a * 100, b = item.b * 100
    const local: Blob = { ...item, at: { i: 0, j: 0 }, a, b }
    const outside = 'look' in item && item.team === undefined
    const margin = outside ? 22 : 9
    const w = Math.ceil(a * 1.17 + margin), h = Math.ceil(b * 1.17 + margin)
    const image = document.createElement('canvas')
    image.width = w * 4
    image.height = h * 4
    const ink = image.getContext('2d')!
    ink.setTransform(2, 0, 0, 2, w * 2, h * 2)

    const sprouts: Sprout[] = []
    const seed = item.seed * 137.3 + item.at.i * 47.7 + item.at.j * 83.1
    let index = 0
    const roll = () => chance(seed + index++)
    const fill = (path: Path2D, color: string | CanvasGradient, opacity = 1) => {
      ink.globalAlpha = opacity
      ink.fillStyle = color
      ink.fill(path)
      ink.globalAlpha = 1
    }
    const dab = (path: Path2D, x: number, y: number, rx: number, ry: number, angle = 0) => {
      path.moveTo(x + Math.cos(angle) * rx, y + Math.sin(angle) * rx)
      path.ellipse(x, y, rx, ry, angle, 0, TAU)
      path.closePath()
    }
    const sprout = (x: number, y: number, size: number) => {
      const count = 2 + Math.floor(roll() * 3), lean = (roll() - 0.5) * 1.2
      for (let n = 0; n < count; n++) {
        const spread = (roll() - 0.5) * 3.2
        sprouts.push({
          x: x + spread, y: y + (roll() - 0.5) * 1.8,
          h: size * (0.55 + roll() * 0.65),
          lean: lean + spread * 0.69 + (roll() - 0.5) * 0.9,
        })
      }
    }

    if ('look' in item) {
      const tones = dark
        ? [
            ['#5b7254', '#50694a', '#435b41', '#829d77'],
            ['#677d5d', '#5c7350', '#4e6347', '#8a9f7c'],
            ['#557058', '#47634a', '#3c5540', '#78947a'],
            ['#6d7e60', '#637552', '#536548', '#91a082'],
          ] as const
        : [
            ['#d4e0c3', '#c8d8b2', '#b3c8a1', '#819b72'],
            ['#dee5ca', '#d3ddb8', '#becda6', '#91a579'],
            ['#c8dbbf', '#b9d0ae', '#a5bf9d', '#78966f'],
            ['#e3e7d0', '#dbe0c0', '#c8d0ae', '#96a37d'],
          ] as const
      const [sun, grass, shade, leaf] = tones[item.tone]!
      const light = dark ? '#a4b79a' : '#f1f3df'
      const small = Math.min(a, b)
      const softness = Math.min(outside ? 3.8 : 2.2, small * 0.095)
      const color = ink.createLinearGradient(-a * 0.65, -b, a * 0.72, b)
      color.addColorStop(0, sun)
      color.addColorStop(0.48, grass)
      color.addColorStop(1, shade)

      // 같은 윤곽을 조금씩 달리 겹쳐 옆면 없이 가장자리를 풀어 준다
      const edge = Array.from({ length: 80 }, (_, n) => {
        const t = n / 80 * TAU, p = rim(local, t)
        return {
          x: p.i, y: p.j, u: Math.cos(t), v: Math.sin(t),
          width: softness * (0.45 + roll() * 0.95),
          offset: softness * (roll() - 0.5) * 0.65,
        }
      })
      const contour = (part: number) => {
        const path = new Path2D()
        edge.forEach(({ x, y, u, v, width, offset }, n) => {
          const d = width * part + offset
          if (n) path.lineTo(x + u * d, y + v * d)
          else path.moveTo(x + u * d, y + v * d)
        })
        path.closePath()
        return path
      }

      // 가까이 마주 보는 바깥 잔디 사이에만 낮은 풀을 드문드문 남긴다
      if (outside) {
        const scattered = new Path2D()
        for (const other of lawns) {
          if (other === item || other.team !== undefined) continue
          const dx = other.at.i - item.at.i, dy = other.at.j - item.at.j
          const distance = Math.hypot(dx, dy)
          if (!distance || distance > Math.max(item.a, item.b) * 1.2 + Math.max(other.a, other.b) * 1.2 + 0.34) continue
          const p = rim(local, Math.atan2(dy / b, dx / a))
          const q = rim(other, Math.atan2(-dy / other.b, -dx / other.a))
          const gap = distance * 100 - Math.hypot(p.i, p.j) - Math.hypot(q.i - other.at.i, q.j - other.at.j) * 100
          if (gap <= 0 || gap > 32) continue
          const u = dx / distance, v = dy / distance
          for (let n = 0; n < 15; n++) {
            const along = roll() * (gap * 0.54 + 1.5), across = (roll() - 0.5) * 12
            dab(scattered, p.i + u * along - v * across, p.j + v * along + u * across,
              0.8 + roll() * 2.6, 0.5 + roll() * 1.5, Math.atan2(v, u) + roll() - 0.5)
          }
        }
        fill(scattered, grass, 0.34)
      }

      fill(contour(1.1), color, 0.17)
      fill(contour(0.55), color, 0.37)
      fill(contour(0), color, 0.73)
      fill(contour(-0.55), color)

      ink.save()
      ink.clip(contour(-0.2))
      const sunny = new Path2D(), cool = new Path2D()
      const tips = new Path2D(), blades = new Path2D()
      const flow = roll() * TAU
      const patches = Math.ceil(5 + a * b / 155)

      // 넓은 얼룩은 둥글게 겹치고 그 안에서만 풀결의 방향을 조금씩 맞춘다
      for (let n = 0; n < patches; n++) {
        const p = rim(local, roll() * TAU, Math.sqrt(roll()) * 0.98)
        const radius = Math.min(small, 43) * (0.13 + roll() * 0.22)
        const direction = flow + (roll() - 0.5) * 1.8
        const patch = roll() < 0.5 ? sunny : cool
        for (let k = 0; k < 4; k++) {
          const t = roll() * TAU, r = roll() * radius * 0.72
          dab(patch, p.i + Math.cos(t) * r, p.j + Math.sin(t) * r,
            radius * (0.48 + roll() * 0.65), radius * (0.3 + roll() * 0.45), direction)
        }
      }
      fill(cool, leaf, dark ? 0.1 : 0.105)
      fill(sunny, light, dark ? 0.085 : 0.23)

      const meadow = item.look === 'meadow', clover = item.look === 'clover'
      const clusters = Math.ceil(4 + a * b / (meadow ? 65 : 94))
      for (let n = 0; n < clusters; n++) {
        const p = rim(local, roll() * TAU, Math.sqrt(roll()) * 0.96)
        const direction = flow + Math.sin(p.i * 0.065 + p.j * 0.04) * 0.48
          + (roll() - 0.5) * (item.look === 'mow' ? 0.55 : 1.8)
        const count = 2 + Math.floor(roll() * 5)
        for (let k = 0; k < count; k++) {
          const x = p.i + (roll() - 0.5) * 6, y = p.j + (roll() - 0.5) * 5
          const path = roll() < 0.38 ? tips : blades
          const t = direction + (roll() - 0.5) * 0.8
          if (clover) {
            const r = 0.65 + roll() * 0.83
            dab(path, x, y, r, r * 0.72, t)
            if (roll() > 0.55) dab(path, x + Math.cos(t) * r, y + Math.sin(t) * r, r * 0.79, r * 0.62, t + 1)
          } else {
            const long = (meadow ? 1.1 : 1.5) + roll() * (item.look === 'mow' ? 2.5 : 1.5)
            dab(path, x, y, long, 0.28 + roll() * 0.42, t)
          }
        }
        if (meadow && roll() < 0.19) sprout(p.i, p.j, 2.1 + roll() * 1.6)
      }
      fill(blades, leaf, meadow ? 0.38 : 0.25)
      fill(tips, light, dark ? 0.24 : 0.54)
      ink.restore()

      // 풀잎 사이로 바탕이 보이도록 가장자리의 밀도와 길이를 달리한다
      const fringe = new Path2D(), pale = new Path2D()
      const groups = Math.ceil((a + b) * (outside ? 0.32 : 0.23))
      for (let n = 0; n < groups; n++) {
        const t = roll() * TAU, p = rim(local, t)
        const d = (roll() - 0.58) * softness * 2.2
        const x = p.i + Math.cos(t) * d, y = p.j + Math.sin(t) * d
        const count = 2 + Math.floor(roll() * 5)
        for (let k = 0; k < count; k++) {
          const along = (roll() - 0.5) * 6, out = (roll() - 0.45) * 3.2
          dab(roll() < 0.33 ? pale : fringe,
            x - Math.sin(t) * along + Math.cos(t) * out,
            y + Math.cos(t) * along + Math.sin(t) * out,
            0.65 + roll() * 1.6, 0.4 + roll() * 0.82, t + roll() * 1.3)
        }
        if (roll() < (outside ? 0.48 : 0.34)) sprout(x, y, 2.2 + roll() * 2.5)
      }
      fill(fringe, shade, 0.68)
      fill(pale, sun, 0.67)
    } else {
      const [sand, pebble, stone, deep, water, shallow, sky, lily, young] = dark
        ? ['#807e6e', '#66695e', '#96988b', '#315660', '#416b74', '#62888a', '#a6c3c6', '#66865e', '#88a17a'] as const
        : ['#dfdbc5', '#acae9f', '#d3d2c4', '#90b9c3', '#a6ccd2', '#c6dcda', '#f0f7f6', '#88a976', '#a8bf8e'] as const

      const reed = props.find(({ kind, at }) => kind === 'reeds'
        && Math.hypot((at.i - item.at.i) / item.a, (at.j - item.at.j) / item.b) < 1.4)
      const reedWay = reed
        ? Math.atan2((reed.at.j - item.at.j) / item.b, (reed.at.i - item.at.i) / item.a)
        : item.seed

      // 모래가 드러나는 곳과 풀이 물에 닿는 곳을 나눈다
      const beach = new Path2D(), bankGrass = new Path2D()
      const gravel = new Path2D(), glints = new Path2D()
      for (let n = 0; n < 7; n++) {
        const start = reedWay + n / 7 * TAU + (roll() - 0.5) * 0.35
        const sandy = n === 1 || n === 3 || n === 4 || n === 6
        const span = 0.28 + roll() * 0.57
        const count = 5 + Math.floor(roll() * 6)
        for (let k = 0; k < count; k++) {
          const t = start + (roll() - 0.5) * span
          const p = rim(local, t, 1 + roll() * (sandy ? 0.068 : 0.092))
          const tangent = Math.atan2(b * Math.cos(t), -a * Math.sin(t))
          if (sandy) {
            dab(beach, p.i, p.j, 2.6 + roll() * 4.5, 1 + roll() * 2.4, tangent)
            if (roll() < 0.46) {
              const q = rim(local, t, 1.025 + roll() * 0.09)
              const r = 0.65 + roll() * 1.25
              dab(gravel, q.i, q.j, r, r * 0.74, tangent)
              dab(glints, q.i - r * 0.16, q.j - r * 0.2, r * 0.74, r * 0.49, tangent)
            }
          } else {
            dab(bankGrass, p.i, p.j, 1.4 + roll() * 2.3, 0.65 + roll() * 1.3, tangent)
            if (roll() < 0.3) sprout(p.i, p.j, 2.7 + roll() * 2.6)
          }
        }
      }
      fill(beach, sand, 0.92)
      fill(bankGrass, lily, 0.53)

      const pool = new Path2D()
      for (let n = 0; n < 80; n++) {
        const p = rim(local, n / 80 * TAU)
        if (n) pool.lineTo(p.i, p.j)
        else pool.moveTo(p.i, p.j)
      }
      pool.closePath()
      ink.save()
      ink.clip(pool)
      ink.save()
      ink.scale(a, b)
      const depth = ink.createRadialGradient(-0.12, 0.09, 0.04, 0, 0, 1.09)
      depth.addColorStop(0, deep)
      depth.addColorStop(0.48, water)
      depth.addColorStop(0.81, water)
      depth.addColorStop(1, shallow)
      ink.fillStyle = depth
      ink.fillRect(-1.25, -1.25, 2.5, 2.5)

      // 얇은 반사광을 끊어 그려 물결과 오리가 먼저 보이게 한다
      const reflection = new Path2D()
      reflection.moveTo(-0.91, -0.24)
      reflection.bezierCurveTo(-0.71, -0.68, -0.34, -0.83, 0.12, -0.74)
      reflection.bezierCurveTo(-0.31, -0.7, -0.61, -0.56, -0.91, -0.24)
      reflection.closePath()
      reflection.moveTo(0.17, -0.64)
      reflection.quadraticCurveTo(0.46, -0.65, 0.66, -0.43)
      reflection.quadraticCurveTo(0.41, -0.56, 0.17, -0.64)
      reflection.closePath()
      fill(reflection, sky, dark ? 0.2 : 0.37)
      ink.restore()

      const ripples = new Path2D()
      for (let n = 0; n < 5; n++) {
        const t = item.seed + n * 1.38 + roll() * 0.35
        const p = rim(local, t, 0.59 + roll() * 0.26)
        const angle = Math.atan2(b * Math.cos(t), -a * Math.sin(t))
        dab(ripples, p.i, p.j, 1.7 + roll() * 3.8, 0.28 + roll() * 0.26, angle)
      }
      fill(ripples, sky, 0.54)

      // 两세 장씩 크기와 갈라진 방향이 다른 연잎을 갈대 곁에 띄운다
      for (const [offset, part, size] of [[0.58, 0.79, 4.1], [0.79, 0.86, 2.65], [-0.42, 0.84, 3.15], [2.78, 0.83, 3.45]] as const) {
        const t = reedWay + offset + (roll() - 0.5) * 0.1
        const p = rim(local, t, part), turn = roll() * TAU
        const pad = new Path2D()
        pad.moveTo(p.i, p.j)
        pad.arc(p.i, p.j, size, turn + 0.24, turn + TAU - 0.23)
        pad.closePath()
        fill(pad, size > 3 ? lily : young)
        const vein = new Path2D()
        vein.moveTo(p.i, p.j)
        vein.arc(p.i, p.j, size * 0.85, turn + 0.32, turn + 1.65)
        vein.closePath()
        fill(vein, young, 0.6)
        if (size > 4) {
          const flower = new Path2D()
          for (let n = 0; n < 4; n++) {
            const way = n * TAU / 4 + 0.3
            dab(flower, p.i - 0.6 + Math.cos(way) * 0.9, p.j - 0.5 + Math.sin(way) * 0.9, 1.05, 0.73, way)
          }
          fill(flower, dark ? '#dce5dc' : '#f9faf3')
        }
      }
      ink.restore()
      fill(gravel, pebble, 0.91)
      fill(glints, stone, 0.95)
    }

    const made = { image, sprouts, dark }
    terrain.set(item, made)
    return made
  }
  const shape = (pen: CanvasRenderingContext2D, edge: Point[], up = 0) => {
    pen.beginPath()
    edge.forEach((p, n) => (n ? pen.lineTo(p.x, p.y - up) : pen.moveTo(p.x, p.y - up)))
    pen.closePath()
  }
  const pad = document.createElement('canvas'), padPen = pad.getContext('2d')!

  function put(pen: CanvasRenderingContext2D, prop: Prop, light: number, shadow: boolean) {
    if (!toys) return
    const { x, y } = prop.screen, k = unit * prop.size
    pen.save()
    pen.globalAlpha *= light
    if (shadow) {
      pen.fillStyle = dark ? '#00000055' : '#00000022'
      pen.beginPath()
      pen.ellipse(x + 3 * k, y + 2 * k, SHADOW[prop.kind] * k, SHADOW[prop.kind] * 0.47 * k, 0, 0, TAU)
      pen.fill()
    }
    pen.imageSmoothingQuality = 'low'
    toys.picture(pen, prop.kind, heading + prop.spin, x - (W / 2) * k, y - (H - FOOT) * k, W * k, H * k)
    pen.restore()
  }

  return {
    setDark(on: boolean) {
      if (dark === on) return
      dark = on
      toys?.setDark(on)
    },
    destroy() { toys?.destroy() },
    /** 연못이 차지한 칸. 경비원의 길에서 뺀다 */
    water: (): ReadonlySet<string> => water,
    /** 놓인 오리와 나무의 수 */
    count: () => ({
      ducks: flock.length,
      trees: props.filter(({ kind }) => kind === 'round' || kind === 'pine' || kind === 'tall').length,
    }),
    /** 건물이 없는 칸에는 잔디판을, 건물 밑에는 풀을, 도시 바깥에는 나무를 조금 놓는다 */
    plan(land: Land, fit: Fit) {
      // 같은 배치에서 창 크기만 달라지면 땅 위의 위치와 잔디 그림을 재사용한다
      if (planned === land) return
      const { blocks, ground } = land
      lawns = []; props = []; ponds = []
      homes = new Map(blocks.flatMap((block) => block.plots.map((plot) => [plot.id, ground(plot.cell)] as const)))
      const add = (kind: Kind, i: number, j: number, size = 1, spin = 0, team?: string | null) => props.push({
        kind, at: { i, j }, size, team, screen: { x: 0, y: 0 },
        spin: kind === 'bench' ? spin : (Math.round(spin) % 3) * (TAU / 3),
      })
      const wide = Math.max(2, ...blocks.map(({ plots }) => (plots.length > 3 ? (plots.length + 1) >> 1 : 2)))
      const built = new Set(blocks.flatMap((block) => block.plots.map(({ cell }) => `${cell.i},${cell.j}`)))
      water = new Set<string>()
      /** 길이 끊기지 않을 때만 그 칸을 연못으로 쓴다 */
      const flood = (cell: Cell) => {
        const name = ({ i, j }: Cell) => `${i},${j}`
        const roads = new Set(blocks.flatMap(({ plots }) => plots.flatMap(({ cell: at }) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => name({ i: at.i + i, j: at.j + j }))))).filter((at) => !built.has(at) && !water.has(at) && at !== name(cell)))
        const found = new Set([[...roads][0]!])
        for (const at of found) {
          const [i, j] = at.split(',').map(Number) as [number, number]
          for (const next of [name({ i: i + 1, j }), name({ i: i - 1, j }), name({ i, j: j + 1 }), name({ i, j: j - 1 })]) if (roads.has(next)) found.add(next)
        }
        if (found.size < roads.size) return false
        water.add(name(cell))
        return true
      }
      const lawn = (i: number, j: number, a: number, b: number, seed: number, square: number, wave: number, look: Lawn['look'], tone: number, team?: string | null) =>
        lawns.push({ at: { i, j }, a, b, seed, square, wave, look, tone, team })
      let [yard, park] = [0, 0]
      blocks.forEach((block) => {
        const empty = Array.from({ length: wide * 2 }, (_, m) => ({ i: block.from.i + (m >> 1), j: block.from.j + (m % 2) })).filter((at) => !built.has(`${at.i},${at.j}`))
        const inside = empty.filter((at) => at.i <= block.to.i && at.j <= block.to.j), outside = empty.filter((at) => !inside.includes(at))
        const { team } = block
        // 팀 받침 위의 작은 마당: 가운데는 경비원이 지나므로 가장자리에만 놓는다
        for (const cell of inside) {
          const { i, j } = ground(cell)
          if (yard % 3 === 0) {
            lawn(i, j, 0.43, 0.4, 1, 5, 0.02, 'mow', 0, team)
            add('bench', i, j - 0.29, 0.86, 0, team); add('lamp', i + 0.33, j - 0.31, 0.8, 0, team); add('flowers', i - 0.3, j + 0.27, 1, 1, team)
          } else if (yard % 3 === 1) {
            lawn(i + 0.05, j - 0.04, 0.36, 0.41, 2.6, 2.2, 0.13, 'meadow', 2, team)
            add('bush', i + 0.24, j - 0.26, 1.02, 1, team); add('flowers', i - 0.17, j + 0.28, 1.05, 2, team); add('flowers', i + 0.25, j + 0.18, 0.8, 4, team); add('tuft', i - 0.22, j - 0.24, 1.1, 0, team)
          } else {
            lawn(i - 0.1, j + 0.1, 0.29, 0.27, 4.4, 2, 0.1, 'clover', 1, team)
            lawn(i + 0.28, j - 0.28, 0.13, 0.12, 0.7, 2, 0.12, 'clover', 3, team)
            add('stump', i - 0.24, j + 0.24, 0.9, 1, team); add('tuft', i + 0.28, j - 0.28, 1.15, 2, team); add('rock', i + 0.08, j + 0.3, 0.6, 3, team)
          }
          yard++
        }
        if (outside.length === 0) return
        const spots = outside.map(ground), middle = { i: spots.reduce((all, at) => all + at.i, 0) / spots.length, j: spots.reduce((all, at) => all + at.j, 0) / spots.length }
        const [di, dj] = [Math.max(...spots.map((at) => Math.abs(at.i - middle.i))), Math.max(...spots.map((at) => Math.abs(at.j - middle.j)))]
        // 빈터마다 크기와 생김새가 다르다. 받침보다 먼저 그려서 넉넉히 번져도 건물을 덮지 않는다
        const last = outside.length - 1, pool = [outside[0]!, outside[last]!].find((at) => outside.length === 2 && ponds.length < 2 && flood(at))
        if (pool) {
          const at = ground(pool), dry = spots.find((spot) => spot.i !== at.i || spot.j !== at.j)!
          lawn(middle.i, middle.j, di + 0.68, dj + 0.6, park ? 5.2 : 2.1, 2.5, 0.07, park ? 'meadow' : 'mow', park ? 2 : 0)
          const [p, q] = [Math.sign(at.i - dry.i), Math.sign(at.j - dry.j)]
          const pond = { at: { i: at.i + p * 0.05, j: at.j + q * 0.05 }, a: park ? 0.41 : 0.47, b: park ? 0.45 : 0.39, seed: park ? 3.4 : 0.6, square: 2.2, wave: 0.12 }
          ponds.push({ ...pond, ducks: park
            ? [{ kind: 'duck', size: 1.15, pace: 0.3, from: 0, far: 0.52 }, { kind: 'chick', size: 0.66, pace: 0.3, from: -0.95, far: 0.52 }, { kind: 'chick', size: 0.62, pace: 0.3, from: -1.6, far: 0.5 }]
            : [{ kind: 'drake', size: 1.12, pace: -0.24, from: 1, far: 0.55 }, { kind: 'duck', size: 1.08, pace: -0.24, from: 3.6, far: 0.42 }] })
          const bank = (way: number, kind: Kind, size: number) => { const spot = rim(pond, way, 1.13); add(kind, spot.i, spot.j, size, way) }
          bank(park ? 0.7 : 2.4, 'reeds', 1); bank(park ? 1.05 : 2.75, 'reeds', 0.76); bank(park ? 3.5 : 5.3, 'rock', 0.72); bank(park ? 5.1 : 0.4, 'flowers', 0.95); bank(park ? 2.4 : 4.2, 'tuft', 1.05)
          if (park) { add('bush', dry.i + 0.3, dry.j + 0.3, 1.05, 2); add('flowers', dry.i - 0.3, dry.j + 0.28, 1.1, 1); add('flowers', dry.i - 0.33, dry.j - 0.2, 0.85, 3); add('stump', dry.i + 0.3, dry.j - 0.3, 0.85) }
          else { add('bench', dry.i, dry.j + 0.32, 0.95, Math.PI); add('lamp', dry.i + 0.36, dry.j + 0.32, 0.86); add('tuft', dry.i - 0.34, dry.j - 0.28, 1.15, 1) }
        } else {
          spots.forEach((at, m) => {
            const big = m === last
            lawn(at.i + (big ? 0.1 : 0), at.j + (big ? 0.06 : 0), [0.36, 0.52, 0.66][m % 3]!, [0.5, 0.31, 0.52][m % 3]!, 1.3 + m * 2.2, [3, 2, 2.3][m % 3]!, [0.05, 0.14, 0.1][m % 3]!, (['cross', 'clover', 'meadow'] as const)[m % 3]!, [1, 3, 0][m % 3]!)
          })
          const [x, y, z] = [spots[0]!, spots[1] ?? spots[0]!, spots[last]!]
          add('flowers', x.i + 0.22, x.j + 0.3, 1.1); add('tuft', x.i - 0.24, x.j - 0.3, 1); add('rock', y.i - 0.34, y.j + 0.14, 0.85, 1)
          add('bush', z.i + 0.36, z.j + 0.3, 1.15, 2); add('bush', z.i + 0.1, z.j + 0.42, 0.72, 4); add('flowers', z.i - 0.3, z.j + 0.3, 1); add('tuft', z.i + 0.42, z.j - 0.26, 1.2, 3)
        }
        park++
      })
      blocks.forEach((block, n) => {
        // 건물 모서리 밑에 돋은 풀
        block.plots.forEach(({ cell }, m) => {
          const { i, j } = ground(cell)
          ;([[1, 1], [-1, 1], [1, -1]] as const).forEach(([p, q], c) => {
            const luck = chance(n * 31 + m * 7 + c)
            if (luck < 0.62) add(luck < 0.16 ? 'flowers' : 'tuft', i + p * 0.5, j + q * (0.3 + luck * 0.25), 0.72 + luck * 0.3, luck * 6, block.team)
          })
        })
      })

      const all = [...homes.values()], far = (side: 'i' | 'j', most: boolean) => Math[most ? 'max' : 'min'](...all.map((at) => at[side]))
      const [i0, i1, j0, j1] = [far('i', false), far('i', true), far('j', false), far('j', true)]
      const length = i1 - i0, depth = j1 - j0
      // 돌려도 글을 가리지 않게 도시가 도는 원 안쪽에만 심는다. 무리 지어 몇 그루만 둔다
      const middle = fit.middle, reach = fit.radius / fit.scale / 98.9 + 1.05
      const plant = (kind: Kind, i: number, j: number, size: number, spin = 0) => {
        if (Math.hypot(i - middle.i, j - middle.j) <= reach) add(kind, i, j, size, spin)
      }
      // 경비원이 다니는 길 위의 점들. 나무가 길이나 연못에 걸리면 바깥으로 조금씩 옮긴다
      const roads = [...new Set(blocks.flatMap(({ plots }) => plots.flatMap(({ cell: at }) => [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => `${at.i + x},${at.j + y}`)))))]
        .filter((at) => !built.has(at) && !water.has(at)).map((at) => at.split(',').map(Number) as [number, number])
      const track = roads.flatMap(([x, y]) => [[1, 0], [0, 1]].flatMap(([p, q]) => {
        if (!roads.some(([v, w]) => v === x + p! && w === y + q!)) return [ground({ i: x, j: y })]
        const [from, to] = [ground({ i: x, j: y }), ground({ i: x + p!, j: y + q! })]
        return [0, 0.25, 0.5, 0.75, 1].map((t) => ({ i: from.i + (to.i - from.i) * t, j: from.j + (to.j - from.j) * t }))
      }))
      const taken = (i: number, j: number) => track.some((at) => Math.hypot(at.i - i, at.j - j) < 0.4) || ponds.some(({ at }) => Math.hypot(at.i - i, at.j - j) < 0.72)
      const grove = (i: number, j: number, a: number, b: number, look: Lawn['look'], tone: number, trees: [Kind, number, number, number][]) => {
        for (let n = 0; n < 8 && taken(i, j); n++) {
          const far = Math.hypot(i - middle.i, j - middle.j)
          i += ((i - middle.i) / far) * 0.12; j += ((j - middle.j) / far) * 0.12
        }
        if (Math.hypot(i - middle.i, j - middle.j) <= reach) lawn(i, j, a, b, i * 3 + j, 2, 0.13, look, tone)
        trees.forEach(([kind, x, y, size], n) => plant(kind, i + x, j + y, size, n * 1.7 + i))
      }
      grove(i0 - 1.32, j0 + depth * 0.3, 0.33, 0.56, 'meadow', 2, [['round', 0, -0.14, 1.24], ['bush', 0.04, 0.27, 0.72], ['tuft', -0.2, 0.1, 1]])
      grove(i0 + 0.3, j1 + 1.42, 0.44, 0.3, 'clover', 3, [['pine', -0.12, -0.04, 1.2], ['flowers', 0.24, 0.06, 1], ['rock', 0.05, 0.18, 0.7]])
      grove(i0 + length * 0.62, j1 + 1.44, 0.26, 0.24, 'mow', 1, [['tall', 0, 0, 1.12]])
      grove(i1 + 1.34, j0 + 0.25, 0.32, 0.4, 'clover', 0, [['round', 0, -0.05, 1.1], ['flowers', 0.05, 0.25, 1]])
      grove(i0 + length * 0.8, j0 - 1.4, 0.54, 0.31, 'meadow', 1, [['pine', -0.2, 0, 1.26], ['tall', 0.18, 0.03, 1.02], ['tuft', 0.38, 0.1, 1]])
      const far0 = { i: i0 + length * 0.3, j: j0 - 1.5 }
      if (Math.hypot(far0.i - middle.i, far0.j - middle.j) <= reach) {
        lawn(far0.i, far0.j, 0.7, 0.46, 4, 2.1, 0.1, 'mow', 2)
        ponds.push({ at: { i: far0.i + 0.08, j: far0.j }, a: 0.42, b: 0.27, seed: 1.9, square: 2, wave: 0.14, ducks: [{ kind: 'duck', size: 1.05, pace: 0.27, from: 2, far: 0.45 }] })
        add('tall', far0.i - 0.5, far0.j - 0.05, 1.05); add('reeds', far0.i + 0.5, far0.j - 0.12, 0.95, 2); add('rock', far0.i + 0.3, far0.j + 0.34, 0.62)
      }
      // 빈터에 연못이 없거나 도시가 길어 건물에 가리면 도시 앞에 연못을 판다
      const pool = (i: number, j: number, park: boolean) => {
        for (let n = 0; n < 8 && taken(i, j); n++) j += 0.12
        if (Math.hypot(i - middle.i, j - middle.j) > reach) return
        lawn(i, j, 1.02, 0.6, park ? 5.2 : 2.1, 2.3, 0.08, park ? 'meadow' : 'mow', park ? 2 : 0)
        ponds.push({ at: { i, j }, a: 0.62, b: 0.36, seed: park ? 3.4 : 0.6, square: 2.2, wave: 0.12, ducks: park
          ? [{ kind: 'duck', size: 1.15, pace: 0.3, from: 0, far: 0.52 }, { kind: 'chick', size: 0.66, pace: 0.3, from: -0.95, far: 0.52 }, { kind: 'chick', size: 0.62, pace: 0.3, from: -1.6, far: 0.5 }]
          : [{ kind: 'drake', size: 1.12, pace: -0.24, from: 1, far: 0.55 }, { kind: 'duck', size: 1.08, pace: -0.24, from: 3.6, far: 0.42 }] })
        add('reeds', i - 0.66, j - 0.1, 1); add('rock', i + 0.62, j + 0.26, 0.72); add('flowers', i - 0.5, j + 0.4, 0.95)
      }
      if (length > 6 || ponds.length < 2) pool(i0 + length * 0.36, j1 + 1.5, false)
      if (length > 6) pool(i0 + length * 0.7, j1 + 1.5, true)
      // 도시가 길면 둘레가 비어 보이지 않게 나무를 더 심는다
      for (let n = 0; n < Math.min(6, Math.floor(length / 3)); n++) {
        const i = i0 + length * ((n + 0.5) / Math.min(6, Math.floor(length / 3))), [kind, other] = ([['round', 'tuft'], ['pine', 'flowers'], ['tall', 'bush']] as const)[n % 3]!
        if (length > 6) for (const j of [j1 + 1.42, j0 - 1.42]) if (!taken(i, j) && !props.some(({ at }) => Math.hypot(at.i - i, at.j - j) < 0.55))
          grove(i, j, 0.36, 0.3, (['meadow', 'clover', 'mow'] as const)[n % 3]!, n % 4, [[kind, 0, 0, 1.08 + chance(n) * 0.2], [other, 0.28, 0.1, 0.9]])
      }
      for (let n = 0; n < 9; n++) {
        const way = (n / 9) * TAU + chance(n) * 0.4, [i, j] = [middle.i + Math.cos(way) * (length / 2 + 1.3), middle.j + Math.sin(way) * (depth / 2 + 1.25)]
        if (!lawns.some((lawn) => Math.hypot(lawn.at.i - i, lawn.at.j - j) < 0.75)) plant(n % 4 === 3 ? 'rock' : 'tuft', i, j, 0.8 + chance(n + 40) * 0.35, n)
      }
      // 움직이는 동안에는 같은 목록을 다시 만들지 않는다
      flock = ponds.flatMap((pond) => pond.ducks.map((duck) => ({ pond, duck })))
      biggestDuck = flock.length ? Math.max(...flock.map(({ duck }) => duck.size)) : 1
      warmKinds = [...new Set<Kind>([
        ...props.map((prop) => prop.kind),
        ...flock.map(({ duck }) => duck.kind),
      ])]
      planned = land
    },
    /** 잔디밭과 연못. floor 가 false 면 받침 밑에 깔리는 바깥 잔디, true 면 받침 위의 마당 */
    ground(pen: CanvasRenderingContext2D, view: View, dpr: number, only: string | null | undefined, floor: boolean) {
      if (!floor) {
        unit = (46 / 200) * view.scale
        toys?.setSize(W * unit * dpr * 1.25)
        toys?.refill(1)
        paintedAt = performance.now()
      }
      const origin = spotOf({ i: 0, j: 0 }, view)
      const u = spotOf({ i: 1, j: 0 }, view), v = spotOf({ i: 0, j: 1 }, view)
      const ux = (u.x - origin.x) / 100, uy = (u.y - origin.y) / 100
      const vx = (v.x - origin.x) / 100, vy = (v.y - origin.y) / 100
      const k = view.scale

      pen.save()
      pen.imageSmoothingEnabled = true
      const paintGround = (item: Lawn | Pond) => {
        const { image, sprouts } = bakeGround(item)
        const { x, y } = spotOf(item.at, view)
        const alpha = seen('look' in item ? item.team : undefined, only)
        const w = image.width / 4, h = image.height / 4

        // 오리와 나무가 놓인 지면의 두 축을 그대로 사용한다
        pen.globalAlpha = alpha
        pen.save()
        pen.transform(ux, uy, vx, vy, x, y)
        pen.drawImage(image, -w, -h, w * 2, h * 2)
        pen.restore()

        // 풀잎은 도시가 돌아도 위로 서도록 한 경로에 모아 그린다
        if (!sprouts.length) return
        pen.globalAlpha = alpha * 0.72
        pen.fillStyle = dark ? '#83a17c' : '#849f75'
        pen.beginPath()
        for (const blade of sprouts) {
          const px = x + blade.x * ux + blade.y * vx
          const py = y + blade.x * uy + blade.y * vy
          const tall = blade.h * k, lean = blade.lean * k
          const wide = tall * 0.17
          pen.moveTo(px - wide, py)
          pen.quadraticCurveTo(px - wide * 0.7, py - tall * 0.57, px + lean, py - tall)
          pen.quadraticCurveTo(px + wide + lean * 0.25, py - tall * 0.42, px + wide, py)
          pen.closePath()
        }
        pen.fill()
      }

      for (const item of lawns) {
        if ((item.team !== undefined) === floor) paintGround(item)
      }
      if (!floor) for (const pond of ponds) paintGround(pond)
      pen.restore()
    },
    /** 떠다니는 오리. 앞의 건물과 풀에 가리고, 경비원과도 앞뒤를 맞춘다 */
    swim(pen: CanvasRenderingContext2D, standing: Standing[], view: View, guard: Point, time: number, dpr: number, signs: { left: number; right: number; top: number; bottom: number }[]) {
      if (!toys || !unit) return
      // 도는 동안에는 굽지 않고, 멈춘 뒤에 나눠 굽는다
      if (performance.now() - paintedAt > 180) toys.warm(warmKinds, heading, 3)
      toys.refill(0)
      // 오리는 도화지 한 장의 칸마다 그린 뒤 한꺼번에 옮긴다
      if (!flock.length) return
      const cellW = Math.ceil((112 * unit * biggestDuck + 2) * dpr)
      const cellH = Math.ceil((127 * unit * biggestDuck + 2) * dpr)
      if (pad.width < cellW * flock.length || pad.height < cellH) { pad.width = Math.ceil(cellW * 1.12) * flock.length; pad.height = Math.ceil(cellH * 1.12) }
      padPen.setTransform(1, 0, 0, 1, 0, 0); padPen.clearRect(0, 0, pad.width, pad.height)
      const moves: (() => void)[] = []
      for (const [slot, { pond, duck }] of flock.entries()) {
        const spot = (t: number) => paddle(pond, duck, t)
        const at = spot(time), next = spot(time + 0.045), p = spotOf(at, view), k = unit * duck.size
        const [w, h] = [Math.ceil(110 * k), Math.ceil(125 * k)], base = h - Math.ceil(35 * k)
        const [left, top] = [p.x - w / 2, p.y - base]
        const from = slot * Math.floor(pad.width / flock.length), pw = Math.ceil(w * dpr), ph = Math.ceil(h * dpr)
        padPen.save()
        padPen.setTransform(1, 0, 0, 1, 0, 0); padPen.beginPath(); padPen.rect(from, 0, pw, ph); padPen.clip()
        padPen.setTransform(dpr, 0, 0, dpr, from - left * dpr, -top * dpr)
        // 물결
        padPen.strokeStyle = dark ? '#a9ccd2' : '#f2fbfb'
        padPen.lineWidth = Math.max(0.8, 1.1 * view.scale)
        for (const n of [0, 1]) {
          const grown = (time * 0.5 + duck.from + n / 2) % 1
          padPen.globalAlpha = (1 - grown) * 0.85
          padPen.beginPath(); padPen.ellipse(p.x, p.y, (26 + grown * 24) * k, (13 + grown * 12) * k, 0, 0, TAU); padPen.stroke()
        }
        padPen.globalAlpha = 1
        padPen.imageSmoothingQuality = 'low'
        const angle = view.angle(next.i - at.i, next.j - at.j), bob = Math.sin(time * 2.2 + duck.from) * 1.3 * k
        padPen.save()
        // 물에 잠긴 배는 보이지 않는다
        padPen.beginPath(); padPen.rect(left, top, w, base); padPen.ellipse(p.x, p.y, 40 * k, 17 * k, 0, 0, TAU); padPen.clip()
        toys.picture(padPen, duck.kind, angle, p.x - (W / 2) * k, p.y - (H - FOOT) * k + bob + 2 * k, W * k, H * k)
        padPen.restore()
        padPen.globalCompositeOperation = 'source-atop'
        for (const prop of props) {
          const q = prop.screen
          if (q.y > p.y + 1 && Math.abs(q.x - p.x) < 70 * view.scale && q.y - p.y < 80 * view.scale) put(padPen, prop, 1, false)
        }
        padPen.globalCompositeOperation = 'destination-out'
        for (const building of standing) if (isBehind(at, building, view)) { shape(padPen, building.outline); padPen.fill() }
        // 이름표 위로는 올라오지 않는다
        padPen.fillStyle = '#000'
        for (const sign of signs) padPen.fillRect(sign.left, sign.top, sign.right - sign.left, sign.bottom - sign.top)
        padPen.restore()
        moves.push(() => {
          pen.globalCompositeOperation = p.y < guard.y ? 'destination-over' : 'source-over'
          pen.drawImage(pad, from, 0, pw, ph, left, top, pw / dpr, ph / dpr)
        })
      }
      pen.save()
      for (const move of moves) move()
      pen.restore()
    },
    /** 이름표가 비켜 갈 나무 자리 */
    areas(view: View) {
      const tall = { round: 215, pine: 205, tall: 190, lamp: 150 } as Partial<Record<Kind, number>>
      // 연못 가운데도 비워 둔다
      const pools = ponds.map((pond) => { const { x, y } = spotOf(pond.at, view), k = view.scale; return { left: x - 26 * k, right: x + 26 * k, top: y - 14 * k, bottom: y + 10 * k } })
      return [...pools, ...props.filter(({ kind }) => tall[kind]).map(({ kind, at, size }) => {
        const { x, y } = spotOf(at, view), k = (46 / 200) * view.scale * size, half = SHADOW[kind] * 0.7 * k
        return { left: x - half, right: x + half, top: y - tall[kind]! * k, bottom: y }
      })]
    },
    /** 소품마다 어느 건물보다 먼저 그릴지 정한다. 건물의 보이는 두 면보다 바깥이면 앞, 아니면 뒤다 */
    sort(standing: Standing[], view: View) {
      heading = view.angle(1, 0)
      if (slots.length !== standing.length + 1) {
        slots = Array.from({ length: standing.length + 1 }, () => [])
      } else {
        for (const slot of slots) slot.length = 0
      }
      const near = 130 * view.scale
      // 소품의 화면 좌표는 도시를 다시 그릴 때 한 번만 구한다
      for (const prop of props) {
        const p = prop.screen = spotOf(prop.at, view)
        const n = standing.findIndex((building) => {
          return Math.abs(building.center.x - p.x) <= near && isBehind(prop.at, building, view)
        })
        slots[n < 0 ? standing.length : n]!.push(prop)
      }
      for (const slot of slots) {
        if (slot.length > 1) slot.sort((a, b) => a.screen.y - b.screen.y)
      }
    },
    draw(pen: CanvasRenderingContext2D, n: number, only: string | null | undefined) {
      for (const prop of slots[n] ?? []) put(pen, prop, seen(prop.team, only), true)
    },
    /** 경비원보다 앞에 있는 소품을 경비원 위에만 덧그린다 */
    cover(pen: CanvasRenderingContext2D, at: Point, view: View) {
      pen.save()
      pen.globalAlpha = 1
      pen.globalCompositeOperation = 'source-atop'
      for (const prop of props) {
        const p = prop.screen
        if (p.y > at.y + 2 && Math.abs(p.x - at.x) < 80 * view.scale && p.y - at.y < 90 * view.scale) put(pen, prop, 1, false)
      }
      pen.restore()
    },
  }
}

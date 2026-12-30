/** 비용 도시의 땅: 팀은 블록, 프로젝트의 서비스는 건물 한 채다. 블록 사이는 경비원이 걷는 길이다 */
export type Cell = { i: number; j: number }
export type Plot = { id: string; cell: Cell }
/** from 과 to 는 팀 구역의 뒤쪽 칸과 앞쪽 칸 */
export type Block = { team: string | null; plots: Plot[]; from: Cell; to: Cell }

const cell = (i: number, j: number): Cell => ({ i, j })
const key = ({ i, j }: Cell) => `${i},${j}`

/** 블록 안의 자리. 앞의 자리일수록 뒤쪽이라 높은 건물을 먼저 넣는다.
    건물마다 앞쪽 한 면은 길에 닿게 해서 경비원이 다가갈 수 있다 */
function seats(count: number, flip: boolean): Cell[] {
  if (count <= 3) {
    const side = flip ? cell(0, 1) : cell(1, 0)
    return [cell(0, 0), side, cell(1, 1)].slice(0, count)
  }
  return Array.from({ length: count }, (_, n) => cell(n >> 1, n % 2))
}

/** 블록을 두 줄로 붙여 놓고, 뒤에서부터 채운다 */
function corners(count: number): Cell[] {
  const all = Array.from({ length: count + (count % 2) }, (_, n) => cell(n >> 1, n % 2))
  return all.sort((a, b) => a.i * 0.75 + a.j - b.i * 0.75 - b.j)
}

/** 블록 사이 길의 폭. 건물 한 칸이 1 이다 */
const ROAD = 0.6
const DEPTH = 2

/** 칸 번호를 땅 위의 자리로. 길은 칸 번호를 하나 쓰지만 폭은 좁다 */
const spread = (at: number, size: number) => {
  const block = Math.floor(at / (size + 1))
  const inside = at - block * (size + 1)
  const past = Math.max(0, inside - (size - 1))
  return block * (size + ROAD) + Math.min(inside, size - 1) + (past * (1 + ROAD)) / 2
}

export type Land = { blocks: Block[]; ground: (at: Cell) => Cell }

/** 높은 팀부터, 팀 안에서도 높은 건물부터 넣는다. 그래야 앞이 뒤를 가리지 않는다 */
export function planCity(teams: { team: string | null; ids: string[] }[]): Land {
  const width = Math.max(2, ...teams.map(({ ids }) => (ids.length > 3 ? (ids.length + 1) >> 1 : 2)))
  const places = corners(teams.length)
  const blocks = teams.map(({ team, ids }, n) => {
    const at = places[n]!
    const inside = seats(ids.length, n % 2 === 1)
    const from = cell(at.i * (width + 1), at.j * (DEPTH + 1))
    const used = (side: 'i' | 'j') => Math.max(...inside.map((seat) => seat[side]))
    return {
      team,
      from,
      to: cell(from.i + used('i'), from.j + used('j')),
      plots: ids.map((id, order) => {
        const seat = inside[order]!
        return { id, cell: cell(from.i + seat.i, from.j + seat.j) }
      }),
    }
  })
  return { blocks, ground: ({ i, j }) => cell(spread(i, width), spread(j, DEPTH)) }
}

const NEXT = [cell(1, 0), cell(0, 1), cell(-1, 0), cell(0, -1)]
/** 건물을 살펴볼 자리. 옆에 붙는 칸이 모퉁이보다 먼저다 */
const AROUND = [cell(0, 1), cell(1, 0), cell(0, -1), cell(-1, 0), cell(1, 1), cell(-1, 1), cell(1, -1), cell(-1, -1)]
/** 가려지는 길을 이만큼 돌아서라도 피한다(칸) */
const AVOID = 9
/** 이보다 많이 가려지는 자리에는 서지 않는다 */
const SEEN = 0.12

/** 건물 바로 옆의 빈 칸이 길이다. 도시 바깥으로는 나가지 않는다.
    hidden 은 그 자리에 선 경비원이 앞 건물에 가려지는 정도(0 부터 1)다. 몸이 반쯤 가려지면
    지붕 위에 선 것처럼 보여서, 다 보이는 길로 다닌다 */
export function roadsOf(
  blocks: Block[],
  hidden: (at: Cell) => number = () => 0,
  /** 그쪽으로 한 칸 가면 화면 앞으로 나오는지 */
  isFront: (way: Cell) => boolean = ({ i, j }) => i + j > 0,
  /** 연못이 있어 지나갈 수 없는 칸. "i,j" 로 적는다 */
  water: ReadonlySet<string> = new Set(),
) {
  const plots = blocks.flatMap((block) => block.plots)
  const built = new Set(plots.map((plot) => key(plot.cell)))
  const roads = new Set(
    plots.flatMap(({ cell: at }) =>
      [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => key(cell(at.i + i, at.j + j)))),
    ),
  )
  const isRoad = (at: Cell) => roads.has(key(at)) && !built.has(key(at)) && !water.has(key(at))

  const memo = new Map<string, number>()
  const cover = (at: Cell) => {
    if (!memo.has(key(at))) memo.set(key(at), hidden(at))
    return memo.get(key(at))!
  }
  const seatOf = (target: Cell) => {
    const beside = (ways: Cell[]) =>
      ways.map(({ i, j }) => cell(target.i + i, target.j + j)).filter(isRoad)
    const front = beside(AROUND.filter(isFront))
    // 앞이 다른 건물로 막혔으면 옆이나 뒤에 선다
    const seats = front.length > 0 ? front : beside(AROUND)
    return (
      seats.find((at) => cover(at) <= SEEN) ?? seats.toSorted((a, b) => cover(a) - cover(b))[0]!
    )
  }

  return {
    /** 그 건물을 살펴볼 자리: 되도록 화면 앞쪽 면에 붙고, 가려지지 않는 길 */
    standAt: seatOf,
    /** 가려지지 않고 살펴볼 자리가 있는 건물인지 */
    isOpen: (target: Cell) => cover(seatOf(target)) <= SEEN,

    /** 길만 밟고 가는 걸음. 가려지는 길은 멀리 돌아가는 것으로 친다. 첫 칸은 빼고 준다 */
    walk(from: Cell, to: Cell): Cell[] {
      const best = new Map([[key(from), { at: from, far: 0, before: null as string | null }]])
      const open = new Set([key(from)])
      while (open.size > 0) {
        const near = [...open].reduce((a, b) => (best.get(b)!.far < best.get(a)!.far ? b : a))
        if (near === key(to)) break
        open.delete(near)
        const { at, far } = best.get(near)!
        for (const { i, j } of NEXT) {
          const next = cell(at.i + i, at.j + j)
          if (!isRoad(next)) continue
          const there = far + 1 + cover(next) * AVOID
          if (there >= (best.get(key(next))?.far ?? Infinity)) continue
          best.set(key(next), { at: next, far: there, before: near })
          open.add(key(next))
        }
      }
      const steps: Cell[] = []
      for (let now = best.get(key(to)); now?.before; now = best.get(now.before)) steps.unshift(now.at)
      return steps
    },
  }
}
export type Roads = ReturnType<typeof roadsOf>

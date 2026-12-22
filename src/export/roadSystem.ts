// 길·다리·땅을 한꺼번에 (2026-12-22 ⑩ 모형 리뉴얼 첫 판): roadNet(길 높이) → roadGround(땅) → roadStruct(구조물).
// siteModel이 부르고, 돌려받은 땅·상판·구조물로 나머지(인도·차선·시설)를 제 층에 얹는다.

import { difference, featureCollection, intersect, polygon as turfPolygon, union } from '@turf/turf'
import type { TerrainGrid } from '../lib/terrain'
import { axisOf, bboxOf, deckZFn, dims as deckDims, groupOverpasses, inPoly, type Deck, type DeckSrc } from './bridges'
import { shapeGround } from './groundShape'
import type { ModelDims } from './modelDims'
import { RAIL_TUNNEL, roadGround } from './roadGround'
import { areaTest, buildRoadNet, type CarryLine, type NetDeckIn, type NetLine, type RoadNet, type XY } from './roadNet'
import { buildStructs, joinCarry, splitBranches, type StructMesh } from './roadStruct'
import { groundZ } from './samplers'
import { ribbon } from './streetDetail'
import type { Poly } from './siteModel'

export interface RoadSystemInput {
  /** 물·둔치를 다듬은 땅 (해발) */
  grid: TerrainGrid
  X0: number
  Y0: number
  z0: number
  half: number
  roads: Poly[]
  /** 다리·고가·지하차도 (범위 밖까지 온전한 면) */
  decks: DeckSrc[]
  lines: NetLine[]
  water: Poly[]
  banks: Poly[]
  buildings: Poly[][]
  walls: { pts: XY[]; h: number | null }[]
  waterAt: (x: number, y: number) => number | null
  /** 정밀도로지도 노면 높이 (모형 좌표, 높이는 자료 그대로) */
  hd: { x: number; y: number; z: number }[]
  hdUp: { x: number; y: number; z: number }[]
  dims: ModelDims
  clip: (polys: Poly[]) => Poly[]
}

export interface RoadSystem {
  /** 다듬은 땅: 길·건물 자리 포함, 지하차도를 파기 전 — 물건을 얹는 높이 */
  ground: TerrainGrid
  /** 지형 면: 지하차도·다리 밑을 파낸 것 */
  mesh: TerrainGrid
  /** 지하차도를 껐을 때의 지형 면 (지하차도가 없으면 null) */
  meshShut: TerrainGrid | null
  /** 다리·고가 */
  decks: Deck[]
  /** 지하차도 바닥 */
  floors: Deck[]
  struct: StructMesh[]
  /** 땅 높이 면에서 뺄 곳 (지하차도에서 하늘이 보이는 곳) */
  openings: Poly[]
  /** 다리 밑을 지나는 길 면 */
  lowRoads: Poly[]
  /** 도로 면에서 뺄 선로 자리 (고가 밑으로 선로가 지나는데 수치지도 도로 면이 덮은 곳) */
  railCuts: Poly[]
  /** 이 자리·방향의 물건이 놓일 층: decks·floors를 이은 순서의 번호, 땅이면 -1 */
  levelOf: (x: number, y: number, dir: XY | null, low?: boolean) => number
  /** 선로 높이 (3m 안 선로), 없으면 null */
  railZ: (x: number, y: number) => number | null
  net: RoadNet
  hdOffset: number | null
  stats: { roadCells: number; cityCells: number; pads: number; padsSkipped: number }
}

const ring = (r: XY[]) => [...r, r[0]]
const turfOf = (p: Poly) => turfPolygon([ring(p.outer), ...p.holes.map(ring)])
const polysFrom = (g: { type: string; coordinates: unknown } | null | undefined): Poly[] =>
  !g
    ? []
    : (g.type === 'Polygon' ? [g.coordinates as XY[][]] : (g.coordinates as XY[][][])).map((q) => ({ outer: q[0].slice(0, -1) as XY[], holes: q.slice(1).map((h) => h.slice(0, -1) as XY[]) })).filter((p) => p.outer.length >= 3)

/** 면 a들에서 b들을 뺌 (둘레 상자가 닿는 것끼리만) */
export function minus(a: Poly[], b: Poly[]): Poly[] {
  if (!b.length || !a.length) return a
  const boxes = b.map((p) => ({ p, b: bboxOf([p]) }))
  return a.flatMap((p) => {
    const q = bboxOf([p])
    const hits = boxes.filter(({ b: o }) => !(o[2] < q[0] || o[0] > q[2] || o[3] < q[1] || o[1] > q[3]))
    if (!hits.length) return [p]
    try {
      const cut = hits.length > 1 ? union(featureCollection(hits.map((h) => turfOf(h.p)))) : turfOf(hits[0].p)
      if (!cut) return [p]
      return polysFrom(difference(featureCollection([turfOf(p), cut as ReturnType<typeof turfOf>]))?.geometry)
    } catch {
      return [p]
    }
  })
}

const areaOf = (p: Poly) => Math.abs(p.outer.reduce((s, q, i) => s + (p.outer[(i + p.outer.length - 1) % p.outer.length][0] * q[1] - q[0] * p.outer[(i + p.outer.length - 1) % p.outer.length][1]), 0) / 2)
/** 면들과 띠 하나의 겹침 */
function both(a: Poly[], band: Poly): Poly[] {
  return a.flatMap((p) => {
    try {
      return polysFrom(intersect(featureCollection([turfOf(p), turfOf(band)]))?.geometry).filter((q) => areaOf(q) > 3)
    } catch {
      return []
    }
  })
}

export function roadSystem(inp: RoadSystemInput): RoadSystem {
  const { X0, Y0, z0, half, dims: dm } = inp
  const raw = groundZ({ g: inp.grid, X0, Y0, z0 })
  const inGrid = (x: number, y: number) => {
    const c = (x + X0 - inp.grid.x0) / inp.grid.cell
    const r = (inp.grid.y0 - (y + Y0)) / inp.grid.cell
    return c >= 0 && r >= 0 && c < inp.grid.nx && r < inp.grid.ny
  }
  const ground = (x: number, y: number) => (inGrid(x, y) ? raw(x, y) : null)

  // ── 다리·고가·지하차도: 고가는 이어지는 조각을 한 묶음으로
  const src: DeckSrc[] = [...inp.decks.filter((d) => d.deck === 'bridge'), ...groupOverpasses(inp.decks.filter((d) => d.deck === 'overpass')), ...inp.decks.filter((d) => d.deck === 'underpass')].filter((d) => d.polys.length)
  const size = src.map((s) => (s.deck === 'underpass' ? { thick: 1, rail: 0 } : deckDims(s.kind, s.deck === 'overpass' ? 'overpass' : 'bridge', dm)))
  const ins: NetDeckIn[] = src.map((s, k) => ({
    polys: s.polys,
    deck: s.deck,
    thick: size[k].thick,
    clear: s.deck === 'underpass' ? 4.5 : s.height && s.height > 3 && s.height < 20 ? s.height : dm.overH,
    ...(/철/.test(s.kind) ? { rail: true } : {}),
  }))

  // ── 정밀도로지도 높이 기준을 지형에 맞춤 (땅 위 도로 점의 가운뎃값 차이)
  let hdOffset: number | null = null
  const deckArea = src.length ? areaTest(src.flatMap((s) => s.polys)) : null
  const diffs = inp.hd.filter((p) => !deckArea?.has(p.x, p.y) && ground(p.x, p.y) !== null).map((p) => p.z - z0 - raw(p.x, p.y))
  if (diffs.length >= 20) {
    diffs.sort((a, b) => a - b)
    hdOffset = diffs[diffs.length >> 1]
  }
  const fix = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y, z: p.z - z0 - (hdOffset ?? 0) })
  const netInput = {
    half,
    lines: inp.lines,
    decks: ins,
    ground,
    water: inp.waterAt,
    hd: hdOffset === null ? [] : inp.hd.map(fix),
    hdUp: hdOffset === null ? [] : inp.hdUp.map(fix),
    grade: dm.overGrade / 100,
    waterClear: dm.clearance,
    step: half <= 1000 ? 4 : 8,
  }
  let net0 = buildRoadNet(netInput)
  // 위를 지나는 중심선이 없는 다리(보도교 등): 긴 축을 따라 길을 하나 놓고 다시
  const extra: NetLine[] = []
  src.forEach((s, k) => {
    if (net0.carry[k].length) return
    const ax = axisOf(
      s.polys.flatMap((p) => p.outer),
      s.length,
    )
    if (!ax || ax.L < 2) return
    const L = ax.L + 5
    extra.push({ pts: [[ax.c[0] - ax.u[0] * L, ax.c[1] - ax.u[1] * L], [...ax.c] as XY, [ax.c[0] + ax.u[0] * L, ax.c[1] + ax.u[1] * L]], width: Math.max(2, 2 * ax.W), lanes: null, ...(ins[k].rail ? { rail: true } : {}) })
  })
  if (extra.length) net0 = buildRoadNet({ ...netInput, lines: [...inp.lines, ...extra] })

  // ── 상판 면이 땅보다 높이 떠서 끝나고 옆에 다른 높이의 길이 나란하면, 땅에 닿을 때까지 접속 경사로를 이어 붙임
  const facePolys = src.map((s, k) => (s.deck === 'overpass' ? extendRamps(net0, k, s.polys) : s.polys))

  // ── 높이가 벌어지는 갈래는 따로 가름 (내려가는 램프와 본선)
  const parts: { k: number; polys: Poly[]; lines: CarryLine[] }[] = []
  src.forEach((s, k) => {
    const lines = joinCarry(net0.carry[k])
    if (!lines.length) return
    if (s.deck === 'underpass' || lines.length < 2) {
      parts.push({ k, polys: facePolys[k], lines })
      return
    }
    const { rest, bands } = splitBranches(lines)
    let left = facePolys[k]
    for (const { line, band } of bands) {
      const cut = both(left, band)
      if (!cut.length) continue
      parts.push({ k, polys: cut, lines: [line] })
      left = minus(left, [band])
    }
    // 가르고 남은 부스러기(1㎡ 안팎)는 버림
    parts.push({ k, polys: left.filter((p) => areaOf(p) > 3), lines: rest })
  })
  const order0 = parts.map((p) => p.k)
  const net: RoadNet = {
    ...net0,
    carry: parts.map((p) => p.lines),
    // 끝은 그 조각의 줄이 닿는 것만 (본선 옆 램프 끝을 본선 끝으로 보고 땅을 들어 올리지 않게)
    caps: parts.map((p) => net0.caps[p.k].filter((c) => p.lines.some((l) => l.pts.some((q) => Math.hypot(q[0] - c.at[0], q[1] - c.at[1]) < 6)))),
    crossings: parts.flatMap((p, i) => net0.crossings.filter((c) => c.deck === p.k).map((c) => ({ ...c, deck: i }))),
  }

  // ── 상판·바닥 면
  const all: (Deck | null)[] = parts.map(({ k: k0, polys: full, lines }) => {
    const s = src[k0]
    const polys = inp.clip(full)
    const ax = polys.length ? axisOf(polys.flatMap((p) => p.outer), null) : null
    if (!ax) return null
    const zSpec = { t: 'prof' as const, lines: lines.map((l) => ({ pts: l.pts, z: l.z })) }
    return {
      kind: s.deck === 'underpass' ? 'under' : s.deck,
      net: true,
      sub: s.kind || (s.deck === 'underpass' ? '지하차도' : s.deck === 'overpass' ? '고가차도' : '교량'),
      name: s.name,
      polys,
      ...ax,
      zSpec,
      zTop: deckZFn(zSpec, () => 0),
      thick: size[k0].thick,
      rail: size[k0].rail,
      piers: [],
      railSegs: [],
      bbox: bboxOf(polys),
    } satisfies Deck
  })

  // ── 땅
  const g1 = roadGround(inp.grid, {
    X0,
    Y0,
    z0,
    half,
    roads: inp.roads,
    noRoad: src.filter((s) => s.deck === 'bridge').flatMap((s) => s.polys),
    edges: net.edges,
    water: inp.water,
    waterAt: inp.waterAt,
    banks: inp.banks,
    buildings: inp.buildings,
    walls: inp.walls,
    slope: 0.5,
    city: 9,
  })
  // 건물 자리 평평하게 (길 칸은 그대로)
  const g2 = shapeGround(g1.grid, { X0, Y0, half, roads: [], noRoad: [], water: [], hd: [], pads: inp.buildings, padKeep: g1.road })
  const S = g2.grid
  const cell = S.cell
  const eachCell = (box: [number, number, number, number], pad: number, f: (x: number, y: number, k: number) => void) => {
    const c0 = Math.max(0, Math.floor((box[0] - pad + X0 - S.x0) / cell))
    const c1 = Math.min(S.nx - 1, Math.ceil((box[2] + pad + X0 - S.x0) / cell))
    const r0 = Math.max(0, Math.floor((S.y0 - (box[3] + pad + Y0)) / cell))
    const r1 = Math.min(S.ny - 1, Math.ceil((S.y0 - (box[1] - pad + Y0)) / cell))
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const k = r * S.nx + c
        if (Number.isFinite(S.z[k])) f(S.x0 + (c + 0.5) * cell - X0, S.y0 - (r + 0.5) * cell - Y0, k)
      }
  }
  // 상판이 땅 길과 이어지는 끝: 끝에서 한두 칸은 상판 바로 밑까지 (이음매가 꺼지지 않게)
  const deckHas = all.map((d) => (d ? (x: number, y: number) => d.polys.some((p) => inPoly([x, y], p)) : () => false))
  all.forEach((d, k) => {
    if (!d || d.kind === 'under') return
    eachCell(d.bbox, 0, (x, y, i) => {
      if (!deckHas[k](x, y)) return
      const zt = d.zTop(x, y) + z0
      const atCap = net.caps[k].some((q) => {
        const f = (q.at[0] - x) * q.out[0] + (q.at[1] - y) * q.out[1]
        const t = Math.abs(-(x - q.at[0]) * q.out[1] + (y - q.at[1]) * q.out[0])
        return f >= -1 && f < cell * 1.6 && t < q.hw * 1.5 + 6
      })
      if (atCap) S.z[i] = zt - 0.04
      else if (S.z[i] > zt - 0.3) S.z[i] = zt - 0.3
    })
  })
  const zAt = groundZ({ g: S, X0, Y0, z0 })
  const roadBoxes = inp.roads.map((p) => ({ p, b: bboxOf([p]) }))
  const onRoad = (x: number, y: number) => roadBoxes.some(({ p, b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inPoly([x, y], p))
  const built = buildStructs({ net, ins: order0.map((k) => ins[k]), decks: all, zAt, waterAt: inp.waterAt, onRoad, dims: dm, half, cell })

  // ── 지형 면: 다리 밑은 상판 밑 1m까지, 지하차도는 바닥 밑까지 (옆 옹벽 밖으로 한 칸 — 둘레 띠가 덮음)
  const mesh: TerrainGrid = { ...S, z: S.z.slice() }
  all.forEach((d, k) => {
    if (d?.kind !== 'bridge') return
    eachCell(d.bbox, 0, (x, y, i) => {
      if (deckHas[k](x, y)) mesh.z[i] = Math.min(mesh.z[i], d.zTop(x, y) + z0 - d.thick - 0.6)
    })
  })
  // 길·둔치 안쪽 칸은 20cm 낮춤 (도로 면 위로 흙이 비치지 않게 — 도로 면은 zAt 높이 그대로)
  const { c0: wc, r0: wr, W: ww, H: wh } = g1.win
  for (let r = 1; r + 1 < wh; r++)
    for (let c = 1; c + 1 < ww; c++) {
      const i = r * ww + c
      const inside = g1.cover[i] && g1.cover[i - 1] && g1.cover[i + 1] && g1.cover[i - ww] && g1.cover[i + ww]
      // 둔치는 비탈이라 면과 지형 삼각형이 더 어긋남 → 조금 더
      const cut = (g1.cover[i] === 2 ? 0.2 : 0) + (inside ? 0.2 : 0)
      if (cut) mesh.z[(wr + r) * S.nx + wc + c] -= cut
    }
  const meshShut = all.some((d) => d?.kind === 'under') ? { ...mesh, z: mesh.z.slice() } : null
  all.forEach((d, k) => {
    if (d?.kind === 'under') {
      const pts = d.polys.flatMap((p) => [p.outer, ...p.holes])
      eachCell(d.bbox, cell * 1.6, (x, y, i) => {
        const inside = deckHas[k](x, y)
        if (!inside && !pts.some((r) => nearRing(x, y, r, cell * 1.1))) return
        const f = d.zTop(x, y) + z0
        if (S.z[i] - f > 0.2) mesh.z[i] = f - 0.5
        else mesh.z[i] = Math.min(S.z[i], f - 0.1)
      })
    }
  })

  // ── 면 나누기
  const floorsPoly = all.flatMap((d, k) => (d?.kind === 'under' ? minus(d.polys, built.covers.get(k) ?? []) : []))
  const lowRoads: Poly[] = []
  const bridges = all.filter((d): d is Deck => d?.kind === 'bridge')
  if (bridges.length) {
    const area = areaTest(bridges.flatMap((d) => d.polys))
    for (const e of net.edges) {
      if (e.rail) continue
      let run: XY[] = []
      const flush = () => {
        if (run.length >= 2) {
          const { left, right } = ribbon(run, e.hw * 2)
          lowRoads.push({ outer: [...right, ...[...left].reverse()], holes: [] })
        }
        run = []
      }
      e.pts.forEach((p, i) => {
        const on = e.lv[i] < 0 && [p, e.pts[i - 1], e.pts[i + 1]].some((q) => q && area.has(q[0], q[1]))
        if (on) run.push(p)
        else flush()
      })
      flush()
    }
  }

  // 땅 길이 건너지 않는 선로 자리는 도로 면에서 뺌 (건널목은 그대로)
  const railCuts: Poly[] = []
  const lowRoad = net.edges.filter((e) => !e.rail).flatMap((e) => e.pts.slice(1).flatMap((b, i) => (e.lv[i] < 0 || e.lv[i + 1] < 0 ? [{ a: e.pts[i], b, hw: e.hw }] : [])))
  const onLow = (x: number, y: number) =>
    lowRoad.some(({ a, b, hw }) => {
      if (Math.abs(a[0] - x) > hw + 12 || Math.abs(a[1] - y) > hw + 12) return false
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const u: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
      const f = (x - a[0]) * u[0] + (y - a[1]) * u[1]
      return f > -1.5 && f < L + 1.5 && Math.abs((x - a[0]) * u[1] - (y - a[1]) * u[0]) < hw + 1
    })
  for (const e of net.edges) {
    if (!e.rail) continue
    let run: XY[] = []
    const flush = () => {
      if (run.length >= 2) {
        const { left, right } = ribbon(run, 5.4)
        railCuts.push({ outer: [...right, ...[...left].reverse()], holes: [] })
      }
      run = []
    }
    e.pts.forEach((p, i) => {
      const cross = e.lv[i] >= 0 || zAt(p[0], p[1]) - e.z[i] > RAIL_TUNNEL || onLow(p[0], p[1])
      if (!cross && onRoad(p[0], p[1])) {
        if (!run.length && i && e.lv[i - 1] < 0) run.push(e.pts[i - 1])
        run.push(p)
      } else {
        if (run.length && !cross) run.push(p)
        flush()
      }
    })
    flush()
  }

  // ── 물건의 층
  const list = all.map((d, k) => ({ d, k })).filter((o): o is { d: Deck; k: number } => !!o.d)
  const decks = list.filter((o) => o.d.kind !== 'under')
  const floors = list.filter((o) => o.d.kind === 'under')
  const order = [...decks, ...floors]
  const reach = (lines: { pts: XY[]; hw: number }[], x: number, y: number, dir: XY | null, ok: (l: number, i: number) => boolean, align = 0.85) => {
    let best = Infinity
    lines.forEach((l, li) => {
      for (let i = 0; i + 1 < l.pts.length; i++) {
        if (!ok(li, i)) continue
        const [ax, ay] = l.pts[i]
        const dx = l.pts[i + 1][0] - ax
        const dy = l.pts[i + 1][1] - ay
        const L2 = dx * dx + dy * dy
        if (!L2) continue
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2))
        const d = Math.hypot(x - ax - t * dx, y - ay - t * dy) / (l.hw + 0.5)
        if (d >= best) continue
        if (dir && Math.abs(dx * dir[0] + dy * dir[1]) / Math.sqrt(L2) < align) continue
        best = d
      }
    })
    return best
  }
  // 면 가까이 땅 길만 추려 둠
  const lowNear = order.map(({ d }) => net.edges.filter((e) => !e.rail && e.lv.some((l) => l < 0) && e.pts.some(([x, y]) => x > d.bbox[0] - 20 && x < d.bbox[2] + 20 && y > d.bbox[1] - 20 && y < d.bbox[3] + 20)))
  /** 가장 가까운 밑 길까지 거리 (m) */
  const lowDist = (o: number, x: number, y: number) => {
    let best = Infinity
    for (const e of lowNear[o]) e.pts.forEach((p, i) => (best = e.lv[i] < 0 ? Math.min(best, Math.hypot(p[0] - x, p[1] - y) - e.hw) : best))
    return best
  }
  /** @param toLow 신호등·횡단보도처럼 교차로에 딸린 것: 상판 밑 20m 안에 길이 지나면 밑으로 */
  const levelOf = (x: number, y: number, dir: XY | null, toLow = false): number => {
    for (let o = 0; o < order.length; o++) {
      const { d, k } = order[o]
      if (x < d.bbox[0] || x > d.bbox[2] || y < d.bbox[1] || y > d.bbox[3] || !deckHas[k](x, y)) continue
      if (toLow && d.kind !== 'under' && lowDist(o, x, y) < 20) continue
      // 밑으로 길이 지나는 네거리에선 상판 길과 거의 나란한 선만 상판 위로 (좌·우회전 유도선이 상판에 얹히지 않게)
      const up = reach(net.carry[k], x, y, dir, () => true, dir && d.kind !== 'under' && lowDist(o, x, y) < 12 ? 0.98 : 0.85)
      if (up === Infinity && dir && d.kind !== 'under' && lowDist(o, x, y) < 12) continue
      const low = reach(lowNear[o], x, y, dir, (l, i) => lowNear[o][l].lv[i] < 0 && lowNear[o][l].lv[i + 1] < 0)
      if (d.kind === 'bridge') {
        if (low < 1 && low < up) continue
        return o
      }
      if (d.kind === 'under' && !(built.covers.get(k) ?? []).some((p) => inPoly([x, y], p))) return o
      if (up <= 1.3 && up <= low) return o
    }
    return -1
  }
  const rails = net.edges.filter((e) => e.rail)
  const railZ = (x: number, y: number): number | null => {
    let bd = 9
    let z: number | null = null
    for (const e of rails)
      for (let i = 0; i + 1 < e.pts.length; i++) {
        const [ax, ay] = e.pts[i]
        if (Math.abs(ax - x) > 15 || Math.abs(ay - y) > 15) continue
        const dx = e.pts[i + 1][0] - ax
        const dy = e.pts[i + 1][1] - ay
        const L2 = dx * dx + dy * dy
        const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0
        const d = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2
        if (d >= bd) continue
        bd = d
        z = e.z[i] + (e.z[i + 1] - e.z[i]) * t
      }
    return z
  }
  return {
    ground: S,
    mesh,
    meshShut,
    decks: decks.map((o) => o.d),
    floors: floors.map((o) => o.d),
    struct: built.meshes,
    openings: floorsPoly,
    railCuts,
    lowRoads,
    levelOf,
    railZ,
    net,
    hdOffset,
    stats: { ...g1.stats, pads: g2.stats.pads, padsSkipped: g2.stats.padsSkipped },
  }
}

/**
 * 고가 끝에서 땅으로 이어지는 길 가운데, 바로 옆에 40cm 넘게 낮은(높은) 길이 나란한 구간을 상판 줄에 더함.
 * 그대로 두면 두 길의 높이가 땅 칸에서 섞여 울퉁불퉁해짐 (동운고가 남쪽 램프: 상판 면이 땅 위 2m에서 끝남).
 * net의 길 층·이어짐·끝을 고치고, 넓힌 면을 돌려줌.
 */
function extendRamps(net: RoadNet, k: number, polys: Poly[]): Poly[] {
  const add: Poly[] = []
  net.caps[k] = net.caps[k].map((cap) => {
    for (const e of net.edges) {
      if (e.rail || e.pts.length < 3) continue
      const n = e.pts.length
      const atA = Math.hypot(e.pts[0][0] - cap.at[0], e.pts[0][1] - cap.at[1]) < 1
      const atB = Math.hypot(e.pts[n - 1][0] - cap.at[0], e.pts[n - 1][1] - cap.at[1]) < 1
      if (!atA && !atB) continue
      const idx = Array.from({ length: n }, (_, i) => (atA ? i : n - 1 - i))
      const p0 = e.pts[idx[0]]
      const p1 = e.pts[idx[1]]
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1
      if (e.lv[idx[1]] >= 0 || ((p1[0] - p0[0]) * cap.out[0] + (p1[1] - p0[1]) * cap.out[1]) / L < 0.7) continue
      let m = 0
      for (let j = 0; j < n && j * 4 < 120; j++) {
        const p = e.pts[idx[j]]
        const a = e.pts[idx[Math.max(0, j - 1)]]
        const b = e.pts[idx[Math.min(n - 1, j + 1)]]
        const dl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        const u: XY = [(b[0] - a[0]) / dl, (b[1] - a[1]) / dl]
        let gap = 0
        for (const o of net.edges) {
          if (o === e || o.rail) continue
          o.pts.forEach((q, i) => {
            if (o.lv[i] >= 0) return
            const d = Math.hypot(q[0] - p[0], q[1] - p[1])
            if (d > e.hw + o.hw + 8 || d < 1.5) return
            const c = o.pts[Math.max(0, i - 1)]
            const f = o.pts[Math.min(o.pts.length - 1, i + 1)]
            const fl = Math.hypot(f[0] - c[0], f[1] - c[1]) || 1
            if (Math.abs(((f[0] - c[0]) * u[0] + (f[1] - c[1]) * u[1]) / fl) < 0.8) return
            gap = Math.max(gap, Math.abs(e.z[idx[j]] - o.z[i]))
          })
        }
        if (gap < 0.4) break
        m = j
      }
      if (m < 1) continue
      const take = idx.slice(0, m + 1)
      const pts = take.map((i) => e.pts[i])
      net.carry[k].push({ pts, z: take.map((i) => e.z[i]), hw: e.hw })
      // 마지막 점은 땅과 상판이 만나는 곳이라 땅으로 둠
      for (const i of take.slice(0, -1)) e.lv[i] = k
      const back: XY = [pts[0][0] - cap.out[0] * 1.5, pts[0][1] - cap.out[1] * 1.5]
      const { left, right } = ribbon([back, ...pts], e.hw * 2)
      add.push({ outer: [...right, ...[...left].reverse()], holes: [] })
      const end = pts[pts.length - 1]
      const pre = pts[pts.length - 2]
      const el = Math.hypot(end[0] - pre[0], end[1] - pre[1]) || 1
      return { ...cap, at: end, out: [(end[0] - pre[0]) / el, (end[1] - pre[1]) / el] as XY, hw: e.hw }
    }
    return cap
  })
  if (!add.length) return polys
  try {
    const u = union(featureCollection([...polys, ...add].map(turfOf)))
    return polysFrom(u?.geometry)
  } catch {
    return [...polys, ...add]
  }
}

function nearRing(x: number, y: number, r: XY[], d: number): boolean {
  for (let i = 0; i < r.length; i++) {
    const [ax, ay] = r[i]
    const [bx, by] = r[(i + 1) % r.length]
    const dx = bx - ax
    const dy = by - ay
    const L2 = dx * dx + dy * dy
    const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0
    if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= d) return true
  }
  return false
}

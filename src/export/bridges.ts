// 다리·고가 상판 (2026-11-16 사용자 결정: 상판·난간·교각까지).
// 자료: 수치지도 교량(A007: 명칭·종류 도로교/보도교/철교·연장·폭)·입체교차부(A009: 고가차도/지하차도, 높이는 대개 0 = 모름).
//  - 교량: 상판 높이는 상판 위 정밀도로지도 노면 높이와 상판 둘레 바로 밖에서 이어지는 도로 높이를 거리로 섞은 면(없으면 양 끝 너머 땅),
//    물 위는 상판 밑이 물에서 0.3m 뜨게 하고 물에서 멀어지면 8%로 내려옴 (둘 중 높은 값).
//    (2026-11-16 광천교: 바닥 모양이 217m로 속성 길이 77.6m보다 길어 — 하천을 따라 덮은 부분 — 양 끝만 이으면 가운데가 땅보다 낮았음)
//    두께 도로교 1.2m·보도교 0.5m·철교 1.5m, 난간(긴 변을 따라) 도로교 1.0m·보도교 1.1m, 교각 약 25m(보도교 20m) 간격 — 상판 밑이 땅에서 1.5m 넘게 뜬 곳만.
//  - 고가차도: 같은 이름 조각을 묶고(본선 + 연결로가 Y·L자로 갈라지기도 함 — 동운고가 11조각), 합친 바닥의 가지 끝(=램프 끝)에서
//    길을 따라 잰 거리 × 경사 6%로 올라 (높이 속성 또는 5m 밑 높이) + 상판 1.4m까지. 교각은 조각마다 긴 축을 따라 약 30m 간격.
//  - 지하차도는 그리지 않음 (땅 밑).
//  - 접속 경사로 (2026-12-03 사용자 결정, 동운고가): 고가 면이 끝난 가지 끝 15m 안에 그 방향과 나란한 옹벽(높이 1m 넘음)이 있으면
//    그 너머는 옹벽 사이 흙 경사로로 봄 — 가지 끝 높이 = 옹벽 높이(상판 최고 높이 − 1m까지), 모형 땅을 그 높이에서 경사 6%로
//    내려오게 높임(siteModel.approachRamps). 도로중심선이 옆길과 합쳐지거나 휘는 곳에서 멈춤(2026-12-23, roadNet.openRun). 예전엔 가지 끝을 땅 높이로 잡아 갈림목 쪽 상판이 일찍 낮아졌음(동운고가 3곳 옆 옹벽 3~3.5m).
//  - 정밀도로지도 위 층 노면 높이(2026-12-03 — 한 칸에 고가 위·아래 차선이 겹칠 때 위 층)가 있으면: 교량은 그 높이를 먼저,
//    고가는 상판 안에 3점 넘게 있으면 경사 규칙 대신 그 실측 높이 + 가지 끝(땅 높이)을 거리로 섞은 면.
//  - 다리 밑 도로 (2026-12-23 제2광천교): 교량 높이는 다리 위 길이 드나드는 곳만 보고 이음 — 밑길·물 위·모형 가장자리·맞닿은 다른 다리는 뺌
//    (roadNet.underPaths, underBridge). 이은 면이 6m에 6% 넘게 꺾이면 이음점 사이를 고른 경사로 폄(evenDeck).
//  - 끊긴 고가 (2026-12-23 동운고가 남쪽): 중심선이 잇는 10m 안 틈은 상판으로 메움(roadNet.deckGaps).
//  - 고가끼리 위아래로 엇갈리는 곳 (2026-12-22 사용자: 동운고가 북쪽 고리가 위, 본선이 아래 — 다른 고가에서도): 겹쳐 그려진 두 조각이
//    서로를 가로지르면(deckLevels) 층을 나눠 따로 상판을 만듦. 땅에 먼저 닿는 길이 아래, 다른 길은 그 위로 통과 높이(고가 밑 높이)만큼 뜸.

import { DEFAULT_DIMS, type ModelDims } from './modelDims'
import { crossingPairs, inPoly, layersOf, type Poly, type XY } from './deckLevels'
import { pickDeckSpots, seamHeight, type ZPt } from './deckSpots'
import { cut } from './drape'
import { alongLine, deckGaps, openRun, roadNet, type DeckJoin } from './roadNet'
import { rampGrade } from './roadSlopes'

export { inPoly }

export interface DeckSrc {
  polys: Poly[]
  name: string
  kind: string
  deck: 'bridge' | 'overpass' | 'underpass'
  length: number | null
  height: number | null
  /** 이 다리 밑을 지나는 길 */
  under?: UnderRoad[]
  /** 다리 위 길이 드나드는 곳 (모르면 없음) */
  joins?: DeckJoin[]
}

/** 다리 밑을 지나는 길: 1m 간격 가운데 선(다리 밖 30~60m까지)·폭 */
export interface UnderRoad {
  pts: XY[]
  w: number
  /** 보도 */
  walk?: boolean
  /** 나란히 다리 밑으로 들어가는 옆 차로까지의 반 폭: 자리마다 [왼쪽, 오른쪽] (0 = 없음, underBridge.splitLanes) */
  side?: [Float32Array, Float32Array]
}

export interface Deck {
  kind: 'bridge' | 'overpass'
  /** 도로교·보도교·철교·고가차도 */
  sub: string
  name: string
  polys: Poly[]
  /** 긴 축: 가운데 c, 방향 u(길이)·v(폭), 반 길이 L·반 폭 W */
  c: XY
  u: XY
  v: XY
  L: number
  W: number
  /** 상판 윗면 높이 (모형 높이) — zSpec과 땅 높이로 만든 함수 (deckZFn) */
  zTop: (x: number, y: number) => number
  /** 상판 높이 자료 (일꾼에 넘길 때 이것으로 zTop을 다시 만듦) */
  zSpec: DeckZSpec
  thick: number
  /** 난간 높이 (0 = 없음) */
  rail: number
  /** 교각: 가운데, 상판 방향(along), 폭 방향 반 길이, 두께 반 */
  piers: { c: XY; along: XY; half: number; th: number }[]
  /** 난간을 세울 변 (긴 축과 나란하고 바깥이 도로가 아닌 바깥 변, 반시계 고리 순서) */
  railSegs: [XY, XY][]
  bbox: [number, number, number, number]
  /** 접속 경사로 (고가 가지 끝 너머 옹벽 사이 흙 경사로): 가지 끝 변의 가운데·바깥 방향·폭·끝 높이(땅 위 m)·길이·끝 변의 양 모서리 */
  approaches?: { tip: XY; dir: XY; width: number; h: number; L: number; corners?: [XY, XY] }[]
  /** 밑이 막힌 흙 경사로 (옆면이 땅까지 — 밑면·교각 없음) */
  solid?: boolean
  /** 고가 바닥과 옆 도로 면 사이의 좁은 틈 (땅 위 도로로 칠함 — 지도의 도로경계가 고가 둘레를 1~2m 비워 두어 흙바닥이 비쳤음) */
  skirt?: Poly[]
  /** 고가 밑 도로 면에서 내 대지를 뺀 것 (대지 위로 고가가 지나갈 때만 — siteClear.ts) */
  foot?: Poly[]
  /** 고가 밑·옆 도로에서 적색 포장 자리를 뺀 것 (groundCover.roadFaces) */
  plain?: { polys: Poly[]; skirt: Poly[] }
  /** 다른 고가에 딸린 조각 (옆 램프·접속 경사로 — '다리·고가 몇 곳'에 세지 않음) */
  part?: boolean
  /** 다른 고가 길 위로 엇갈려 지나는 곳 수 (위에 있는 상판에만) */
  over?: number
  /** 이 다리 밑을 지나는 길 (underBridge.ts) */
  under?: UnderRoad[]
  /** 상판 높이를 표고점(deckSpots.ts)이나 정밀도로지도로 정함 */
  measured?: boolean
  /** 고가의 끝 가운데 땅보다 높은 끝 (앞길이 둑 위 — 표고점으로 앎) */
  raised?: DeckJoin[]
  /** 다리 위 길이 드나드는 곳 (모르면 없음) — 여기서만 앞 도로와 이음 */
  joins?: DeckJoin[]
}

function hull(pts: XY[]): XY[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lo: XY[] = []
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop()
    lo.push(q)
  }
  const up: XY[] = []
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop()
    up.push(q)
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)]
}

/** 폭이 길이의 이 비율을 넘어야 (넓적해야) 짧은 쪽이 건너는 방향일 수 있음 — 광천1교 0.8 */
const STUBBY = 0.5

/** 가장 작은 둘레 사각형 (긴 축 = 속성 연장과 더 가까운 변) */
function axisOf(pts: XY[], length: number | null): { c: XY; u: XY; v: XY; L: number; W: number } | null {
  const h = hull(pts)
  if (h.length < 3) return null
  let best: { area: number; e: XY; a0: number; a1: number; b0: number; b1: number } | null = null
  for (let i = 0; i < h.length; i++) {
    const [ax, ay] = h[i]
    const [bx, by] = h[(i + 1) % h.length]
    const len = Math.hypot(bx - ax, by - ay)
    if (len < 1e-6) continue
    const e: XY = [(bx - ax) / len, (by - ay) / len]
    let a0 = Infinity
    let a1 = -Infinity
    let b0 = Infinity
    let b1 = -Infinity
    for (const [x, y] of h) {
      const a = x * e[0] + y * e[1]
      const b = -x * e[1] + y * e[0]
      a0 = Math.min(a0, a)
      a1 = Math.max(a1, a)
      b0 = Math.min(b0, b)
      b1 = Math.max(b1, b)
    }
    const area = (a1 - a0) * (b1 - b0)
    if (!best || area < best.area) best = { area, e, a0, a1, b0, b1 }
  }
  if (!best) return null
  const { e, a0, a1, b0, b1 } = best
  const ea = a1 - a0
  const eb = b1 - b0
  const along = (a0 + a1) / 2
  const acr = (b0 + b1) / 2
  const c: XY = [along * e[0] - acr * e[1], along * e[1] + acr * e[0]]
  let useE = ea >= eb
  if (length && length > 0 && Math.min(ea, eb) > 0.6 * Math.max(ea, eb)) useE = Math.abs(ea - length) <= Math.abs(eb - length)
  const u: XY = useE ? e : [-e[1], e[0]]
  const v: XY = [-u[1], u[0]]
  return { c, u, v, L: (useE ? ea : eb) / 2, W: (useE ? eb : ea) / 2 }
}

/** 점 c를 지나는 가로선(v 방향)이 상판 안에 있는 구간들 (c에서 잰 거리, ±W 안) */
function deckCuts(polys: Poly[], c: XY, v: XY, W: number): [number, number][] {
  const u: XY = [v[1], -v[0]]
  const ts: [number, number][] = []
  for (const p of polys) {
    const xs: number[] = []
    for (const r of [p.outer, ...p.holes])
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const a = (r[j][0] - c[0]) * u[0] + (r[j][1] - c[1]) * u[1]
        const b = (r[i][0] - c[0]) * u[0] + (r[i][1] - c[1]) * u[1]
        if (a > 0 === b > 0) continue
        const t = a / (a - b)
        xs.push((r[j][0] + (r[i][0] - r[j][0]) * t - c[0]) * v[0] + (r[j][1] + (r[i][1] - r[j][1]) * t - c[1]) * v[1])
      }
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) ts.push([Math.max(-W, xs[k]), Math.min(W, xs[k + 1])])
  }
  // 붙은 조각은 하나로
  ts.sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const t of ts) {
    const last = out[out.length - 1]
    if (last && t[0] <= last[1] + 0.5) last[1] = Math.max(last[1], t[1])
    else if (t[1] > t[0]) out.push([...t])
  }
  return out
}

/** 점 q에서 상판이 가장 좁은 방향의 가운데와 반폭 (v부터 15°씩) */
function narrowAt(polys: Poly[], q: XY, v: XY): { c: XY; along: XY; half: number } | null {
  let best: { c: XY; along: XY; half: number } | null = null
  for (let k = 0; k < 12; k++) {
    const t = (k * Math.PI) / 12
    const w: XY = [v[0] * Math.cos(t) - v[1] * Math.sin(t), v[0] * Math.sin(t) + v[1] * Math.cos(t)]
    const hit = deckCuts(polys, q, w, 1e4).find(([a, b]) => a <= 0 && b >= 0)
    if (!hit) continue
    const half = (hit[1] - hit[0]) / 2
    if (best && half >= best.half * 0.98) continue
    const m = (hit[0] + hit[1]) / 2
    best = { c: [q[0] + w[0] * m, q[1] + w[1] * m], along: [w[1], -w[0]], half }
  }
  return best
}

function bboxOf(polys: Poly[]): [number, number, number, number] {
  let a = Infinity
  let b = Infinity
  let c = -Infinity
  let d = -Infinity
  for (const p of polys)
    for (const [x, y] of p.outer) {
      a = Math.min(a, x)
      b = Math.min(b, y)
      c = Math.max(c, x)
      d = Math.max(d, y)
    }
  return [a, b, c, d]
}

/** 다리 종류마다 상판 두께·난간 높이·교각 간격 */
/** 상판 치수 (어림 치수 modelDims — 기본: 고가 1.4m·난간 1.0m·교각 30m, 보도교 0.5·1.1·20, 철교 1.5·난간 없음·25, 도로교 1.2·1.0·25) */
export type DeckDims = Pick<ModelDims, 'thickRoad' | 'thickWalk' | 'thickRail' | 'thickOver' | 'railRoad' | 'railWalk' | 'spanRoad' | 'spanWalk' | 'spanOver' | 'overH' | 'overGrade' | 'clearance'>

function dims(sub: string, kind: 'bridge' | 'overpass', m: DeckDims): { thick: number; rail: number; span: number } {
  if (kind === 'overpass') return { thick: m.thickOver, rail: m.railRoad, span: m.spanOver }
  if (/보도/.test(sub)) return { thick: m.thickWalk, rail: m.railWalk, span: m.spanWalk }
  if (/철/.test(sub)) return { thick: m.thickRail, rail: 0, span: m.spanRoad }
  return { thick: m.thickRoad, rail: m.railRoad, span: m.spanRoad }
}

export interface DeckOpts {
  /** 도로 면 안인지 (상판 둘레에서 이어지는 도로 높이를 고를 때) */
  onRoad?: (x: number, y: number) => boolean
  /** 정밀도로지도 노면 높이 (모형 높이로 맞춘 것) */
  hd?: { x: number; y: number; z: number }[]
  /** 정밀도로지도 고가·다리 위 층 노면 높이 (모형 높이로 맞춘 것, 2026-12-03) */
  hdDeck?: { x: number; y: number; z: number }[]
  /** 상판 자리 안에 찍힌 수치지도 표고점 (모형 높이) — 상판 윗면 높이 (deckSpots.ts) */
  spots?: ZPt[]
  /** 옹벽 사이 둑길에 이어지는 상판 끝 둘레인지 (bankRoads.ts) — 길 폭 안에서는 거의 평평함 */
  bankEnd?: (x: number, y: number) => boolean
  /** 물 높이 */
  waterAt?: (x: number, y: number) => number | null
  /** 다리 밑 땅 높이를 믿을 수 있는 자리 (단으로 세운 하천 둘레) — 밑길이 지날 높이를 땅을 파지 않고 상판을 올려 냄 */
  known?: (x: number, y: number) => boolean
  /** 보도 중심선 (모형 좌표) — 다리 밑 산책로 알아보기 */
  walks?: XY[][]
  /** 모형 범위 반쪽 (잘린 끝 알아보기) */
  half?: number
  /** 어림 치수 (없으면 기본값) */
  dims?: DeckDims
  /** 겹치거나 붙은 면을 하나로 (고가 조각 이음매의 옆면·안쪽 난간을 없앰) */
  merge?: (polys: Poly[]) => Poly[]
  /** 살짝 어긋난 조각 경계를 맞춤 (층을 나눠 따로 합칠 때, 층 사이 이음매가 벌어지지 않게) */
  weld?: (polys: Poly[]) => Poly[]
  /** 도로중심선 (모형 좌표) — 고가끼리 엇갈리는 곳 알아보기 */
  lines?: XY[][]
  /** 그 도로의 폭 (m, 선마다) */
  widths?: Map<XY[], number>
  /** 옹벽 (모형 좌표, 상단 선·높이) — 고가 접속 경사로 알아보기 */
  walls?: { pts: XY[]; h: number | null; top: boolean }[]
}

/** 가지 끝 k의 변·바깥 방향: 길을 따라 12~24m 떨어진 칸들의 가운데 → 끝 변의 가운데 방향 (변을 못 찾으면 끝 칸과 8m 안 칸들의 옆 폭) */
function approachOf(rd: RampData, polys: Poly[], k: number): TipEdge | null {
  const E = rd.Es[k]
  const corner = rd.tips[k]
  /** 길을 따라 lo~hi m 떨어진 칸들의 가운데에서 이 점으로 */
  const from = (lo: number, hi: number): ((tip: XY) => XY | null) | null => {
    let sx = 0
    let sy = 0
    let n = 0
    for (let i = 0; i < E.length; i++) {
      const d = (E[i] / 2) * rd.cell
      if (E[i] < 0 || d < lo || d > hi) continue
      const p = rd.at(i)
      sx += p[0]
      sy += p[1]
      n++
    }
    if (!n) return null
    return (tip) => {
      const [dx, dy] = [tip[0] - sx / n, tip[1] - sy / n]
      const L = Math.hypot(dx, dy)
      return L < 1 ? null : [dx / L, dy / L]
    }
  }
  /** 끝 칸은 끝 변의 모서리일 때가 많아, 변의 가운데로 방향을 다시 잼 */
  const edgeFrom = (to: (tip: XY) => XY | null, dir: XY): TipEdge | null => {
    const edge = tipEdge(polys, corner, dir)
    const dir2 = edge && to(edge.tip)
    return edge && dir2 ? { ...edge, dir: dir2 } : null
  }
  const to = from(12, 24)
  const dir = to?.(corner)
  if (!to || !dir) return null
  const first = edgeFrom(to, dir)
  // 끝 변은 길 방향과 거의 직각이어야 함. 끝이 넓으면(20m 넘게) 가까운 칸들이 한쪽으로 쏠려 방향이 틀어지므로 더 먼 칸으로 다시 봄
  const square = (e: TipEdge | null) => {
    if (!e?.corners) return false
    const [a, b] = e.corners
    return Math.abs((b[0] - a[0]) * e.dir[0] + (b[1] - a[1]) * e.dir[1]) < 0.5 * e.width
  }
  if (!square(first))
    for (const [lo, hi] of [
      [24, 40],
      [40, 60],
    ]) {
      const far = from(lo, hi)
      const d = far?.(corner)
      const e = far && d ? edgeFrom(far, d) : null
      if (square(e)) return e
    }
  if (first) return first
  let lo = Infinity
  let hi = -Infinity
  let n = 0
  for (let i = 0; i < E.length; i++) {
    if (E[i] < 0 || (E[i] / 2) * rd.cell >= 8) continue
    const [x, y] = rd.at(i)
    const t = -(x - corner[0]) * dir[1] + (y - corner[1]) * dir[0]
    lo = Math.min(lo, t)
    hi = Math.max(hi, t)
    n++
  }
  if (n < 2) return null
  return { tip: corner, dir, width: Math.max(4, hi - lo + rd.cell) }
}

interface TipEdge {
  /** 끝 변의 가운데 */
  tip: XY
  dir: XY
  width: number
  /** 끝 변의 양 모서리 (바깥 방향의 오른쪽, 왼쪽) */
  corners?: [XY, XY]
}

/** 가지 끝 변: 가지 끝 칸에 가까운 변에서 시작해 양쪽으로, 바깥 방향을 가로막는(45° 넘게 다른) 변들을 이은 것 */
function tipEdge(polys: Poly[], tip: XY, dir: XY): Omit<TipEdge, 'dir'> | null {
  const cross = (a: XY, b: XY) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    return len < 0.05 || Math.abs(((b[0] - a[0]) * dir[0] + (b[1] - a[1]) * dir[1]) / len) < 0.7
  }
  for (const p of polys) {
    const o = p.outer
    const n = o.length
    let start = -1
    let near = 4
    for (let i = 0; i < n; i++) {
      const [a, b] = [o[i], o[(i + 1) % n]]
      const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2
      if (L2 < 1 || !cross(a, b)) continue
      const t = Math.max(0, Math.min(1, ((tip[0] - a[0]) * (b[0] - a[0]) + (tip[1] - a[1]) * (b[1] - a[1])) / L2))
      const d = Math.hypot(tip[0] - a[0] - t * (b[0] - a[0]), tip[1] - a[1] - t * (b[1] - a[1]))
      if (d < near) [near, start] = [d, i]
    }
    if (start < 0) continue
    let i0 = start
    let i1 = (start + 1) % n
    for (let k = 0; k < n && cross(o[(i0 - 1 + n) % n], o[i0]); k++) i0 = (i0 - 1 + n) % n
    for (let k = 0; k < n && cross(o[i1], o[(i1 + 1) % n]); k++) i1 = (i1 + 1) % n
    const [a, b] = [o[i0], o[i1]]
    const width = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (width < 3) continue
    // 반시계 고리라 바깥을 볼 때 앞 꼭짓점이 오른쪽
    return { tip: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], width, corners: [a, b] }
  }
  return null
}

/** 옆 램프의 가장 가파른 평균 경사 (동운고가 남쪽 램프가 약 12~14%) — 이보다 가파를 때만 땅에 닿는 곳을 지도에 그려진 끝보다 더 내보냄 */
const RAMP_MAX = 0.14
/** 램프 폭이 이 비율 넘게 벌어지면 옆길과 합쳐지는 땅 */
const FLARE = 1.15

/** 옹벽이 끝 너머로 이만큼은 나가 있어야 접속 경사로로 봄 (m) */
const WALL_OUT = 6

/**
 * 가지 끝 15m 안, 바깥 방향과 나란한(25° 안) 옹벽 상단 선의 높이 (가장 높은 것, 없으면 0).
 * 끝 너머로 이어지는 옹벽만 (2026-12-23: 고가 면이 이미 옹벽 사이 경사로까지 덮은 곳에서, 안쪽에 선 옹벽을 보고 입구를 지나
 * 50~100m를 더 이어 버렸음 — 광암고가교 북쪽 끝)
 */
function wallLiftAt(walls: NonNullable<DeckOpts['walls']>, tip: XY, dir: XY): number {
  let best = 0
  for (const w of walls) {
    if (!w.top || !w.h || w.h < 1) continue
    if (!w.pts.some((p) => (p[0] - tip[0]) * dir[0] + (p[1] - tip[1]) * dir[1] > WALL_OUT && Math.abs((p[0] - tip[0]) * dir[1] - (p[1] - tip[1]) * dir[0]) < 15)) continue
    for (let i = 0; i + 1 < w.pts.length; i++) {
      const [a, b] = [w.pts[i], w.pts[i + 1]]
      const sx = b[0] - a[0]
      const sy = b[1] - a[1]
      const L = Math.hypot(sx, sy)
      if (L < 1 || Math.abs((sx * dir[0] + sy * dir[1]) / L) < 0.9) continue
      const t = Math.max(0, Math.min(1, ((tip[0] - a[0]) * sx + (tip[1] - a[1]) * sy) / (L * L)))
      if (Math.hypot(a[0] + sx * t - tip[0], a[1] + sy * t - tip[1]) <= 15) best = Math.max(best, w.h)
    }
  }
  return best
}

/** 램프 조각이 끝 쪽에서 벌어지기 시작하는 거리 (머리에서, m) — 끝까지 고르면 len */
function flareAt(p: Poly, from: XY, dir: XY, len: number): number {
  const across = (s: number) => {
    const ts: number[] = []
    p.outer.forEach((a, i) => {
      const b = p.outer[(i + 1) % p.outer.length]
      const [sa, sb] = [a, b].map((q) => (q[0] - from[0]) * dir[0] + (q[1] - from[1]) * dir[1] - s)
      if (sa > 0 === sb > 0) return
      const k = sa / (sa - sb)
      ts.push(-(a[0] + (b[0] - a[0]) * k - from[0]) * dir[1] + (a[1] + (b[1] - a[1]) * k - from[1]) * dir[0])
    })
    return ts.length > 1 ? Math.max(...ts) - Math.min(...ts) : 0
  }
  const steps = Array.from({ length: Math.max(1, Math.floor(len - 1)) }, (_, k) => k + 0.5)
  const ws = steps.map(across)
  const usual = [...ws].sort((a, b) => a - b)[ws.length >> 1]
  let k = steps.length
  while (k > 0 && ws[k - 1] > FLARE * usual) k--
  return k === steps.length ? len : steps[k]
}

const widthAcross = (p: Poly) => axisOf(p.outer, null)?.W ?? 0

/** 점이 고리 변에서 r m 안인지 */
function nearRing([x, y]: XY, r: XY[], d: number): boolean {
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


/**
 * 고가 램프 높이장 (2026-11-16): 같은 이름 조각들을 2m 칸으로 합친 바닥에서 길을 따라 잰 거리로 가지 끝(램프 끝)을 찾고,
 * 가장 가까운 끝까지의 거리(길을 따라) × 경사로 높이를 정한다. 조각 이음매·나란한 상하행 조각에 흔들리지 않게.
 * 끝 = 한쪽 끝에서 가장 먼 칸 A + A에서 잰 거리가 둘레 25m 안에서 가장 큰 칸(가지 끝)들.
 */
/** 고가 바닥 격자와 가지 끝마다 길을 따라 잰 칸 거리 (칸 거리 2 = 칸 하나, 못 가는 칸 -1). 엇갈리는 길이 있으면 층마다 같은 격자를 이어 붙임 */
export interface RampData {
  x0: number
  y0: number
  cell: number
  W: number
  H: number
  /** 층 수 (엇갈리는 곳이 없으면 1) — 칸 번호 = 층 × W × H + 줄 × W + 칸 */
  K: number
  tips: XY[]
  Es: Int32Array[]
  mask: Uint8Array
  /** 칸 가운데 */
  at: (i: number) => XY
  /** 둘레 여덟 칸 (다른 층의 이어지는 칸 포함) */
  near: (i: number) => number[]
  /** 다른 층의 이어지는 칸 */
  links: Map<number, number[]>
  /** 칸들에서 바닥 안으로 잰 거리 (칸 거리 2 = 칸 하나) */
  geo: (srcs: number[]) => Int32Array
  /** 위아래로 엇갈리는 두 길의 겹친 칸 (같은 자리, 층만 다름) */
  crosses: { a: number[]; b: number[] }[]
}

/** 층을 나눈 고가: 층마다 합친 면, 자료의 조각과 그 층, 엇갈리는 조각 짝 */
interface Stack {
  layers: Poly[][]
  pieces: { p: Poly; layer: number }[]
  pairs: [number, number][]
}

/** 이 끝에서 길이 두 방향으로 이어지는지 */
function passesThrough(tip: XY, E: Int32Array, cell: number, at: RampData['at'], near: RampData['near']): boolean {
  const inBand = (i: number) => E[i] >= (14 / cell) * 2 && E[i] <= (20 / cell) * 2
  const seen = new Set<number>()
  const dirs: XY[] = []
  for (let i = 0; i < E.length; i++) {
    if (!inBand(i) || seen.has(i)) continue
    const group = [i]
    seen.add(i)
    let sx = 0
    let sy = 0
    for (let k = 0; k < group.length; k++) {
      const g = group[k]
      const [x, y] = at(g)
      sx += x - tip[0]
      sy += y - tip[1]
      for (const j of near(g))
        if (inBand(j) && !seen.has(j)) {
          seen.add(j)
          group.push(j)
        }
    }
    if (group.length >= 3) dirs.push([sx, sy])
  }
  return dirs.some((a, i) => dirs.slice(i + 1).some((b) => a[0] * b[0] + a[1] * b[1] < 0))
}

function rampField(st: Stack, cell = 2): RampData | null {
  const { layers } = st
  const [x0, y0, x1, y1] = bboxOf(layers.flat())
  const W = Math.ceil((x1 - x0) / cell) + 1
  const H = Math.ceil((y1 - y0) / cell) + 1
  if (W * H > 600000 || W < 2 || H < 2) return null
  const K = layers.length
  const M = W * H
  const N = M * K
  const at = (i: number): XY => [x0 + (((i % M) % W) + 0.5) * cell, y0 + (Math.floor((i % M) / W) + 0.5) * cell]
  const mask = new Uint8Array(N)
  for (let i = 0; i < N; i++) {
    const p = at(i)
    if (layers[Math.floor(i / M)].some((q) => inPoly(p, q))) mask[i] = 1
  }
  // 층 사이: 엇갈리는 두 길끼리와 엇갈리는 자리 둘레 10m는 잇지 않고, 그 밖에 맞닿은 조각(갈림목·합류)은 이음
  const links = new Map<number, number[]>()
  const crosses: RampData['crosses'] = []
  if (K > 1) {
    const owner = new Int16Array(N).fill(-1)
    st.pieces.forEach(({ p, layer }, k) => {
      for (let i = layer * M; i < (layer + 1) * M; i++) if (owner[i] < 0 && mask[i] && inPoly(at(i), p)) owner[i] = k
    })
    const apart = new Set(st.pairs.flatMap(([a, b]) => [`${a},${b}`, `${b},${a}`]))
    const busy = new Uint8Array(N)
    for (const [a, b] of st.pairs) {
      const [la, lb] = [st.pieces[a].layer, st.pieces[b].layer]
      const c: RampData['crosses'][number] = { a: [], b: [] }
      for (let i = 0; i < M; i++)
        if (owner[la * M + i] === a && owner[lb * M + i] === b) {
          c.a.push(la * M + i)
          c.b.push(lb * M + i)
        }
      if (!c.a.length) continue
      crosses.push(c)
      let ring = [...c.a, ...c.b]
      for (const i of ring) busy[i] = 1
      for (let t = 0; t < Math.round(10 / cell); t++) {
        const next: number[] = []
        for (const i of ring)
          for (const j of around(i, W, H))
            if (!busy[j]) {
              busy[j] = 1
              next.push(j)
            }
        ring = next
      }
    }
    const add = (i: number, j: number) => {
      const l = links.get(i) ?? []
      if (!l.includes(j)) links.set(i, [...l, j])
    }
    for (let i = 0; i < N; i++) {
      if (!mask[i] || busy[i] || owner[i] < 0) continue
      const l = Math.floor(i / M)
      for (const j of around(i, W, H)) {
        if (mask[j]) continue
        for (let l2 = 0; l2 < K; l2++) {
          const q = l2 * M + (j % M)
          if (l2 === l || !mask[q] || busy[q] || owner[q] < 0 || apart.has(`${owner[i]},${owner[q]}`)) continue
          add(i, q)
          add(q, i)
        }
      }
    }
  }
  const near = (i: number) => (links.has(i) ? [...around(i, W, H), ...links.get(i)!] : around(i, W, H))
  // 칸 사이 거리: 가로·세로 2, 대각선 3 (≈ 1 : 1.5) — 통 큐로 길을 따라 잰 거리
  const geo = (srcs: number[]): Int32Array => {
    const D = new Int32Array(N).fill(-1)
    const buckets: number[][] = [[]]
    for (const s of srcs) {
      D[s] = 0
      buckets[0].push(s)
    }
    for (let d = 0; d < buckets.length; d++) {
      const b = buckets[d]
      if (!b) continue
      for (let k = 0; k < b.length; k++) {
        const i = b[k]
        if (D[i] !== d) continue
        for (const j of near(i)) {
          if (!mask[j]) continue
          const nd = d + ((i % M) % W !== (j % M) % W && Math.floor((i % M) / W) !== Math.floor((j % M) / W) ? 3 : 2)
          if (D[j] >= 0 && D[j] <= nd) continue
          D[j] = nd
          ;(buckets[nd] ??= []).push(j)
        }
      }
    }
    return D
  }
  const far = (D: Int32Array) => {
    let best = -1
    for (let i = 0; i < N; i++) if (D[i] >= 0 && (best < 0 || D[i] > D[best])) best = i
    return best
  }
  // 가지 끝: 떨어진 덩이마다, 한쪽 끝에서 가장 먼 칸 A와 둘레 25m 안에서 A까지의 거리 DA가 가장 큰 칸 (A에서 15m 넘게)
  const R = Math.round(25 / cell)
  const tips: number[] = []
  const met = new Uint8Array(N)
  for (let any = N - 1; any >= 0; any--) {
    if (!mask[any] || met[any]) continue
    const A = far(geo([any]))
    const DA = geo([A])
    let size = 0
    for (let i = 0; i < N; i++)
      if (DA[i] >= 0) {
        met[i] = 1
        size++
      }
    if (size < 10 && tips.length) continue
    tips.push(A)
    for (let i = 0; i < N; i++) {
      if (DA[i] < (15 / cell) * 2) continue
      const r = Math.floor((i % M) / W)
      const c = (i % M) % W
      let top = true
      for (let rr = Math.max(0, r - R); rr <= Math.min(H - 1, r + R) && top; rr++)
        for (let cc = Math.max(0, c - R); cc <= Math.min(W - 1, c + R) && top; cc++)
          for (let j = rr * W + cc; j < N; j += M)
            if (DA[j] > DA[i] || (DA[j] === DA[i] && j < i)) {
              top = false
              break
            }
      if (top) tips.push(i)
    }
  }
  if (!tips.length) return null
  // 끝마다 따로 잰 길 거리 (끝 높이가 다를 수 있어서 — 다리에 붙은 끝 등)
  const Es = tips.map((t) => geo([t]))
  const tipXY = tips.map(at)
  // 고리 모양 램프의 한가운데처럼 양쪽으로 길이 이어지는 자리는 끝이 아님 (2026-12-22 동운고가 북쪽 고리 — 두 갈래에서 잰 거리가
  // 만나는 곳이라 '가장 먼 곳'이 되어, 길이 땅까지 내려갔다 다시 올라갔음): 14~20m 떨어진 칸 무리가 서로 90° 넘게 벌어져 둘 이상이면 뺌
  const real = tipXY.map((t, k) => !passesThrough(t, Es[k], cell, at, near))
  return { x0, y0, cell, W, H, K, tips: tipXY.filter((_, k) => real[k]), Es: Es.filter((_, k) => real[k]), mask, at, near, links, geo, crosses }
}

/**
 * 상판 높이 자료: 다리 = 이어지는 도로 높이 점(거리 4제곱 반비례) + 물 위 여유 점, 고가 = 고르게 다듬은 높이 칸(smoothDeck),
 * 고가 옆 램프 = 본선에 붙은 머리에서 땅에 닿는 끝까지, 바닥 격자가 없으면 긴 축 양 끝에서 경사
 */
export type DeckZSpec =
  | { t: 'idw'; conn: { x: number; y: number; z: number }[]; wet: { x: number; y: number; z: number }[] }
  | { t: 'grid'; x0: number; y0: number; cell: number; W: number; H: number; z: Float32Array }
  | { t: 'slope'; from: XY; dir: XY; L: number; z0: number; z1: number }
  | { t: 'line'; c: XY; u: XY; L: number; hMax: number; g: number }

/** 상판 윗면 높이 함수 (모형 높이) — 자료 + 땅 높이 */
export function deckZFn(s: DeckZSpec, zAt: (x: number, y: number) => number): (x: number, y: number) => number {
  if (s.t === 'idw') {
    const { conn, wet } = s
    return (x, y) => {
      let sw = 0
      let sz = 0
      for (const q of conn) {
        const d2 = (x - q.x) ** 2 + (y - q.y) ** 2
        if (d2 < 0.01) return Math.max(q.z, ...wet.map((w) => w.z - 0.08 * Math.hypot(x - w.x, y - w.y)))
        // 거리 4제곱에 반비례 — 끝에서는 바로 옆 도로 높이를 따름 (다리 위 실측 노면 점이 촘촘해도)
        const wt = 1 / (d2 * d2)
        sw += wt
        sz += wt * q.z
      }
      let z = sw ? sz / sw : zAt(x, y)
      for (const w of wet) {
        const c = w.z - 0.08 * Math.hypot(x - w.x, y - w.y)
        if (c > z) z = c
      }
      return z
    }
  }
  if (s.t === 'grid') {
    const { x0, y0, cell, W, H, z } = s
    return (x, y) => {
      const a = Math.max(0, Math.min(W - 1.001, (x - x0) / cell - 0.5))
      const b = Math.max(0, Math.min(H - 1.001, (y - y0) / cell - 0.5))
      const c = Math.floor(a)
      const r = Math.floor(b)
      const i = r * W + c
      const [p, q] = [a - c, b - r]
      return (z[i] * (1 - p) + z[i + 1] * p) * (1 - q) + (z[i + W] * (1 - p) + z[i + W + 1] * p) * q
    }
  }
  if (s.t === 'slope') {
    const { from, dir, L, z0, z1 } = s
    return (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - from[0]) * dir[0] + (y - from[1]) * dir[1]) / L))
      // 양 끝 15%는 둥글게, 가운데는 곧은 비탈
      const e = 0.15
      const k = 1 / (1 - e)
      const w = t < e ? (k * t * t) / (2 * e) : t > 1 - e ? 1 - (k * (1 - t) * (1 - t)) / (2 * e) : k * (t - e / 2)
      // 땅에 닿는 끝에서는 땅이 뚫고 나오지 않게
      return Math.max(z0 + (z1 - z0) * w, zAt(x, y) + 0.02)
    }
  }
  const { c, u, L, hMax, g } = s
  return (x, y) => {
    const q = Math.max(-L, Math.min(L, (x - c[0]) * u[0] + (y - c[1]) * u[1]))
    return zAt(x, y) + Math.max(0, Math.min(hMax, g * (q + L), g * (L - q)))
  }
}

/**
 * 다리 상판이 S자로 꺾이면(6m에 6% 넘게) 이음점 사이를 고른 경사로 폄 (2026-12-23): 거리 4제곱 섞기는 가운데가 평균 경사의 4배까지 가팔라짐.
 * 이음점 옆 칸은 그 높이에 묶고, 나머지 칸을 둘레 칸의 평균으로 되풀이해 고름. 물 위 여유는 그대로 지킴
 */
export function evenDeck(s: Extract<DeckZSpec, { t: 'idw' }>, polys: Poly[], bbox: [number, number, number, number], zAt: (x: number, y: number) => number, always = false): DeckZSpec {
  const f = deckZFn(s, zAt)
  const [w0, h0] = [bbox[2] - bbox[0], bbox[3] - bbox[1]]
  const cell = Math.max(1, Math.min(3, Math.sqrt((w0 * h0) / 20000)))
  const [x0, y0] = [bbox[0] - cell, bbox[1] - cell]
  const [W, H] = [Math.ceil(w0 / cell) + 2, Math.ceil(h0 / cell) + 2]
  const z = new Float32Array(W * H)
  const on = new Uint8Array(W * H)
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const [x, y] = [x0 + (c + 0.5) * cell, y0 + (r + 0.5) * cell]
      z[r * W + c] = f(x, y)
      on[r * W + c] = polys.some((p) => inPoly([x, y], p)) ? 1 : 0
    }
  const m = Math.max(1, Math.round(6 / cell))
  let steep = 0
  for (let i = 0; i < z.length; i++) {
    if (!on[i]) continue
    if ((i % W) + m < W && on[i + m]) steep = Math.max(steep, Math.abs(z[i + m] - z[i]) / (m * cell))
    if (i + m * W < z.length && on[i + m * W]) steep = Math.max(steep, Math.abs(z[i + m * W] - z[i]) / (m * cell))
  }
  if (steep < 0.06 && !always) return s
  // 이음점마다 가장 가까운 상판 칸을 묶음 (6m 안)
  const pin = new Map<number, { s: number; n: number }>()
  const far = Math.ceil(6 / cell)
  for (const q of s.conn) {
    const [c, r] = [Math.floor((q.x - x0) / cell), Math.floor((q.y - y0) / cell)]
    let best = -1
    let bd = 36
    for (let b = Math.max(0, r - far); b <= Math.min(H - 1, r + far); b++)
      for (let a = Math.max(0, c - far); a <= Math.min(W - 1, c + far); a++) {
        if (!on[b * W + a]) continue
        const d = (x0 + (a + 0.5) * cell - q.x) ** 2 + (y0 + (b + 0.5) * cell - q.y) ** 2
        if (d < bd) [bd, best] = [d, b * W + a]
      }
    if (best < 0) continue
    const o = pin.get(best) ?? { s: 0, n: 0 }
    pin.set(best, { s: o.s + q.z, n: o.n + 1 })
  }
  if (pin.size < 2) return s
  for (const [i, o] of pin) z[i] = o.s / o.n
  const low = s.wet.length ? z.map((_, i) => (on[i] ? s.wet.reduce((h, w) => Math.max(h, w.z - 0.08 * Math.hypot(x0 + ((i % W) + 0.5) * cell - w.x, y0 + (Math.floor(i / W) + 0.5) * cell - w.y)), -Infinity) : -Infinity)) : null
  const free: number[] = []
  for (let i = 0; i < z.length; i++) if (on[i] && !pin.has(i)) free.push(i)
  const sides = [-1, 1, -W, W]
  const over = 2 / (1 + Math.PI / Math.max(W, H))
  for (let t = 0; t < 600; t++) {
    let most = 0
    for (const i of free) {
      let a = 0
      let n = 0
      for (const j of sides)
        if (on[i + j]) {
          a += z[i + j]
          n++
        }
      if (!n) continue
      const v = Math.max(z[i] + (a / n - z[i]) * over, low ? low[i] : -Infinity)
      most = Math.max(most, Math.abs(v - z[i]))
      z[i] = v
    }
    if (most < 0.002) break
  }
  // 상판 밖 칸은 옆 상판 칸 높이로 (가장자리에서 고르게 읽히게)
  let seen = on.slice()
  for (let t = 0; t < 4; t++) {
    const next = seen.slice()
    for (let i = 0; i < z.length; i++) {
      if (seen[i]) continue
      let a = 0
      let n = 0
      for (const [p, q] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const [c, r] = [(i % W) + p, Math.floor(i / W) + q]
        if (c < 0 || r < 0 || c >= W || r >= H || !seen[r * W + c]) continue
        a += z[r * W + c]
        n++
      }
      if (n) {
        z[i] = a / n
        next[i] = 1
      }
    }
    seen = next
  }
  return { t: 'grid', x0, y0, cell, W, H, z }
}

/** 상판을 고르는 폭 (m) — 이만한 거리의 울퉁불퉁함은 폄 */
const CALM = 5
/**
 * 상판 윗면을 매끈하게 (2026-12-23 제2광천교 끝: 노면 높이 점과 둘레 도로 점이 20~30cm씩 달라 상판이 물결치고, 위에 얹은 교통섬을 뚫고 나왔음).
 * 칸마다 둘레 칸들에 맞춘 기울어진 평면의 높이로 — 고른 경사와 굽은 상판은 그대로 남음. 물 위 여유는 지킴. 이미 매끈하면(4cm 안) 손대지 않음
 */
export function calmDeck(s: DeckZSpec, polys: Poly[], bbox: [number, number, number, number], zAt: (x: number, y: number) => number, wet: { x: number; y: number; z: number }[] = []): DeckZSpec {
  const f = deckZFn(s, zAt)
  const [w0, h0] = [bbox[2] - bbox[0], bbox[3] - bbox[1]]
  const cell = Math.max(1, Math.min(3, Math.sqrt((w0 * h0) / 20000)))
  const [x0, y0] = [bbox[0] - 2 * cell, bbox[1] - 2 * cell]
  const [W, H] = [Math.ceil(w0 / cell) + 4, Math.ceil(h0 / cell) + 4]
  const was = new Float32Array(W * H)
  const on = new Uint8Array(W * H)
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const [x, y] = [x0 + (c + 0.5) * cell, y0 + (r + 0.5) * cell]
      if (!polys.some((p) => inPoly([x, y], p))) continue
      on[r * W + c] = 1
      was[r * W + c] = f(x, y)
    }
  const R = Math.ceil((2.4 * CALM) / cell)
  const ring: { a: number; b: number; w: number }[] = []
  for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (a * a + b * b <= R * R) ring.push({ a, b, w: Math.exp(-((a * a + b * b) * cell * cell) / (2 * CALM * CALM)) })
  const z = was.slice()
  let most = 0
  // 상판 둘레 두 칸 바깥까지 (가장자리에서도 고르게 읽히게)
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const i = r * W + c
      let [n, m, sa, sb, saa, sab, sbb, sz, saz, sbz] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
      for (const { a, b, w } of ring) {
        const [p, q] = [c + a, r + b]
        if (p < 0 || q < 0 || p >= W || q >= H || !on[q * W + p]) continue
        const v = was[q * W + p]
        n++
        m += w
        sa += w * a
        sb += w * b
        saa += w * a * a
        sab += w * a * b
        sbb += w * b * b
        sz += w * v
        saz += w * a * v
        sbz += w * b * v
      }
      if (!n) {
        z[i] = NaN
        continue
      }
      // 평면 z = z0 + g·a + h·b 의 가운데 값
      const det = m * (saa * sbb - sab * sab) - sa * (sa * sbb - sab * sb) + sb * (sa * sab - saa * sb)
      const v = n > 5 && Math.abs(det) > 1e-6 * m * m * m ? (sz * (saa * sbb - sab * sab) - sa * (saz * sbb - sab * sbz) + sb * (saz * sab - saa * sbz)) / det : sz / m
      z[i] = v
      if (on[i]) most = Math.max(most, Math.abs(v - was[i]))
    }
  if (most < 0.04) return s
  if (wet.length)
    for (let i = 0; i < z.length; i++)
      if (on[i]) for (const w of wet) z[i] = Math.max(z[i], w.z - 0.08 * Math.hypot(x0 + ((i % W) + 0.5) * cell - w.x, y0 + (Math.floor(i / W) + 0.5) * cell - w.y))
  // 멀리 떨어진 빈 칸은 가까운 높이로 (읽을 일은 없음)
  const some = z.find((v) => Number.isFinite(v)) ?? 0
  for (let i = 0; i < z.length; i++) if (!Number.isFinite(z[i])) z[i] = some
  return { t: 'grid', x0, y0, cell, W, H, z }
}

/** 둘레 여덟 칸 (같은 층 안에서) */
function around(n: number, W: number, H: number): number[] {
  const i = n % (W * H)
  const base = n - i
  const c = i % W
  const r = Math.floor(i / W)
  const out: number[] = []
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) if ((dr || dc) && r + dr >= 0 && r + dr < H && c + dc >= 0 && c + dc < W) out.push(base + (r + dr) * W + c + dc)
  return out
}

/** 두 칸(4m)보다 좁은 틈을 메운 바닥 (한 칸 넓혔다가 다시 한 칸 줄임) */
function closeGaps(mask: Uint8Array, W: number, H: number): Uint8Array {
  const wide = mask.slice()
  for (let i = 0; i < mask.length; i++) if (mask[i]) for (const j of around(i, W, H)) wide[j] = 1
  const out = mask.slice()
  for (let i = 0; i < mask.length; i++) if (!mask[i] && wide[i] && around(i, W, H).every((j) => wide[j])) out[i] = 1
  return out
}

/** 바닥 칸(mask) 안에서만 이웃과 고르게 섞음 — keep인 칸은 그대로 */
function diffuse(z: Float64Array, cells: Int32Array, nb: Int32Array, keep: Uint8Array | null, times: number): void {
  const next = new Float64Array(cells.length)
  for (let t = 0; t < times; t++) {
    for (let k = 0; k < cells.length; k++) {
      let sum = 0
      for (let j = 0; j < 4; j++) sum += z[nb[4 * k + j]]
      next[k] = sum / 4
    }
    for (let k = 0; k < cells.length; k++) if (!keep?.[cells[k]]) z[cells[k]] = next[k]
  }
}

/**
 * 고가 윗면 높이 칸 (2026-12-22 — 예전엔 '바로 밑 땅 높이 + 뜬 높이'라 땅의 울퉁불퉁함이 상판에 찍히고, 갈림목에서 면이 구겨졌음).
 * 밑 땅은 약 28m로 고르게, 뜬 높이는 가지 끝 변에서 길을 따라 잰 거리 × 경사, 둘을 더해 꺾이는 곳을 약 11m로 둥글게.
 * 가지 끝(땅·다리·접속 경사로에 닿는 곳)은 그 높이에 고정. raw가 있으면(노면 실측) 그 높이를 가볍게만 고름.
 */
function smoothDeck(
  rd: RampData,
  polys: Poly[],
  zAt: (x: number, y: number) => number,
  ends: { k: number; z: number; abs?: number }[],
  hMax: number,
  g: number,
  raw: ((x: number, y: number) => number) | null,
  gap: number,
  /** 층마다 상판 위 표고점 (한 층만 덮는 자리의 것) */
  spots: ZPt[] = [],
): { grids: Extract<DeckZSpec, { t: 'grid' }>[]; above: number[] } {
  const { x0, y0, cell, W, H, K } = rd
  const M = W * H
  const N = M * K
  // 램프가 갈라지기 시작하는 좁은 틈(4m 안)은 이어진 바닥으로 봄 — 갈림목에서 두 길의 높이가 함께 시작해 서서히 벌어지게
  const mask = closeGaps(rd.mask, W, H)
  const cx = (i: number) => rd.at(i)[0]
  const cy = (i: number) => rd.at(i)[1]
  const list: number[] = []
  for (let i = 0; i < N; i++) if (mask[i]) list.push(i)
  const cells = Int32Array.from(list)
  const nb = new Int32Array(cells.length * 4)
  cells.forEach((i, k) => {
    const c = i % W
    // 같은 층에 이웃이 없으면 다른 층의 이어지는 칸
    const ok = (j: number, yes: boolean) => (!yes ? i : mask[j] ? j : (rd.links.get(i)?.find((q) => q % M === j % M) ?? i))
    nb[4 * k] = ok(i - 1, c > 0)
    nb[4 * k + 1] = ok(i + 1, c < W - 1)
    nb[4 * k + 2] = ok(i - W, i % M >= W)
    nb[4 * k + 3] = ok(i + W, (i % M) + W < M)
  })
  const z = new Float64Array(N)
  const keep = new Uint8Array(N)
  const h = new Float64Array(N).fill(raw ? 0 : hMax)
  const cap = new Float64Array(N).fill(Infinity)
  for (const e of ends) {
    // 끝 변 전체(가지 폭)를 끝으로 — 끝 칸 하나에서 재면 끝 변의 모서리가 떠 보임
    const tip = rd.tips[e.k]
    const [a, b] = approachOf(rd, polys, e.k)?.corners ?? [tip, tip]
    const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2
    const srcs = list.filter((i) => {
      if (!rd.mask[i]) return false
      const [x, y] = [cx(i), cy(i)]
      if (Math.hypot(x - tip[0], y - tip[1]) < cell) return true
      const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / L2)) : 0
      return Math.hypot(x - a[0] - t * (b[0] - a[0]), y - a[1] - t * (b[1] - a[1])) < 0.8 * cell
    })
    const D = rd.geo(srcs)
    for (const i of list) {
      if (D[i] < 0) continue
      const dist = (D[i] / 2) * cell
      // 다리에 붙은 끝은 다리 윗면에서부터 경사로 오름 (밑의 강바닥은 낮게 파여 있어, 땅에서 잰 높이를 쓰면 다리를 벗어나며 갑자기 솟았음)
      if (e.abs !== undefined) cap[i] = Math.min(cap[i], e.abs + g * dist)
      else if (!raw) h[i] = Math.min(h[i], e.z + g * dist)
      if (dist > cell) continue
      keep[i] = 1
      if (e.abs !== undefined) h[i] = e.abs + g * dist - zAt(cx(i), cy(i))
      else if (raw) h[i] = e.z
    }
  }
  for (const i of list) {
    if (rd.mask[i] || raw) continue
    let sum = 0
    let n = 0
    for (const j of around(i, W, H))
      if (rd.mask[j]) {
        sum += h[j]
        n++
      }
    if (n) h[i] = sum / n
  }
  for (const i of list) z[i] = raw && !keep[i] ? raw(cx(i), cy(i)) : zAt(cx(i), cy(i))
  if (!raw) {
    const real = new Map(list.filter((i) => keep[i]).map((i) => [i, z[i]]))
    diffuse(z, cells, nb, null, 400)
    for (const [i, v] of real) z[i] = v
  }
  for (const i of list) z[i] = keep[i] ? z[i] + h[i] : Math.max(z[i], Math.min(z[i] + h[i], cap[i]))
  const over = rd.crosses.map((c) => upperOf(rd, c))
  const apart = () => over.forEach((o) => liftOver(rd, o, z, list, keep, gap, (i) => zAt(cx(i), cy(i))))
  apart()
  diffuse(z, cells, nb, keep, raw && K < 2 ? 15 : 60)
  if (over.length) {
    apart()
    diffuse(z, cells, nb, keep, 30)
  }
  // 상판 위 표고점: 그 높이와의 차를 가지 끝(0)과 표고점 사이에 고르게 나눠 더함
  if (spots.length && !raw) {
    const cellAt = (p: ZPt) => {
      let [best, at] = [Infinity, -1]
      for (const i of list) {
        const e = (cx(i) - p.x) ** 2 + (cy(i) - p.y) ** 2
        if (e < best) [best, at] = [e, i]
      }
      return best < (2 * cell) ** 2 ? at : -1
    }
    const guess = (x: number, y: number) => z[cellAt({ x, y, z: 0 })] ?? zAt(x, y)
    const good = pickDeckSpots(spots.filter((p) => cellAt(p) >= 0), zAt, guess, false)
    if (good.length) {
      const add = new Float64Array(N)
      const tied = keep.slice()
      for (const p of good) {
        const i = cellAt(p)
        // 길을 가로지르는 줄 = 가지 끝에서 잰 거리가 같은 칸
        const E = rd.Es.find((q) => q[i] >= 0)
        for (const j of list)
          if (!keep[j] && Math.floor(j / M) === Math.floor(i / M) && Math.hypot(cx(j) - p.x, cy(j) - p.y) < 14 && (j === i || (E && E[j] >= 0 && Math.abs(E[j] - E[i]) <= 2))) {
            add[j] = p.z - z[i]
            tied[j] = 1
          }
      }
      for (let t = 0; t < 1200; t++) {
        let most = 0
        for (let q = 0; q < cells.length; q++) {
          const k = t % 2 ? cells.length - 1 - q : q
          const i = cells[k]
          if (tied[i]) continue
          const v = add[i] + ((add[nb[4 * k]] + add[nb[4 * k + 1]] + add[nb[4 * k + 2]] + add[nb[4 * k + 3]]) / 4 - add[i]) * 1.9
          most = Math.max(most, Math.abs(v - add[i]))
          add[i] = v
        }
        if (most < 0.002) break
      }
      for (const i of list) z[i] += add[i]
      diffuse(z, cells, nb, keep, 12)
      if (over.length) {
        apart()
        diffuse(z, cells, nb, keep, 30)
      }
    }
  }
  // 고르게 하느라 땅 밑으로 들어간 곳은 땅 바로 위로 (땅이 상판을 뚫고 나오지 않게)
  for (const i of list) if (!keep[i]) z[i] = Math.max(z[i], zAt(cx(i), cy(i)) + 0.05)
  // 바닥 밖 세 칸까지 가까운 값으로 채움 (가장자리에서 칸 사이를 섞을 때)
  const out = new Float32Array(N)
  // 층 사이 이음매에서 두 상판의 높이가 어긋나지 않게, 이어지는 칸은 옆 층의 값으로
  const seam = new Map<number, number>()
  for (const [i, js] of rd.links) for (const j of js) seam.set(Math.floor(i / M) * M + (j % M), z[j])
  let filled = mask.slice()
  for (const i of list) out[i] = z[i]
  for (let t = 0; t < 3; t++) {
    const more = filled.slice()
    for (let i = 0; i < N; i++) {
      if (filled[i]) continue
      if (seam.has(i)) {
        out[i] = seam.get(i)!
        more[i] = 1
        continue
      }
      const c = i % W
      let sum = 0
      let n = 0
      for (const [j, ok] of [
        [i - 1, c > 0],
        [i + 1, c < W - 1],
        [i - W, i % M >= W],
        [i + W, (i % M) + W < M],
      ] as [number, boolean][])
        if (ok && filled[j]) {
          sum += out[j]
          n++
        }
      if (n) {
        out[i] = sum / n
        more[i] = 1
      }
    }
    filled = more
  }
  /** 층마다 다른 길 위로 지나는 곳 수 */
  const above = Array.from({ length: K }, (_, l) => over.filter((o) => Math.floor(o.up[0] / M) === l).length)
  return { grids: Array.from({ length: K }, (_, l) => ({ t: 'grid', x0, y0, cell, W, H, z: out.slice(l * M, (l + 1) * M) })), above }
}

/** 엇갈리는 두 길 중 위로 지나는 쪽: 땅에 닿는 끝에서 더 먼 길 (땅에 먼저 닿는 길은 낮을 수밖에 없음), 비슷하면 좁은 조각이 있는 뒤 층 */
function upperOf(rd: RampData, c: RampData['crosses'][number]): { up: number[]; lo: number[] } {
  const toEnd = (cells: number[]) => Math.min(Infinity, ...rd.Es.flatMap((E) => cells.map((i) => (E[i] < 0 ? Infinity : E[i]))))
  const [da, db] = [toEnd(c.a), toEnd(c.b)]
  const far = Math.max(da, db)
  const aUp = da === db || (Number.isFinite(far) && Math.abs(da - db) < 0.1 * far) ? c.a[0] > c.b[0] : da > db
  return aUp ? { up: c.a, lo: c.b } : { up: c.b, lo: c.a }
}

/**
 * 위 길을 아래 길보다 gap(통과 높이 + 상판 두께) 높게: 엇갈리는 자리에서 양쪽으로 8%로 내려오게 들어 올림.
 * 끝이 가까워 위 길이 9%로도 못 오르는 만큼은 아래 길을 낮춤 (땅 위 1m까지).
 */
function liftOver(rd: RampData, o: { up: number[]; lo: number[] }, z: Float64Array, list: number[], keep: Uint8Array, gap: number, ground: (i: number) => number): void {
  const M = rd.W * rd.H
  const g = 0.08
  const at = (srcs: number[]) => {
    const D = rd.geo(srcs)
    return (i: number) => (D[i] < 0 ? Infinity : (D[i] / 2) * rd.cell)
  }
  const top = () => Math.max(...o.lo.map((i) => z[i]))
  // 땅에 닿는 끝(높이가 정해진 칸)에서 오를 수 있는 높이
  const dUp = at(o.up)
  let can = Infinity
  for (const i of list) if (keep[i]) can = Math.min(can, z[i] + 0.09 * dUp(i))
  if (top() + gap > can) {
    const dLo = at(o.lo)
    for (const i of list) if (!keep[i]) z[i] = Math.min(z[i], Math.max(can - gap + g * dLo(i), ground(i) + 1))
  }
  // 겹친 자리 둘레 4m까지는 같은 높이로 (다듬을 때 꼭대기가 깎이지 않게)
  const need = top() + gap
  const same = new Set(o.up.map((i) => Math.floor(i / M)))
  // 가까운 끝에는 8%보다 가파르게라도 땅에 닿게 (끝에서 턱이 지지 않게)
  let down = g
  for (const i of list) if (keep[i] && Number.isFinite(dUp(i))) down = Math.max(down, Math.min(0.15, (need - z[i]) / Math.max(1, dUp(i) - 10)))
  for (const i of list) {
    if (keep[i]) continue
    const d = dUp(i)
    if (d <= 4 && !same.has(Math.floor(i / M))) continue
    z[i] = Math.max(z[i], need - down * Math.max(0, d - 4))
  }
}

interface SideRamp {
  /** 본선에 붙은 머리 · 땅에 닿는 끝 · 내려가는 방향 */
  from: XY
  tip: XY
  dir: XY
  L: number
  /** 반 폭 */
  W: number
}

/**
 * 본선 옆에 나란히 붙어 내려가는 램프 조각: 폭이 좁고 길며, 긴 변이 다른 조각에 붙어 있고, 한쪽 끝만 열려 있음(바깥에 이어지는 조각이 없음).
 * 예전엔 본선과 같은 높이로 두어 열린 끝이 공중에서 끊겼음 (2026-12-22 동운고가 남쪽 두 램프)
 */
function sideRamps(polys: Poly[], opts: DeckOpts): Map<Poly, SideRamp> {
  const out = new Map<Poly, SideRamp>()
  for (const p of polys) {
    const a = axisOf(p.outer, null)
    if (!a || a.L < 12 || a.W > 6 || a.L < 2.5 * a.W) continue
    const others = polys.filter((q) => q !== p)
    const on = (s: number, t: number) => {
      const q: XY = [a.c[0] + a.u[0] * s + a.v[0] * t, a.c[1] + a.u[1] * s + a.v[1] * t]
      return others.some((o) => inPoly(q, o))
    }
    const free = (sg: number) => [-0.5, 0, 0.5].every((t) => !on(sg * (a.L + 3), t * a.W) && !on(sg * (a.L + 8), t * a.W))
    const [f0, f1] = [free(-1), free(1)]
    if (f0 === f1) continue
    let side = 0
    for (let k = 0; k <= 10; k++) {
      const s = a.L * (-0.9 + 0.18 * k)
      if (on(s, a.W + 2) || on(s, -a.W - 2)) side++
    }
    if (side < 6) continue
    const sg = f1 ? 1 : -1
    const dir: XY = [a.u[0] * sg, a.u[1] * sg]
    const tip: XY = [a.c[0] + dir[0] * a.L, a.c[1] + dir[1] * a.L]
    if (opts.half && (Math.abs(tip[0]) > opts.half - 4 || Math.abs(tip[1]) > opts.half - 4)) continue
    out.set(p, { from: [a.c[0] - dir[0] * a.L, a.c[1] - dir[1] * a.L], tip, dir, L: 2 * a.L, W: a.W })
  }
  return out
}

/** 상판 가운데 줄을 따라, 가까운 기둥이 경간보다 먼 자리에 기둥을 더함 (밑이 도로가 아닌 자리를 먼저) */
function fillPiers(piers: Deck['piers'], rd: RampData, polys: Poly[], span: number, high: (x: number, y: number) => boolean, onRoad?: (x: number, y: number) => boolean, layer = 0): void {
  const { x0, y0, cell, W, H } = rd
  const mask = rd.mask.subarray(layer * W * H, (layer + 1) * W * H)
  const edges = polys.flatMap((p) => [p.outer, ...p.holes].flatMap((r) => r.map((a, i): [XY, XY] => [a, r[(i + 1) % r.length]])))
  /** 가장 가까운 상판 변까지 거리와, 가까운 옆 변의 방향 (갈림목의 3m 안 되는 턱은 방향에서 뺌) */
  const side = (x: number, y: number): { d: number; dir: XY } => {
    let d = Infinity
    let near = Infinity
    let dir: XY = [1, 0]
    for (const [a, b] of edges) {
      const [ex, ey] = [b[0] - a[0], b[1] - a[1]]
      const L2 = ex * ex + ey * ey
      if (L2 < 0.01) continue
      const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / L2))
      const q = Math.hypot(x - a[0] - t * ex, y - a[1] - t * ey)
      d = Math.min(d, q)
      if (L2 >= 9 && q < near) [near, dir] = [q, [ex / Math.sqrt(L2), ey / Math.sqrt(L2)]]
    }
    return { d, dir }
  }
  // 넓은 조각은 긴 축이 길과 어긋나 기둥이 옆으로 돌아서기도 함 → 가까운 상판 변과 나란하게
  for (const q of piers) q.along = side(q.c[0], q.c[1]).dir
  const D = new Float32Array(W * H)
  const dirs = new Map<number, XY>()
  for (let i = 0; i < D.length; i++) {
    if (!mask[i]) continue
    const q = side(x0 + ((i % W) + 0.5) * cell, y0 + (Math.floor(i / W) + 0.5) * cell)
    D[i] = q.d
    dirs.set(i, q.dir)
  }
  const mid: { p: XY; dir: XY; w: number; road: boolean; far: number }[] = []
  for (let i = 0; i < D.length; i++) {
    if (!mask[i] || D[i] < 2 || around(i, W, H).some((j) => D[j] > D[i] + 0.4 * cell)) continue
    const p: XY = [x0 + ((i % W) + 0.5) * cell, y0 + (Math.floor(i / W) + 0.5) * cell]
    if (high(p[0], p[1])) mid.push({ p, dir: dirs.get(i)!, w: D[i], road: !!onRoad?.(p[0], p[1]), far: rd.Es[0]?.[layer * W * H + i] ?? 0 })
  }
  mid.sort((a, b) => a.far - b.far)
  const dist = (p: XY) => Math.min(Infinity, ...piers.map((q) => Math.hypot(q.c[0] - p[0], q.c[1] - p[1])))
  for (const [road, gap] of [
    [false, span * 0.85],
    [true, span],
  ] as [boolean, number][])
    for (const m of mid) if (m.road === road && dist(m.p) > gap) piers.push({ c: m.p, along: m.dir, half: Math.min(m.w * 0.5, 4), th: 0.6 })
}

/** 고가 둘레 2m마다 바깥으로 4m 안에 도로가 있으면 그 사이를 띠로 (다른 고가 바닥에 닿으면 뺌) */
function skirtOf(dk: Deck, overs: Deck[], onRoad: (x: number, y: number) => boolean): Poly[] {
  const out: Poly[] = []
  for (const ring of dk.polys.flatMap((p) => [p.outer, ...p.holes]))
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 0.3) continue
      const [ex, ey] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
      // 바깥 = 오른쪽
      const at = (s: number, w: number): XY => [a[0] + ex * s + ey * w, a[1] + ey * s - ex * w]
      const n = Math.ceil(len / 2)
      let run: { s0: number; s1: number; w: number }[] = []
      const flush = () => {
        if (run.length) out.push({ outer: [at(run[0].s0, 0), ...run.flatMap((r) => [at(r.s0, r.w), at(r.s1, r.w)]), at(run[run.length - 1].s1, 0)], holes: [] })
        run = []
      }
      for (let k = 0; k < n; k++) {
        const [s0, s1] = [(len * k) / n, (len * (k + 1)) / n]
        let w = 0
        for (let q = 0.25; q <= 4; q += 0.25) {
          const [x, y] = at((s0 + s1) / 2, q)
          if (deckAt(overs, x, y)) break
          if (onRoad(x, y)) {
            w = q
            break
          }
        }
        if (w > 0.25) run.push({ s0, s1, w: w + 0.25 })
        else flush()
      }
      flush()
    }
  return out
}

/** 밑길 위로 비울 높이 (m) — 천변 도로·산책로 */
const ROOM = { road: 3.5, walk: 2.5, rail: 4.5 }
/** 밑길을 비우려고 상판을 들 때 이어지는 도로에서 올라가는 경사 */
const LIFT = 0.06
/** 표고점에서 다리 끝까지 내려오는 가장 센 기울기 */
const SPOT_GRADE = 0.07
/** 철길이 오르내리는 기울기 */
const RAIL_GRADE = 0.03

/** 다리 위 길의 방향: 드나드는 곳 가운데 가장 먼 둘을 이은 방향 (8m 안이면 모름) */
export function overDir(joins: DeckJoin[]): XY | null {
  let best: XY | null = null
  let far = 8
  for (const a of joins)
    for (const b of joins) {
      const d = Math.hypot(b.x - a.x, b.y - a.y)
      if (d > far) [far, best] = [d, [(b.x - a.x) / d, (b.y - a.y) / d]]
    }
  return best
}

/** 상판 둘레 바로 밖 자리(바깥 방향 out)가 밑길 옆인지. 밑길과 나란한 변(교대 쪽)은 길이 넓어도 10m까지만 —
 *  폭 35m 길이 40m 다리 밑을 지나면 다리 양 끝까지 밑길 옆으로 보아 상판이 이어질 도로를 잃었음 (2026-12-26 유덕교) */
function besideUnder(u: UnderRoad, x: number, y: number, out: XY): boolean {
  let best = Infinity
  let i = 0
  u.pts.forEach((p, k) => {
    const d = Math.hypot(p[0] - x, p[1] - y)
    if (d < best) [best, i] = [d, k]
  })
  const [a, b] = [u.pts[Math.max(0, i - 2)], u.pts[Math.min(u.pts.length - 1, i + 2)]]
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const beside = Math.abs(((b[0] - a[0]) * out[0] + (b[1] - a[1]) * out[1]) / L) < 0.5
  return best < (beside ? Math.min(10, u.w / 2 + 4) : u.w / 2 + 4)
}

/**
 * @param zAt 다듬은 땅 높이 (도로는 매끈한 면)
 */
/** 옆 다리의 노면 점으로 볼 가장자리 폭 (m) — 정밀도로지도 노면 높이는 5m 칸 평균이라 이만큼 번짐 */
const LEAK = 3.5
/**
 * 위층 노면 점이 이 다리의 것인지. 나란히 붙은 옆 다리의 점 몇 개가 옆 변에 걸친 것뿐이면 버리고 이 다리의 노면 점을 씀
 * (2026-12-27 무진교 양옆 경사로: 본선 점 4~6개 때문에 제 노면 300점을 버려, 2~3% 경사로가 끝 40m에서 14%로 떨어졌음)
 */
export function ownSurface<T extends { x: number; y: number }>(upper: T[], own: T[], polys: Poly[], u: XY): T[] {
  if (!upper.length || upper.length > own.length * 0.1) return upper
  const beside = upper.filter((p) =>
    polys.some(({ outer: o }) =>
      o.some((a, i) => {
        const b = o[(i + 1) % o.length]
        const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
        const M = Math.hypot(sx, sy) || 1
        if (Math.abs(sx * u[0] + sy * u[1]) / M < 0.8) return false
        const t = Math.max(0, Math.min(1, ((p.x - a[0]) * sx + (p.y - a[1]) * sy) / (M * M)))
        return Math.hypot(a[0] + sx * t - p.x, a[1] + sy * t - p.y) < LEAK
      }),
    ),
  )
  return beside.length === upper.length ? [] : upper
}

export function buildDecks(src: DeckSrc[], zAt: (x: number, y: number) => number, opts: DeckOpts = {}): Deck[] {
  const dm: DeckDims = opts.dims ?? DEFAULT_DIMS
  const out: Deck[] = []
  // 고가차도는 한 줄로 묶음: 이름이 같거나(끝의 '도로'·'차도'와 띄어쓰기는 무시 — 2026-12-03 동운고가: 1:1,000 '동운고가도로'와
  // 1:5,000 '동운고가'가 따로 묶여 만나는 곳을 각자 '땅에 닿는 가지 끝'으로 보고 꺼졌음) 조각끼리 2m 안으로 닿으면 한 묶음
  const singles: DeckSrc[] = []
  const ovs: DeckSrc[] = []
  for (const s of src) {
    if (s.deck === 'underpass' || !s.polys.length) continue
    if (s.deck === 'overpass') ovs.push(s)
    else singles.push(s)
  }
  // 맞닿은 조각의 이음매마다 두 조각이 함께 쓸 높이 (한쪽에만 표고점이 있어도)
  const spotsHad = new Map<DeckSrc, ZPt[]>()
  const spotsOf = (s: DeckSrc): ZPt[] => {
    const had = spotsHad.get(s)
    if (had) return had
    const v = (opts.spots ?? []).filter((p) => s.polys.some((q) => inPoly([p.x, p.y], q)) && p.z > zAt(p.x, p.y) + 1)
    spotsHad.set(s, v)
    return v
  }
  const axes = new Map<DeckSrc, ReturnType<typeof axisOf>>()
  const axis = (s: DeckSrc) => axes.get(s) ?? (axes.set(s, axisOf(s.polys.flatMap((p) => p.outer), null)), axes.get(s)!)
  const alongAxis = (s: DeckSrc, d: XY) => Math.abs((axis(s)?.u[0] ?? 0) * d[0] + (axis(s)?.u[1] ?? 0) * d[1])
  /** 이름·폭이 같은 나란한 다리(쌍둥이)의 표고점: 제 표고점이 없으면 옆 다리와 같은 높이로 */
  const twinSpots = (s: DeckSrc): ZPt[] => {
    const a = axis(s)
    if (!a || !s.name || spotsOf(s).length) return []
    return singles.flatMap((o) => {
      const b = axis(o)
      if (o === s || o.name !== s.name || !b || !spotsOf(o).length || Math.abs(a.u[0] * b.u[0] + a.u[1] * b.u[1]) < 0.97 || Math.min(a.W, b.W) < Math.max(a.W, b.W) * 0.5) return []
      const [dx, dy] = [b.c[0] - a.c[0], b.c[1] - a.c[1]]
      const across = Math.abs(dx * a.v[0] + dy * a.v[1])
      if (across > a.W + b.W + 15 || Math.abs(dx * a.u[0] + dy * a.u[1]) > Math.min(a.L, b.L)) return []
      return spotsOf(o).map((p) => {
        const t = (p.x - a.c[0]) * a.u[0] + (p.y - a.c[1]) * a.u[1]
        return { x: a.c[0] + a.u[0] * t, y: a.c[1] + a.u[1] * t, z: p.z }
      })
    })
  }
  /** 이음매 가까이에서 상판이 뻗은 방향과 d가 나란한 정도 (굽은 램프가 있어 둘레만 봄) */
  const alongAt = (s: DeckSrc, c: { x: number; y: number }, d: XY): number => {
    let [area, rim] = [0, 0]
    for (const { outer: o } of s.polys)
      o.forEach((p, i) => {
        const q = o[(i + 1) % o.length]
        area += (p[0] * q[1] - q[0] * p[1]) / 2
        rim += Math.hypot(q[0] - p[0], q[1] - p[1])
      })
    // (폭의 2.5배는 봐야 길이 방향이 드러남)
    const R = Math.max(25, (5 * Math.abs(area)) / rim)
    if (R > 75) return alongAxis(s, d)
    let [n, sx, sy, xx, xy, yy] = [0, 0, 0, 0, 0, 0]
    for (let x = -R; x <= R; x += R / 16)
      for (let y = -R; y <= R; y += R / 16) {
        if (x * x + y * y > R * R || !s.polys.some((q) => inPoly([c.x + x, c.y + y], q))) continue
        ;[n, sx, sy, xx, xy, yy] = [n + 1, sx + x, sy + y, xx + x * x, xy + x * y, yy + y * y]
      }
    if (n < 10) return alongAxis(s, d)
    const t = 0.5 * Math.atan2(2 * (xy / n - (sx * sy) / n / n), xx / n - (sx / n) ** 2 - (yy / n - (sy / n) ** 2))
    return Math.abs(Math.cos(t) * d[0] + Math.sin(t) * d[1])
  }
  const seamsOf = (s: DeckSrc): ZPt[] => {
    if (!opts.spots?.length) return []
    const rim = s.polys.flatMap((p) => p.outer.flatMap((a, i) => {
      const b = p.outer[(i + 1) % p.outer.length]
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2))
      return Array.from({ length: n }, (_, k): XY => [a[0] + ((b[0] - a[0]) * (k + 0.5)) / n, a[1] + ((b[1] - a[1]) * (k + 0.5)) / n])
    }))
    return [...singles, ...ovs].flatMap((o) => {
      if (o === s || (!spotsOf(o).length && !spotsOf(s).length)) return []
      const on = rim.filter((q) => o.polys.some((p) => inPoly(q, p) || nearRing(q, p.outer, 1)))
      if (on.length < 2 || on.length > rim.length * 0.4) return []
      const c = { x: on.reduce((t, q) => t + q[0], 0) / on.length, y: on.reduce((t, q) => t + q[1], 0) / on.length }
      // 끝과 끝이 맞닿은 것만 (옆으로 나란히 붙은 다리는 높이가 다를 수 있음 — 옥정고가교 밑 옆길 다리)
      const [p, q] = on.reduce((m, a) => (Math.hypot(a[0] - on[0][0], a[1] - on[0][1]) > Math.hypot(m[1][0] - m[0][0], m[1][1] - m[0][1]) ? [on[0], a] : m), [on[0], on[0]] as [XY, XY])
      const len = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (len < 2) return []
      if ([s, o].some((k) => alongAt(k, c, [(q[0] - p[0]) / len, (q[1] - p[1]) / len]) > 0.85)) return []
      const z = seamHeight(c, spotsOf(s), spotsOf(o))
      return z === null ? [] : on.map(([x, y]) => ({ x, y, z }))
    })
  }
  const nameKey = (n: string) => n.replace(/\s/g, '').replace(/(도로|차도)$/, '')
  const parent = ovs.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const touch = (a: DeckSrc, b: DeckSrc) =>
    a.polys.some((p) => b.polys.some((q) => p.outer.some((v) => inPoly(v, q) || nearRing(v, q.outer, 2)) || q.outer.some((v) => inPoly(v, p) || nearRing(v, p.outer, 2))))
  for (let i = 0; i < ovs.length; i++)
    for (let j = i + 1; j < ovs.length; j++) {
      const same = !!ovs[i].name && nameKey(ovs[i].name) === nameKey(ovs[j].name)
      if (find(i) !== find(j) && (same || touch(ovs[i], ovs[j]))) parent[find(i)] = find(j)
    }
  // 중심선이 이어 주는 조각 사이 틈을 메움 — 좁은 쪽 조각을 넓은 쪽까지 늘임
  const net = roadNet(opts.lines ?? [])
  const widthOf = (i: number) => opts.widths?.get(net.lines[i]) ?? null
  {
    const flat = ovs.flatMap((s, i) => s.polys.map((p, k) => ({ i, k, p })))
    for (const g of deckGaps(flat.map((q) => q.p), net)) {
      const [a, b] = [flat[g.a], flat[g.b]]
      if (find(a.i) !== find(b.i)) parent[find(a.i)] = find(b.i)
      const own = widthAcross(a.p) <= widthAcross(b.p) ? a : b
      const joined = opts.merge?.([ovs[own.i].polys[own.k], g.fill]) ?? []
      const polys = [...ovs[own.i].polys]
      if (joined.length === 1) polys[own.k] = joined[0]
      else polys.push(g.fill)
      ovs[own.i] = { ...ovs[own.i], polys }
    }
  }
  const groups = new Map<number, DeckSrc[]>()
  ovs.forEach((s, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), s]))
  /** pieces = 자료의 조각 그대로 (교각 놓을 때), polys = 붙은 조각을 합친 면(엇갈리는 길이 있으면 맨 앞 층). slope = 본선 옆 램프 */
  type Item = DeckSrc & { pieces?: Poly[]; stack?: Stack; slope?: SideRamp; main?: Item }
  /** 엇갈리는 조각을 층으로 나누고, 층마다 붙은 조각을 합침 */
  const stackOf = (pieces: Poly[]): Stack => {
    const merge = opts.merge ?? ((q: Poly[]) => q)
    const pairs = crossingPairs(pieces, opts.lines)
    if (!pairs.length) return { layers: [merge(pieces)], pieces: pieces.map((p) => ({ p, layer: 0 })), pairs }
    const layer = layersOf(
      pieces.map((p) => Math.abs(p.outer.reduce((t, a, i) => t + a[0] * p.outer[(i + 1) % p.outer.length][1] - a[1] * p.outer[(i + 1) % p.outer.length][0], 0))),
      pairs,
    )
    const fit = opts.weld?.(pieces) ?? pieces
    const joined = fit.length === pieces.length ? fit : pieces
    return { layers: Array.from({ length: Math.max(...layer) + 1 }, (_, l) => merge(joined.filter((_, i) => layer[i] === l))), pieces: pieces.map((p, i) => ({ p, layer: layer[i] })), pairs }
  }
  /** 가지 끝에서 땅까지 경사로 길이: 경사 g로 내려오되 다리에 닿으면 거기까지 */
  const rampLen = (tip: XY, dir: XY, h: number): number => {
    const L = h / Math.max(0.02, dm.overGrade / 100)
    const bridges = out.filter((q) => q.kind === 'bridge')
    for (let t = 2; t < L; t += 1) if (deckAt(bridges, tip[0] + dir[0] * t, tip[1] + dir[1] * t)) return Math.max(L / 3, t)
    return L
  }
  /** 접속 경사로의 끝 높이·길이: 중심선이 옆길과 합쳐지거나 휘는 곳을 넘지 않게 (짧으면 그만큼 낮게) */
  const landing = (tip: XY, dir: XY, width: number, h: number): { h: number; L: number } => {
    const L = rampLen(tip, dir, h)
    const run = openRun(net, tip, dir, width, L, widthOf)
    return run === null || run >= L ? { h, L } : { h: (h * run) / L, L: run }
  }
  const merged = [...groups.values()].flatMap((g): Item[] => {
    // 이름은 가장 짧은 것(공통 이름), 없으면 빈 이름
    const name = g.map((s) => s.name).filter(Boolean).sort((a, b) => a.length - b.length)[0] ?? ''
    const all = g.flatMap((s) => s.polys)
    const ramps = sideRamps(all, opts)
    const pieces = all.filter((p) => !ramps.has(p))
    const stack = stackOf(pieces)
    const main: Item = { ...g[0], name, stack, pieces: pieces.filter((_, i) => !stack.pieces[i].layer), polys: stack.layers[0], length: Math.max(...g.map((s) => s.length ?? 0)) || null }
    return [main, ...[...ramps].map(([p, slope]): Item => ({ ...main, stack: undefined, pieces: [p], polys: [p], length: slope.L, slope, main }))]
  })
  const items: Item[] = [...singles, ...merged].sort(
    (a, b) => (a.deck === 'bridge' ? 0 : 1) - (b.deck === 'bridge' ? 0 : 1),
  )
  const made = new Map<Item, Deck[]>()
  /** 위아래로 엇갈리는 상판 짝 */
  const passes = new Map<Deck, Set<Deck>>()
  const ends0 = new Map<Deck, { tip: XY; dir: XY; width: number }[]>()
  for (const s of items) {
    const kind = s.deck === 'overpass' ? 'overpass' : 'bridge'
    const ax = axisOf(
      s.polys.flatMap((p) => p.outer),
      s.length,
    )
    if (!ax || ax.L < 1) continue
    let { u, v, L, W } = ax
    let { c } = ax
    // 다리 축: 양 끝 너머가 도로인 쪽이 건너는 방향 — 2026-11-16 고침: 광천1교는 바닥 모양이 길이(65m)보다 폭(82m)이 넓어
    // 하천을 따라가는 쪽을 축으로 잡아 교각·난간 방향이 틀렸음
    if (s.deck === 'bridge' && opts.onRoad) {
      const ends = (uu: XY, vv: XY, LL: number, WW: number) => {
        let n = 0
        for (const sg of [-1, 1])
          for (const t of [-0.5, 0, 0.5])
            for (const e of [3, 8]) {
              const x = c[0] + uu[0] * sg * (LL + e) + vv[0] * t * WW
              const y = c[1] + uu[1] * sg * (LL + e) + vv[1] * t * WW
              if (!s.polys.some((q) => inPoly([x, y], q)) && opts.onRoad!(x, y)) n++
            }
        return n
      }
      // 뚜렷이 길쭉한 다리는 그대로 (2026-12-23 무진교: 모형 가장자리에서 잘린 600m 다리의 끝엔 길이 없고 옆엔 밑 교차로가 있어 90° 돌아갔음)
      // 다리 위 길이 드나드는 곳을 알면 그 방향이 건너는 방향 (2026-12-26 유덕교: 41×39m 다리 밑으로 넓은 길이 지나 교각·난간이 90° 돌아갔음)
      const over = overDir(s.joins ?? [])
      const turn = over ? Math.abs(over[0] * v[0] + over[1] * v[1]) > Math.abs(over[0] * u[0] + over[1] * u[1]) + 0.2 : ends(v, u, W, L) > ends(u, v, L, W)
      // 넓은 길 밑을 좁은 길이 지나는 짧은 다리(통로)는 밑길 쪽으로 길쭉함: 위 길이 짧은 쪽을 건너고 밑길이 긴 쪽을 따라가면 돌림
      // (2026-12-27 남원IC교 30×14m: 축이 밑길을 따라가, 밑길 어귀를 다리 끝의 둑으로 보아 막았음)
      const passage =
        !!over &&
        Math.abs(over[0] * v[0] + over[1] * v[1]) > 0.8 &&
        !!s.under?.some((q) => {
          const seg = q.walk ? [] : q.pts.filter(([x, y]) => s.polys.some((p) => inPoly([x, y], p)))
          const [a, b] = [seg[0], seg[seg.length - 1]]
          const l = seg.length > 1 ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0
          return l > L && Math.abs((b[0] - a[0]) * u[0] + (b[1] - a[1]) * u[1]) / l > 0.8
        })
      if ((W > STUBBY * L || passage) && turn) {
        // 새 u = 옛 v, 새 v = 새 u를 왼쪽으로 90° 돌린 것 = -옛 u
        ;[u, v] = [v, [-u[0], -u[1]] as XY]
        ;[L, W] = [W, L]
      }
    }
    const at = (s2: number, t: number): XY => [c[0] + u[0] * s2 + v[0] * t, c[1] + u[1] * s2 + v[1] * t]
    const inside = (x: number, y: number) => s.polys.some((p) => inPoly([x, y], p))
    const d = dims(s.kind, kind, dm)
    const joins = kind === 'bridge' && s.joins ? highJoins(s.joins, spotsOf(s), { c, u, L, W }, inside, zAt, opts.onRoad) : s.joins
    /** 철교 상판 높이의 표본 (밑길이 없거나 밑길을 비울 높이가 안 나오면 빈 배열 = 다른 다리처럼) */
    const railDeck = (): { x: number; y: number; z: number }[] => {
      const need = (s.under ?? []).filter((q) => !q.walk).flatMap((q) => q.pts.filter(([x, y], i) => i % 3 === 0 && inside(x, y)).map(([x, y]) => ({ x, y, z: zAt(x, y) + ROOM.rail + d.thick })))
      if (!need.length) return []
      // 끝 (모형 가장자리에서 잘린 끝은 땅 높이를 모름)
      const ends = [-1, 1].flatMap((sign) => {
        const [x, y] = at(sign * (L + 4), 0)
        return opts.half && Math.max(Math.abs(x), Math.abs(y)) > opts.half - 4 ? [] : [{ s: sign * L, x, y, z: Math.max(...[2, 5, 8].map((e) => zAt(...at(sign * (L + e), 0)))) }]
      })
      const from = (q: { x: number; y: number }, e: { x: number; y: number }) => RAIL_GRADE * Math.hypot(q.x - e.x, q.y - e.y)
      for (const q of need) q.z = Math.min(q.z, ...ends.map((e) => e.z + from(q, e)))
      const step = Math.max(3, Math.min(8, Math.min(L, W) / 4))
      const out2: { x: number; y: number; z: number }[] = []
      for (let a = -L; a <= L; a += step)
        for (let b = -W; b <= W; b += step) {
          const [x, y] = at(a, b)
          if (!inside(x, y)) continue
          const base = ends.length > 1 ? ends[0].z + ((ends[1].z - ends[0].z) * (a - ends[0].s)) / (ends[1].s - ends[0].s) : (ends[0]?.z ?? -Infinity)
          out2.push({ x, y, z: Math.max(base, ...need.map((q) => q.z - from(q, { x, y }))) })
        }
      return out2
    }
    let zSpec: DeckZSpec
    const approaches: NonNullable<Deck['approaches']> = []
    /** 가지 끝 변 (난간을 세우지 않음) */
    const tipEnds: { tip: XY; dir: XY; width: number }[] = []
    let field: RampData | null = null
    /** 엇갈리는 길의 나머지 층 높이 */
    let more: DeckZSpec[] = []
    let measured = false
    const raised: DeckJoin[] = []
    let above: number[] = []
    if (kind === 'bridge') {
      // 상판 높이 (2026-11-16 고침: 직선 하나 + 통째로 올리기 → 길거나 굽은 상판의 땅 위 부분이 도로보다 떠 있었음):
      //  - 이어지는 높이: 상판 위 정밀도로지도 노면 높이 + 상판 둘레 바로 밖(3m) 도로 높이 — 거리 4제곱에 반비례해 섞음
      //    (둘레 도로 중 위쪽 80%보다 3m 넘게 낮은 것은 밑을 지나는 길로 보고 뺌)
      //  - 물 위 여유: 상판 안에서 물 위인 점마다 물 높이 + 0.3m + 두께(상판 밑이 물에서 0.3m), 물에서 멀어지면 8%로 낮아짐 — 둘 중 높은 값
      const conn: { x: number; y: number; z: number }[] = []
      // 상판 위 실측: 위 층(고가·다리 위) 노면 높이가 있으면 그것, 없으면 한 층뿐인 노면 높이 (밑으로 길이 지나면 아래 층이라 쓰면 안 됨)
      const own = (opts.hd ?? []).filter((p) => inside(p.x, p.y))
      const upper = ownSurface((opts.hdDeck ?? []).filter((p) => inside(p.x, p.y)), own, s.polys, u)
      for (const p of upper.length ? upper : own) conn.push(p)
      const known0 = [...conn]
      // 도로가 올라가지 않는 철교: 옆에 나란한 땅 위 도로에 붙이지 않고, 양 끝 철길과 밑길 통과 높이로 (2026-12-27 광주 벽진 경전선 고가)
      const rail = /철/.test(s.kind) && !joins && !conn.length ? railDeck() : []
      conn.push(...rail)
      if (opts.onRoad && !rail.length) {
        const ring: { x: number; y: number; z: number }[] = []
        for (const p of s.polys) {
          const o = p.outer
          for (let i = 0; i < o.length; i++) {
            const [ax2, ay2] = o[i]
            const [bx, by] = o[(i + 1) % o.length]
            const len = Math.hypot(bx - ax2, by - ay2)
            if (len < 1e-6) continue
            const nx = (by - ay2) / len
            const ny = -(bx - ax2) / len
            for (let t = 0; t <= len; t += 4) {
              const x = ax2 + ((bx - ax2) * t) / len + nx * 3
              const y = ay2 + ((by - ay2) * t) / len + ny * 3
              // 모형 가장자리에서 잘린 자리·물 위·맞닿은 다른 다리 조각·밑길 옆은 이어지는 도로가 아님
              if (joins && ((opts.half && Math.max(Math.abs(x), Math.abs(y)) > opts.half - 4) || (opts.waterAt?.(x, y) ?? null) !== null)) continue
              if (joins && singles.some((o2) => o2 !== s && o2.polys.some((q) => inPoly([x, y], q)))) continue
              if (s.under?.some((q) => besideUnder(q, x, y, [nx, ny]))) continue
              if (inside(x, y) || !opts.onRoad(x, y)) continue
              // 상판 끝 바로 앞은 지형 칸(넓은 범위는 5m)이 밑의 낮은 땅과 섞인 높이 → 4m 더 나간 자리가 눈에 띄게 높으면 그 높이로
              const [fx, fy] = [x + nx * 4, y + ny * 4]
              const z = zAt(x, y)
              const zf = Math.abs(nx * u[0] + ny * u[1]) > 0.7 && !inside(fx, fy) && opts.onRoad(fx, fy) ? zAt(fx, fy) : z
              // 둑길이 닿는 끝에서는 둑길을 따라 더 나간 자리들까지 봄 (끝이 계단 모양이면 옆면 앞의 칸도 밑 땅과 섞임 — 상판이 1.6m 처졌음)
              const out = Math.sign((x - c[0]) * u[0] + (y - c[1]) * u[1])
              const zb = opts.bankEnd?.(x, y)
                ? Math.max(...[4, 7, 10].map((e) => {
                    const [gx, gy] = [x + u[0] * out * e, y + u[1] * out * e]
                    return !inside(gx, gy) && opts.onRoad!(gx, gy) ? zAt(gx, gy) - 0.03 * e : -Infinity
                  }))
                : -Infinity
              const zn = Math.max(zf - z > 0.6 ? zf : z, zb - z > 0.6 ? zb : -Infinity)
              ring.push({ x, y, z: zn })
            }
          }
        }
        if (ring.length) {
          const zs = ring.map((q) => q.z).sort((a, b) => a - b)
          const p80 = zs[Math.min(zs.length - 1, Math.floor(zs.length * 0.8))]
          // 다리 위 길이 드나드는 곳을 알면 그 자리의 도로를 먼저 잇고, 나머지는 그렇게 정해진 상판과 1m 안에서 맞는 곳만 —
          // 뜬 다리 옆에 나란한 땅 위 도로에 상판이 끌려 내려가 물결쳤음 (2026-12-23 무진교)
          // 드나드는 길 한가운데(가까운 셋의 가운데 값)보다 뚝 낮은 자리는 옹벽 밑의 옆길 (2026-12-26 유촌3교: 넓은 길의 폭 안에 옆길이 들어와 상판 모서리가 3m 내려앉았음)
          const mids = (joins ?? []).map((j) => {
            const near = ring.map((q) => ({ z: q.z, d: Math.hypot(j.x - q.x, j.y - q.y) })).filter((q) => q.d < j.r + 3).sort((a, b) => a.d - b.d)
            return near.length ? near.slice(0, 3).map((q) => q.z).sort((a, b) => a - b)[Math.min(3, near.length) >> 1] : NaN
          })
          // 둑길 끝의 모서리는 지형 칸이 옹벽 아래와 섞여 낮게 읽힘 → 길 가운데에서 2% 넘게 처지지 않게 (2026-12-27 유덕교: 상판 귀퉁이가 1m 처져 휘어 보였음)
          if (opts.bankEnd)
            for (const q of ring) {
              if (!opts.bankEnd(q.x, q.y)) continue
              const low = Math.max(...(joins ?? []).map((j, k) => (Number.isFinite(mids[k]) && Math.hypot(j.x - q.x, j.y - q.y) < j.r + 3 ? mids[k] - 0.02 * Math.hypot(j.x - q.x, j.y - q.y) : -Infinity)))
              if (q.z < low && q.z > low - 3) q.z = low
            }
          const enters = (q: { x: number; y: number; z: number }) => (j: DeckJoin, k: number) => {
            const away = Math.hypot(j.x - q.x, j.y - q.y)
            return away < j.r + 3 && !(q.z < mids[k] - 0.7 - 0.06 * away)
          }
          const at0 = joins ? ring.filter((q) => joins!.some(enters(q))) : []
          if (joins && conn.length + at0.length > 1) {
            conn.push(...at0)
            const est = deckZFn({ t: 'idw', conn: [...conn], wet: [] }, zAt)
            for (const q of ring) if (!at0.includes(q) && Math.abs(q.z - est(q.x, q.y)) < 1) conn.push(q)
          } else for (const q of ring) if (q.z >= p80 - 3) conn.push(q)
        }
      }
      if (conn.length < 2) {
        // 양 끝 너머 땅 중 높은 값 (하천 쪽 낮은 땅을 피함)
        for (const sign of [-1, 1]) {
          let best: { x: number; y: number; z: number } | null = null
          for (const ext of [2, 5, 8])
            for (const k of [-0.6, -0.3, 0, 0.3, 0.6]) {
              const [x, y] = at(sign * (L + ext), k * W)
              const z = zAt(x, y)
              if (!best || z > best.z) best = { x, y, z }
            }
          if (best) conn.push(best)
        }
      }
      // 물 위 점 (상판 안 격자)
      const wet: { x: number; y: number; z: number }[] = []
      if (opts.waterAt) {
        const step = Math.max(3, Math.min(8, Math.min(L, W) / 4))
        for (let a = -L; a <= L; a += step)
          for (let b = -W; b <= W; b += step) {
            const [x, y] = at(a, b)
            if (!inside(x, y)) continue
            const w = opts.waterAt(x, y)
            if (w !== null) wet.push({ x, y, z: w + dm.clearance + d.thick })
          }
      }
      const overWater = [...wet]
      // 노면을 잰 자료가 없으면 이음점끼리 설계 기준 경사를 넘지 않게 낮은 끝을 올림 (3m까지 — 나머지 경사는 접속부가 받음, meetDecks).
      // 더 벌어진 것은 밑길을 잘못 이은 것일 수 있어 그대로
      if (!known0.length && !rail.length) {
        const g = rampGrade(2 * W)
        const was = conn.map((q) => q.z)
        conn.forEach((q, i) => {
          const to = Math.max(...conn.map((p, j) => was[j] - g * Math.hypot(p.x - q.x, p.y - q.y)))
          if (to > q.z && to - q.z < 3) conn[i] = { ...q, z: to }
        })
      }
      // 밑길 여유 (2026-12-23 제2광천교 사진: 천변 도로가 둔치와 같은 높이로 다리 밑을 지남): 둔치 높이를 아는 곳에서는
      // 이어지는 도로에서 6%로 올라갈 수 있는 데까지 상판을 들어 밑길 위를 비움 — 모자란 만큼만 땅을 낮춤(underGround)
      if (opts.known && conn.length) {
        const known = opts.known
        const lift = (x: number, y: number, room: number) => {
          // (노면 높이를 아는 데는 그 높이가 맞음 — 들면 5m 간격으로 울퉁불퉁해졌음, 제2광천교)
          if (known0.some((q) => Math.hypot(q.x - x, q.y - y) < 12)) return
          const cap = conn.reduce((h, q) => Math.min(h, q.z + LIFT * Math.hypot(q.x - x, q.y - y)), Infinity)
          wet.push({ x, y, z: Math.min(cap, zAt(x, y) + room + d.thick) })
        }
        for (const q of s.under ?? []) q.pts.forEach(([x, y], i) => i % 3 === 0 && inside(x, y) && known(x, y) && lift(x, y, ROOM.road))
        const est = deckZFn({ t: 'idw', conn: [...conn], wet: [] }, zAt)
        for (const l of opts.walks ?? [])
          for (const { p } of alongLine(l, 3)) if (inside(p[0], p[1]) && known(p[0], p[1]) && est(p[0], p[1]) - d.thick - zAt(p[0], p[1]) > 1) lift(p[0], p[1], ROOM.walk)
      }
      // 상판 위 표고점 (노면 실측이 10m 안에 없는 것만): 그 자리의 상판을 폭만큼 그 높이로, 이음점과의 사이는 고른 경사로
      const guess = deckZFn({ t: 'idw', conn: [...conn], wet }, zAt)
      const meas = pickDeckSpots([...(opts.spots ?? []), ...twinSpots(s)].filter((p) => inside(p.x, p.y) && !known0.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 10)), zAt, guess, !!s.under?.some((q) => !q.walk))
      const seams = seamsOf(s)
      const tied = meas.length || seams.length
        ? [
            // (이음점이 가까운 표고점에서 7%로 내려온 것보다 낮으면 거기까지 — 다리 앞 땅이 밑길 쪽으로 처져 있음)
            ...conn.map((q) => (known0.includes(q) ? q : { ...q, z: Math.max(q.z, ...[...meas, ...seams].map((p) => p.z - SPOT_GRADE * Math.hypot(p.x - q.x, p.y - q.y))) })),
            ...seams,
            ...meas.flatMap((p) => {
              const [a, b] = [(p.x - c[0]) * u[0] + (p.y - c[1]) * u[1], (p.x - c[0]) * v[0] + (p.y - c[1]) * v[1]]
              return Array.from({ length: 11 }, (_, k) => at(a, b + (k - 5) * 3)).filter(([x, y]) => inside(x, y)).map(([x, y]) => ({ x, y, z: p.z }))
            }),
          ]
        : conn
      measured = tied !== conn || upper.length > 2
      zSpec = calmDeck(evenDeck({ t: 'idw', conn: tied, wet }, s.polys, bboxOf(s.polys), zAt, tied !== conn), s.polys, bboxOf(s.polys), zAt, overWater)
    } else if (s.slope) {
      // 본선 옆 램프: 머리는 본선 높이, 끝은 땅 (옹벽 사이 경사로로 이어지면 옹벽 높이)
      const { from, tip, dir, L: len, W: hw } = s.slope
      const mains = made.get(s.main!) ?? []
      const main = deckAt(mains, from[0] - 2 * dir[0], from[1] - 2 * dir[1]) ?? mains[0]
      const top = main ? main.zTop(from[0], from[1]) : zAt(from[0], from[1]) + dm.overH + d.thick
      const drop = top - zAt(tip[0], tip[1])
      let { h, L: run } = landing(tip, dir, 2 * hw, Math.max(0, Math.min(wallLiftAt(opts.walls ?? [], tip, dir), drop - 1)))
      // 지도에 그려진 끝에서 땅에 닿게. 그러면 너무 가파를 때만(14% 넘게) 옆길과 합쳐지는 곳까지 이어 내려옴 (교차로는 넘지 않음)
      // (2026-12-23까지는 8%만 넘어도 늘여, 지도에는 교차로 앞에서 끝나는 램프가 교차로 한가운데까지 나왔음)
      const steep = Math.max(RAMP_MAX, dm.overGrade / 100)
      if (h <= 0.5 && drop / len > steep) {
        const room = openRun(net, tip, dir, 2 * hw, drop / steep - len, widthOf)
        if (room !== null && room > 3) [h, run] = [(drop * room) / (len + room), room]
      }
      // 끝에서 폭이 벌어지는 데는 옆길과 합쳐진 땅 (2026-12-23 사용자가 항공사진에 표시한 삼각형) → 그 앞에서 내려앉고 나머지는 땅의 도로로
      let end = len
      if (h <= 0.5) {
        const flat = Math.max(flareAt(s.polys[0], from, dir, len), drop / RAMP_MAX)
        const [a, b] = dir
        const part = flat < len - 2 ? cut(s.polys[0].outer, a, b, a * from[0] + b * from[1] + flat) : []
        const ax2 = part.length > 2 ? axisOf(part, null) : null
        if (ax2 && ax2.u[0] * dir[0] + ax2.u[1] * dir[1]) {
          end = flat
          s.polys = [{ outer: part, holes: [] }]
          s.pieces = s.polys
          ;({ c, u, v, L, W } = ax2)
        }
      }
      const foot: XY = end < len ? [from[0] + dir[0] * end, from[1] + dir[1] * end] : tip
      if (h > 0.5) approaches.push({ tip, dir, width: 2 * hw, h, L: run })
      zSpec = { t: 'slope', from, dir, L: end, z0: top, z1: zAt(foot[0], foot[1]) + (h > 0.5 ? h : 0) }
      tipEnds.push({ tip: foot, dir, width: 2 * hw }, { tip: from, dir, width: 2 * hw })
    } else {
      // 램프: 조각들을 합친 바닥에서 길을 따라 잰 가지 끝까지의 거리 × 6% (rampField)
      const g = dm.overGrade / 100
      const hMax = (s.height && s.height > 2 && s.height < 20 ? s.height : dm.overH) + d.thick
      const stack = s.stack ?? stackOf(s.polys)
      const all = stack.layers.flat()
      const ramp = rampField(stack)
      field = ramp
      // 끝 높이: 다른 상판(다리)에 붙은 끝은 그 상판 높이, 모형 범위 가장자리에서 잘린 끝은 뺌, 나머지는 땅 (2026-11-16 고침:
      // 광암교에 이어지는 광암고가교 끝을 땅 높이로 잡아 다리와 만나는 곳에서 꺼졌다 다시 떴음)
      const own = (opts.spots ?? []).filter((p) => p.z - zAt(p.x, p.y) < 70 && stack.layers.filter((l) => l.some((q) => inPoly([p.x, p.y], q))).length === 1)
      const ends: { k: number; z: number; abs?: number }[] = []
      if (ramp)
        ramp.tips.forEach(([tx, ty], k) => {
          if (opts.half && (Math.abs(tx) > opts.half - 4 || Math.abs(ty) > opts.half - 4)) return
          const beside = out.find((o) => o.kind === 'bridge' && o.polys.some((q) => inPoly([tx, ty], q) || nearRing([tx, ty], q.outer, 20)))
          // 끝 가까이에 찍힌 표고점에서 7%로 내려온 높이 (땅에서)
          const high = Math.max(0, ...own.map((p) => p.z - SPOT_GRADE * Math.hypot(p.x - tx, p.y - ty) - zAt(tx, ty)))
          // (옆을 지나는 훨씬 낮은 다리는 이어지는 다리가 아님)
          const near = beside && high > beside.zTop(tx, ty) - zAt(tx, ty) + 2 ? undefined : beside
          // 끝에서 땅 위 높이 (땅에 닿는 끝 0, 다리에 붙은 끝은 다리 상판이 땅에서 뜬 만큼, 옹벽 사이 접속 경사로로 이어지면 옹벽 높이)
          let z = near ? Math.max(0, near.zTop(tx, ty) - zAt(tx, ty)) : 0
          if (!near && (opts.walls?.length || high)) {
            const ap = approachOf(ramp, all, k)
            const want = ap ? Math.min(wallLiftAt(opts.walls ?? [], [tx, ty], ap.dir), hMax - 1) : 0
            const { h, L: run } = ap && want > 0.5 ? landing(ap.tip, ap.dir, ap.width, want) : { h: 0, L: 0 }
            if (ap && h > 0.5) {
              z = h
              approaches.push({ ...ap, h, L: run })
            }
            // 땅보다 높은 끝: 막힌 경사로 대신 앞길을 상판 높이까지 올림 (siteModel의 meetDecks)
            if (high > h + 0.8) {
              z = high
              measured = true
              raised.push({ x: tx, y: ty, r: (ap?.width ?? 10) / 2 + 6 })
            }
          }
          ends.push({ k, z, ...(near ? { abs: zAt(tx, ty) + z } : {}) })
        })
      // 정밀도로지도 위 층 노면 높이가 상판 안에 3점 넘게 있으면 실측 높이 + 가지 끝(땅 또는 붙은 다리 높이)을 거리로 섞음
      // (고가끼리 겹친 자리의 실측점은 어느 층인지 몰라 뺌)
      const upper = (opts.hdDeck ?? []).filter((p) => stack.layers.filter((l) => l.some((q) => inPoly([p.x, p.y], q))).length === 1)
      let raw: ((x: number, y: number) => number) | null = null
      zSpec = { t: 'line', c, u, L, hMax, g }
      if (upper.length > 3) {
        const conn = [...upper]
        for (const e of ends) {
          const [tx, ty] = ramp!.tips[e.k]
          conn.push({ x: tx, y: ty, z: zAt(tx, ty) + e.z })
        }
        zSpec = { t: 'idw', conn, wet: [] }
        raw = deckZFn(zSpec, zAt)
      }
      if (ramp) {
        const solved = smoothDeck(ramp, all, zAt, ends, hMax, g, raw, dm.overH + d.thick, own)
        ;[zSpec, ...more] = solved.grids
        above = solved.above
        ramp.tips.forEach((_, k) => {
          const ap = approachOf(ramp, all, k)
          if (ap) tipEnds.push(ap)
        })
      }
    }
    const zTop = deckZFn(zSpec, zAt)
    // 교각: 조각마다 긴 축을 따라 (상판 밑이 땅에서 1.5m 넘게 뜬 곳만)
    const piers: Deck['piers'] = []
    const th = /보도/.test(s.kind) ? 0.3 : 0.6
    for (const p of kind === 'bridge' ? [null] : (s.pieces ?? s.polys)) {
      const pa = p ? axisOf(p.outer, null) : { c, u, v, L, W }
      // 다리는 20m 넘으면 항상(2026-11-16: 다리 밑이 낮게 나와 교각이 하나도 없던 다리가 많았음), 고가는 경간 1.2배 넘을 때
      if (!pa || (kind === 'bridge' ? 2 * pa.L < 20 : 2 * pa.L <= d.span * 1.2)) continue
      const n = Math.max(2, Math.round((2 * pa.L) / d.span))
      for (let i = 1; i < n; i++) {
        const sp = -pa.L + (i * 2 * pa.L) / n
        const pc: XY = [pa.c[0] + pa.u[0] * sp, pa.c[1] + pa.u[1] * sp]
        if (p && !inPoly(pc, p)) continue
        const free = (q: XY) => zTop(q[0], q[1]) - d.thick - zAt(q[0], q[1]) > (kind === 'bridge' ? 0.5 : 1.5)
        if (kind === 'overpass') {
          if (free(pc)) piers.push({ c: pc, along: pa.u, half: Math.min(pa.W * 0.5, 4), th })
          continue
        }
        // 그 자리에서 가로로 자른 상판 폭만큼만 — 여러 길이 붙은 다리는 전체 폭이 수백 m라 기둥이 벽처럼 강과 동네를 가로질렀음 (2026-12-23)
        const cuts = deckCuts(s.polys, pc, pa.v, pa.W)
        if (cuts.length === 1 && cuts[0][1] - cuts[0][0] > pa.W * 1.6) {
          if (free(pc)) piers.push({ c: pc, along: pa.u, half: pa.W * 0.75, th })
        } else
          for (const [a, b] of cuts) {
            // 갈래가 비스듬히 지나면 그 갈래를 가로지르는 가장 짧은 방향으로
            const m = narrowAt(s.polys, [pc[0] + (pa.v[0] * (a + b)) / 2, pc[1] + (pa.v[1] * (a + b)) / 2], pa.v)
            if (m && m.half > 0.5 && free(m.c) && !piers.some((o) => Math.hypot(o.c[0] - m.c[0], o.c[1] - m.c[1]) < d.span / 2)) piers.push({ c: m.c, along: m.along, half: m.half * 0.75, th })
          }
      }
    }
    // 굽은 램프는 조각의 긴 축에 기둥이 안 서서 떠 보임 → 기둥에서 먼 자리를 채움 (2026-12-22)
    // 엇갈리는 자리에서 위 길의 기둥이 아래 길을 뚫지 않게 뺌
    const layers = s.stack?.layers ?? [s.polys]
    const zs = [zTop, ...more.map((q) => deckZFn(q, zAt))]
    const clear = (l: number, x: number, y: number) => layers.every((q, k) => k === l || zs[k](x, y) > zs[l](x, y) - 1 || !q.some((r) => inPoly([x, y], r) || nearRing([x, y], r.outer, 2)))
    const fill = (l: number, ps: Deck['piers']) => {
      const kept = more.length ? ps.filter((q) => clear(l, q.c[0], q.c[1])) : ps
      if (field) fillPiers(kept, field, layers[l], d.span, (x, y) => zs[l](x, y) - d.thick - zAt(x, y) > 2 && (!more.length || clear(l, x, y)), opts.onRoad, l)
      return kept
    }
    const deck: Deck = { kind, sub: kind === 'overpass' ? s.kind || '고가차도' : s.kind || '교량', name: s.name, polys: s.polys, c, u, v, L, W, zTop, zSpec, thick: d.thick, rail: d.rail, piers: fill(0, piers), railSegs: [], ...(s.slope ? { part: true } : {}), ...(measured ? { measured } : {}), ...(raised.length ? { raised } : {}), ...(s.under?.length ? { under: s.under } : {}), ...(joins ? { joins: joins } : {}), bbox: bboxOf(s.polys), ...(approaches.length ? { approaches } : {}) }
    const levels = [deck]
    more.forEach((spec, k) => {
      const polys = layers[k + 1]
      const a = axisOf(
        polys.flatMap((p) => p.outer),
        null,
      )
      if (a) levels.push({ ...deck, ...a, polys, zTop: zs[k + 1], zSpec: spec, piers: fill(k + 1, []), railSegs: [], bbox: bboxOf(polys), approaches: undefined, part: true })
    })
    if (above.length > 1) {
      levels.forEach((q, l) => {
        if (above[l]) q.over = above[l]
        passes.set(q, new Set(levels.filter((o) => o !== q)))
      })
    }
    out.push(...levels)
    made.set(s, levels)
    for (const q of levels) ends0.set(q, tipEnds)
    // 접속 경사로: 가지 끝 변에서 땅까지 내려오는 막힌 경사로 (2026-12-22 — 예전엔 땅 칸만 높여 가장자리가 톱니처럼 도로를 뚫고 나왔음)
    for (const ap of approaches) {
      const { tip, dir, width, L: len } = ap
      const v2: XY = [-dir[1], dir[0]]
      const P = (a2: number, b2: number): XY => [tip[0] + dir[0] * a2 + v2[0] * b2, tip[1] + dir[1] * a2 + v2[1] * b2]
      const end = P(len, 0)
      const poly: Poly = { outer: [ap.corners?.[0] ?? P(0, -width / 2), P(len, -width / 2), P(len, width / 2), ap.corners?.[1] ?? P(0, width / 2)], holes: [] }
      const spec: DeckZSpec = { t: 'slope', from: tip, dir, L: len, z0: zTop(tip[0] - dir[0] * 0.5, tip[1] - dir[1] * 0.5), z1: zAt(end[0], end[1]) }
      const ramp: Deck = { kind: 'overpass', sub: '고가 접속 경사로', name: s.name, polys: [poly], c: P(len / 2, 0), u: dir, v: v2, L: len / 2, W: width / 2, zTop: deckZFn(spec, zAt), zSpec: spec, thick: d.thick, rail: d.rail, piers: [], railSegs: [], bbox: bboxOf([poly]), solid: true, part: true }
      out.push(ramp)
      ends0.set(ramp, [
        { tip, dir, width },
        { tip: end, dir, width },
      ])
    }
  }
  // 고가와 옆 도로 사이 틈
  if (opts.onRoad) {
    const overs = out.filter((q) => q.kind === 'overpass')
    for (const dk of overs) dk.skirt = skirtOf(dk, overs, opts.onRoad)
  }
  // 난간: 긴 축(고가는 가지 끝 변이 아닌 것)과 나란한 바깥 변 — 바깥 3m가 1.5m 넘게 낮거나 도로가 아닌 곳 (다리 끝에서 옆길로 이어지는 곳은 막지 않음).
  // 램프가 갈라지는 곳(옆 상판과 높이가 같은 곳)은 막지 않게, 상판을 모두 만든 뒤에 고름
  for (const dk of out) {
    if (!(dk.rail > 0)) continue
    const over = dk.kind === 'overpass'
    const tips = ends0.get(dk) ?? []
    // 고가는 갈라진 램프 사이 틈(구멍)에도
    for (const o of dk.polys.flatMap((p) => (over ? [p.outer, ...p.holes] : [p.outer]))) {
      for (let i = 0; i < o.length; i++) {
        const [a0, b0] = [o[i], o[(i + 1) % o.length]]
        const len0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1])
        if (len0 < 0.5) continue
        const e: XY = [(b0[0] - a0[0]) / len0, (b0[1] - a0[1]) / len0]
        // 긴 축과 비스듬한 변: 굽은 가장자리처럼 바깥이 비었고 10m 안에 이어지는 길이 없을 때만 (2026-12-23 제2광천교: 굽은 데서 난간이 뚝 끊겼음)
        if (!over && Math.abs(e[0] * dk.u[0] + e[1] * dk.u[1]) < 0.7) {
          const m0: XY = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2]
          const z0 = dk.zTop(m0[0], m0[1])
          const free = [1.5, 3, 6, 10].every((d) => {
            const [x, y] = [m0[0] + e[1] * d, m0[1] - e[0] * d]
            return z0 - zAt(x, y) > 1.5 || (d > 3 && !opts.onRoad?.(x, y))
          })
          if (!free) continue
        }
        const mid: XY = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2]
        if (over && tips.some((t) => Math.hypot(mid[0] - t.tip[0], mid[1] - t.tip[1]) < t.width && Math.abs(e[0] * t.dir[0] + e[1] * t.dir[1]) < 0.7)) continue
        if (over && opts.half && (Math.abs(mid[0]) > opts.half - 1 || Math.abs(mid[1]) > opts.half - 1)) continue
        // 고가의 긴 변은 8m 안쪽으로 나눠 봄 (램프가 갈라지는 곳까지만 열리게)
        const n = over ? Math.ceil(len0 / 8) : 1
        for (let k = 0; k < n; k++) {
          const a: XY = [a0[0] + ((b0[0] - a0[0]) * k) / n, a0[1] + ((b0[1] - a0[1]) * k) / n]
          const b: XY = [a0[0] + ((b0[0] - a0[0]) * (k + 1)) / n, a0[1] + ((b0[1] - a0[1]) * (k + 1)) / n]
          // 반시계 고리의 바깥 = 오른쪽 (고가는 갈라진 램프 사이 좁은 틈도 보게 1m)
          const off = over ? 1 : 3
          const mx = (a[0] + b[0]) / 2 + e[1] * off
          const my = (a[1] + b[1]) / 2 - e[0] * off
          if (dk.polys.some((q) => inPoly([mx, my], q))) continue
          const z = dk.zTop((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
          // 옆 상판과 높이가 이어지면 막지 않음
          const beside = over ? deckAt(out.filter((q) => q !== dk && q.kind === 'overpass'), mx, my) : null
          // (위로 엇갈려 지나가는 상판은 옆 상판이 아님)
          if (beside && z - beside.zTop(mx, my) < 0.6 && !(passes.get(dk)?.has(beside) && beside.zTop(mx, my) - z > 1)) continue
          // 바깥이 1.5m 넘게 낮으면(물·하천 바닥·고가 밑) 난간, 아니면 도로로 이어질 때만 뺌 (고가 끝은 땅에 내려앉으므로 1.2m 넘게 뜬 곳만)
          if (over ? z - zAt(mx, my) < 1.2 : z - zAt(mx, my) < 1.5 && opts.onRoad?.(mx, my)) continue
          dk.railSegs.push(n === 1 ? [a0, b0] : [a, b])
        }
      }
    }
  }
  return out
}

/** 상판 끝에서 이만큼 안이면 끝으로 드나드는 길 (m) */
const END = 8
/** 짐작한 상판보다 이만큼 넘게 낮은 옆길은 다리로 오르는 길이 아님 (m) */
const BELOW = 3
/**
 * 다리 옆구리로 드나드는 것으로 적힌 길 가운데 밑을 지나는 길 빼기 (2026-12-27 무진대로 유촌교 네거리: 지도가 위아래 차로를 네거리 한 점에서
 * 이어 그려, 밑에서 도는 차로에 상판이 5m 끌려 내려갔음). 상판 위 표고점과 양 끝 길로 짐작한 높이보다 한참 낮은 옆길을 뺌
 */
function highJoins(
  joins: DeckJoin[],
  spots: ZPt[],
  ax: { c: XY; u: XY; L: number; W: number },
  inside: (x: number, y: number) => boolean,
  zAt: (x: number, y: number) => number,
  onRoad?: (x: number, y: number) => boolean,
): DeckJoin[] {
  if (ax.L < 1.2 * ax.W || joins.length < 2) return joins
  const along = (q: { x: number; y: number }) => (q.x - ax.c[0]) * ax.u[0] + (q.y - ax.c[1]) * ax.u[1]
  const ground = joins.map((j) => {
    const zs = [3, 5].flatMap((r) => Array.from({ length: 12 }, (_, k): XY => [j.x + r * Math.cos((k * Math.PI) / 6), j.y + r * Math.sin((k * Math.PI) / 6)]))
      .filter(([x, y]) => !inside(x, y) && (!onRoad || onRoad(x, y)))
      .map(([x, y]) => zAt(x, y))
      .sort((a, b) => a - b)
    return zs.length ? zs[zs.length >> 1] : NaN
  })
  const known = spots.filter((p) => p.z - zAt(p.x, p.y) > 2.5).map((p) => ({ a: along(p), z: p.z }))
  for (const sg of [-1, 1]) {
    const z = Math.max(...joins.map((j, k) => (sg * along(j) > ax.L - END && Number.isFinite(ground[k]) ? ground[k] : -Infinity)))
    if (Number.isFinite(z)) known.push({ a: sg * ax.L, z })
  }
  if (!known.length) return joins
  known.sort((p, q) => p.a - q.a)
  const guess = (a: number) => {
    const k = known.findIndex((q) => q.a >= a)
    if (k > 0) {
      const [p, q] = [known[k - 1], known[k]]
      return p.z + ((q.z - p.z) * (a - p.a)) / (q.a - p.a || 1)
    }
    const e = k < 0 ? known[known.length - 1] : known[0]
    return e.z - SPOT_GRADE * Math.abs(a - e.a)
  }
  const keep = joins.filter((j, k) => Math.abs(along(j)) > ax.L - END || !(ground[k] < guess(along(j)) - BELOW))
  return keep.length ? keep : joins
}

/** 상판 맨 끝에서 이만큼 밖까지는 상판 위로 봄 (m) */
const BRIM = 0.15

/**
 * 이 점을 덮는 상판. 모형 가장자리에서 상판과 차선이 같은 자리에서 잘리면 차선 띠의 모서리가 몇 cm 밖으로 나가 땅까지 늘어졌음
 * (2026-12-27 우산교) → 상판 맨 끝보다 조금 밖의 점은 끝으로 당겨서 봄
 */
export function deckAt(decks: Deck[], x: number, y: number): Deck | null {
  for (const d of decks) {
    const [a, b, c, e] = d.bbox
    if (x < a - BRIM || x > c + BRIM || y < b - BRIM || y > e + BRIM) continue
    const q: XY = [Math.min(c - 1e-3, Math.max(a + 1e-3, x)), Math.min(e - 1e-3, Math.max(b + 1e-3, y))]
    if (d.polys.some((p) => inPoly(q, p))) return d
  }
  return null
}

/**
 * 고가 밑에 이어지는 도로 면의 높이 (2026-12-22): 고가가 땅에 내려앉는 끝에서는 땅속에 숨김 — 상판과 거의 같은 높이라 얼룩처럼 비쳐 나왔음
 */
export const underRoadZ = (d: Deck, zAt: (x: number, y: number) => number) => (x: number, y: number) => {
  const g = zAt(x, y)
  return d.solid || d.zTop(x, y) - g < d.thick ? g - 0.4 : g
}

/** 상판 위 높이 */
export const deckZ = (d: Deck, x: number, y: number) => d.zTop(x, y)

/** 도로 위 높이: 상판 위면 상판 윗면, 아니면 땅 */
export function roadAtFn(decks: Deck[], zAt: (x: number, y: number) => number): (x: number, y: number) => number {
  return (x, y) => {
    const dk = deckAt(decks, x, y)
    return dk ? dk.zTop(x, y) : zAt(x, y)
  }
}

/**
 * 고가 위에는 없는 것(횡단보도·보도·교통섬·정류장·신호등)의 높이: 다리 위면 상판 윗면, 고가 자리면 밑 땅 (2026-12-22).
 * low = 다리 밑에 있는 횡단보도·교통섬 자리 — 거기는 땅 (2026-12-23 무진교: 다리 밑 횡단보도가 반은 상판, 반은 땅에 붙어 천처럼 늘어졌음)
 */
export function belowAtFn(decks: Deck[], zAt: (x: number, y: number) => number, low: Poly[] = []): (x: number, y: number) => number {
  const at = roadAtFn(
    decks.filter((d) => d.kind === 'bridge'),
    zAt,
  )
  if (!low.length) return at
  const boxes = low.map((p) => ({ p, b: bboxOf([p]) }))
  return (x, y) => (boxes.some(({ p, b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inPoly([x, y], p)) ? zAt(x, y) : at(x, y))
}

/** 선 위 2m마다 그 자리를 덮는 고가들과, 가까운 고가 변과 얼마나 나란한지 (cos) */
function alongDecks(decks: Deck[], pts: XY[]): { len: number; on: { d: Deck; cos: number }[] }[] {
  const out: { len: number; on: { d: Deck; cos: number }[] }[] = []
  const overs = decks.filter((d) => d.kind === 'overpass')
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 0.01) continue
    const hit = overs.filter(({ bbox: q }) => !(Math.max(a[0], b[0]) < q[0] || Math.min(a[0], b[0]) > q[2] || Math.max(a[1], b[1]) < q[1] || Math.min(a[1], b[1]) > q[3]))
    if (!hit.length) continue
    const n = Math.ceil(len / 2)
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n
      const p: XY = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
      const on: { d: Deck; cos: number }[] = []
      for (const d of hit) {
        const poly = d.polys.find((q) => inPoly(p, q))
        if (!poly) continue
        let best = Infinity
        let cos = 1
        for (const r of [poly.outer, ...poly.holes])
          for (let j = 0; j < r.length; j++) {
            const [cx, cy] = r[j]
            const [ex, ey] = r[(j + 1) % r.length]
            const L = Math.hypot(ex - cx, ey - cy)
            if (L < 0.5) continue
            const s = Math.max(0, Math.min(1, ((p[0] - cx) * (ex - cx) + (p[1] - cy) * (ey - cy)) / (L * L)))
            const dist = Math.hypot(p[0] - cx - s * (ex - cx), p[1] - cy - s * (ey - cy))
            if (dist < best) {
              best = dist
              cos = Math.abs(((b[0] - a[0]) * (ex - cx) + (b[1] - a[1]) * (ey - cy)) / (len * L))
            }
          }
        on.push({ d, cos })
      }
      if (on.length) out.push({ len: len / n, on })
    }
  }
  return out
}

/** 고가를 가로지르는 선인지 — 밑 길의 차선. 고가 자리 안 길이의 절반 넘게가 가까운 고가 변과 나란하지 않으면(30° 넘게) 가로지르는 것 */
export function crossesUnder(decks: Deck[], pts: XY[]): boolean {
  let along = 0
  let across = 0
  for (const { len, on } of alongDecks(decks, pts)) {
    if (on.some((o) => o.cos > 0.866)) along += len
    else across += len
  }
  return across > along
}

/** 다리 밑길을 따라가는 선인지 — 다리 자리 안 길이의 절반 넘게가 밑길 폭 안에 있고, 방향이 다리보다 밑길에 가까움 (2026-12-23) */
export function alongUnder(decks: Deck[], pts: XY[]): boolean {
  let below = 0
  let all = 0
  for (const d of decks) {
    if (!d.under?.length) continue
    const [x0, y0, x1, y1] = d.bbox
    if (!pts.some((q) => q[0] >= x0 - 60 && q[0] <= x1 + 60 && q[1] >= y0 - 60 && q[1] <= y1 + 60)) continue
    for (const { p, dir } of alongLine(pts, 1)) {
      if (!d.polys.some((q) => inPoly(p, q))) continue
      all++
      const mine = Math.abs(dir[0] * d.u[0] + dir[1] * d.u[1])
      if (
        d.under.some((u) => {
          let near = Infinity
          let i = 0
          u.pts.forEach((q, k) => {
            const e = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2
            if (e < near) [near, i] = [e, k]
          })
          if (Math.sqrt(near) > u.w / 2 + 1.5) return false
          const [a, b] = [u.pts[Math.max(0, i - 2)], u.pts[Math.min(u.pts.length - 1, i + 2)]]
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
          const cos = Math.abs(((b[0] - a[0]) * dir[0] + (b[1] - a[1]) * dir[1]) / L)
          return cos > 0.8 && cos > mine
        })
      )
        below++
    }
  }
  if (!below || below <= all / 2) return false
  // (다리 끝에 한두 걸음 걸친 긴 선은 둑 위 길의 차선 — 모서리 보도와 잠깐 나란해, 차선 끝이 상판 밑 바닥까지 늘어졌음. 2026-12-27 유덕교)
  return below > 3 || pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0) < 3 * all + 3
}

/** 다리 밖 높이: 맞닿은 다른 다리 조각이 있으면 그 상판, 없으면 땅 (둘로 나눠 그린 다리의 이음매를 '아래로 빠지는 자리'로 보지 않게 — 광암교) */
export function nextTo(decks: Deck[], ground: (x: number, y: number) => number): (x: number, y: number) => number {
  const bridges = decks.filter((d) => d.kind === 'bridge')
  return (x, y) => deckAt(bridges, x, y)?.zTop(x, y) ?? ground(x, y)
}

/** 다리의 높은 옆면으로 나가는 선인지 — 다리 밖 5m 땅이 상판보다 2.5m 넘게 낮으면 상판 위 선일 수 없음 (밑 교차로의 유도선 등, 2026-12-23 무진교) */
export function leavesHigh(decks: Deck[], pts: XY[], ground: (x: number, y: number) => number): boolean {
  const out = nextTo(decks, ground)
  for (const d of decks) {
    if (d.kind !== 'bridge') continue
    const [x0, y0, x1, y1] = d.bbox
    if (pts.every((q) => q[0] < x0) || pts.every((q) => q[0] > x1) || pts.every((q) => q[1] < y0) || pts.every((q) => q[1] > y1)) continue
    const seq = alongLine(pts, 1)
    const inn = seq.map(({ p }) => d.polys.some((q) => inPoly(p, q)))
    for (let k = 0; k + 1 < seq.length; k++) {
      if (inn[k] === inn[k + 1]) continue
      const [e, o] = inn[k] ? [k, k + 6] : [k + 1, k - 5]
      if (!seq[o] || inn[o]) continue
      const [ep, op] = [seq[e].p, seq[o].p]
      // 상판 변을 따라가다 살짝 벗어난 선은 뺌
      if (d.polys.some((q) => nearRing(op, q.outer, 2))) continue
      if (d.zTop(ep[0], ep[1]) - out(op[0], op[1]) > 2.5) return true
    }
  }
  return false
}

/**
 * 조각 하나(빗금 한 줄 등)의 높이 함수: 가운데가 놓인 상판(또는 땅)에 통째로 붙임 — 점마다 따로 재면 상판 가장자리에 걸친 조각이
 * 상판에서 땅으로 매달려 늘어졌음 (2026-12-23 고가 입구 안전지대)
 */
export function pieceZ(decks: Deck[], c: XY, zAt: (x: number, y: number) => number): (x: number, y: number) => number {
  const dk = deckAt(decks, c[0], c[1])
  if (!dk) return zAt
  return (x, y) => {
    const z = dk.zTop(x, y)
    const o = deckAt(decks, x, y)
    const zo = o && o !== dk ? o.zTop(x, y) : z
    return Math.abs(zo - z) < 0.6 ? zo : z
  }
}

/**
 * 도로 위 선(차선)·노면표시의 높이 함수: 다리 밑길을 따라가면 땅(ground), 고가를 가로지르면 밑 땅(below), 고가끼리 엇갈리는 자리를 지나면 그 선이 따라가는 쪽 상판, 그 밖은 도로 위(roadAt)
 */
export function lineZ(decks: Deck[], pts: XY[], roadAt: (x: number, y: number) => number, below: (x: number, y: number) => number, ground: (x: number, y: number) => number = below): (x: number, y: number) => number {
  if (alongUnder(decks, pts) || (ground !== below && leavesHigh(decks, pts, ground))) return ground
  if (crossesUnder(decks, pts)) return below
  const seen = alongDecks(decks, pts)
  if (!seen.some((q) => q.on.length > 1)) return roadAt
  const score = new Map<Deck, number>()
  for (const { len, on } of seen) for (const o of on) if (o.cos > 0.866) score.set(o.d, (score.get(o.d) ?? 0) + len)
  const order = [...score].sort((a, b) => b[1] - a[1]).map(([d]) => d)
  return (x, y) => deckAt(order, x, y)?.zTop(x, y) ?? roadAt(x, y)
}

/** 난간 변과 이만큼 안이면 상판 난간과 같은 것을 두 번 그린 것 (m) */
const SAME_RAIL = 0.5
/** 상판 밖에 그려진 난간으로 볼 거리 (m) — 짧은 토막은 SHORT 안만 */
const NEAR_RAIL = 3
const SHORT = 1.2
/** 방음벽을 상판 것으로 볼 거리 (m) */
const TALL_RAIL = 1.5
/** 방음벽이 상판을 벗어난 뒤에도 상판 높이로 볼 길이 (m) */
const TAIL = 6
function crossing(a: XY, b: XY, c: XY, d: XY): boolean {
  const o = (p: XY, q: XY, r: XY) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return o(a, b, c) > 0 !== o(a, b, d) > 0 && o(c, d, a) > 0 !== o(c, d, b) > 0
}

/**
 * 담장·가드레일·방호시설 선을 상판 위 조각(deck = 상판 번호)과 땅 조각으로 나눔 (2026-12-23 사용자: 다리 위 가드레일이 하천 바닥에 섬).
 *  - 상판을 따라가는 토막은 그 상판 위, 가로지르거나 밑길을 따라가는 토막은 밑 땅
 *  - 상판 난간과 겹치는 토막은 뺌 (난간은 상판이 이미 세움)
 * @param tall 난간보다 높은 것(방음벽) — 상판 난간과 겹쳐도 빼지 않음
 */
export function railPieces(decks: Deck[], pts: XY[], tall = false): { pts: XY[]; deck?: number }[] {
  const box = (d: Deck) => pts.some((q, i) => {
    const o = pts[Math.min(i + 1, pts.length - 1)]
    const [x0, y0, x1, y1] = d.bbox
    const m = NEAR_RAIL
    return Math.max(q[0], o[0]) >= x0 - m && Math.min(q[0], o[0]) <= x1 + m && Math.max(q[1], o[1]) >= y0 - m && Math.min(q[1], o[1]) <= y1 + m
  })
  const near = decks.flatMap((d, i) => (box(d) ? [i] : []))
  if (!near.length) return [{ pts }]
  // 1m 토막 (넣은 점은 뒤에서 다시 뺌)
  const seq: { p: XY; own: boolean }[] = [{ p: pts[0], own: true }]
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]]
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])))
    for (let k = 1; k <= n; k++) seq.push({ p: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], own: k === n })
  }
  const seg = seq.slice(1).map((q, i) => {
    const a = seq[i].p
    const len = Math.hypot(q.p[0] - a[0], q.p[1] - a[1])
    return { mid: [(a[0] + q.p[0]) / 2, (a[1] + q.p[1]) / 2] as XY, len, dir: [(q.p[0] - a[0]) / (len || 1), (q.p[1] - a[1]) / (len || 1)] as XY }
  })
  const sumLen = seg.reduce((s, q) => s + q.len, 0)
  const on = seg.map((): { deck: number; cos: number; twin: boolean } | null => null)
  for (const di of near) {
    const d = decks[di]
    const hit = seg.map(({ mid }) => (d.polys.some((q) => inPoly(mid, q)) ? 2 : d.kind === 'bridge' && d.polys.some((q) => nearRing(mid, q.outer, 1)) ? 1 : 0))
    for (let i = 0; i < seg.length; i++) {
      if (!hit[i]) continue
      let j = i
      let [all, inn, sum] = [0, 0, 0]
      const twin: boolean[] = []
      for (; j < seg.length && hit[j]; j++) {
        const { mid, len, dir } = seg[j]
        let far = Infinity
        let side = 0
        for (const [a, b] of d.railSegs) {
          const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
          const L2 = sx * sx + sy * sy || 1
          const t = Math.max(0, Math.min(1, ((mid[0] - a[0]) * sx + (mid[1] - a[1]) * sy) / L2))
          const e = Math.hypot(mid[0] - a[0] - sx * t, mid[1] - a[1] - sy * t)
          if (e < far) [far, side] = [e, Math.abs(dir[0] * sx + dir[1] * sy) / Math.sqrt(L2)]
        }
        sum += len * Math.max(side, d.kind === 'bridge' ? Math.abs(dir[0] * d.u[0] + dir[1] * d.u[1]) : 0)
        all += len
        if (hit[j] === 2) inn += len
        twin.push(d.rail > 0 && far < SAME_RAIL && side > 0.9)
      }
      const cos = sum / (all || 1)
      // (다리를 반 넘게 따라가는 방음벽은 밑에 나란한 산책로가 있어도 상판 위 — 2026-12-27 유촌3교: 동쪽 방음벽이 강바닥에 섰음)
      if (cos > 0.75 && all > 2 && inn > all / 2 && ((tall && all > d.L) || !alongUnder([d], seq.slice(i, j + 1).map((q) => q.p))))
        for (let k = i; k < j; k++) if (!on[k] || on[k]!.cos < cos) on[k] = { deck: di, cos, twin: twin[k - i] }
      // 상판 모서리에 한두 걸음 걸친 토막은 비움 (땅에 두면 벽을 타고 내려감)
      if (!tall && all <= 3 && inn > 0 && all < sumLen - 0.5) for (let k = i; k < j; k++) if (!on[k]) on[k] = { deck: di, cos: 0, twin: true }
      i = j
    }
  }
  // 상판 옆 변에서 몇 m 밖에 그려진 다리 난간 (2026-12-27 유덕교: 난간 선이 상판 밖 1m라 땅에 떨어져 밑 도로를 가로막았음).
  // 밑길을 가로지르거나 상판을 거의 다 따라가면 땅 위의 울타리일 수 없음
  for (const di of tall ? [] : near) {
    const d = decks[di]
    const by = (r: number) => ({ mid, dir }: (typeof seg)[number]) =>
      d.railSegs.some(([a, b]) => {
        const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
        const L2 = sx * sx + sy * sy || 1
        const t = ((mid[0] - a[0]) * sx + (mid[1] - a[1]) * sy) / L2
        const M = Math.sqrt(L2)
        return t * M > -1 && (t - 1) * M < 1 && Math.abs(dir[0] * sx + dir[1] * sy) / M > 0.94 && Math.hypot(mid[0] - a[0] - sx * t, mid[1] - a[1] - sy * t) < r
      })
    const hug = seg.map(by(NEAR_RAIL))
    for (let i = 0; i < seg.length; i++) {
      if (!hug[i]) continue
      let j = i
      let all = 0
      for (; j < seg.length && hug[j]; j++) all += seg[j].len
      const over = () => (d.under ?? []).some((u) => u.pts.some((q, k) => k > 0 && seq.slice(i, j).some((p, m) => crossing(p.p, seq[i + m + 1].p, u.pts[k - 1], q))))
      if ((all <= 5 && seg.slice(i, j).every(by(SHORT))) || all > 2 * d.L * 0.8 || over()) for (let k = i; k < j; k++) if (!on[k]) on[k] = { deck: di, cos: 1, twin: d.rail > 0 }
      i = j
    }
  }
  // 방음벽이 상판 옆 변에 붙어(1.5m 안) 나란히 가면 그 상판의 방음벽 (나란한 두 다리 사이면 가까운 쪽)
  if (tall) {
    const side = near.map((di) => {
      const gap = seg.map(({ mid, dir }) => {
        let far = Infinity
        for (const [a, b] of decks[di].railSegs) {
          const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
          const M = Math.hypot(sx, sy) || 1
          const t = ((mid[0] - a[0]) * sx + (mid[1] - a[1]) * sy) / (M * M)
          if (t * M < -1 || (t - 1) * M > 1 || Math.abs(dir[0] * sx + dir[1] * sy) / M < 0.94) continue
          far = Math.min(far, Math.hypot(mid[0] - a[0] - sx * t, mid[1] - a[1] - sy * t))
        }
        return far < TALL_RAIL ? far : Infinity
      })
      for (let i = 0; i < gap.length; i++) {
        if (gap[i] === Infinity) continue
        let j = i
        let all = 0
        for (; j < gap.length && gap[j] < Infinity; j++) all += seg[j].len
        if (all < 10) gap.fill(Infinity, i, j)
        i = j
      }
      const got = gap.filter((g) => g < Infinity)
      return { di, gap, mean: got.reduce((s, g) => s + g, 0) / (got.length || 1) }
    })
    for (const { di, gap } of side.sort((a, b) => a.mean - b.mean)) gap.forEach((g, k) => g < Infinity && !on[k] && (on[k] = { deck: di, cos: 1, twin: false }))
    // 다리 끝에서 땅으로 넘어가는 몇 m도 상판 높이로 (교대 모서리에서 벽을 타고 처짐)
    for (const way of [1, -1]) {
      let [from, left]: [(typeof on)[number], number] = [null, 0]
      for (let k = way > 0 ? 0 : seg.length - 1; k >= 0 && k < seg.length; k += way) {
        if (on[k]) [from, left] = [on[k], TAIL]
        else if (from && left > 0) {
          left -= seg[k].len
          on[k] = from
        }
      }
    }
  }
  const out: { pts: XY[]; deck?: number }[] = []
  for (let i = 0; i < seg.length; ) {
    let j = i + 1
    while (j < seg.length && on[j]?.deck === on[i]?.deck && !!on[j]?.twin === !!on[i]?.twin) j++
    if (!on[i]?.twin) {
      const q = seq.slice(i, j + 1).filter((v, k, a) => v.own || k === 0 || k === a.length - 1).map((v) => v.p)
      out.push(on[i] ? { pts: q, deck: on[i]!.deck } : { pts: q })
    }
    i = j
  }
  return out
}

/** railPieces 조각의 바닥 높이 */
export const railZ = (decks: Deck[], w: { deck?: number }, zAt: (x: number, y: number) => number) => (w.deck === undefined ? zAt : decks[w.deck].zTop)

/** 노면표시(화살표 등)의 높이 함수: 길쭉한 것은 긴 축의 선으로 보고 lineZ, 아니면 도로 위 */
export function markZ(decks: Deck[], p: Poly, roadAt: (x: number, y: number) => number, below: (x: number, y: number) => number, ground: (x: number, y: number) => number = below): (x: number, y: number) => number {
  if (!decks.some((d) => (d.kind === 'overpass' || d.under?.length) && d.polys.some((q) => p.outer.some((v) => inPoly(v, q))))) return roadAt
  const a = axisOf(p.outer, null)
  if (!a || a.L < 1.5 * a.W) return roadAt
  return lineZ(
    decks,
    [
      [a.c[0] - a.u[0] * a.L, a.c[1] - a.u[1] * a.L],
      [a.c[0] + a.u[0] * a.L, a.c[1] + a.u[1] * a.L],
    ],
    roadAt,
    below,
    ground,
  )
}

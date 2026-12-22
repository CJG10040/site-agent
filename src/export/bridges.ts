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
//    내려오게 높임(siteModel.approachRamps). 예전엔 가지 끝을 땅 높이로 잡아 갈림목 쪽 상판이 일찍 낮아졌음(동운고가 3곳 옆 옹벽 3~3.5m).
//  - 정밀도로지도 위 층 노면 높이(2026-12-03 — 한 칸에 고가 위·아래 차선이 겹칠 때 위 층)가 있으면: 교량은 그 높이를 먼저,
//    고가는 상판 안에 3점 넘게 있으면 경사 규칙 대신 그 실측 높이 + 가지 끝(땅 높이)을 거리로 섞은 면.

import { DEFAULT_DIMS, type ModelDims } from './modelDims'

type XY = [number, number]
interface Poly {
  outer: XY[]
  holes: XY[][]
}

export interface DeckSrc {
  polys: Poly[]
  name: string
  kind: string
  deck: 'bridge' | 'overpass' | 'underpass'
  length: number | null
  height: number | null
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
  /** 다른 고가에 딸린 조각 (옆 램프·접속 경사로 — '다리·고가 몇 곳'에 세지 않음) */
  part?: boolean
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

function inRing([x, y]: XY, r: XY[]): boolean {
  let inside = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside
  return inside
}

export const inPoly = (p: XY, poly: Poly) => inRing(p, poly.outer) && !poly.holes.some((h) => inRing(p, h))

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
  /** 물 높이 */
  waterAt?: (x: number, y: number) => number | null
  /** 모형 범위 반쪽 (잘린 끝 알아보기) */
  half?: number
  /** 어림 치수 (없으면 기본값) */
  dims?: DeckDims
  /** 겹치거나 붙은 면을 하나로 (고가 조각 이음매의 옆면·안쪽 난간을 없앰) */
  merge?: (polys: Poly[]) => Poly[]
  /** 옹벽 (모형 좌표, 상단 선·높이) — 고가 접속 경사로 알아보기 */
  walls?: { pts: XY[]; h: number | null; top: boolean }[]
}

/** 가지 끝 k의 변·바깥 방향: 길을 따라 12~24m 떨어진 칸들의 가운데 → 끝 변의 가운데 방향 (변을 못 찾으면 끝 칸과 8m 안 칸들의 옆 폭) */
function approachOf(rd: RampData, polys: Poly[], k: number): TipEdge | null {
  const E = rd.Es[k]
  const corner = rd.tips[k]
  let sx = 0
  let sy = 0
  let n = 0
  const near: XY[] = []
  for (let r = 0; r < rd.H; r++)
    for (let c = 0; c < rd.W; c++) {
      const v = E[r * rd.W + c]
      if (v < 0) continue
      const d = (v / 2) * rd.cell
      const p: XY = [rd.x0 + (c + 0.5) * rd.cell, rd.y0 + (r + 0.5) * rd.cell]
      if (d >= 12 && d <= 24) {
        sx += p[0]
        sy += p[1]
        n++
      }
      if (d < 8) near.push(p)
    }
  if (!n || near.length < 2) return null
  const to = (tip: XY): XY | null => {
    const [dx, dy] = [tip[0] - sx / n, tip[1] - sy / n]
    const L = Math.hypot(dx, dy)
    return L < 1 ? null : [dx / L, dy / L]
  }
  const dir = to(corner)
  if (!dir) return null
  // 끝 칸은 끝 변의 모서리일 때가 많아, 변의 가운데로 방향을 다시 잼
  const edge = tipEdge(polys, corner, dir)
  const dir2 = edge && to(edge.tip)
  if (edge && dir2) return { ...edge, dir: dir2 }
  let lo = Infinity
  let hi = -Infinity
  for (const [x, y] of near) {
    const t = -(x - corner[0]) * dir[1] + (y - corner[1]) * dir[0]
    lo = Math.min(lo, t)
    hi = Math.max(hi, t)
  }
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

/** 가지 끝 15m 안, 바깥 방향과 나란한(25° 안) 옹벽 상단 선의 높이 (가장 높은 것, 없으면 0) */
function wallLiftAt(walls: NonNullable<DeckOpts['walls']>, tip: XY, dir: XY): number {
  let best = 0
  for (const w of walls) {
    if (!w.top || !w.h || w.h < 1) continue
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
/** 고가 바닥 격자와 가지 끝마다 길을 따라 잰 칸 거리 (칸 거리 2 = 칸 하나, 못 가는 칸 -1) */
export interface RampData {
  x0: number
  y0: number
  cell: number
  W: number
  H: number
  tips: XY[]
  Es: Int32Array[]
  mask: Uint8Array
  /** 칸들에서 바닥 안으로 잰 거리 (칸 거리 2 = 칸 하나) */
  geo: (srcs: number[]) => Int32Array
}

/** 이 끝에서 길이 두 방향으로 이어지는지 */
function passesThrough(tip: XY, E: Int32Array, x0: number, y0: number, cell: number, W: number, H: number): boolean {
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
      sx += x0 + ((g % W) + 0.5) * cell - tip[0]
      sy += y0 + (Math.floor(g / W) + 0.5) * cell - tip[1]
      for (const j of around(g, W, H))
        if (inBand(j) && !seen.has(j)) {
          seen.add(j)
          group.push(j)
        }
    }
    if (group.length >= 3) dirs.push([sx, sy])
  }
  return dirs.some((a, i) => dirs.slice(i + 1).some((b) => a[0] * b[0] + a[1] * b[1] < 0))
}

function rampField(polys: Poly[], cell = 2): RampData | null {
  const [x0, y0, x1, y1] = bboxOf(polys)
  const W = Math.ceil((x1 - x0) / cell) + 1
  const H = Math.ceil((y1 - y0) / cell) + 1
  if (W * H > 600000 || W < 2 || H < 2) return null
  const N = W * H
  const mask = new Uint8Array(N)
  let any = -1
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const p: XY = [x0 + (c + 0.5) * cell, y0 + (r + 0.5) * cell]
      if (polys.some((q) => inPoly(p, q))) {
        mask[r * W + c] = 1
        any = r * W + c
      }
    }
  if (any < 0) return null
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
        const r = Math.floor(i / W)
        const c = i - r * W
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue
            const rr = r + dr
            const cc = c + dc
            if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue
            const j = rr * W + cc
            if (!mask[j]) continue
            const nd = d + (dr && dc ? 3 : 2)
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
  const A = far(geo([any]))
  const DA = geo([A])
  // 가지 끝: 둘레 25m 안에서 DA가 가장 큰 칸 (A에서 15m 넘게)
  const R = Math.round(25 / cell)
  const tips = [A]
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const i = r * W + c
      if (!mask[i] || DA[i] < (15 / cell) * 2) continue
      let top = true
      for (let rr = Math.max(0, r - R); rr <= Math.min(H - 1, r + R) && top; rr++)
        for (let cc = Math.max(0, c - R); cc <= Math.min(W - 1, c + R); cc++) {
          const j = rr * W + cc
          if (mask[j] && (DA[j] > DA[i] || (DA[j] === DA[i] && j < i))) {
            top = false
            break
          }
        }
      if (top) tips.push(i)
    }
  // 끝마다 따로 잰 길 거리 (끝 높이가 다를 수 있어서 — 다리에 붙은 끝 등)
  const Es = tips.map((t) => geo([t]))
  const tipXY: XY[] = tips.map((t) => {
    const r = Math.floor(t / W)
    const c = t - r * W
    return [x0 + (c + 0.5) * cell, y0 + (r + 0.5) * cell]
  })
  // 고리 모양 램프의 한가운데처럼 양쪽으로 길이 이어지는 자리는 끝이 아님 (2026-12-22 동운고가 북쪽 고리 — 두 갈래에서 잰 거리가
  // 만나는 곳이라 '가장 먼 곳'이 되어, 길이 땅까지 내려갔다 다시 올라갔음): 14~20m 떨어진 칸 무리가 서로 90° 넘게 벌어져 둘 이상이면 뺌
  const real = tipXY.map((t, k) => !passesThrough(t, Es[k], x0, y0, cell, W, H))
  return { x0, y0, cell, W, H, tips: tipXY.filter((_, k) => real[k]), Es: Es.filter((_, k) => real[k]), mask, geo }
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

/** 둘레 여덟 칸 */
function around(i: number, W: number, H: number): number[] {
  const c = i % W
  const r = Math.floor(i / W)
  const out: number[] = []
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) if ((dr || dc) && r + dr >= 0 && r + dr < H && c + dc >= 0 && c + dc < W) out.push((r + dr) * W + c + dc)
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
  ends: { k: number; z: number }[],
  hMax: number,
  g: number,
  raw: ((x: number, y: number) => number) | null,
): Extract<DeckZSpec, { t: 'grid' }> {
  const { x0, y0, cell, W, H } = rd
  const N = W * H
  // 램프가 갈라지기 시작하는 좁은 틈(4m 안)은 이어진 바닥으로 봄 — 갈림목에서 두 길의 높이가 함께 시작해 서서히 벌어지게
  const mask = closeGaps(rd.mask, W, H)
  const cx = (i: number) => x0 + ((i % W) + 0.5) * cell
  const cy = (i: number) => y0 + (Math.floor(i / W) + 0.5) * cell
  const list: number[] = []
  for (let i = 0; i < N; i++) if (mask[i]) list.push(i)
  const cells = Int32Array.from(list)
  const nb = new Int32Array(cells.length * 4)
  cells.forEach((i, k) => {
    const c = i % W
    const ok = (j: number, yes: boolean) => (yes && mask[j] ? j : i)
    nb[4 * k] = ok(i - 1, c > 0)
    nb[4 * k + 1] = ok(i + 1, c < W - 1)
    nb[4 * k + 2] = ok(i - W, i >= W)
    nb[4 * k + 3] = ok(i + W, i + W < N)
  })
  const z = new Float64Array(N)
  const keep = new Uint8Array(N)
  const h = new Float64Array(N).fill(raw ? 0 : hMax)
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
      if (!raw) h[i] = Math.min(h[i], e.z + g * dist)
      if (dist > cell) continue
      keep[i] = 1
      if (raw) h[i] = e.z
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
  for (const i of list) z[i] += h[i]
  diffuse(z, cells, nb, keep, raw ? 15 : 60)
  // 고르게 하느라 땅 밑으로 들어간 곳은 땅 바로 위로 (땅이 상판을 뚫고 나오지 않게)
  for (const i of list) if (!keep[i]) z[i] = Math.max(z[i], zAt(cx(i), cy(i)) + 0.05)
  // 바닥 밖 세 칸까지 가까운 값으로 채움 (가장자리에서 칸 사이를 섞을 때)
  const out = new Float32Array(N)
  let filled = mask.slice()
  for (const i of list) out[i] = z[i]
  for (let t = 0; t < 3; t++) {
    const more = filled.slice()
    for (let i = 0; i < N; i++) {
      if (filled[i]) continue
      const c = i % W
      let sum = 0
      let n = 0
      for (const [j, ok] of [
        [i - 1, c > 0],
        [i + 1, c < W - 1],
        [i - W, i >= W],
        [i + W, i + W < N],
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
  return { t: 'grid', x0, y0, cell, W, H, z: out }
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
function fillPiers(piers: Deck['piers'], rd: RampData, polys: Poly[], span: number, high: (x: number, y: number) => boolean, onRoad?: (x: number, y: number) => boolean): void {
  const { x0, y0, cell, W, H, mask } = rd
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
    if (high(p[0], p[1])) mid.push({ p, dir: dirs.get(i)!, w: D[i], road: !!onRoad?.(p[0], p[1]), far: rd.Es[0]?.[i] ?? 0 })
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

/**
 * @param zAt 다듬은 땅 높이 (도로는 매끈한 면)
 */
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
  const groups = new Map<number, DeckSrc[]>()
  ovs.forEach((s, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), s]))
  /** pieces = 자료의 조각 그대로 (교각 놓을 때), polys = 붙은 조각을 합친 면. slope = 본선 옆 램프 */
  type Item = DeckSrc & { pieces?: Poly[]; slope?: SideRamp; main?: Item }
  /** 가지 끝에서 땅까지 경사로 길이: 경사 g로 내려오되 다리에 닿으면 거기까지 */
  const rampLen = (tip: XY, dir: XY, h: number): number => {
    const L = h / Math.max(0.02, dm.overGrade / 100)
    const bridges = out.filter((q) => q.kind === 'bridge')
    for (let t = 2; t < L; t += 1) if (deckAt(bridges, tip[0] + dir[0] * t, tip[1] + dir[1] * t)) return Math.max(L / 3, t)
    return L
  }
  const merged = [...groups.values()].flatMap((g): Item[] => {
    // 이름은 가장 짧은 것(공통 이름), 없으면 빈 이름
    const name = g.map((s) => s.name).filter(Boolean).sort((a, b) => a.length - b.length)[0] ?? ''
    const all = g.flatMap((s) => s.polys)
    const ramps = sideRamps(all, opts)
    const pieces = all.filter((p) => !ramps.has(p))
    const main: Item = { ...g[0], name, pieces, polys: opts.merge?.(pieces) ?? pieces, length: Math.max(...g.map((s) => s.length ?? 0)) || null }
    return [main, ...[...ramps].map(([p, slope]): Item => ({ ...main, pieces: [p], polys: [p], length: slope.L, slope, main }))]
  })
  const items: Item[] = [...singles, ...merged].sort(
    (a, b) => (a.deck === 'bridge' ? 0 : 1) - (b.deck === 'bridge' ? 0 : 1),
  )
  const made = new Map<Item, Deck>()
  const ends0 = new Map<Deck, { tip: XY; dir: XY; width: number }[]>()
  for (const s of items) {
    const kind = s.deck === 'overpass' ? 'overpass' : 'bridge'
    const ax = axisOf(
      s.polys.flatMap((p) => p.outer),
      s.length,
    )
    if (!ax || ax.L < 1) continue
    let { u, v, L, W } = ax
    const { c } = ax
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
      if (ends(v, u, W, L) > ends(u, v, L, W)) {
        // 새 u = 옛 v, 새 v = 새 u를 왼쪽으로 90° 돌린 것 = -옛 u
        ;[u, v] = [v, [-u[0], -u[1]] as XY]
        ;[L, W] = [W, L]
      }
    }
    const at = (s2: number, t: number): XY => [c[0] + u[0] * s2 + v[0] * t, c[1] + u[1] * s2 + v[1] * t]
    const inside = (x: number, y: number) => s.polys.some((p) => inPoly([x, y], p))
    const d = dims(s.kind, kind, dm)
    let zSpec: DeckZSpec
    const approaches: NonNullable<Deck['approaches']> = []
    /** 가지 끝 변 (난간을 세우지 않음) */
    const tipEnds: { tip: XY; dir: XY; width: number }[] = []
    let field: RampData | null = null
    if (kind === 'bridge') {
      // 상판 높이 (2026-11-16 고침: 직선 하나 + 통째로 올리기 → 길거나 굽은 상판의 땅 위 부분이 도로보다 떠 있었음):
      //  - 이어지는 높이: 상판 위 정밀도로지도 노면 높이 + 상판 둘레 바로 밖(3m) 도로 높이 — 거리 4제곱에 반비례해 섞음
      //    (둘레 도로 중 위쪽 80%보다 3m 넘게 낮은 것은 밑을 지나는 길로 보고 뺌)
      //  - 물 위 여유: 상판 안에서 물 위인 점마다 물 높이 + 0.3m + 두께(상판 밑이 물에서 0.3m), 물에서 멀어지면 8%로 낮아짐 — 둘 중 높은 값
      const conn: { x: number; y: number; z: number }[] = []
      // 상판 위 실측: 위 층(고가·다리 위) 노면 높이가 있으면 그것, 없으면 한 층뿐인 노면 높이 (밑으로 길이 지나면 아래 층이라 쓰면 안 됨)
      const upper = (opts.hdDeck ?? []).filter((p) => inside(p.x, p.y))
      for (const p of upper.length ? upper : (opts.hd ?? []).filter((p) => inside(p.x, p.y))) conn.push(p)
      if (opts.onRoad) {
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
              if (!inside(x, y) && opts.onRoad(x, y)) ring.push({ x, y, z: zAt(x, y) })
            }
          }
        }
        if (ring.length) {
          const zs = ring.map((q) => q.z).sort((a, b) => a - b)
          const p80 = zs[Math.min(zs.length - 1, Math.floor(zs.length * 0.8))]
          for (const q of ring) if (q.z >= p80 - 3) conn.push(q)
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
      zSpec = { t: 'idw', conn, wet }
    } else if (s.slope) {
      // 본선 옆 램프: 머리는 본선 높이, 끝은 땅 (옹벽 사이 경사로로 이어지면 옹벽 높이)
      const { from, tip, dir, L: len, W: hw } = s.slope
      const main = made.get(s.main!)
      const top = main ? main.zTop(from[0], from[1]) : zAt(from[0], from[1]) + dm.overH + d.thick
      const h = Math.max(0, Math.min(wallLiftAt(opts.walls ?? [], tip, dir), top - zAt(tip[0], tip[1]) - 1))
      if (h > 0.5) approaches.push({ tip, dir, width: 2 * hw, h, L: rampLen(tip, dir, h) })
      zSpec = { t: 'slope', from, dir, L: len, z0: top, z1: zAt(tip[0], tip[1]) + (h > 0.5 ? h : 0) }
      tipEnds.push({ tip, dir, width: 2 * hw }, { tip: from, dir, width: 2 * hw })
    } else {
      // 램프: 조각들을 합친 바닥에서 길을 따라 잰 가지 끝까지의 거리 × 6% (rampField)
      const g = dm.overGrade / 100
      const hMax = (s.height && s.height > 2 && s.height < 20 ? s.height : dm.overH) + d.thick
      const ramp = rampField(s.polys)
      field = ramp
      // 끝 높이: 다른 상판(다리)에 붙은 끝은 그 상판 높이, 모형 범위 가장자리에서 잘린 끝은 뺌, 나머지는 땅 (2026-11-16 고침:
      // 광암교에 이어지는 광암고가교 끝을 땅 높이로 잡아 다리와 만나는 곳에서 꺼졌다 다시 떴음)
      const ends: { k: number; z: number }[] = []
      if (ramp)
        ramp.tips.forEach(([tx, ty], k) => {
          if (opts.half && (Math.abs(tx) > opts.half - 4 || Math.abs(ty) > opts.half - 4)) return
          const near = out.find((o) => o.kind === 'bridge' && o.polys.some((q) => inPoly([tx, ty], q) || nearRing([tx, ty], q.outer, 20)))
          // 끝에서 땅 위 높이 (땅에 닿는 끝 0, 다리에 붙은 끝은 다리 상판이 땅에서 뜬 만큼, 옹벽 사이 접속 경사로로 이어지면 옹벽 높이)
          let z = near ? Math.max(0, near.zTop(tx, ty) - zAt(tx, ty)) : 0
          if (!near && opts.walls?.length) {
            const ap = approachOf(ramp, s.polys, k)
            const h = ap ? Math.min(wallLiftAt(opts.walls, [tx, ty], ap.dir), hMax - 1) : 0
            if (ap && h > 0.5) {
              z = h
              approaches.push({ ...ap, h, L: rampLen(ap.tip, ap.dir, h) })
            }
          }
          ends.push({ k, z })
        })
      // 정밀도로지도 위 층 노면 높이가 상판 안에 3점 넘게 있으면 실측 높이 + 가지 끝(땅 또는 붙은 다리 높이)을 거리로 섞음
      const upper = (opts.hdDeck ?? []).filter((p) => inside(p.x, p.y))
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
        zSpec = smoothDeck(ramp, s.polys, zAt, ends, hMax, g, raw)
        ramp.tips.forEach((_, k) => {
          const ap = approachOf(ramp, s.polys, k)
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
        if (zTop(pc[0], pc[1]) - d.thick - zAt(pc[0], pc[1]) > (kind === 'bridge' ? 0.5 : 1.5)) piers.push({ c: pc, along: pa.u, half: kind === 'overpass' ? Math.min(pa.W * 0.5, 4) : pa.W * 0.75, th })
      }
    }
    // 굽은 램프는 조각의 긴 축에 기둥이 안 서서 떠 보임 → 기둥에서 먼 자리를 채움 (2026-12-22)
    if (field) fillPiers(piers, field, s.polys, d.span, (x, y) => zTop(x, y) - d.thick - zAt(x, y) > 2, opts.onRoad)
    const deck: Deck = { kind, sub: kind === 'overpass' ? s.kind || '고가차도' : s.kind || '교량', name: s.name, polys: s.polys, c, u, v, L, W, zTop, zSpec, thick: d.thick, rail: d.rail, piers, railSegs: [], ...(s.slope ? { part: true } : {}), bbox: bboxOf(s.polys), ...(approaches.length ? { approaches } : {}) }
    out.push(deck)
    made.set(s, deck)
    ends0.set(deck, tipEnds)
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
        if (!over && Math.abs(e[0] * dk.u[0] + e[1] * dk.u[1]) < 0.7) continue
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
          if (beside && z - beside.zTop(mx, my) < 0.6) continue
          // 바깥이 1.5m 넘게 낮으면(물·하천 바닥·고가 밑) 난간, 아니면 도로로 이어질 때만 뺌 (고가 끝은 땅에 내려앉으므로 1.2m 넘게 뜬 곳만)
          if (over ? z - zAt(mx, my) < 1.2 : z - zAt(mx, my) < 1.5 && opts.onRoad?.(mx, my)) continue
          dk.railSegs.push(n === 1 ? [a0, b0] : [a, b])
        }
      }
    }
  }
  return out
}

/** 이 점을 덮는 상판 */
export function deckAt(decks: Deck[], x: number, y: number): Deck | null {
  for (const d of decks) {
    const [a, b, c, e] = d.bbox
    if (x < a || x > c || y < b || y > e) continue
    if (d.polys.some((p) => inPoly([x, y], p))) return d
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

/** 고가 위에는 없는 것(횡단보도·보도·교통섬·정류장·신호등)의 높이: 다리 위면 상판 윗면, 고가 자리면 밑 땅 (2026-12-22) */
export const belowAtFn = (decks: Deck[], zAt: (x: number, y: number) => number) =>
  roadAtFn(
    decks.filter((d) => d.kind === 'bridge'),
    zAt,
  )

/** 고가를 가로지르는 선인지 — 밑 길의 차선. 고가 자리 안 길이의 절반 넘게가 가까운 고가 변과 나란하지 않으면(30° 넘게) 가로지르는 것 */
export function crossesUnder(decks: Deck[], pts: XY[]): boolean {
  let along = 0
  let across = 0
  for (const d of decks) {
    if (d.kind !== 'overpass') continue
    const [bx0, by0, bx1, by1] = d.bbox
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 0.01 || Math.max(a[0], b[0]) < bx0 || Math.min(a[0], b[0]) > bx1 || Math.max(a[1], b[1]) < by0 || Math.min(a[1], b[1]) > by1) continue
      const n = Math.ceil(len / 2)
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n
        const p: XY = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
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
        if (cos > 0.866) along += len / n
        else across += len / n
      }
    }
  }
  return across > along
}

/** 길쭉한 노면표시(화살표 등)가 고가를 가로지르는 밑 길의 것인지 */
export function markUnder(decks: Deck[], p: Poly): boolean {
  if (!decks.some((d) => d.kind === 'overpass' && d.polys.some((q) => p.outer.some((v) => inPoly(v, q))))) return false
  const a = axisOf(p.outer, null)
  if (!a || a.L < 1.5 * a.W) return false
  return crossesUnder(decks, [
    [a.c[0] - a.u[0] * a.L, a.c[1] - a.u[1] * a.L],
    [a.c[0] + a.u[0] * a.L, a.c[1] + a.u[1] * a.L],
  ])
}

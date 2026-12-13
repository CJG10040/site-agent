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
//  - 상판 위 실측 (2026-12-13 사용자 결정, 고라니 #2): 수치지도 상판 위 표고점은 상판 높이 실측 — 땅에서는 빼고(structures.ts) 여기서 씀.
//    정밀도로지도 먼저(상판 위 한 층 점도 — 예전엔 위 층 점이 몇 개라도 있으면 버렸음), 표고점은 정밀도로지도 점이 10m 안에 없는 곳만.
//    다리: 양 끝 = 이어지는 도로 높이, 가운데 = 실측, 다리 방향으로 곧게 이음(예전엔 상판 둘레 도로 높이를 거리로 섞어 긴 다리는
//    옆 낮은 길에 끌려 가운데가 꺼졌음 — 광주 5곳 표고점 38개 자리에서 상판이 중앙 3.4m 어긋남, 무진교 표고점은 정밀도로지도와 0.7m 안).
//    고가: 가지 끝에서 경사로 오르되 오른 높이를 실측에 맞춤(실측까지 못 오르면 그 끝 경사를 8%까지 높임).
//    튀는 실측은 뺌 — 땅보다 낮음 · 고가 가운데(경사 규칙으로 4.5m 넘는 곳)인데 땅에서 2.5m 안(밑 도로) · 가까운 실측·끝과 경사 8% 넘게 1m 넘게 어긋남.
//    실측이 없거나 다 빠지면 예전 어림 그대로. 근거 한 줄은 Deck.zNote(3D 속성).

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
  /** 접속 경사로 (고가 가지 끝 너머 옹벽 사이 흙 경사로): 가지 끝·바깥 방향·폭·끝 높이(땅 위 m) */
  approaches?: { tip: XY; dir: XY; width: number; h: number }[]
  /** 상판 높이 근거 한 줄 (실측 몇 점·뺀 점과 이유, 또는 어림 방법) */
  zNote?: string
}

/** 상판 위 실측 쓰기 기준 (2026-12-13 사용자 결정) */
export const DECK_MEAS = {
  /** 정밀도로지도 점이 이 거리 안에 있으면 표고점은 안 씀 (m) */
  hdNear: 10,
  /** 가까운 실측·끝과 이은 경사가 이보다 크면 튀는 값 */
  slope: 0.08,
  /** 이만큼 안 어긋나면 경사를 따지지 않음 (m) */
  tol: 1,
  /** 경사를 잴 때 가장 짧은 거리 (m — 붙은 점끼리 작은 차이가 큰 경사로 잡히지 않게) */
  minRun: 10,
  /** 고가 가운데(경사 규칙 높이가 midH 넘는 곳)인데 땅에서 이 높이 안이면 밑을 지나는 길 */
  lowRoad: 2.5,
  midH: 4.5,
  /** 땅보다 이만큼 넘게 낮으면 뺌 (m) */
  below: 0.5,
}

type ZPt = { x: number; y: number; z: number }
/** 실측 후보 (src: 정밀도로지도·표고점) */
export interface MeasPt extends ZPt {
  src: 'hd' | 'spot'
}

const fmt1 = (v: number) => (Math.round(v * 10) / 10).toString()

/**
 * 튀는 실측 거르기: 점마다 10~60m 떨어진 다른 점(남은 실측 + 고정점)과의 경사(1m 안 차이는 0) 가운데 값이 8% 넘으면 튀는 값 —
 * 가장 심한 것부터 하나씩 빼고 다시 잰다. 그 거리에 점이 없으면 가장 가까운 셋(거리는 10m 아래로 안 봄).
 * 10m 안 점은 보지 않는 것은 다리 밑 도로처럼 틀린 점이 몰려 서로 받쳐 주지 않게 (무진교: 밑 도로 정밀도로지도 점 10m 묶음).
 * @param dist 두 점 사이 거리 (다리는 다리 방향 거리)
 */
export function dropSpikes<T extends ZPt>(cands: T[], fixed: ZPt[], dist: (a: ZPt, b: ZPt) => number): { keep: T[]; dropped: { p: T; slope: number }[] } {
  const keep = [...cands]
  const dropped: { p: T; slope: number }[] = []
  const m = DECK_MEAS
  const slopeOf = (q: { d: number; dz: number }) => (q.dz <= m.tol ? 0 : q.dz / Math.max(q.d, m.minRun))
  const mid = (v: number[]) => v.sort((a, b) => a - b)[(v.length - 1) >> 1]
  for (;;) {
    let worst = -1
    let worstS = m.slope
    for (let i = 0; i < keep.length; i++) {
      const p = keep[i]
      const near: { d: number; dz: number }[] = []
      for (const q of fixed) near.push({ d: dist(p, q), dz: Math.abs(p.z - q.z) })
      for (let j = 0; j < keep.length; j++) if (j !== i) near.push({ d: dist(p, keep[j]), dz: Math.abs(p.z - keep[j].z) })
      if (!near.length) continue
      const ring = near.filter((q) => q.d >= m.minRun && q.d <= 60)
      const sc = ring.length ? mid(ring.map(slopeOf)) : mid(near.sort((a, b) => a.d - b.d).slice(0, 3).map(slopeOf))
      if (sc > worstS) {
        worstS = sc
        worst = i
      }
    }
    if (worst < 0) break
    dropped.push({ p: keep[worst], slope: worstS })
    keep.splice(worst, 1)
  }
  return { keep, dropped }
}

/** 다리 단면 점: 다리 방향 4m 칸마다 가운데 값(한 칸에 여러 차선·점), 칸이 5개 넘으면 이웃 셋의 가운데 값으로 한 번 더 고름 (차선마다 조금씩 다른 높이로 울퉁불퉁하지 않게) */
export function profileBins(pts: { a: number; z: number }[], bin = 4): { a: number; z: number }[] {
  const by = new Map<number, number[]>()
  for (const p of pts) {
    const k = Math.round(p.a / bin)
    by.set(k, [...(by.get(k) ?? []), p.z])
  }
  const out = [...by]
    .sort((x, y) => x[0] - y[0])
    .map(([k, zs]) => ({ a: k * bin, z: [...zs].sort((x, y) => x - y)[zs.length >> 1] }))
  if (out.length <= 5) return out
  return out.map((q, i) => (i === 0 || i === out.length - 1 ? q : { a: q.a, z: [out[i - 1].z, q.z, out[i + 1].z].sort((x, y) => x - y)[1] }))
}

/** 실측 후보: 정밀도로지도 점 + 정밀도로지도 점이 10m 안에 없는 표고점 */
export function measCands(hd: ZPt[], spots: ZPt[]): MeasPt[] {
  const r2 = DECK_MEAS.hdNear ** 2
  return [
    ...hd.map((p) => ({ ...p, src: 'hd' as const })),
    ...spots.filter((s) => !hd.some((h) => (h.x - s.x) ** 2 + (h.y - s.y) ** 2 <= r2)).map((p) => ({ ...p, src: 'spot' as const })),
  ]
}

/** 뺀 실측 글: 표고점은 높이(해발)·이유마다, 정밀도로지도는 점 수만 */
function dropText(dropped: { p: MeasPt; why: string }[], z0: number): string {
  const dSp = dropped.filter((d) => d.p.src === 'spot')
  const dHd = dropped.length - dSp.length
  return [...dSp.map((d) => `표고점 ${fmt1(d.p.z + z0)}m ${d.why}`), dHd ? `정밀도로지도 ${dHd}점` : ''].filter(Boolean).join(', ')
}

/** 근거 한 줄: 실측 수 + 뺀 것(높이·이유) */
function measNote(kept: MeasPt[], dropped: { p: MeasPt; why: string }[], z0: number, how: string): string {
  const nHd = kept.filter((p) => p.src === 'hd').length
  const nSp = kept.filter((p) => p.src === 'spot').length
  const parts = [nHd ? `정밀도로지도 노면 ${nHd}점` : '', nSp ? `상판 위 표고점 ${nSp}개` : ''].filter(Boolean)
  const dt = dropText(dropped, z0)
  return `실측: ${parts.join(' · ')} → ${how}${dt ? ` (뺀 것: ${dt})` : ''}`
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
export function axisOf(pts: XY[], length: number | null): { c: XY; u: XY; v: XY; L: number; W: number } | null {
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
  /** 옹벽 (모형 좌표, 상단 선·높이) — 고가 접속 경사로 알아보기 */
  walls?: { pts: XY[]; h: number | null; top: boolean }[]
  /** 수치지도 표고점 (모형 높이) — 상판 면 안의 것을 상판 높이 실측으로 (2026-12-13) */
  spots?: { x: number; y: number; z: number }[]
  /** 모형 높이 0의 해발 (근거 글에 해발로 적을 때) */
  z0?: number
}

/** 가지 끝 k의 바깥 방향과 끝 가까이 폭: 길을 따라 12~24m 떨어진 칸들의 가운데 → 끝 방향, 8m 안 칸들의 옆 폭 */
function approachOf(rd: RampData, k: number, tip: XY): { dir: XY; width: number } | null {
  const E = rd.Es[k]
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
  const dx = tip[0] - sx / n
  const dy = tip[1] - sy / n
  const L = Math.hypot(dx, dy)
  if (L < 1) return null
  const dir: XY = [dx / L, dy / L]
  let lo = Infinity
  let hi = -Infinity
  for (const [x, y] of near) {
    const t = -(x - tip[0]) * dir[1] + (y - tip[1]) * dir[0]
    lo = Math.min(lo, t)
    hi = Math.max(hi, t)
  }
  return { dir, width: Math.max(4, hi - lo + rd.cell) }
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
}

/** 가지 끝 k에서 길을 따라 잰 거리 (m) */
function rampDist(rd: RampData, k: number, x: number, y: number): number {
  const { x0, y0, cell, W, H } = rd
  const E = rd.Es[k]
  const c = Math.max(0, Math.min(W - 1, Math.floor((x - x0) / cell)))
  const r = Math.max(0, Math.min(H - 1, Math.floor((y - y0) / cell)))
  let best = Infinity
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr
      const cc = c + dc
      if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue
      const v = E[rr * W + cc]
      if (v >= 0) best = Math.min(best, (v / 2) * cell + Math.hypot(dr, dc) * cell)
    }
  return best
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
  return { x0, y0, cell, W, H, tips: tipXY, Es }
}

/** 상판 높이 자료: 다리 = 이어지는 도로 높이 점(거리 4제곱 반비례) + 물 위 여유 점, 고가 = 가지 끝에서 길을 따라 경사, 바닥 격자가 없으면 긴 축 양 끝에서 경사 */
/** 다리 실측 단면(2026-12-13) = 다리 방향 거리 a마다 높이, 그 사이는 곧게 (양 끝 밖은 끝 값).
 *  fix = 끝 변 밖 도로 점마다 단면과의 차 — 그 점에서 25m 안쪽까지 서서히 더해 비스듬한 끝 변 어디서나 도로와 맞물림 */
/** 고가 실측(2026-12-13): meas = 실측 자리의 땅 위 높이 h — '오른 높이'를 거리 제곱 반비례로, 끝마다 경사 g(실측까지 오르게 높인 것) */
export type DeckZSpec =
  | { t: 'idw'; conn: { x: number; y: number; z: number }[]; wet: { x: number; y: number; z: number }[] }
  | { t: 'prof'; c: XY; u: XY; a: number[]; z: number[]; wet: { x: number; y: number; z: number }[]; fix?: { x: number; y: number; dz: number }[] }
  | { t: 'ramp'; ramp: RampData; ends: { k: number; z: number; g?: number }[]; hMax: number; g: number; meas?: { x: number; y: number; h: number }[] }
  | { t: 'line'; c: XY; u: XY; L: number; hMax: number; g: number; meas?: { x: number; y: number; h: number }[] }

/** 실측 '오른 높이' (거리 제곱 반비례, 실측이 없으면 hMax) */
function plateauAt(meas: { x: number; y: number; h: number }[] | undefined, hMax: number, x: number, y: number): number {
  if (!meas?.length) return hMax
  let sw = 0
  let sh = 0
  for (const q of meas) {
    const d2 = (x - q.x) ** 2 + (y - q.y) ** 2
    if (d2 < 0.01) return q.h
    sw += 1 / d2
    sh += q.h / d2
  }
  return sh / sw
}

/** 끝 변 맞물림 (거리 제곱 반비례로 섞은 차 × 가장 가까운 점에서 25m까지 줄어드는 몫) */
const FIX_R = 25
function fixAt(fix: { x: number; y: number; dz: number }[] | undefined, x: number, y: number): number {
  if (!fix?.length) return 0
  let sw = 0
  let sd = 0
  let dmin = Infinity
  for (const q of fix) {
    const d2 = (x - q.x) ** 2 + (y - q.y) ** 2
    if (d2 < 0.01) return q.dz
    dmin = Math.min(dmin, d2)
    sw += 1 / d2
    sd += q.dz / d2
  }
  const t = Math.max(0, 1 - Math.sqrt(dmin) / FIX_R)
  return (sd / sw) * t * t * (3 - 2 * t)
}

/** 다리 방향 단면 높이 (a 오름차순) */
export function profAt(as: number[], zs: number[], a: number): number {
  if (!as.length) return 0
  if (a <= as[0]) return zs[0]
  const n = as.length - 1
  if (a >= as[n]) return zs[n]
  let lo = 0
  let hi = n
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (as[mid] <= a) lo = mid
    else hi = mid
  }
  const t = (a - as[lo]) / (as[hi] - as[lo] || 1)
  return zs[lo] + (zs[hi] - zs[lo]) * t
}

/** 상판 윗면 높이 함수 (모형 높이) — 자료 + 땅 높이 */
export function deckZFn(s: DeckZSpec, zAt: (x: number, y: number) => number): (x: number, y: number) => number {
  if (s.t === 'prof') {
    const { c, u, a, z, wet, fix } = s
    return (x, y) => {
      let v = profAt(a, z, (x - c[0]) * u[0] + (y - c[1]) * u[1]) + fixAt(fix, x, y)
      for (const w of wet) {
        const q = w.z - 0.08 * Math.hypot(x - w.x, y - w.y)
        if (q > v) v = q
      }
      return v
    }
  }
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
  if (s.t === 'ramp') {
    const { ramp, ends, hMax, g, meas } = s
    return (x, y) => {
      let h = plateauAt(meas, hMax, x, y)
      for (const e of ends) h = Math.min(h, e.z + (e.g ?? g) * rampDist(ramp, e.k, x, y))
      return zAt(x, y) + Math.max(0, h)
    }
  }
  const { c, u, L, hMax, g, meas } = s
  return (x, y) => {
    const q = Math.max(-L, Math.min(L, (x - c[0]) * u[0] + (y - c[1]) * u[1]))
    return zAt(x, y) + Math.max(0, Math.min(plateauAt(meas, hMax, x, y), g * (q + L), g * (L - q)))
  }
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
  const merged = [...groups.values()].map((g) => {
    // 이름은 가장 짧은 것(공통 이름), 없으면 빈 이름
    const name = g.map((s) => s.name).filter(Boolean).sort((a, b) => a.length - b.length)[0] ?? ''
    return { ...g[0], name, polys: g.flatMap((s) => s.polys), length: Math.max(...g.map((s) => s.length ?? 0)) || null }
  })
  const items: DeckSrc[] = [...singles, ...merged].sort(
    (a, b) => (a.deck === 'bridge' ? 0 : 1) - (b.deck === 'bridge' ? 0 : 1),
  )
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
    let zNote = ''
    const approaches: NonNullable<Deck['approaches']> = []
    const z0 = opts.z0 ?? 0
    const offEdge = (x: number, y: number) => !!opts.half && (Math.abs(x) > opts.half - 4 || Math.abs(y) > opts.half - 4)
    const spotsIn = (opts.spots ?? []).filter((p) => inside(p.x, p.y))
    if (kind === 'bridge') {
      // 상판 높이 (2026-11-16 고침: 직선 하나 + 통째로 올리기 → 길거나 굽은 상판의 땅 위 부분이 도로보다 떠 있었음):
      //  - 이어지는 높이: 상판 위 정밀도로지도 노면 높이 + 상판 둘레 바로 밖(3m) 도로 높이 — 거리 4제곱에 반비례해 섞음
      //    (둘레 도로 중 위쪽 80%보다 3m 넘게 낮은 것은 밑을 지나는 길로 보고 뺌)
      //  - 물 위 여유: 상판 안에서 물 위인 점마다 물 높이 + 0.3m + 두께(상판 밑이 물에서 0.3m), 물에서 멀어지면 8%로 낮아짐 — 둘 중 높은 값
      //  - 상판 위 실측이 있으면 (2026-12-13) 아래 '실측 단면'으로 바꿈 — 위 어림은 실측이 없을 때 그대로
      const conn: { x: number; y: number; z: number }[] = []
      // 상판 위 실측: 위 층(고가·다리 위) 노면 높이가 있으면 그것, 없으면 한 층뿐인 노면 높이 (밑으로 길이 지나면 아래 층이라 쓰면 안 됨)
      const upper = (opts.hdDeck ?? []).filter((p) => inside(p.x, p.y))
      const single = (opts.hd ?? []).filter((p) => inside(p.x, p.y))
      for (const p of upper.length ? upper : single) conn.push(p)
      // nu = 그 변의 바깥 방향 · 다리 방향 (끝 변이면 ±1에 가까움 — 비스듬한 다리도 끝 변을 알아봄)
      const ringKeep: { x: number; y: number; z: number; nu: number }[] = []
      if (opts.onRoad) {
        const ring: { x: number; y: number; z: number; nu: number }[] = []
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
              if (!inside(x, y) && opts.onRoad(x, y)) ring.push({ x, y, z: zAt(x, y), nu: nx * u[0] + ny * u[1] })
            }
          }
        }
        if (ring.length) {
          const zs = ring.map((q) => q.z).sort((a, b) => a - b)
          const p80 = zs[Math.min(zs.length - 1, Math.floor(zs.length * 0.8))]
          for (const q of ring) if (q.z >= p80 - 3) ringKeep.push(q)
        }
      }
      for (const q of ringKeep) conn.push({ x: q.x, y: q.y, z: q.z })
      /** 한쪽 끝 너머 땅 중 높은 값 (하천 쪽 낮은 땅을 피함) */
      const endGround = (sign: number) => {
        let best: { x: number; y: number; z: number } | null = null
        for (const ext of [2, 5, 8])
          for (const k of [-0.6, -0.3, 0, 0.3, 0.6]) {
            const [x, y] = at(sign * (L + ext), k * W)
            const z = zAt(x, y)
            if (!best || z > best.z) best = { x, y, z }
          }
        return best
      }
      if (conn.length < 2)
        for (const sign of [-1, 1]) {
          const b = endGround(sign)
          if (b) conn.push(b)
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
      zNote = upper.length + single.length ? `정밀도로지도 노면 ${(upper.length ? upper : single).length}점 + 이어지는 도로 높이를 거리로 섞음` : '어림: 이어지는 도로 높이를 거리로 섞음'
      // ── 실측 단면 (2026-12-13 사용자 결정): 정밀도로지도(위 층 + 한 층) 먼저, 10m 안에 그것이 없는 표고점 — 다리를 따라 곧게
      const cands = measCands([...upper, ...single], spotsIn)
      if (cands.length) {
        const aOf = (p: { x: number; y: number }) => (p.x - c[0]) * u[0] + (p.y - c[1]) * u[1]
        const dropped: { p: MeasPt; why: string }[] = []
        const rest: MeasPt[] = []
        for (const p of cands) {
          if (p.z < zAt(p.x, p.y) - DECK_MEAS.below) dropped.push({ p, why: '땅보다 낮음' })
          else rest.push(p)
        }
        // 양 끝 = 그 끝 변(그 쪽 절반에서 바깥이 다리 방향을 보는 변 — 비스듬한 다리 광천교는 63°) 밖 이어지는 도로 높이 가운데 값,
        // 없으면 끝 너머 땅(모형 가장자리에서 잘린 끝은 비움)
        const ends: { x: number; y: number; z: number }[] = []
        const endRing: { x: number; y: number; z: number }[] = []
        for (const sign of [-1, 1]) {
          const pts = ringKeep.filter((q) => sign * q.nu > 0.3 && sign * aOf(q) > 0)
          endRing.push(...pts)
          if (pts.length) {
            const mid = (vs: number[]) => [...vs].sort((a, b) => a - b)[vs.length >> 1]
            const ea = mid(pts.map(aOf))
            const [x, y] = at(ea, 0)
            ends.push({ x, y, z: mid(pts.map((q) => q.z)) })
          } else {
            const [ex, ey] = at(sign * (L + 3), 0)
            if (offEdge(ex, ey)) continue
            const b = endGround(sign)
            if (b) ends.push(b)
          }
        }
        const sp = dropSpikes(rest, ends, (p, q) => Math.abs(aOf(p) - aOf(q)))
        for (const x of sp.dropped) dropped.push({ p: x.p, why: `이웃과 경사 ${Math.round(x.slope * 100)}%` })
        if (sp.keep.length) {
          const ctrl = [...profileBins(sp.keep.map((p) => ({ a: aOf(p), z: p.z }))), ...ends.map((e) => ({ a: aOf(e), z: e.z }))].sort((p, q) => p.a - q.a)
          const pa = ctrl.map((q) => q.a)
          const pz = ctrl.map((q) => q.z)
          // 끝 변 밖 도로 점마다 단면과의 차 (한 끝에 40점까지)
          const fix = endRing.filter((_, i) => i % Math.max(1, Math.ceil(endRing.length / 80)) === 0).map((q) => ({ x: q.x, y: q.y, dz: q.z - profAt(pa, pz, aOf(q)) }))
          zSpec = { t: 'prof', c, u, a: pa, z: pz, wet, ...(fix.length ? { fix } : {}) }
          zNote = measNote(sp.keep, dropped, z0, `${ends.length === 2 ? '양 끝 도로 높이와 ' : ends.length ? '한쪽 끝 도로 높이와 ' : ''}다리를 따라 곧게 이음`)
        } else zNote = `${zNote} (상판 위 실측은 모두 뺌: ${dropText(dropped, z0)})`
      }
    } else {
      // 램프: 조각들을 합친 바닥에서 길을 따라 잰 가지 끝까지의 거리 × 6% (rampField)
      const g = dm.overGrade / 100
      const hMax = (s.height && s.height > 2 && s.height < 20 ? s.height : dm.overH) + d.thick
      const ramp = rampField(s.polys)
      // 끝 높이: 다른 상판(다리)에 붙은 끝은 그 상판 높이, 모형 범위 가장자리에서 잘린 끝은 뺌, 나머지는 땅 (2026-11-16 고침:
      // 광암교에 이어지는 광암고가교 끝을 땅 높이로 잡아 다리와 만나는 곳에서 꺼졌다 다시 떴음)
      const ends: { k: number; z: number; g?: number }[] = []
      if (ramp)
        ramp.tips.forEach(([tx, ty], k) => {
          if (offEdge(tx, ty)) return
          const near = out.find((o) => o.kind === 'bridge' && o.polys.some((q) => inPoly([tx, ty], q) || nearRing([tx, ty], q.outer, 20)))
          // 끝에서 땅 위 높이 (땅에 닿는 끝 0, 다리에 붙은 끝은 다리 상판이 땅에서 뜬 만큼, 옹벽 사이 접속 경사로로 이어지면 옹벽 높이)
          let z = near ? Math.max(0, near.zTop(tx, ty) - zAt(tx, ty)) : 0
          if (!near && opts.walls?.length) {
            const ap = approachOf(ramp, k, [tx, ty])
            const h = ap ? Math.min(wallLiftAt(opts.walls, [tx, ty], ap.dir), hMax - 1) : 0
            if (ap && h > 0.5) {
              z = h
              approaches.push({ tip: [tx, ty], dir: ap.dir, width: ap.width, h })
            }
          }
          ends.push({ k, z })
        })
      zSpec = ramp ? { t: 'ramp', ramp, ends, hMax, g } : { t: 'line', c, u, L, hMax, g }
      zNote = `어림: 가지 끝에서 경사 ${dm.overGrade}%로 땅 위 ${fmt1(hMax)}m까지`
      const ruleZ = deckZFn(zSpec, zAt)
      // 가지 끝 (모형 높이) — 튀는 값을 잴 때 고정점
      const tipPts = ramp ? ends.map((e) => ({ x: ramp.tips[e.k][0], y: ramp.tips[e.k][1], z: zAt(ramp.tips[e.k][0], ramp.tips[e.k][1]) + e.z })) : []
      // 정밀도로지도 위 층 노면 높이가 상판 안에 3점 넘게 있으면 실측 높이 + 가지 끝(땅 또는 붙은 다리 높이)을 거리로 섞음
      const upper = (opts.hdDeck ?? []).filter((p) => inside(p.x, p.y))
      // 상판 위 실측 (2026-12-13): 정밀도로지도 위 층 먼저 + 10m 안에 그것이 없는 표고점. 땅보다 낮음 · 고가 가운데인데 땅에서 2.5m 안(밑 도로) · 경사 8% 넘음은 뺌
      const cands = measCands(upper, spotsIn)
      const dropped: { p: MeasPt; why: string }[] = []
      const rest: MeasPt[] = []
      for (const p of cands) {
        const h = p.z - zAt(p.x, p.y)
        if (h < -DECK_MEAS.below) dropped.push({ p, why: '땅보다 낮음' })
        else if (h < DECK_MEAS.lowRoad && ruleZ(p.x, p.y) - zAt(p.x, p.y) > DECK_MEAS.midH) dropped.push({ p, why: '고가 가운데인데 땅 높이(밑 도로)' })
        else rest.push(p)
      }
      const sp = dropSpikes(rest, tipPts, (p, q) => Math.hypot(p.x - q.x, p.y - q.y))
      for (const x of sp.dropped) dropped.push({ p: x.p, why: `이웃과 경사 ${Math.round(x.slope * 100)}%` })
      const keep = sp.keep
      if (upper.length > 3) {
        const conn: { x: number; y: number; z: number }[] = [...upper, ...keep.filter((p) => p.src === 'spot')]
        if (ramp)
          ramp.tips.forEach(([tx, ty], k) => {
            if (offEdge(tx, ty)) return
            conn.push({ x: tx, y: ty, z: zAt(tx, ty) + (ends.find((e) => e.k === k)?.z ?? 0) })
          })
        zSpec = { t: 'idw', conn, wet: [] }
        zNote = measNote(
          [...upper.map((p) => ({ ...p, src: 'hd' as const })), ...keep.filter((p) => p.src === 'spot')],
          dropped.filter((x) => x.p.src === 'spot'),
          z0,
          '가지 끝과 거리로 섞음',
        )
      } else if (keep.length) {
        // 오른 높이 = 실측 자리의 땅 위 높이, 끝마다 경사는 실측까지 오르게 (6% ~ 8%)
        const meas = keep.map((p) => ({ x: p.x, y: p.y, h: p.z - zAt(p.x, p.y) }))
        if (zSpec.t === 'ramp') {
          const rd = zSpec.ramp
          zSpec = {
            ...zSpec,
            meas,
            ends: zSpec.ends.map((e) => {
              let need = g
              for (const q of meas) {
                const dd = rampDist(rd, e.k, q.x, q.y)
                if (Number.isFinite(dd) && dd > 1) need = Math.max(need, (q.h - e.z) / dd)
              }
              return need > g ? { ...e, g: Math.min(DECK_MEAS.slope, need) } : e
            }),
          }
        } else zSpec = { ...zSpec, meas }
        zNote = measNote(keep, dropped, z0, `가지 끝에서 경사로 올라 오른 높이를 실측에 맞춤`)
      } else if (dropped.length) zNote = `${zNote} (상판 위 실측은 모두 뺌: ${dropText(dropped, z0)})`
    }
    const zTop = deckZFn(zSpec, zAt)
    // 교각: 조각마다 긴 축을 따라 (상판 밑이 땅에서 1.5m 넘게 뜬 곳만)
    const piers: Deck['piers'] = []
    const th = /보도/.test(s.kind) ? 0.3 : 0.6
    for (const p of kind === 'bridge' ? [null] : s.polys) {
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
    // 난간: 조각의 긴 축과 나란한 바깥 변 — 바깥 3m가 1.5m 넘게 낮거나 도로가 아닌 곳 (다리 끝에서 옆길로 이어지는 곳은 막지 않음)
    const railSegs: [XY, XY][] = []
    if (d.rail > 0)
      for (const p of s.polys) {
        const pa = kind === 'bridge' ? { u } : axisOf(p.outer, null)
        if (!pa) continue
        const o = p.outer
        for (let i = 0; i < o.length; i++) {
          const a = o[i]
          const b = o[(i + 1) % o.length]
          const dx = b[0] - a[0]
          const dy = b[1] - a[1]
          const len = Math.hypot(dx, dy)
          if (len < 0.5 || Math.abs((dx * pa.u[0] + dy * pa.u[1]) / len) < 0.7) continue
          // 반시계 고리의 바깥 = 오른쪽
          const mx = (a[0] + b[0]) / 2 + (dy / len) * 3
          const my = (a[1] + b[1]) / 2 - (dx / len) * 3
          if (inside(mx, my)) continue
          // 바깥이 1.5m 넘게 낮으면(물·하천 바닥·고가 밑) 난간, 아니면 도로로 이어질 때만 뺌
          const drop = zTop((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) - zAt(mx, my)
          if (drop < 1.5 && opts.onRoad?.(mx, my)) continue
          railSegs.push([a, b])
        }
      }
    out.push({ kind, sub: kind === 'overpass' ? s.kind || '고가차도' : s.kind || '교량', name: s.name, polys: s.polys, c, u, v, L, W, zTop, zSpec, thick: d.thick, rail: d.rail, piers, railSegs, bbox: bboxOf(s.polys), ...(approaches.length ? { approaches } : {}), zNote })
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

/** 상판 위 높이 */
export const deckZ = (d: Deck, x: number, y: number) => d.zTop(x, y)

/** 도로 위 높이: 상판 위면 상판 윗면, 아니면 땅 */
export function roadAtFn(decks: Deck[], zAt: (x: number, y: number) => number): (x: number, y: number) => number {
  return (x, y) => {
    const dk = deckAt(decks, x, y)
    return dk ? dk.zTop(x, y) : zAt(x, y)
  }
}

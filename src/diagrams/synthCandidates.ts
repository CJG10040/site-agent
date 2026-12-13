// 종합 다이어그램 분석 결과 후보 (2판 12-C, 2026-12-12): 앱이 도판·수집 자료에서 기호 후보를 뽑아 한 줄 근거와 함께 보여 주고,
// 학생이 체크한 것만 먹색(조건) 기호로 들어간다.
// 사용자 결정(2026-11-11): 후보를 보여주고 학생이 고르기 · 기후·이동·지형·도시·시선 네 갈래 모두(자료가 있는 것만) ·
// 갈래마다 몇 개만(가깝고 큰 것부터), 자료가 없으면 '○○ 자료를 모으면 나옴'. 후보를 자동으로 넣지 않음 — 고르는 일 자체가 종합.
// 거리·방향은 대지 중심 기준 평면 좌표(m)로 계산하고 경위도로 돌려 저장한다 (기호 점은 경위도).

import { lineToAreaDistanceM } from '../lib/geo'
import { SUN_DAYS, sunAt } from '../lib/sun'
import type { TerrainAnalysis } from '../lib/terrainSite'
import { storeTime } from '../model/storeClass'
import type { SynthItem } from '../model/types'
import { DIR16, prevailing, SEASONS } from '../sources/wind'
import { bldHeight, HEIGHT_SHORT, type DiagramData, type Road } from './data'
import { dir8 } from './frame'
import { VIEW_SPREADS } from './synthSymbols'

export type CandGroup = '기후' | '이동' | '지형' | '도시·시선'
export const CAND_GROUPS: CandGroup[] = ['기후', '이동', '지형', '도시·시선']

export interface SynthCandidate {
  /** 후보 열쇠 — 넣은 기호의 from에 남아 같은 후보를 두 번 넣지 않음 */
  key: string
  group: CandGroup
  /** 목록에 보이는 이름 */
  title: string
  /** 넣을 기호 (먹색 조건, 근거 도판 + 수치 한 줄) */
  item: Omit<SynthItem, 'id'>
}

export interface CandGroupOut {
  group: CandGroup
  items: SynthCandidate[]
  /** 자료가 없어 못 뽑은 것 ('○○ — ○○를 모으면 나옴') */
  missing: string[]
}

/**
 * 후보의 스케일 (2026-12-13 사용자 결정: 앱이 나눠 보여줌) — 큰 스케일(도판 56): 바람·해·넓은 길 흐름·역·정류장·걷는 길·고층·공원 /
 * 작은 스케일(도판 57, 대지 주변): 입구·소음·옹벽·높낮이·비탈·트인 쪽·그림자·활성 가로
 */
const SITE_KEYS = ['entry:', 'noise:', 'wall:', 'terrain:', 'view:', 'shadow:', 'front:']
export const candScale = (key: string): 'wide' | 'site' => (SITE_KEYS.some((k) => key.startsWith(k)) ? 'site' : 'wide')

export interface CandOpts {
  /** 이 스케일의 후보만 (없으면 모두) */
  scale?: 'wide' | 'site'
  /**
   * 틀 밖 대상도 (2026-12-13 사용자 요청 — 다른 스케일 후보를 지금 탭에 넣을 때): 역·정류장·고층·높은/낮은 곳이 반경 밖이면
   * 빼지 않고 틀 가장자리의 그 방향에 놓고 글에 '→ 방향 거리'를 붙임
   */
  edgeFar?: boolean
  /** 종합 도판 반경(m) — 이 안에 들어오는 것만 */
  R: number
  /** 지형 분석 (없으면 지형 갈래는 '불러오면 나옴') */
  terrain?: TerrainAnalysis | null
  /** 지형을 불러오는 중이면 true */
  terrainLoading?: boolean
  /** 해 계산 해 (기본: 올해) */
  year?: number
}

type XY = [number, number]
type LL = [number, number]

const r0 = (n: number) => Math.round(n)
const r1 = (n: number) => Math.round(n * 10) / 10
const pct = (x: number) => `${Math.round(x * 100)}%`
const km = (n: number) => n.toLocaleString('ko-KR')
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(Math.round(min % 60)).padStart(2, '0')}`

// ───────────────────────── 평면 좌표 ─────────────────────────

function projector(center: [number, number]) {
  const [lon0, lat0] = center
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110574
  return {
    xy: (lon: number, lat: number): XY => [(lon - lon0) * kx, (lat - lat0) * ky],
    ll: ([x, y]: XY): LL => [r6(lon0 + x / kx), r6(lat0 + y / ky)],
  }
}
const r6 = (n: number) => Math.round(n * 1e6) / 1e6

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** 점들을 감싸는 상자 [서, 남, 동, 북] (평면 m) */
function boxOf(pts: XY[]): [number, number, number, number] {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [x, y] of pts) {
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}
/** 두 상자 사이 거리 (겹치면 0) — 두 도형 사이 거리는 이보다 짧을 수 없음 */
const boxGap = (a: [number, number, number, number], b: [number, number, number, number]) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]))
const len = (pl: XY[]) => pl.reduce((s, p, i) => (i ? s + dist(pl[i - 1], p) : 0), 0)
/** 나침반 방위(°) → 단위 벡터 (동, 북) */
const unit = (bearing: number): XY => [Math.sin((bearing * Math.PI) / 180), Math.cos((bearing * Math.PI) / 180)]
const bearingOf = (v: XY) => ((Math.atan2(v[0], v[1]) * 180) / Math.PI + 360) % 360

function nearestOnSeg(p: XY, a: XY, b: XY): XY {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const L2 = dx * dx + dy * dy
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0
  return [a[0] + dx * t, a[1] + dy * t]
}

function nearestOnLine(p: XY, pl: XY[], closed = false): { q: XY; d: number; s: number } {
  let best = { q: pl[0], d: Infinity, s: 0 }
  let s = 0
  const n = closed ? pl.length : pl.length - 1
  for (let i = 0; i < n; i++) {
    const a = pl[i]
    const b = pl[(i + 1) % pl.length]
    const q = nearestOnSeg(p, a, b)
    const d = dist(p, q)
    if (d < best.d) best = { q, d, s: s + dist(a, q) }
    s += dist(a, b)
  }
  return best
}

/** 꺾은선 단순화 (더글러스-포이커) */
function simplify(pl: XY[], tol: number): XY[] {
  if (pl.length <= 2) return pl
  const keep = new Array(pl.length).fill(false)
  keep[0] = keep[pl.length - 1] = true
  const stack: [number, number][] = [[0, pl.length - 1]]
  while (stack.length) {
    const [i, j] = stack.pop()!
    let md = 0
    let mk = -1
    for (let k = i + 1; k < j; k++) {
      const d = dist(pl[k], nearestOnSeg(pl[k], pl[i], pl[j]))
      if (d > md) {
        md = d
        mk = k
      }
    }
    if (mk >= 0 && md > tol) {
      keep[mk] = true
      stack.push([i, mk], [mk, j])
    }
  }
  return pl.filter((_, k) => keep[k])
}

/** 원(반경 r) 안의 가장 긴 조각 */
function clipToCircle(pl: XY[], r: number): XY[] {
  const inside = (p: XY) => Math.hypot(p[0], p[1]) <= r
  const cross = (a: XY, b: XY): XY => {
    // a에서 b로 가며 원과 만나는 점
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const A = dx * dx + dy * dy
    const B = 2 * (a[0] * dx + a[1] * dy)
    const C = a[0] * a[0] + a[1] * a[1] - r * r
    const disc = Math.max(0, B * B - 4 * A * C)
    const ts = [(-B - Math.sqrt(disc)) / (2 * A), (-B + Math.sqrt(disc)) / (2 * A)].filter((t) => t >= 0 && t <= 1)
    const t = inside(a) ? Math.max(...ts) : Math.min(...ts)
    return [a[0] + dx * t, a[1] + dy * t]
  }
  const pieces: XY[][] = []
  let cur: XY[] = []
  for (let i = 0; i < pl.length; i++) {
    const p = pl[i]
    const prev = pl[i - 1]
    if (inside(p)) {
      if (!cur.length && prev) cur.push(cross(prev, p))
      cur.push(p)
    } else {
      if (cur.length && prev) {
        cur.push(cross(prev, p))
        pieces.push(cur)
        cur = []
      } else if (prev && !inside(prev)) {
        // 양 끝이 밖이어도 원을 가로지르는 선분
        const q = nearestOnSeg([0, 0], prev, p)
        if (Math.hypot(q[0], q[1]) < r) pieces.push([cross(prev, q), cross(p, q)])
      }
    }
  }
  if (cur.length) pieces.push(cur)
  return pieces.filter((x) => x.length >= 2).sort((a, b) => len(b) - len(a))[0] ?? []
}

/** 면을 도판 틀 안으로: 반경 r 밖의 꼭짓점을 틀 가장자리로 당김 (틀 밖 부분은 어차피 잘려 보이지 않음 — 글 자리가 틀 밖으로 나가지 않게) */
function clampToCircle(poly: XY[], r: number): XY[] {
  return poly.map((p) => {
    const d = Math.hypot(p[0], p[1])
    return d > r ? ([(p[0] / d) * r, (p[1] / d) * r] as XY) : p
  })
}

function hull(pts: XY[]): XY[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const cr = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lo: XY[] = []
  for (const q of p) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop()
    lo.push(q)
  }
  const up: XY[] = []
  for (const q of [...p].reverse()) {
    while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop()
    up.push(q)
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)]
}

function insidePoly(p: XY, poly: XY[]): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

// ───────────────────────── 길 잇기 ─────────────────────────

interface Chain {
  pl: XY[]
  width: number | null
  lanes: number | null
  oneway: boolean
  /** 이은 원래 도로 구간 번호 */
  parts: number[]
}

/** 같은 폭으로 곧게 이어지는 도로 구간을 한 줄로 (도로중심선은 교차로마다 끊겨 있음) */
function chainRoads(roads: Road[], xy: (lon: number, lat: number) => XY): { lines: XY[][]; chainOf: (i: number) => Chain } {
  const lines = roads.map((r) => {
    const parts = r.geom.type === 'LineString' ? [r.geom.coordinates] : r.geom.coordinates
    // 여러 조각이면 가장 긴 것
    return parts.map((c) => c.map(([lon, lat]) => xy(lon, lat))).sort((a, b) => len(b) - len(a))[0] ?? []
  })
  const sameW = (a: number | null, b: number | null) => a === b || (a !== null && b !== null && Math.abs(a - b) <= 1.5)
  const dirAt = (pl: XY[], end: boolean): XY => {
    const a = end ? pl[pl.length - 2] : pl[1]
    const b = end ? pl[pl.length - 1] : pl[0]
    const L = dist(a, b) || 1
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
  }
  // 길 끝점 칸 (3m) — 이어질 길을 모든 길이 아니라 끝점이 가까운 길에서만 찾음 (2026-12-13, 반경 1km 길 7천 개에서 0.1초).
  // 찾는 차례는 예전과 같음(길 번호 순, 정방향 먼저) — 기울기가 같은 두 길 중 고르는 것도 같음
  const CELL = 3
  const ends = new Map<number, number[]>()
  const cellKey = (x: number, y: number) => Math.floor(x / CELL) * 1048576 + Math.floor(y / CELL)
  lines.forEach((o, j) => {
    if (o.length < 2) return
    for (const q of [o[0], o[o.length - 1]]) {
      const k = cellKey(q[0], q[1])
      const l = ends.get(k)
      if (!l) ends.set(k, [j])
      else if (l[l.length - 1] !== j) l.push(j)
    }
  })
  const nearEnds = (tip: XY): number[] => {
    const out = new Set<number>()
    const cx = Math.floor(tip[0] / CELL)
    const cy = Math.floor(tip[1] / CELL)
    for (let i = cx - 1; i <= cx + 1; i++) for (let k = cy - 1; k <= cy + 1; k++) for (const j of ends.get(i * 1048576 + k) ?? []) out.add(j)
    return [...out].sort((a, b) => a - b)
  }
  const memo = new Map<number, Chain>()
  const chainOf = (start: number): Chain => {
    const hit = memo.get(start)
    if (hit) return hit
    const used = new Set([start])
    let pl = [...lines[start]]
    const w = roads[start].width
    for (const atEnd of [true, false]) {
      for (let guard = 0; guard < 40 && pl.length >= 2; guard++) {
        const tip = atEnd ? pl[pl.length - 1] : pl[0]
        const out = dirAt(pl, atEnd)
        let best = -1
        let bestRev = false
        let bestCos = Math.cos((40 * Math.PI) / 180)
        for (const j of nearEnds(tip)) {
          const o = lines[j]
          if (used.has(j) || o.length < 2 || !sameW(roads[j].width, w)) continue
          for (const rev of [false, true]) {
            const s = rev ? o[o.length - 1] : o[0]
            if (dist(s, tip) > 3) continue
            const seq = rev ? [...o].reverse() : o
            const L = dist(seq[0], seq[1]) || 1
            const cos = ((seq[1][0] - seq[0][0]) / L) * out[0] + ((seq[1][1] - seq[0][1]) / L) * out[1]
            if (cos > bestCos) {
              bestCos = cos
              best = j
              bestRev = rev
            }
          }
        }
        if (best < 0) break
        used.add(best)
        const seq = bestRev ? [...lines[best]].reverse() : lines[best]
        pl = atEnd ? [...pl, ...seq.slice(1)] : [...[...seq].reverse().slice(0, -1), ...pl]
      }
    }
    const ch: Chain = { pl, width: w, lanes: roads[start].lanes, oneway: roads[start].oneway, parts: [...used] }
    for (const j of used) memo.set(j, ch)
    return ch
  }
  return { lines, chainOf }
}

/** 같은 도판 자료의 길 계산 (두 스케일·지형 분석 전후로 여러 번 불려도 한 번만 — 2026-12-13) */
interface RoadCache {
  lines: XY[][]
  chainOf: (i: number) => Chain
  /** 대지 중심에서 길까지 (평면 m) */
  dc: Float64Array
  /** 대지 경계까지 정확한 거리(turf) — 잰 것만, 아직이면 NaN */
  ds: Float64Array
  /** 정확한 거리가 이보다 짧을 수 없음 (상자 사이 평면 거리에서 10% + 10m 뺌 — 옹벽과 같은 어림) */
  lb: Float64Array
}
const roadCache = new WeakMap<DiagramData, RoadCache>()

function roadCacheOf(d: DiagramData, xy: (lon: number, lat: number) => XY): RoadCache {
  const hit = roadCache.get(d)
  if (hit) return hit
  const { lines, chainOf } = chainRoads(d.roads, xy)
  const n = d.roads.length
  const siteBox = boxOf((d.boundary.type === 'Polygon' ? d.boundary.coordinates : d.boundary.coordinates.flat()).flat().map(([lon, lat]) => xy(lon, lat)))
  const dc = new Float64Array(n)
  const lb = new Float64Array(n)
  d.roads.forEach((r, i) => {
    dc[i] = lines[i].length ? nearestOnLine([0, 0], lines[i]).d : Infinity
    const parts = r.geom.type === 'LineString' ? [r.geom.coordinates] : r.geom.coordinates
    const pts = parts.flat().map(([lon, lat]) => xy(lon, lat))
    lb[i] = pts.length ? (boxGap(boxOf(pts), siteBox) - 10) / 1.1 : -Infinity
  })
  const c: RoadCache = { lines, chainOf, dc, ds: new Float64Array(n).fill(NaN), lb }
  roadCache.set(d, c)
  return c
}

/** 대지 경계까지 정확한 거리 (한 번만 잼, 도형이 이상하면 Infinity) */
function exactDs(d: DiagramData, c: RoadCache, i: number): number {
  if (Number.isNaN(c.ds[i])) {
    let v = Infinity
    try {
      v = lineToAreaDistanceM(d.roads[i].geom, d.boundary)
    } catch {
      /* 도형이 이상하면 뺌 */
    }
    c.ds[i] = v
  }
  return c.ds[i]
}

/**
 * [...items].sort((a, b) => 폭 큰 순 || 거리 가까운 순)과 같은 차례로 하나씩 — 정확한 거리는 필요한 만큼만 잼.
 * 아직 안 잰 길은 최소 거리(lb)로 견줘, 잰 것 중 가장 가까운 것이 안 잰 어느 길보다도 확실히 가까울 때 내놓음. 거리까지 같으면 원래 차례(안정 정렬)
 */
export function* byWidthThenDistance<T extends { r: Road; i: number }>(items: T[], ds: (x: T) => number, lb: (x: T) => number): Generator<T> {
  const byW = new Map<number, { x: T; pos: number }[]>()
  items.forEach((x, pos) => {
    const w = x.r.width ?? 0
    const g = byW.get(w)
    if (g) g.push({ x, pos })
    else byW.set(w, [{ x, pos }])
  })
  for (const w of [...byW.keys()].sort((a, b) => b - a)) {
    const todo = byW.get(w)!.sort((a, b) => lb(a.x) - lb(b.x) || a.pos - b.pos)
    const known: { x: T; pos: number; d: number }[] = []
    let k = 0
    while (k < todo.length || known.length) {
      let best = -1
      for (let i = 0; i < known.length; i++) if (best < 0 || known[i].d < known[best].d || (known[i].d === known[best].d && known[i].pos < known[best].pos)) best = i
      if (k < todo.length && (best < 0 || !(known[best].d < lb(todo[k].x)))) {
        known.push({ ...todo[k], d: ds(todo[k].x) })
        k++
        continue
      }
      yield known.splice(best, 1)[0].x
    }
  }
}

// ───────────────────────── 후보 ─────────────────────────

/** 기호 한 개 (먹색 조건, 근거 도판·수치) */
function cand(key: string, group: CandGroup, title: string, item: Omit<SynthItem, 'id' | 'tone' | 'from' | 'label'> & { label: string }): SynthCandidate {
  return { key, group, title, item: { tone: 'neutral', from: key, ...item, ...(candScale(key) === 'site' ? { scale: 'site' as const } : {}) } }
}

export function synthCandidates(d: DiagramData, o: CandOpts): CandGroupOut[] {
  const P = projector(d.center)
  const R = o.R
  const year = o.year ?? new Date().getFullYear()
  const ring: XY[] = (d.boundary.type === 'Polygon' ? d.boundary.coordinates[0] : (d.boundary.coordinates[0]?.[0] ?? [])).map(([lon, lat]) => P.xy(lon, lat))
  const siteR = Math.max(5, ...ring.map((p) => Math.hypot(p[0], p[1])))
  const toLL = (pts: XY[]) => pts.map(P.ll)
  type Missing = { text: string; scale: 'wide' | 'site' | 'both' }
  const groups: Record<CandGroup, Omit<CandGroupOut, 'missing'> & { missing: Missing[] }> = {
    기후: { group: '기후', items: [], missing: [] },
    이동: { group: '이동', items: [], missing: [] },
    지형: { group: '지형', items: [], missing: [] },
    '도시·시선': { group: '도시·시선', items: [], missing: [] },
  }
  /** 틀 밖 점은 가장자리(반경 92%)의 그 방향에, 글에 방향·거리 */
  const EDGE = R * 0.92
  const atEdge = (xy: XY, label: string): { xy: XY; label: string } => {
    const r = Math.hypot(xy[0], xy[1])
    if (!o.edgeFar || r <= EDGE) return { xy, label }
    return { xy: [(xy[0] / r) * EDGE, (xy[1] / r) * EDGE], label: `${label} → ${dir8(bearingOf(xy))} ${km(r0(r))}m` }
  }
  const reach = (r: number) => (o.edgeFar ? Math.max(r, d.R) : r)
  const add = (c: SynthCandidate) => {
    if (!o.scale || candScale(c.key) === o.scale) groups[c.group].items.push(c)
  }

  // 대지 안 점들 (그림자가 대지를 덮는 비율)
  const sitePts: XY[] = []
  {
    const xs = ring.map((p) => p[0])
    const ys = ring.map((p) => p[1])
    const step = Math.max(1.5, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 14)
    for (let x = Math.min(...xs) + step / 2; x < Math.max(...xs); x += step)
      for (let y = Math.min(...ys) + step / 2; y < Math.max(...ys); y += step) if (insidePoly([x, y], ring)) sitePts.push([x, y])
  }

  // ── 기후: 계절 주풍
  if (d.wind) {
    const w = d.wind
    const seasons = [2, 4].filter((si) => w.tables[si]?.hours) // 여름·겨울
    const use = seasons.length ? seasons : w.tables[0]?.hours ? [0] : []
    use.forEach((si, k) => {
      const t = w.tables[si]
      const pv = prevailing(t)
      const b = pv.dir * 22.5
      const u = unit(b)
      const side: XY = [u[1], -u[0]]
      const off = use.length > 1 ? (k ? -1 : 1) * Math.min(R * 0.06, 40) : 0
      const from: XY = [u[0] * R * 0.82 + side[0] * off, u[1] * R * 0.82 + side[1] * off]
      // 끝은 대지 가장자리 바로 밖 — 반경이 작아 대지가 틀을 거의 채우면 틀 안(반경 55%)까지만
      const tip = Math.min(siteR + 10, R * 0.55)
      const to: XY = [u[0] * tip + side[0] * off, u[1] * tip + side[1] * off]
      const name = `${DIR16[pv.dir]}풍`
      add(
        cand(`wind:${si}`, '기후', `${SEASONS[si]} 주풍 — ${name} ${pct(pv.share)}`, {
          kind: 'arrow',
          sym: 'wind',
          pts: toLL([from, to]),
          label: `${SEASONS[si]} ${name} ${pct(pv.share)}`,
          ...(pv.share >= 0.2 ? { weight: 3 as const } : pv.share < 0.1 ? { weight: 1 as const } : {}),
          evidence: { cards: [], panels: ['wind'] },
          basis: `${SEASONS[si]} 가장 잦은 바람 ${name} ${pct(pv.share)}(다음 ${DIR16[pv.second]}풍 ${pct(pv.secondShare)}) · 기상청 ${w.station.name} 관측소(대지에서 약 ${r1(w.distanceKm)}km) ${w.years[0]}~${w.years.at(-1)}년 ${km(t.hours)}시간 · 관측소는 트인 곳의 바람`,
        }),
      )
    })
  } else groups.기후.missing.push({ text: "계절 주풍 — ④ 공간정보에서 '기후·바람'을 모으면 나옴", scale: 'wide' })

  // ── 기후: 동지·하지 해 궤적
  const [lon0, lat0] = d.center
  const sunInfo: Partial<Record<'winter' | 'summer', { alt12: number; az12: number }>> = {}
  for (const key of ['winter', 'summer'] as const) {
    const day = SUN_DAYS.find((x) => x.key === key)!
    const R0 = R * 0.9
    const pts: XY[] = []
    let rise: { m: number; az: number } | null = null
    let set: { m: number; az: number } | null = null
    let top = { alt: -90, m: 0 }
    for (let m = 3 * 60; m <= 21 * 60; m += 2) {
      const s = sunAt(lon0, lat0, key, m / 60, year)
      if (s.altitude > 0) {
        if (!rise) rise = { m, az: s.azimuth }
        set = { m, az: s.azimuth }
        if (s.altitude > top.alt) top = { alt: s.altitude, m }
        if (m % 20 === 0) {
          const r = R0 * (1 - s.altitude / 90)
          const u = unit(s.azimuth)
          pts.push([u[0] * r, u[1] * r])
        }
      }
    }
    if (!rise || !set || pts.length < 3) continue
    // 일출·일몰 자리(지평선)를 양 끝에
    const ur = unit(rise.az)
    const us = unit(set.az)
    const arc: XY[] = [[ur[0] * R0, ur[1] * R0], ...pts, [us[0] * R0, us[1] * R0]]
    const noon = sunAt(lon0, lat0, key, 12, year)
    sunInfo[key] = { alt12: noon.altitude, az12: noon.azimuth }
    add(
      cand(`sun:${key}`, '기후', `${day.label} 해 궤적 — 일출 ${hhmm(rise.m)} · 일몰 ${hhmm(set.m)}`, {
        kind: 'line',
        sym: 'sun',
        pts: toLL(arc),
        label: `${day.label} 해 ${hhmm(rise.m)}~${hhmm(set.m)}`,
        evidence: { cards: [], panels: ['sun'] },
        basis: `${day.label}(${day.month}월 ${day.day}일) 일출 ${hhmm(rise.m)} ${dir8(rise.az)}(${r0(rise.az)}°) · 일몰 ${hhmm(set.m)} ${dir8(set.az)}(${r0(set.az)}°) · 가장 높을 때 ${hhmm(top.m)} 고도 ${r0(top.alt)}° (SunCalc, 한국 표준시) — 호는 해가 높을수록 대지 가까이`,
      }),
    )
  }

  // ── 기후: 동지 정오에 대지로 그림자를 드리우는 높은 건물
  const w12 = sunInfo.winter
  if (w12 && w12.alt12 > 0 && sitePts.length) {
    const tanA = Math.tan((w12.alt12 * Math.PI) / 180)
    const dir = unit((w12.az12 + 180) % 360)
    const shade: { share: number; hullXY: XY[]; name: string; h: number; floors: number | null }[] = []
    for (const b of d.buildings) {
      if (b.onSite || b.src === 'design' || b.underground) continue
      const h = bldHeight(b)
      if (h === null) continue
      const L = Math.min(h / tanA, R * 1.5)
      const rings = b.geom.type === 'Polygon' ? [b.geom.coordinates[0]] : b.geom.coordinates.map((p) => p[0])
      const foot = rings.flat().map(([lon, lat]) => P.xy(lon, lat))
      if (Math.min(...foot.map((p) => Math.hypot(p[0], p[1]))) > L + siteR) continue
      const hl = hull([...foot, ...foot.map(([x, y]) => [x + dir[0] * L, y + dir[1] * L] as XY)])
      if (hl.length < 3) continue
      const n = sitePts.filter((p) => insidePoly(p, hl)).length
      if (n / sitePts.length >= 0.05) shade.push({ share: n / sitePts.length, hullXY: hl, name: b.name.trim(), h, floors: b.floors })
    }
    shade
      .sort((a, b) => b.share - a.share || b.h - a.h)
      .slice(0, 2)
      .forEach((s, i) => {
        const who = s.name || `${s.floors ? `${s.floors}층` : ''} 건물`
        add(
          cand(`shadow:${i}:${who}`, '기후', `동지 정오 그림자 — ${who} (대지의 ${pct(s.share)})`, {
            kind: 'area',
            sym: 'zone',
            pts: toLL(simplify(clampToCircle(s.hullXY, R * 0.98), 1)),
            label: `동지 12시 그림자 · ${who}`,
            evidence: { cards: [], panels: ['sun'] },
            basis: `동지 12시 해 고도 ${r0(w12.alt12)}° · ${who}${s.floors ? `(${s.floors}층` : '('}약 ${r0(s.h)}m) 그림자가 대지의 약 ${pct(s.share)}를 덮음 — 높이는 ${HEIGHT_SHORT}, 지형·나무는 빼고 어림`,
          }),
        )
      })
  }

  // ── 이동: 길
  const roads = d.roads
  const rc = roadCacheOf(d, P.xy)
  const { chainOf } = rc
  // 대지 경계까지 정확한 거리(turf, 느림)는 반경 안 길 중 쓰일 수 있는 것만, 한 번만 잼 (2026-12-13 — 결과는 같음)
  const near = roads
    .map((r, i) => ({
      r,
      i,
      lb: rc.lb[i],
      get ds() {
        return exactDs(d, rc, i)
      },
    }))
    .filter((x) => rc.dc[x.i] <= R * 0.75)
  /** 거리가 lim 안인 길 (확실히 먼 길은 재지 않음) */
  const within = (x: (typeof near)[number], lim: number) => x.lb <= lim && x.ds <= lim
  if (!roads.length) groups.이동.missing.push({ text: "차량 흐름·입구 — ④ 공간정보에서 '도로'를 모으면 나옴", scale: 'both' })

  // 차량 흐름: 대지 가까운 넓은 길 (폭 12m 이상), 한 길은 한 번만
  const usedChain = new Set<Chain>()
  for (const x of byWidthThenDistance(
    near.filter((x) => (x.r.width ?? 0) >= 12),
    (x) => x.ds,
    (x) => x.lb,
  )) {
    if (groups.이동.items.filter((c) => c.key.startsWith('car:')).length >= 3) break
    const ch = chainOf(x.i)
    if (usedChain.has(ch)) continue
    usedChain.add(ch)
    const pl = simplify(clipToCircle(ch.pl, R * 0.92), 2)
    if (pl.length < 2 || len(pl) < 60) continue
    const w = ch.width ?? 0
    add(
      cand(`car:${x.i}`, '이동', `차량 흐름 — 폭 ${r0(w)}m 길${ch.lanes ? ` (${ch.lanes}차로)` : ''}, 대지에서 ${r0(x.ds)}m`, {
        kind: 'arrow',
        sym: 'car',
        pts: toLL(pl),
        label: `폭 ${r0(w)}m 길`,
        ...(w >= 25 ? { weight: 3 as const } : {}),
        ...(ch.oneway ? {} : { both: true }),
        evidence: { cards: [], panels: ['roads'] },
        basis: `도로중심선 폭 ${r0(w)}m${ch.lanes ? `·${ch.lanes}차로` : ''}${ch.oneway ? ' 일방통행' : ' 양방향'} · 대지 경계에서 ${r0(x.ds)}m — 굵기는 폭(25m 넘으면 주)`,
      }),
    )
  }

  // 대지에 닿는 길의 입구 후보 (경계에서 길과 가장 가까운 곳)
  const adj = near.filter((x) => within(x, (x.r.width ?? 4) / 2 + 8)).sort((a, b) => (b.r.width ?? 0) - (a.r.width ?? 0))
  const usedEntry = new Set<Chain>()
  for (const x of adj) {
    if (groups.이동.items.filter((c) => c.key.startsWith('entry:')).length >= 3) break
    const ch = chainOf(x.i)
    if (usedEntry.has(ch) || ring.length < 3) continue
    usedEntry.add(ch)
    // 경계를 2m마다 훑어 길과 가장 가까운 곳 (같은 거리면 가운데)
    let best = { p: ring[0], d: Infinity }
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i]
      const b = ring[i + 1]
      const n = Math.max(1, Math.ceil(dist(a, b) / 2))
      for (let k = 0; k <= n; k++) {
        const p: XY = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
        const dd = nearestOnLine(p, ch.pl).d
        if (dd < best.d - 0.5) best = { p, d: dd }
      }
    }
    // 그 변에서 길과 가까운(1m 안) 구간의 가운데로
    const close: XY[] = []
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i]
      const b = ring[i + 1]
      const n = Math.max(1, Math.ceil(dist(a, b) / 2))
      for (let k = 0; k <= n; k++) {
        const p: XY = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
        if (nearestOnLine(p, ch.pl).d <= best.d + 1) close.push(p)
      }
    }
    const mid = close.length ? close.reduce<XY>((s, p) => [s[0] + p[0] / close.length, s[1] + p[1] / close.length], [0, 0]) : best.p
    const S = nearestOnLine(mid, ring, true).q
    const into: XY = [-S[0], -S[1]]
    const L = Math.hypot(into[0], into[1]) || 1
    const T: XY = [S[0] + (into[0] / L) * Math.min(20, L), S[1] + (into[1] / L) * Math.min(20, L)]
    const w = r0(ch.width ?? 4)
    add(
      cand(`entry:${x.i}`, '이동', `입구 후보 — 폭 ${w}m 길 쪽 (${dir8(bearingOf(S))})`, {
        kind: 'vector',
        sym: 'entry',
        pts: toLL([S, T]),
        label: `입구 후보 (${w}m 길)`,
        evidence: { cards: [], panels: ['roads'] },
        basis: `대지가 폭 ${w}m 길에 닿음(도로중심선이 경계에서 ${r0(x.ds)}m) — 경계에서 이 길과 가장 가까운 구간의 가운데, 대지 중심의 ${dir8(bearingOf(S))}쪽`,
      }),
    )
  }

  // 빠른 차가 다니는 길의 소음 (폭 20m 이상, 대지에서 150m 안)
  const usedNoise = new Set<Chain>()
  for (const x of [...near].filter((x) => (x.r.width ?? 0) >= 20 && within(x, 150)).sort((a, b) => a.ds - b.ds || (b.r.width ?? 0) - (a.r.width ?? 0))) {
    if (groups.이동.items.filter((c) => c.key.startsWith('noise:')).length >= 2) break
    const ch = chainOf(x.i)
    if (usedNoise.has(ch)) continue
    usedNoise.add(ch)
    const S = nearestOnLine([0, 0], ch.pl).q
    const D = Math.max(30, Math.hypot(S[0], S[1]))
    const u: XY = [-S[0] / (Math.hypot(S[0], S[1]) || 1), -S[1] / (Math.hypot(S[0], S[1]) || 1)]
    const T: XY = [S[0] + u[0] * D, S[1] + u[1] * D]
    const w = r0(ch.width ?? 0)
    add(
      cand(`noise:${x.i}`, '이동', `소음 — 폭 ${w}m 길, 대지에서 ${r0(x.ds)}m`, {
        kind: 'vector',
        sym: 'noise',
        pts: toLL([S, T]),
        label: `차 소리 (${w}m 길)`,
        ...(w >= 30 ? { weight: 3 as const } : {}),
        evidence: { cards: [], panels: ['roads'] },
        basis: `폭 ${w}m${ch.lanes ? `·${ch.lanes}차로` : ''} 넓은 길이 대지 경계에서 ${r0(x.ds)}m — 교통량은 모르고 길 폭으로 어림 (폭 20m 이상을 빠른 길로 봄)`,
      }),
    )
  }

  // 결절점: 지하철역·버스정류소
  const ptsNear = (list: DiagramData['stations'], maxD: number) =>
    list
      .map((p) => ({ p, xy: P.xy(p.lon, p.lat) }))
      .map((x) => ({ ...x, d: Math.hypot(x.xy[0], x.xy[1]) }))
      .filter((x) => x.d <= maxD)
      .sort((a, b) => a.d - b.d)
  const stations = ptsNear(d.stations, reach(R * 0.95))
  const stops = ptsNear(d.stops, reach(Math.min(R * 0.95, 400)))
  stations.slice(0, 2).forEach((x) => {
    const name = x.p.name.replace(/\s.*$/, '')
    const e = atEdge(x.xy, name)
    add(
      cand(`station:${name}`, '이동', `결절점 — ${name} (${r0(x.d)}m)`, {
        kind: 'point',
        sym: 'node',
        pts: toLL([e.xy]),
        label: e.label,
        evidence: { cards: [], panels: ['transit'] },
        basis: `지하철역 ${x.p.name} — 대지 중심에서 직선 ${r0(x.d)}m (카카오 로컬)`,
      }),
    )
  })
  stops.slice(0, 2).forEach((x) => {
    const e = atEdge(x.xy, `${x.p.name} 정류장`)
    add(
      cand(`stop:${x.p.name}:${r0(x.xy[0])}`, '이동', `결절점 — 정류장 ${x.p.name} (${r0(x.d)}m)`, {
        kind: 'point',
        sym: 'node',
        weight: 1,
        pts: toLL([e.xy]),
        label: e.label,
        evidence: { cards: [], panels: ['transit'] },
        basis: `버스정류소 ${x.p.name}${x.p.label ? ` · 노선 ${x.p.label}` : ''} — 대지 중심에서 직선 ${r0(x.d)}m (국토교통부 TAGO)`,
      }),
    )
  })
  // 가장 가까운 역(없으면 정류장)에서 대지까지 걷는 길
  const from = stations[0] ?? stops[0]
  if (from && ring.length >= 3) {
    const q = nearestOnLine(from.xy, ring, true)
    if (q.d >= 15) {
      const name = from.p.name.replace(/\s.*$/, '')
      const min = Math.max(1, Math.round((q.d * 1.3) / 80))
      add(
        cand(`walk:${name}`, '이동', `보행 흐름 — ${name}에서 걸어서 약 ${min}분`, {
          kind: 'arrow',
          sym: 'walk',
          pts: toLL([atEdge(from.xy, '').xy, q.q]),
          label: `${name}에서 약 ${min}분`,
          evidence: { cards: [], panels: ['transit'] },
          basis: `${from.p.name}에서 대지 경계까지 직선 ${r0(q.d)}m → 걸어서 약 ${min}분 (길을 따라 직선의 1.3배, 분당 80m로 어림)`,
        }),
      )
    }
  }
  if (!d.transitGot.stations && !d.transitGot.stops && !d.stations.length && !d.stops.length)
    groups.이동.missing.push({ text: "역·정류장 — ④ 공간정보에서 '대중교통'·'주변 생활 시설'을 모으면 나옴", scale: 'wide' })

  // ── 지형: 옹벽·석축 (수치지도)
  const wallLim = Math.max(60, R * 0.3)
  // 대지 경계와 상자끼리도 한참 먼 옹벽은 정확한 거리(turf, 느림)를 재지 않음 (2026-12-13 — 반경 1.5km 옹벽 1천여 개를 모두 재 0.6초 걸렸음).
  // 평면 어림과 정확한 거리의 차는 수 km에서도 1%가 안 되므로 10% + 10m 넘게 먼 것만 건너뜀 — 결과는 같음
  const siteBox = boxOf((d.boundary.type === 'Polygon' ? d.boundary.coordinates : d.boundary.coordinates.flat()).flat().map(([lon, lat]) => P.xy(lon, lat)))
  const walls = (d.ngii?.walls ?? [])
    .filter((w) => w.top)
    .map((w) => {
      const parts = w.geom.type === 'LineString' ? [w.geom.coordinates] : w.geom.coordinates
      const xys = parts.map((c) => c.map(([lon, lat]) => P.xy(lon, lat)))
      const pl = [...xys].sort((a, b) => len(b) - len(a))[0] ?? []
      let ds = Infinity
      if (boxGap(boxOf(xys.flat()), siteBox) <= wallLim * 1.1 + 10) {
        try {
          ds = lineToAreaDistanceM(w.geom, d.boundary)
        } catch {
          /* 뺌 */
        }
      }
      return { w, pl, ds, L: len(pl) }
    })
    .filter((x) => x.pl.length >= 2 && x.L >= 10 && x.ds <= wallLim)
    .sort((a, b) => a.ds - b.ds || b.L - a.L)
  walls.slice(0, 3).forEach((x, i) => {
    const pl = simplify(clipToCircle(x.pl, R * 0.95), 1)
    if (pl.length < 2) return
    const kind = x.w.kind || '옹벽'
    add(
      cand(`wall:${i}:${r0(x.pl[0][0])},${r0(x.pl[0][1])}`, '지형', `${kind}${x.w.h ? ` 약 ${r1(x.w.h)}m` : ''} — 대지에서 ${r0(x.ds)}m`, {
        kind: 'line',
        sym: 'edge',
        pts: toLL(pl),
        // 수치지도 '상단' 선은 그린 방향의 오른쪽이 낮은 쪽 → 톱니를 오른쪽(낮은 쪽)에
        flip: true,
        label: `${kind}${x.w.h ? ` ${r1(x.w.h)}m` : ''}`,
        evidence: { cards: [], panels: ['terrain'] },
        basis: `수치지도 ${kind} 상단 선 ${r0(x.L)}m${x.w.h ? `, 높이 약 ${r1(x.w.h)}m` : ''} · 대지 경계에서 ${r0(x.ds)}m — 톱니 쪽이 낮은 쪽`,
      }),
    )
  })

  // ── 지형: 높은 곳·낮은 곳·비탈 방향 (지형 분석)
  const t = o.terrain
  if (t) {
    for (const [k, v] of [['high', t.high], ['low', t.low]] as const) {
      if (!v || Math.abs(v.rel) < 2) continue
      const xy = P.xy(v.lon, v.lat)
      if (!o.edgeFar && Math.hypot(xy[0], xy[1]) > R * 0.95) continue
      const name = k === 'high' ? '가장 높은 곳' : '가장 낮은 곳'
      const sign = v.rel > 0 ? '+' : '−'
      const e = atEdge(xy, `${name} ${sign}${r1(Math.abs(v.rel))}m`)
      add(
        cand(`terrain:${k}`, '지형', `${name} — 대지 중심보다 ${sign}${r1(Math.abs(v.rel))}m`, {
          kind: 'point',
          sym: 'dot',
          pts: toLL([e.xy]),
          label: e.label,
          evidence: { cards: [], panels: ['terrain'] },
          basis: `반경 ${km(r0(t.radiusM))}m 안 ${name} — 대지 중심보다 ${r1(Math.abs(v.rel))}m ${v.rel > 0 ? '높음' : '낮음'}, 대지 중심에서 ${dir8(bearingOf(xy))}쪽 ${r0(Math.hypot(xy[0], xy[1]))}m (10m 평활 지형)`,
        }),
      )
    }
    const s = t.site
    if (s.aspect !== null && (s.range >= 1.5 || s.meanSlope >= 3)) {
      const u = unit(s.aspect)
      const L = Math.min(Math.max(siteR * 1.25, 35), R * 0.85)
      add(
        cand('terrain:slope', '지형', `비탈 방향 — ${dir8(s.aspect)}쪽으로 내려감 (높낮이 차 ${r1(s.range)}m)`, {
          kind: 'arrow',
          sym: 'arrow',
          dash: 'dash',
          pts: toLL([
            [-u[0] * L, -u[1] * L],
            [u[0] * L, u[1] * L],
          ]),
          label: `내리막 ${dir8(s.aspect)}`,
          evidence: { cards: [], panels: ['slopeWater', 'aspect'] },
          basis: `대지 안 높낮이 차 ${r1(s.range)}m · 평균 경사 ${r1(s.meanSlope)}° · 비탈이 ${dir8(s.aspect)}(${r0(s.aspect)}°)으로 내려감 (50m 평활 지형)`,
        }),
      )
    }
  } else groups.지형.missing.push({ text: o.terrainLoading ? '높은 곳·낮은 곳·비탈 방향 — 지형을 불러오는 중…' : '높은 곳·낮은 곳·비탈 방향 — 지형을 불러오지 못함 (인터넷 연결을 확인)', scale: 'site' })
  if (!d.ngii) groups.지형.missing.push({ text: '옹벽·석축 — ④에서 수치지도를 올리면 나옴', scale: 'site' })

  // ── 도시·시선: 멀리 트인 방향 (하늘 가림선)
  const env = d.env && d.env.version === 1 ? d.env : null
  if (env?.sky?.horizon?.length === 360) {
    const hz = env.sky.horizon
    const open = hz.map((h) => h <= 4)
    let best = { start: 0, n: 0 }
    if (open.every(Boolean)) best = { start: 0, n: 360 }
    else {
      const s0 = open.findIndex((v) => !v)
      let run = { start: 0, n: 0 }
      for (let k = 1; k <= 360; k++) {
        const a = (s0 + k) % 360
        if (open[a]) {
          if (!run.n) run = { start: a, n: 0 }
          run.n++
          if (run.n > best.n) best = { ...run }
        } else run = { start: 0, n: 0 }
      }
    }
    if (best.n >= 25 && best.n < 360) {
      const mid = (best.start + best.n / 2) % 360
      const spread = [...VIEW_SPREADS].reverse().find((v) => v <= best.n) ?? VIEW_SPREADS[0]
      const u = unit(mid)
      const D = R * 0.55
      add(
        cand('view:open', '도시·시선', `트인 방향 — ${dir8(mid)}쪽 ${best.n}° 넓이`, {
          kind: 'vector',
          sym: 'view',
          spread,
          pts: toLL([
            [0, 0],
            [u[0] * D, u[1] * D],
          ]),
          label: `트인 쪽 ${dir8(mid)}`,
          evidence: { cards: [], panels: ['skyDome'] },
          basis: `대지 중심에서 건물·지형이 하늘을 4° 넘게 가리지 않는 쪽이 ${r0(best.start)}~${r0((best.start + best.n) % 360)}°(${best.n}°)로 가장 넓음 — 가운데 ${dir8(mid)} (환경 계산의 하늘 가림선)`,
        }),
      )
    }
  } else groups['도시·시선'].missing.push({ text: '트인 방향 — ④에서 환경 계산(일조·하늘)을 하면 나옴', scale: 'site' })

  // ── 도시·시선: 눈에 띄는 고층 (랜드마크)
  const hs = d.buildings
    .filter((b) => !b.onSite && b.src !== 'design' && !b.underground)
    .map((b) => {
      const rings = b.geom.type === 'Polygon' ? [b.geom.coordinates[0]] : b.geom.coordinates.map((p) => p[0])
      const pts = rings.flat().map(([lon, lat]) => P.xy(lon, lat))
      const c: XY = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]
      return { b, h: bldHeight(b), c }
    })
    .filter((x): x is { b: (typeof d.buildings)[number]; h: number; c: XY } => x.h !== null && Math.hypot(x.c[0], x.c[1]) <= reach(R * 0.9))
  if (hs.length >= 3) {
    const sorted = [...hs].map((x) => x.h).sort((a, b) => a - b)
    const med = sorted[Math.floor(sorted.length / 2)]
    hs.filter((x) => x.h >= Math.max(30, med * 2))
      .sort((a, b) => b.h - a.h)
      .slice(0, 2)
      .forEach((x, i) => {
        const who = x.b.name.trim() || x.b.use || '건물'
        const e = atEdge(x.c, `${who}${x.b.floors ? ` ${x.b.floors}층` : ''}`)
        add(
          cand(`landmark:${i}:${who}`, '도시·시선', `랜드마크 — ${who} ${x.b.floors ? `${x.b.floors}층` : `약 ${r0(x.h)}m`}`, {
            kind: 'point',
            sym: 'landmark',
            pts: toLL([e.xy]),
            label: e.label,
            evidence: { cards: [], panels: ['high'] },
            basis: `${x.b.floors ? `${x.b.floors}층, ` : ''}약 ${r0(x.h)}m — 반경 안 건물 높이 가운뎃값 ${r0(med)}m의 ${r1(x.h / med)}배 · 대지 중심에서 ${dir8(bearingOf(x.c))}쪽 ${r0(Math.hypot(x.c[0], x.c[1]))}m`,
          }),
        )
      })
  }

  // ── 도시·시선: 공원·하천
  const greens = d.parks
    .map((a) => {
      const rings = a.geom.type === 'Polygon' ? [a.geom.coordinates[0]] : a.geom.coordinates.map((p) => p[0])
      const pl = rings.map((r) => r.map(([lon, lat]) => P.xy(lon, lat))).sort((x, y) => y.length - x.length)[0] ?? []
      const dc = pl.length >= 3 ? (insidePoly([0, 0], pl) ? 0 : nearestOnLine([0, 0], pl, true).d) : Infinity
      let area = 0
      for (let i = 0; i < pl.length; i++) {
        const [x1, y1] = pl[i]
        const [x2, y2] = pl[(i + 1) % pl.length]
        area += x1 * y2 - x2 * y1
      }
      return { a, pl, dc, area: Math.abs(area / 2) }
    })
    .filter((x) => x.pl.length >= 3 && x.dc <= R * 0.85 && x.area >= 200)
    .sort((a, b) => a.dc - b.dc)
  greens.slice(0, 2).forEach((x, i) => {
    const what = x.a.extra.kind === 'river' ? '하천' : '공원·녹지'
    const name = x.a.name.trim() || what
    const inside = clampToCircle(x.pl, R * 0.98)
    let pl = simplify(inside, 2)
    if (pl.length > 60) pl = simplify(inside, 6)
    add(
      cand(`green:${i}:${name}`, '도시·시선', `${what} — ${name} (${r0(x.dc)}m)`, {
        kind: 'area',
        sym: 'zone',
        pts: toLL(pl),
        label: name,
        evidence: { cards: [], panels: ['green'] },
        basis: `${what} ${name} · 넓이 약 ${km(r0(x.area))}㎡ · 대지 중심에서 ${x.dc ? `${r0(x.dc)}m` : '대지를 덮음'}`,
      }),
    )
  })
  if (!d.parks.length) groups['도시·시선'].missing.push({ text: "공원·하천 — ④ 공간정보에서 '공원·녹지'를 모으면 나옴", scale: 'wide' })

  // ── 도시·시선: 상가가 모인 가로면 (활성 가로)
  if (d.stores.length) {
    const stores = d.stores.map((s) => ({ s, xy: P.xy(s.lon, s.lat) }))
    const seen = new Set<Chain>()
    const fronts: { ch: Chain; n: number; pl: XY[]; per100: number; night: number }[] = []
    for (const x of near) {
      const ch = chainOf(x.i)
      if (seen.has(ch)) continue
      seen.add(ch)
      const pl = clipToCircle(ch.pl, R * 0.9)
      if (pl.length < 2) continue
      // 길 상자 + 25m 밖의 가게는 25m 안일 수 없음 — 그 안의 가게만 잼 (2026-12-13, 가게 수 × 길 수만큼 재느라 느렸음. 차례·결과 같음)
      const [bx0, by0, bx1, by1] = boxOf(pl)
      const hit = stores
        .filter((st) => st.xy[0] >= bx0 - 25 && st.xy[0] <= bx1 + 25 && st.xy[1] >= by0 - 25 && st.xy[1] <= by1 + 25)
        .map((st) => ({ st, q: nearestOnLine(st.xy, pl) }))
        .filter((h) => h.q.d <= 25)
      if (hit.length < 3) continue
      // 가게가 늘어선 구간만 (앞뒤 10m)
      const s0 = Math.max(0, Math.min(...hit.map((h) => h.q.s)) - 10)
      const s1 = Math.min(len(pl), Math.max(...hit.map((h) => h.q.s)) + 10)
      const seg = sliceLine(pl, s0, s1)
      if (seg.length < 2 || len(seg) < 20) continue
      const night = hit.filter((h) => {
        const tm = storeTime(h.st.s.kind, h.st.s.label ?? '', h.st.s.detail ?? '')
        return tm === 'night' || tm === 'allday'
      }).length
      fronts.push({ ch, n: hit.length, pl: seg, per100: (hit.length / Math.max(20, len(seg))) * 100, night: night / hit.length })
    }
    fronts
      .sort((a, b) => b.per100 - a.per100 || b.n - a.n)
      .slice(0, 2)
      .forEach((f, i) => {
        const late = f.night >= 0.5
        add(
          cand(`front:${i}:${r0(f.pl[0][0])},${r0(f.pl[0][1])}`, '도시·시선', `활성 가로 — 가게 ${f.n}곳${late ? ' · 밤까지' : ''} (100m에 ${r0(f.per100)}곳)`, {
            kind: 'line',
            sym: 'frontage',
            pts: toLL(simplify(f.pl, 2)),
            label: `가게 ${f.n}곳 길가${late ? ' · 밤까지' : ''}`,
            evidence: { cards: [], panels: late ? ['stores', 'storesTime'] : ['stores'] },
            basis: `길 ${r0(len(f.pl))}m를 따라 25m 안에 가게 ${f.n}곳(100m에 ${r0(f.per100)}곳) · 밤에도 여는 업종 ${pct(f.night)}${late ? ' — 밤까지 사람이 머무는 길' : ''} (소상공인 상가 자료)`,
          }),
        )
      })
  } else groups['도시·시선'].missing.push({ text: "활성 가로 — ④ 공간정보에서 '상가'를 모으면 나옴", scale: 'site' })

  return CAND_GROUPS.map((g) => ({ ...groups[g], missing: groups[g].missing.filter((m) => !o.scale || m.scale === 'both' || m.scale === o.scale).map((m) => m.text) }))
}

/** 꺾은선의 s0~s1 구간 */
function sliceLine(pl: XY[], s0: number, s1: number): XY[] {
  const out: XY[] = []
  let s = 0
  for (let i = 0; i < pl.length - 1; i++) {
    const a = pl[i]
    const b = pl[i + 1]
    const L = dist(a, b)
    const at = (v: number): XY => [a[0] + ((b[0] - a[0]) * (v - s)) / (L || 1), a[1] + ((b[1] - a[1]) * (v - s)) / (L || 1)]
    if (s + L >= s0 && s <= s1) {
      if (!out.length) out.push(at(Math.max(s0, s)))
      if (s + L <= s1) out.push(b)
      else {
        out.push(at(s1))
        break
      }
    }
    s += L
  }
  return out
}

/** 지금 그림에 이미 넣은 후보 열쇠 */
export function insertedKeys(items: SynthItem[], scale?: 'wide' | 'site'): Set<string> {
  return new Set(
    items
      .filter((i) => !scale || (i.scale === 'site' ? 'site' : 'wide') === scale)
      .map((i) => i.from)
      .filter((k): k is string => !!k),
  )
}

/**
 * 후보를 이 스케일에 넣을 기호로 (2026-12-13 사용자 요청: 앱이 나눈 것은 기본 추천일 뿐 — 어느 탭에든 어떤 후보든 넣기)
 */
export function candidateForScale(c: SynthCandidate, scale: 'wide' | 'site'): Omit<SynthItem, 'id'> {
  const { scale: _drop, ...rest } = c.item
  void _drop
  return scale === 'site' ? { ...rest, scale: 'site' } : rest
}

/** 기호가 이만큼 넘으면 '설계를 움직일 것만' 안내 (개발계획서 12-C) */
export const MANY_SYMBOLS = 25

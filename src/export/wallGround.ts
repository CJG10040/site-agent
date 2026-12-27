// 석축·옹벽·제방을 땅에 세우기 (2026-12-23 사용자: "석축, 제방이 무조건 같은 두께에 그냥 선 모양으로 나열해둔 것 같다").
// 예전(wallFaces.ts)에는 갈래와 높이에 상관없이 수직 벽 + 40cm 띠를 지형 위에 덧대, 어디서나 같은 띠가 줄지어 보이고 제방은 지형 칸의 톱니가 그대로 보였음.
// 여기서는 땅 면 자체를 벽의 윗선과 아랫선에서 정확히 꺾음:
//   ① 윗선 = 수치지도 '상단' 선. 아랫선 = 같은 갈래의 '하단' 선까지의 거리(지도에 그려진 실제 폭), 없으면 갈래마다의 기울기 × 높이
//   ② 선 둘레 칸의 땅 높이를 벽 위·아래 높이로 맞추고 ③ 선이 지나는 칸만 그 선대로 다시 삼각형으로 나눔 (patch — 나머지 칸은 그대로)
// 윗선~아랫선 사이 면이 석축 돌면 · 옹벽 벽면 · 제방 비탈이 되고, 도로·인도·잔디는 같은 면 위에 얹힘 (samplers.ts의 높이 함수가 patch를 먼저 봄).

import { densifyLine } from './streetDetail'
import type { XY } from './deckLevels'
import type { ModelTerrain } from './siteModel'

export type WallSort = 'stone' | 'concrete' | 'levee'
export const sortOfWall = (kind: string): WallSort => (/^제방/.test(kind) ? 'levee' : /석|돌/.test(kind) ? 'stone' : 'concrete')

export interface WallLine {
  pts: XY[]
  kind: string
  h: number | null
  top: boolean
}

/** 벽 하나의 이어진 구간: 윗선·아랫선의 점마다 짝 */
export interface WallRun {
  /** 받은 선 목록의 몇 번째 선인지 */
  wall: number
  kind: string
  h: number | null
  sort: WallSort
  top: XY[]
  foot: XY[]
  hi: number[]
  lo: number[]
  /** 점마다 위쪽 땅 방향 (단위) */
  up: XY[]
  /** 처음·끝이 다른 벽과 한 모서리에서 만나는지 (stitchRuns) */
  tied?: [boolean, boolean]
}

/** 벽이 지나는 칸을 다시 나눈 삼각형 (지형과 같은 칸 번호 = 행 × 열 수 + 열) */
export interface GroundPatch {
  cols: number
  rows: number
  x0: number
  y0: number
  cell: number
  /** 칸 번호 (작은 것부터) */
  keys: Int32Array
  /** 칸마다 첫 삼각형 번호 (끝에 전체 개수) */
  at: Int32Array
  /** 삼각형마다 x,y,z × 3 (반시계 = 위를 향함) */
  xyz: Float64Array
  /** 삼각형이 든 벽 구간 (−1 = 땅) */
  run: Int16Array
}

/** 벽으로 세우는 가장 작은 단차 (m) */
const MIN = 0.3
/** 지도에 적힌 높이보다 이만큼까지는 더 높게 재어져도 벽으로 (비, m) — 적힌 높이는 0.5m 단위 */
const OVER = 1.2
const OVER_M = 0.3
/** 벽 높이에 맞추는 둘레 (칸) */
const REACH = 1.45
/** 벽면이 차지하는 가장 좁은 폭 (m) */
const SLIM: Record<WallSort, number> = { concrete: 0.08, stone: 0.12, levee: 0.3 }

/** 아랫선이 지도에 없을 때 벽면이 나오는 폭 (m).
 *  석축 1:0.3~1:0.5 (높을수록 눕힘 — 현장에서 쓰는 1:0.3~1:0.6), 제방 1:2 (광주 5곳에서 윗선·아랫선 짝의 가운데값 1.7~2.1), 옹벽은 거의 수직(1:0.05) */
export function batterWidth(sort: WallSort, h: number): number {
  const k = sort === 'levee' ? 2 : sort === 'stone' ? Math.max(0.3, Math.min(0.5, 0.3 + 0.07 * (h - 1.5))) : 0.05
  return Math.max(SLIM[sort], k * h)
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** 점에서 선분까지: 거리와 자리(0~1) */
function toSeg(x: number, y: number, a: XY, b: XY): { d: number; t: number; raw: number } {
  const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
  const raw = ((x - a[0]) * sx + (y - a[1]) * sy) / (sx * sx + sy * sy || 1)
  const t = Math.max(0, Math.min(1, raw))
  return { d: Math.hypot(a[0] + sx * t - x, a[1] + sy * t - y), t, raw }
}

/** 선분들을 칸에 나눠 담아 가까운 것만 봄 */
class SegIndex {
  private cells = new Map<number, { a: XY; b: XY; id: number }[]>()
  private S = 8
  private key = (i: number, j: number) => (i + 5000) * 10000 + (j + 5000)
  add(pts: XY[], id: number): void {
    const S = this.S
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]]
      for (let u = Math.floor(Math.min(a[0], b[0]) / S); u <= Math.floor(Math.max(a[0], b[0]) / S); u++)
        for (let v = Math.floor(Math.min(a[1], b[1]) / S); v <= Math.floor(Math.max(a[1], b[1]) / S); v++) {
          const k = this.key(u, v)
          const o = this.cells.get(k)
          if (o) o.push({ a, b, id })
          else this.cells.set(k, [{ a, b, id }])
        }
    }
  }
  near(x: number, y: number, r: number): Set<{ a: XY; b: XY; id: number }> {
    const S = this.S
    const out = new Set<{ a: XY; b: XY; id: number }>()
    for (let u = Math.floor((x - r) / S); u <= Math.floor((x + r) / S); u++) for (let v = Math.floor((y - r) / S); v <= Math.floor((y + r) / S); v++) for (const s of this.cells.get(this.key(u, v)) ?? []) out.add(s)
    return out
  }
}

/** p에서 방향 n으로 나간 선이 처음 만나는 다른 벽까지 (self는 뺌, r m 안) */
function rayTo(ix: SegIndex, p: XY, n: XY, r: number, self: number): number {
  let best = Infinity
  for (const s of ix.near(p[0] + (n[0] * r) / 2, p[1] + (n[1] * r) / 2, r / 2 + 0.5)) {
    if (s.id === self) continue
    const [ex, ey] = [s.b[0] - s.a[0], s.b[1] - s.a[1]]
    const det = n[0] * -ey + n[1] * ex
    if (Math.abs(det) < 1e-9) continue
    const [qx, qy] = [s.a[0] - p[0], s.a[1] - p[1]]
    const d = (qx * -ey + qy * ex) / det
    const t = (n[0] * qy - n[1] * qx) / det
    if (d > 0.05 && d < r && t >= -1e-6 && t <= 1 + 1e-6 && d < best) best = d
  }
  return best
}

/**
 * 상단 선마다 벽 구간 (윗선·아랫선·위아래 높이)
 * @param zAt 고치기 전 땅 높이 (모형 높이)
 * @param fixed 직접 잰 자리의 높이 — 벽 윗면이 덮는 자리면 윗선을 그 높이에 맞춤
 * @param water 벽면은 지도의 물가를 넘지 않음
 * @param spots 지도의 표고점 — 벽 바로 옆 점은 윗선·아랫선 높이와 벽면 폭의 근거로 씀 (직접 잰 자리 둘레에서는 안 씀)
 */
type Pin = { x: number; y: number; z: number }
/** 지도의 물: 그 자리가 물인지, 물 높이 */
type Water = { on: (x: number, y: number) => boolean; at: (x: number, y: number) => number | null }

export function wallRuns(walls: WallLine[], zAt: (x: number, y: number) => number, cell: number, onRoad: (x: number, y: number) => boolean, fixed: Pin[] = [], spots: Pin[] = [], water: Water = { on: () => false, at: () => null }): WallRun[] {
  const out: WallRun[] = []
  const tops = new SegIndex()
  const lows: Record<WallSort, SegIndex> = { stone: new SegIndex(), concrete: new SegIndex(), levee: new SegIndex() }
  // 같은 자리에 두 번 그린 선(도엽 겹침)은 한 번만 — 옹벽·석축과 제방은 서로 다른 것이라 붙어 있어도 둘 다
  const use: { p: XY[]; id: number }[] = []
  const seen = [new SegIndex(), new SegIndex()]
  walls.forEach((w, id) => {
    if (w.pts.length < 2) return
    if (!w.top) return lows[sortOfWall(w.kind)].add(w.pts, id)
    const p = densifyLine(w.pts, 2)
    if (p.length < 2) return
    const same = seen[sortOfWall(w.kind) === 'levee' ? 1 : 0]
    const twin = p.filter((q) => [...same.near(q[0], q[1], 1.2)].some((s) => toSeg(q[0], q[1], s.a, s.b).d < 1.2))
    if (twin.length > p.length * 0.7) return
    use.push({ p, id })
    same.add(p, id)
    tops.add(p, id)
  })
  for (const { p, id } of use) {
    const w = walls[id]
    const sort = sortOfWall(w.kind)
    const nor = p.map((_, i): XY => {
      const [a, b] = [p[Math.max(0, i - 1)], p[Math.min(p.length - 1, i + 1)]]
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]
    })
    const far = cell * 1.4
    const zs = p.map(([x, y], i) => [zAt(x + nor[i][0] * far, y + nor[i][1] * far), zAt(x - nor[i][0] * far, y - nor[i][1] * far)])
    const lean = zs.reduce((s, [l, r]) => s + Math.sign(l - r) * Math.min(3, Math.abs(l - r)), 0)
    /** 낮은 쪽 방향 (+1 = 왼쪽) */
    const low = lean > 0 ? -1 : 1
    const dir = nor.map(([x, y]): XY => [x * low, y * low])
    /** 이웃 벽까지 (낮은 쪽·높은 쪽) */
    const room = sort === 'levee' ? 20 : 12
    const gap = p.map((q, i) => rayTo(tops, q, dir[i], room, id))
    const gapUp = p.map((q, i) => rayTo(tops, q, [-dir[i][0], -dir[i][1]], room, id))
    // ── 벽면 폭: 지도의 아랫선까지, 없으면 기울기로
    const tall = p.map((_, i) => (w.h && w.h > 0 ? w.h : Math.max(MIN, low > 0 ? zs[i][1] - zs[i][0] : zs[i][0] - zs[i][1])))
    const drawn = p.map((q, i) => {
      const reach = sort === 'levee' ? 1.5 + 4 * tall[i] : 1 + 2.5 * tall[i]
      let best = Infinity
      for (const s of lows[sort].near(q[0], q[1], reach)) {
        const { d, t } = toSeg(q[0], q[1], s.a, s.b)
        const side = (lerp(s.a[0], s.b[0], t) - q[0]) * dir[i][0] + (lerp(s.a[1], s.b[1], t) - q[1]) * dir[i][1]
        if (d < reach && d < best && side > d * 0.5) best = d
      }
      return best
    })
    let wide = smooth(p.map((_, i) => (Number.isFinite(drawn[i]) ? Math.max(SLIM[sort], drawn[i]) : batterWidth(sort, tall[i]))))
    // 옆 벽·아래 차도·물을 침범하지 않게
    const shore = new Uint8Array(p.length)
    wide = wide.map((v, i) => {
      const [x, y] = p[i]
      let m = Math.max(SLIM[sort], Math.min(v, gap[i] * 0.45))
      // (선이 이미 물 위에 그려졌으면 물가를 알 수 없음)
      const dry = !water.on(x, y)
      for (let d = 0.1; d < m; d += 0.15) {
        const [u, v] = [x + dir[i][0] * (d + 0.1), y + dir[i][1] * (d + 0.1)]
        const wet = dry && water.on(u, v)
        if (!wet && !onRoad(u, v)) continue
        m = Math.max(SLIM[sort], d - 0.05)
        shore[i] = wet ? 1 : 0
        break
      }
      return m
    })
    // ── 벽 위·아래 높이
    const hi = smooth(p.map(([x, y], i) => {
      const d = Math.min(far, gapUp[i] * 0.5)
      return zAt(x - dir[i][0] * d, y - dir[i][1] * d)
    }))
    const lo = smooth(p.map(([x, y], i) => {
      const d = Math.min(wide[i] + far, Math.max(wide[i] + 0.1, gap[i] * 0.6))
      return zAt(x + dir[i][0] * d, y + dir[i][1] * d)
    }))
    const part = wallPart(p, dir, far, hi, lo, zAt, w.h)
    for (let i = 0; i < p.length; i++) {
      if (part[i] >= 1) continue
      const c = Math.max(lo[i], Math.min(hi[i], zAt(p[i][0], p[i][1])))
      hi[i] = c + (hi[i] - c) * part[i]
      lo[i] = c - (c - lo[i]) * part[i]
    }
    const edge = cell * 0.7 + 0.3
    const near = spotsBy(p, dir, spots.filter((s) => !fixed.some((q) => Math.hypot(q.x - s.x, q.y - s.y) < PIN)), (sort === 'levee' ? 5 : 3) + far)
    // 윗선 바로 뒤의 표고점은 벽 위 땅, 아랫선 바로 앞의 표고점은 벽 아래 땅
    const at = (v: number[], q: Near) => lerp(v[q.i], v[q.i + 1], q.t)
    // — 벽 높이에 맞춘 땅이 그 점에서 크게 어긋날 때만 (조금 어긋난 것은 그 점만 고침)
    const miss = (q: Near, v: number, e: number, up: boolean) => {
      const g = zAt(q.x, q.y)
      const now = (up ? g < v : g > v) ? v : lerp(v, g, Math.max(0, Math.min(1, e / (cell * REACH))))
      return Math.abs(now - q.z) > 0.25 && Math.abs(q.z - v) < 1.5
    }
    pull(p, hi, near.filter((q) => q.off < 0.1 && q.far < far + 0.3 && miss(q, at(hi, q), q.far, true)), PIN_MAP)
    // 벽면에 걸친 표고점: 이미 그만큼 내려와 있으므로 비탈을 그만큼 세움 (넓히지는 않음)
    for (const q of near) {
      const [h, l, w0] = [at(hi, q), at(lo, q), at(wide, q)]
      if (q.off < 0.3 || q.far > w0 || h - l < MIN || q.z > h - 0.2 || q.z < l - 1) continue
      const fit = Math.max(SLIM[sort], (q.far * (h - l)) / (h - Math.max(q.z, l)))
      if (fit < w0) wide = wide.map((v, i) => Math.max(SLIM[sort], Math.min(v, fit + Math.max(0, Math.abs(q.run[i] - q.s) - 2) * 0.3)))
    }
    pull(p, lo, near.filter((q) => q.off > 0.1 && q.far > at(wide, q) - 0.05 && q.far < at(wide, q) + far && miss(q, at(lo, q), q.far - at(wide, q), false)), PIN_MAP)
    // 물가에서 끝나는 벽면은 물 바닥이 아니라 물 높이까지
    p.forEach(([x, y], i) => {
      const lv = shore[i] ? water.at(x + dir[i][0] * (wide[i] + 0.6), y + dir[i][1] * (wide[i] + 0.6)) : null
      if (lv !== null) lo[i] = Math.max(lo[i], Math.min(lv - 0.05, hi[i]))
    })
    pinTop(p, dir, edge, hi, fixed)
    // ── 안쪽으로 꺾인 데서는 두 비탈이 골에서 만남: 아랫선이 다른 쪽 비탈을 넘지 않게 좁히고, 좁힌 만큼 덜 내려감
    const tight = p.map((q, i) => (wide[i] < 0.5 ? wide[i] : inward(p, q, dir[i], wide[i])))
    const foot = p.map((q, i): XY => [q[0] + dir[i][0] * tight[i], q[1] + dir[i][1] * tight[i]])
    const base = p.map((_, i) => lerp(hi[i], lo[i], tight[i] / wide[i]))
    // ── 단차가 있는 구간만
    for (let i = 0; i < p.length; ) {
      let j = i
      while (j < p.length && hi[j] - lo[j] >= MIN) j++
      if (j - i > 1) {
        const ids = thin(Array.from({ length: j - i }, (_, k) => i + k), (k) => [p[k][0], p[k][1], foot[k][0], foot[k][1], hi[k], base[k]])
        out.push({ wall: id, kind: w.kind, h: w.h, sort, top: ids.map((k) => p[k]), foot: ids.map((k) => foot[k]), hi: ids.map((k) => hi[k]), lo: ids.map((k) => base[k]), up: ids.map((k): XY => [-dir[k][0], -dir[k][1]]) })
      }
      i = Math.max(i + 1, j)
    }
  }
  return out
}

/** 교대 끝과 옹벽 끝을 이을 거리 (m) */
const TIE = 3.5
/** 이만큼 안이면 모서리를 돌아 만나는 벽도 곧게 이음 (m) */
const NEAR_TIE = 5
/** 옹벽을 곧게 늘이거나 줄여 교대와 만날 때, 옹벽 끝을 옮기는 거리 (m) — 1:5,000은 모서리에서 4~5m 모자라거나 지나침 */
const SLIDE = 7
/** 교대를 곧게 늘이면 만나는 옹벽까지 (m): 다리 옆 몇 m 밖에 선 날개벽 */
const WING = 12

/**
 * 다리 교대와 둑 옹벽을 모서리에서 이음 (runs를 바로 고침).
 * 지도의 옹벽은 상판 모서리에서 1m쯤 떨어져 끝나, 그 틈의 땅이 위에서 아래까지 비탈로 흘러내렸음 (2026-12-27 유덕교 네 귀퉁이의 세모난 흙)
 */
export function stitchRuns(runs: WallRun[], cell: number, bars: (a: XY, b: XY) => boolean = () => false): void {
  type End = { w: WallRun; e: 0 | 1 }
  const tip = ({ w, e }: End) => (e ? w.top.length - 1 : 0)
  const meet = (a: XY, da: XY, b: XY, db: XY): XY | null => {
    const det = da[0] * db[1] - da[1] * db[0]
    if (Math.abs(det) < 0.3) return null
    const t = ((b[0] - a[0]) * db[1] - (b[1] - a[1]) * db[0]) / det
    return [a[0] + da[0] * t, a[1] + da[1] * t]
  }
  /** 끝에서 밖으로 나가는 방향 (끝 3m로) */
  const out = (l: XY[], e: 0 | 1): XY => {
    const q = e ? l : [...l].reverse()
    const b = q[q.length - 1]
    let a = q[q.length - 2]
    for (let k = q.length - 2; k >= 0; k--) {
      a = q[k]
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 3) break
    }
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
  }
  const long = (w: WallRun) => w.top.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - w.top[i][0], q[1] - w.top[i][1]), 0)
  // (몇 m짜리 짧은 벽은 물가 계단·화단 등이라 둑이 아님)
  const ends = runs.flatMap((w): End[] => (w.sort === 'levee' || w.top.length < 2 || (w.kind !== '교대' && long(w) < 8) ? [] : [{ w, e: 0 }, { w, e: 1 }]))
  for (const a of ends) {
    if (a.w.kind !== '교대' || a.w.tied?.[a.e]) continue
    const pa = a.w.top[tip(a)]
    const go = out(a.w.top, a.e)
    let [best, b]: [number, End | null] = [WING, null]
    for (const q of ends) {
      if (q.w === a.w || q.w.kind === '교대' || q.w.tied?.[q.e]) continue
      const p = q.w.top[tip(q)]
      const d = Math.hypot(p[0] - pa[0], p[1] - pa[1])
      const x = d > TIE && d < SLIDE ? meet(pa, go, p, out(q.w.top, q.e)) : null
      const slid = !!x && Math.hypot(x[0] - pa[0], x[1] - pa[1]) < TIE && Math.hypot(x[0] - p[0], x[1] - p[1]) < SLIDE
      if (d > TIE && !slid && ((p[0] - pa[0]) * go[0] + (p[1] - pa[1]) * go[1]) / d < (d < NEAR_TIE ? 0 : 0.75)) continue
      // (늘인 벽이 길을 막으면 안 됨 — 옆 다리로 드나드는 길, 효덕교)
      if (d > TIE && d < best && bars(pa, p)) continue
      if (d < best) [best, b] = [d, q]
    }
    if (!b) continue
    const pb = b.w.top[tip(b)]
    // 몇 m 떨어진 날개벽: 교대를 그 옹벽 끝까지 늘임
    const at = best > TIE ? meet(pa, go, pb, out(b.w.top, b.e)) : null
    const link = best > TIE && !(at && Math.hypot(at[0] - pa[0], at[1] - pa[1]) < TIE && Math.hypot(at[0] - pb[0], at[1] - pb[1]) < SLIDE)
    // 교대 윗선의 끝은 둑과 다리 밑 바닥이 섞인 높이라, 안쪽의 제 높이로
    const hi = b.w.hi[tip(b)]
    const run = a.w.top.map((q) => Math.hypot(q[0] - pa[0], q[1] - pa[1]))
    const solid = Math.max(...a.w.hi.filter((_, i) => run[i] < cell * 2.5 + 1))
    if (Math.abs(solid - hi) > 1.2) continue
    const [da, db] = [out(a.w.top, a.e), out(b.w.top, b.e)]
    const far = (q: XY | null) =>
      link || !q || Math.hypot(q[0] - pa[0], q[1] - pa[1]) > TIE || Math.hypot(q[0] - pb[0], q[1] - pb[1]) > SLIDE
    let T = meet(pa, da, pb, db)
    if (!T || far(T)) T = pb
    const fb = b.w.foot[tip(b)]
    let F = link ? fb : meet(a.w.foot[tip(a)], da, fb, db)
    if (!F || Math.hypot(F[0] - T[0], F[1] - T[1]) > 2) F = [T[0] + fb[0] - pb[0], T[1] + fb[1] - pb[1]]
    a.w.hi = a.w.hi.map((v, i) => (run[i] < cell * 1.6 ? Math.max(v, Math.min(solid, hi + 0.1)) : v))
    const lo = Math.min(a.w.lo[tip(a)], b.w.lo[tip(b)])
    const [ua, ub] = [a.w.up[tip(a)], b.w.up[tip(b)]]
    const U = Math.hypot(ua[0] + ub[0], ua[1] + ub[1]) || 1
    const up: XY = [(ua[0] + ub[0]) / U, (ua[1] + ub[1]) / U]
    for (const [q, d] of [[a, da], [b, db]] as const) {
      const { w, e } = q
      const v = (i: number) => (w.top[i][0] - T[0]) * d[0] + (w.top[i][1] - T[1]) * d[1]
      // 모서리를 지나친 점은 버림
      const keep = w.top.map((_, i) => i).filter((i) => v(i) < -0.05)
      if (!keep.length) continue
      const put = <V,>(l: V[], x: V): V[] => (e ? [...keep.map((i) => l[i]), x] : [x, ...keep.map((i) => l[i])])
      const next = { top: put(w.top, T), foot: put(w.foot, F), hi: put(w.hi, hi), lo: put(w.lo, lo), up: put(w.up, up) }
      Object.assign(w, next)
      w.tied = [e === 0 || !!w.tied?.[0], e === 1 || !!w.tied?.[1]]
    }
  }
}

/** p에서 n 쪽으로 나간 자리가 선에서 제 거리만큼 떨어져 있는 가장 먼 거리 (w까지) */
function inward(line: XY[], p: XY, n: XY, w: number): number {
  const ok = (d: number) => {
    const [x, y] = [p[0] + n[0] * d, p[1] + n[1] * d]
    for (let i = 0; i + 1 < line.length; i++) if (toSeg(x, y, line[i], line[i + 1]).d < d * 0.98 - 0.005) return false
    return true
  }
  if (ok(w)) return w
  let [a, b] = [0, w]
  for (let k = 0; k < 10; k++) {
    const m = (a + b) / 2
    if (ok(m)) a = m
    else b = m
  }
  return Math.max(0.02, a)
}

/** 이어 그어도 3cm 안에서 같은 점은 뺌 (값 여섯을 함께 봄) */
function thin(ids: number[], of: (k: number) => number[]): number[] {
  const v = ids.map(of)
  const run = [0]
  for (let i = 1; i < v.length; i++) run.push(run[i - 1] + Math.hypot(v[i][0] - v[i - 1][0], v[i][1] - v[i - 1][1]))
  const keep = new Uint8Array(ids.length)
  keep[0] = keep[ids.length - 1] = 1
  const todo: [number, number][] = [[0, ids.length - 1]]
  while (todo.length) {
    const [a, b] = todo.pop()!
    let [far, at] = [0.03, -1]
    for (let k = a + 1; k < b; k++) {
      const t = (run[k] - run[a]) / (run[b] - run[a] || 1)
      const d = Math.max(...v[k].map((q, j) => Math.abs(q - lerp(v[a][j], v[b][j], t))))
      if (d > far) [far, at] = [d, k]
    }
    if (at < 0) continue
    keep[at] = 1
    todo.push([a, at], [at, b])
  }
  return ids.filter((_, i) => keep[i])
}

/** 양옆 높이 차에서 벽이 차지하는 몫 (0~1): 지도에 적힌 높이까지, 적힌 높이가 없으면 양옆 비탈을 선까지 이어 뺀 단차.
 *  (2026-12-23 사용자: "큰 제방이 도시 안에도 많다" — 양옆 땅 높이 차에는 자연 비탈도 들어 있어 1.5m 옹벽이 14m로 섰음) */
function wallPart(p: XY[], dir: XY[], far: number, hi: number[], lo: number[], zAt: (x: number, y: number) => number, h: number | null): number[] {
  const step = p.map(([x, y], i) => {
    const all = hi[i] - lo[i]
    if (h !== null && h > 0) return Math.min(all, h * OVER + OVER_M)
    const z = (d: number) => zAt(x + dir[i][0] * d, y + dir[i][1] * d)
    const rise = Math.max(0, z(-far * 2) - z(-far)) + Math.max(0, z(far) - z(far * 2))
    return Math.max(0, all - rise)
  })
  return smooth(step.map((s, i) => (hi[i] - lo[i] > 1e-6 ? Math.min(1, s / (hi[i] - lo[i])) : 1)))
}

/** 벽 윗면(띠 폭 d)이 덮는 잰 자리에서 윗면 높이를 잰 값으로, 선을 따라 PIN m에 걸쳐 원래 높이로 돌아감 */
const PIN = 20
/** 지도의 표고점은 그 둘레만 (둔치의 패인 자리 한 점이 도랑이 되지 않게) */
const PIN_MAP = 8
function pinTop(p: XY[], dir: XY[], d: number, hi: number[], fixed: Pin[]): void {
  // 벽 앞(낮은 쪽)에 있는 점은 윗면이 덮지 않음
  pull(p, hi, spotsBy(p, dir, fixed, d).filter((q) => q.off <= 0.1))
}

/** 선 둘레의 점: 가장 가까운 자리(i + t), 거리, 낮은 쪽으로 나간 거리(off), 선을 따라간 자리(s) */
interface Near {
  x: number
  y: number
  i: number
  t: number
  s: number
  far: number
  off: number
  z: number
  run: number[]
}
function spotsBy(p: XY[], dir: XY[], pts: Pin[], d: number): Near[] {
  const run = [0]
  for (let i = 1; i < p.length; i++) run.push(run[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]))
  return pts.flatMap((q) => {
    let best: Near | null = null
    for (let i = 0; i + 1 < p.length; i++) {
      const { d: far, t, raw } = toSeg(q.x, q.y, p[i], p[i + 1])
      const [dx, dy] = [q.x - lerp(p[i][0], p[i + 1][0], t), q.y - lerp(p[i][1], p[i + 1][1], t)]
      // 선의 끝을 넘어간 점은 이 벽의 것이 아님
      if (far > d || (i === 0 && raw < -0.05) || (i + 2 === p.length && raw > 1.05)) continue
      if (!best || far < best.far) best = { x: q.x, y: q.y, i, t, s: lerp(run[i], run[i + 1], t), far, off: dx * dir[i][0] + dy * dir[i][1], z: q.z, run }
    }
    return best ? [best] : []
  })
}

/** 점마다 그 자리의 값(v)을 점의 높이로, 선을 따라 len m에 걸쳐 원래 값으로 돌아감 */
function pull(p: XY[], v: number[], pins: Near[], len = PIN): void {
  if (!pins.length) return
  // 점과 점 사이에 낀 자리도 맞게 몇 번 되풀이
  for (let k = 0; k < 40; k++)
    for (const q of pins) {
      const off = q.z - lerp(v[q.i], v[q.i + 1], q.t)
      for (let i = 0; i < p.length; i++) v[i] += off * Math.max(0, 1 - Math.abs(q.run[i] - q.s) / len)
    }
}

/** 선을 따라 앞뒤 3점과 평균 (두 번) */
function smooth(z: number[]): number[] {
  for (let t = 0; t < 2; t++)
    z = z.map((_, i) => {
      const s = z.slice(Math.max(0, i - 3), i + 4)
      return s.reduce((a, b) => a + b, 0) / s.length
    })
  return z
}

type P3 = [number, number, number]

/** 벽면 한 칸(윗선 두 점 – 아랫선 두 점) 안인지 — 두 삼각형으로 봄 */
function inBand(x: number, y: number, a: XY, b: XY, fb: XY, fa: XY): boolean {
  const side = (p: XY, q: XY) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])
  const tri = (p: XY, q: XY, r: XY) => {
    const [u, v, w] = [side(p, q), side(q, r), side(r, p)]
    return (u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)
  }
  return tri(a, b, fb) || tri(a, fb, fa)
}

/** 격자 그대로의 높이 (모형 높이) */
export function terrainZ(t: ModelTerrain, x: number, y: number): number {
  const [fc, fr] = [(x - t.x0) / t.cell, (t.y0 - y) / t.cell]
  const [c, r] = [Math.floor(fc), Math.floor(fr)]
  if (c < 0 || r < 0 || c >= t.cols - 1 || r >= t.rows - 1) return NaN
  const [u, v, k] = [fc - c, fr - r, r * t.cols + c]
  const [tl, tr, bl, br] = [t.z[k], t.z[k + 1], t.z[k + t.cols], t.z[k + t.cols + 1]]
  return v >= u ? tl + v * (bl - tl) + u * (br - bl) : tl + u * (tr - tl) + v * (br - tr)
}

/** 구간의 벽면 위인지 */
export function onBand(w: WallRun, x: number, y: number): boolean {
  for (let i = 0; i + 1 < w.top.length; i++) if (inBand(x, y, w.top[i], w.top[i + 1], w.foot[i + 1], w.foot[i])) return true
  return false
}

/** 벽 둘레 칸 높이를 벽 위·아래 높이에 맞춤 (t.z를 고치고 바꾼 칸 번호를 돌려줌). avoid = 손대지 않을 칸 (실측 단이 선 대지 경계) */
export function settleGround(t: ModelTerrain, runs: WallRun[], avoid: (k: number) => boolean = () => false): number[] {
  const { cols, rows, x0, y0, cell, z } = t
  const X = (c: number) => x0 + c * cell
  const Y = (r: number) => y0 - r * cell
  const colOf = (x: number) => (x - x0) / cell
  const rowOf = (y: number) => (y0 - y) / cell

  // 위쪽은 벽 위 높이보다 낮지 않게, 아래쪽은 벽 아래 높이보다 높지 않게, 벽면 안은 벽면 높이로
  const near = cell * REACH
  const above = new Map<number, { d: number; z: number }>()
  const below = new Map<number, { d: number; z: number }>()
  const inside = new Map<number, number>()
  const put = (m: Map<number, { d: number; z: number }>, k: number, d: number, v: number) => {
    const o = m.get(k)
    if (!o || d < o.d) m.set(k, { d, z: v })
  }
  for (const w of runs)
    for (let i = 0; i + 1 < w.top.length; i++) {
      const [a, b, fa, fb] = [w.top[i], w.top[i + 1], w.foot[i], w.foot[i + 1]]
      const xs = [a[0], b[0], fa[0], fb[0]]
      const ys = [a[1], b[1], fa[1], fb[1]]
      for (let r = Math.max(0, Math.ceil(rowOf(Math.max(...ys) + near))); r <= Math.min(rows - 1, Math.floor(rowOf(Math.min(...ys) - near))); r++)
        for (let c = Math.max(0, Math.ceil(colOf(Math.min(...xs) - near))); c <= Math.min(cols - 1, Math.floor(colOf(Math.max(...xs) + near))); c++) {
          const k = r * cols + c
          const [x, y] = [X(c), Y(r)]
          const p = toSeg(x, y, a, b)
          const q = toSeg(x, y, fa, fb)
          if (inBand(x, y, a, b, fb, fa)) {
            inside.set(k, lerp(lerp(w.hi[i], w.hi[i + 1], p.t), lerp(w.lo[i], w.lo[i + 1], q.t), p.d / (p.d + q.d || 1)))
            continue
          }
          // 구간의 끝을 넘어간 자리는 그대로 (벽이 땅으로 잦아듦)
          const L = Math.hypot(b[0] - a[0], b[1] - a[1])
          if ((i === 0 && !w.tied?.[0] && p.raw * L < -0.2) || (i + 2 === w.top.length && !w.tied?.[1] && (p.raw - 1) * L > 0.2)) continue
          if (p.d <= q.d) {
            if (p.d < near) put(above, k, p.d, lerp(w.hi[i], w.hi[i + 1], p.t))
          } else if (q.d < near) put(below, k, q.d, lerp(w.lo[i], w.lo[i + 1], q.t))
        }
    }
  /** 손대지 않을 칸에 닿은 꼭짓점 */
  const held = (k: number) => {
    const [c, r] = [k % cols, Math.floor(k / cols)]
    for (const [dc, dr] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) if (c + dc >= 0 && r + dr >= 0 && c + dc < cols - 1 && r + dr < rows - 1 && avoid((r + dr) * cols + c + dc)) return true
    return false
  }
  const moved: number[] = []
  for (const k of new Set([...above.keys(), ...below.keys(), ...inside.keys()])) {
    if (Number.isNaN(z[k]) || held(k)) continue
    let v: number = z[k]
    const [u, d] = [above.get(k), below.get(k)]
    const fit = inside.get(k)
    if (fit !== undefined) v = fit
    else {
      // 벽에 붙은 데는 벽 높이로, 한 칸 반 떨어지면 원래 땅으로 (벽 밑이 뾰족뾰족하지 않게)
      const ease = (q: { d: number; z: number }) => lerp(q.z, v, Math.min(1, q.d / near))
      const up = () => u && (v = v < u.z ? u.z : ease(u))
      const down = () => d && (v = v > d.z ? d.z : ease(d))
      // 가까운 벽이 나중에 (이김)
      if (u && d && u.d < d.d) {
        down()
        up()
      } else {
        up()
        down()
      }
    }
    if (Math.abs(v - z[k]) < 1e-4) continue
    z[k] = v
    moved.push(k)
  }
  return moved
}

/**
 * 벽 선이 지나는 칸을 그 선대로 다시 나눔 (settleGround 다음에)
 * @param moved settleGround가 고친 칸
 * @param pins 꼭 그 높이여야 하는 점 (직접 잰 자리·표고점)
 */
export function bendGround(t: ModelTerrain, runs: WallRun[], moved: number[], pins: { x: number; y: number; z: number }[] = [], avoid: (k: number) => boolean = () => false): GroundPatch | null {
  const { cols, rows, x0, y0, cell, z } = t
  if (!runs.length) return null
  const X = (c: number) => x0 + c * cell
  const Y = (r: number) => y0 - r * cell
  const colOf = (x: number) => (x - x0) / cell
  const rowOf = (y: number) => (y0 - y) / cell

  // ── 선이 지나는 칸
  type Cell = { segs: [P3, P3][]; bands: [number, number][]; pins: P3[] }
  const cells = new Map<number, Cell>()
  const cellOf = (r: number, c: number): Cell | null => {
    if (r < 0 || c < 0 || r >= rows - 1 || c >= cols - 1) return null
    const k = r * cols + c
    const o = cells.get(k)
    if (o) return o
    if (Number.isNaN(z[k] + z[k + 1] + z[k + cols] + z[k + cols + 1]) || avoid(k)) return null
    const n: Cell = { segs: [], bands: [], pins: [] }
    cells.set(k, n)
    return n
  }
  const lay = (a: P3, b: P3) => {
    const E = 1e-9
    for (let r = Math.floor(rowOf(Math.max(a[1], b[1])) - E); r <= Math.floor(rowOf(Math.min(a[1], b[1])) + E); r++)
      for (let c = Math.floor(colOf(Math.min(a[0], b[0])) - E); c <= Math.floor(colOf(Math.max(a[0], b[0])) + E); c++) {
        const s = clip(a, b, X(c), Y(r + 1), X(c + 1), Y(r))
        if (s) cellOf(r, c)?.segs.push(s)
      }
  }
  runs.forEach((w, n) => {
    const p3 = (q: XY, v: number): P3 => [q[0], q[1], v]
    const last = w.top.length - 1
    for (let i = 0; i < last; i++) {
      lay(p3(w.top[i], w.hi[i]), p3(w.top[i + 1], w.hi[i + 1]))
      lay(p3(w.foot[i], w.lo[i]), p3(w.foot[i + 1], w.lo[i + 1]))
    }
    for (const i of [0, last]) lay(p3(w.top[i], w.hi[i]), p3(w.foot[i], w.lo[i]))
    // 넓은 비탈: 통째로 벽면 안에 든 칸도
    for (let i = 0; i < last; i++) {
      const [a, b, fa, fb] = [w.top[i], w.top[i + 1], w.foot[i], w.foot[i + 1]]
      const xs = [a[0], b[0], fa[0], fb[0]]
      const ys = [a[1], b[1], fa[1], fb[1]]
      for (let r = Math.max(0, Math.floor(rowOf(Math.max(...ys)))); r <= Math.min(rows - 2, Math.floor(rowOf(Math.min(...ys)))); r++)
        for (let c = Math.max(0, Math.floor(colOf(Math.min(...xs)))); c <= Math.min(cols - 2, Math.floor(colOf(Math.max(...xs)))); c++) {
          const o = cells.get(r * cols + c) ?? (inBand(X(c) + cell / 2, Y(r) - cell / 2, a, b, fb, fa) ? cellOf(r, c) : null)
          o?.bands.push([n, i])
        }
    }
  })
  // 직접 잰 점: 다시 나누는 칸이나 꼭짓점 높이가 바뀐 칸에서는 그 점도 꼭짓점으로
  const shifted = new Set(moved)
  for (const q of pins) {
    const [r, c] = [Math.floor(rowOf(q.y)), Math.floor(colOf(q.x))]
    if (r < 0 || c < 0 || r >= rows - 1 || c >= cols - 1) continue
    const k = r * cols + c
    if (cells.has(k) || [k, k + 1, k + cols, k + cols + 1].some((j) => shifted.has(j))) cellOf(r, c)?.pins.push([q.x, q.y, q.z])
  }

  const keys: number[] = []
  const at: number[] = []
  const xyz: number[] = []
  const run: number[] = []
  for (const k of [...cells.keys()].sort((a, b) => a - b)) {
    const o = cells.get(k)!
    const [r, c] = [Math.floor(k / cols), k % cols]
    const box: P3[] = [
      [X(c), Y(r), z[k]],
      [X(c), Y(r + 1), z[k + cols]],
      [X(c + 1), Y(r + 1), z[k + cols + 1]],
      [X(c + 1), Y(r), z[k + 1]],
    ]
    const tris = splitCell(box, o.segs, o.pins)
    keys.push(k)
    at.push(run.length)
    for (const v of tris) {
      const [gx, gy] = [(v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][1] + v[1][1] + v[2][1]) / 3]
      const hit = o.bands.find(([n, i]) => inBand(gx, gy, runs[n].top[i], runs[n].top[i + 1], runs[n].foot[i + 1], runs[n].foot[i]))
      run.push(hit ? hit[0] : -1)
      for (const q of v) xyz.push(q[0], q[1], q[2])
    }
  }
  at.push(run.length)
  return keys.length ? { cols, rows, x0, y0, cell, keys: Int32Array.from(keys), at: Int32Array.from(at), xyz: Float64Array.from(xyz), run: Int16Array.from(run) } : null
}

/** 선분을 네모 안으로 자름 (옆 칸에서 잘라도 같은 점이 되게 처음 선분에서 바로). 밖이면 null */
function clip(a: P3, b: P3, x0: number, y0: number, x1: number, y1: number): [P3, P3] | null {
  let [t0, t1] = [0, 1]
  let [s0, s1] = [-1, -1]
  const side = [x0, x1, y0, y1]
  for (let k = 0; k < 4; k++) {
    const ax = k >> 1
    const v = side[k]
    const d = b[ax] - a[ax]
    const q = k & 1 ? v - a[ax] : a[ax] - v
    const p = k & 1 ? d : -d
    if (Math.abs(p) < 1e-12) {
      if (q < -1e-9) return null
      continue
    }
    const t = (v - a[ax]) / d
    if (p < 0) {
      if (t > t0) [t0, s0] = [t, k]
    } else if (t < t1) [t1, s1] = [t, k]
  }
  if (t0 > t1) return null
  const at = (t: number, s: number): P3 => {
    const q: P3 = t === 0 ? [...a] : t === 1 ? [...b] : [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
    if (s >= 0) q[s >> 1] = side[s]
    return q
  }
  return [at(t0, s0), at(t1, s1)]
}

/** 네모 칸(왼위·왼아래·오른아래·오른위)을 선분들이 변이 되게 삼각형으로 나눔 (반시계) */
export function splitCell(box: P3[], segs: [P3, P3][], pins: P3[] = []): [P3, P3, P3][] {
  const [x0, y1] = box[0]
  const [x1, y0] = box[2]
  const pts: P3[] = []
  const TOL = 1e-3
  const id = (q: P3): number => {
    for (let i = 0; i < pts.length; i++) if (Math.abs(pts[i][0] - q[0]) < TOL && Math.abs(pts[i][1] - q[1]) < TOL) return i
    pts.push(q)
    return pts.length - 1
  }
  box.forEach(id)
  // 서로 엇갈리는 선분은 만나는 점에서 끊음
  const cuts = segs.map((): number[] => [0, 1])
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) {
      const [[a, b], [c, d]] = [segs[i], segs[j]]
      const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]]
      const det = rx * sy - ry * sx
      if (Math.abs(det) < 1e-9) continue
      const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / det
      const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / det
      if (t < 0 || t > 1 || u < 0 || u > 1) continue
      cuts[i].push(t)
      cuts[j].push(u)
    }
  const want: [number, number][] = []
  segs.forEach(([a, b], i) => {
    const ts = cuts[i].sort((p, q) => p - q)
    const ids = ts.map((t) => id([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]))
    for (let k = 0; k + 1 < ids.length; k++) if (ids[k] !== ids[k + 1]) want.push([ids[k], ids[k + 1]])
  })
  pins.forEach((q) => {
    const i = id(q)
    pts[i] = [pts[i][0], pts[i][1], q[2]]
  })
  const n = pts.length
  // 테두리의 점은 테두리에 꼭 붙임
  const edge = pts.map(([x, y]) => (x - x0 < 1e-7 ? 1 : 0) | (x1 - x < 1e-7 ? 2 : 0) | (y - y0 < 1e-7 ? 4 : 0) | (y1 - y < 1e-7 ? 8 : 0))
  const D = (i: number, j: number) => Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1])
  const area = (i: number, j: number, k: number) => (pts[j][0] - pts[i][0]) * (pts[k][1] - pts[i][1]) - (pts[k][0] - pts[i][0]) * (pts[j][1] - pts[i][1])
  /** 짧은 것부터 이어 감: 이미 이은 변과 엇갈리거나 다른 점을 지나면 건너뜀 */
  const on: [number, number][] = []
  const has = new Uint8Array(n * n)
  const tie = (i: number, j: number) => {
    if (i === j || has[i * n + j]) return
    const L = D(i, j)
    for (let k = 0; k < n; k++) {
      if (k === i || k === j) continue
      // 선 위에 다른 점이 있으면 그 점에서 나눠 이음
      const s = ((pts[k][0] - pts[i][0]) * (pts[j][0] - pts[i][0]) + (pts[k][1] - pts[i][1]) * (pts[j][1] - pts[i][1])) / (L * L)
      if (s > 0 && s < 1 && Math.abs(area(i, j, k)) / L < 1e-6) return
    }
    for (const [a, b] of on) {
      if (a === i || a === j || b === i || b === j) continue
      const [p, q, r, s] = [area(i, j, a), area(i, j, b), area(a, b, i), area(a, b, j)]
      if (((p > 0 && q < 0) || (p < 0 && q > 0)) && ((r > 0 && s < 0) || (r < 0 && s > 0))) return
    }
    has[i * n + j] = has[j * n + i] = 1
    on.push([i, j])
  }
  // 테두리
  for (const [bit, ax] of [[1, 1], [2, 1], [4, 0], [8, 0]]) {
    const row = pts.map((_, i) => i).filter((i) => edge[i] & bit)
    row.sort((i, j) => pts[i][ax] - pts[j][ax])
    for (let k = 0; k + 1 < row.length; k++) tie(row[k], row[k + 1])
  }
  for (const [i, j] of want) tie(i, j)
  const rest: [number, number, number][] = []
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (!has[i * n + j] && !(edge[i] & edge[j])) rest.push([i, j, D(i, j)])
  rest.sort((p, q) => p[2] - q[2])
  for (const [i, j] of rest) tie(i, j)
  // 변마다 왼쪽에서 가장 작은 삼각형
  const out: [P3, P3, P3][] = []
  let sum = 0
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if (!has[i * n + j]) continue
      for (const [p, q] of [[i, j], [j, i]]) {
        let [best, k0] = [Infinity, -1]
        for (let k = 0; k < n; k++) {
          if (!has[p * n + k] || !has[q * n + k]) continue
          const s = area(p, q, k)
          if (s > 1e-10 && s < best) [best, k0] = [s, k]
        }
        // 세 변에서 한 번씩 만나므로 가장 작은 번호가 p일 때만
        if (k0 < 0 || p > q || p > k0) continue
        sum += best / 2
        out.push([pts[p], pts[q], pts[k0]])
      }
    }
  // 다 덮지 못했으면 (겹친 선 때문에) 선 없이 둘로
  if (Math.abs(sum - (x1 - x0) * (y1 - y0)) > 1e-4) return [[box[0], box[1], box[2]], [box[0], box[2], box[3]]]
  return out
}

/** 다시 나눈 칸 안이면 그 삼각형 위의 높이, 아니면 null */
export function patchZ(p: GroundPatch): (x: number, y: number) => number | null {
  const ix = new Int32Array(p.cols * p.rows).fill(-1)
  for (let i = 0; i < p.keys.length; i++) ix[p.keys[i]] = i
  const { xyz, at, cols, rows, x0, y0, cell } = p
  return (x, y) => {
    const c = Math.floor((x - x0) / cell)
    const r = Math.floor((y0 - y) / cell)
    if (c < 0 || r < 0 || c >= cols || r >= rows) return null
    const i = ix[r * cols + c]
    if (i < 0) return null
    let [best, z] = [-Infinity, 0]
    for (let k = at[i] * 9; k < at[i + 1] * 9; k += 9) {
      const [ax, ay, bx, by, cx, cy] = [xyz[k], xyz[k + 1], xyz[k + 3], xyz[k + 4], xyz[k + 6], xyz[k + 7]]
      const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
      const u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / det
      const v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / det
      const m = Math.min(u, v, 1 - u - v)
      if (m <= best) continue
      best = m
      z = xyz[k + 2] + u * (xyz[k + 5] - xyz[k + 2]) + v * (xyz[k + 8] - xyz[k + 2])
      if (m >= 0) break
    }
    return z
  }
}

/** 벽면 삼각형 꼭짓점마다 무늬 자리 (m): 가로 = 윗선을 따라간 거리, 세로 = 윗선에서 벽면을 타고 내려온 거리 — 굽은 벽에서도 돌이 이어지게 */
export function faceUv(w: WallRun, tris: ArrayLike<number>): number[] {
  const run = [0]
  for (let i = 1; i < w.top.length; i++) run.push(run[i - 1] + Math.hypot(w.top[i][0] - w.top[i - 1][0], w.top[i][1] - w.top[i - 1][1]))
  const out: number[] = []
  for (let k = 0; k < tris.length; k += 3) {
    let [d, u, z] = [Infinity, 0, 0]
    for (let i = 0; i + 1 < w.top.length; i++) {
      const s = toSeg(tris[k], tris[k + 1], w.top[i], w.top[i + 1])
      if (s.d < d) [d, u, z] = [s.d, lerp(run[i], run[i + 1], s.t), lerp(w.hi[i], w.hi[i + 1], s.t)]
    }
    out.push(u, -Math.hypot(d, z - tris[k + 2]))
  }
  return out
}

/** 벽 윗머리(갓돌·콘크리트 턱)의 두께와 땅 위로 올라온 높이 (m): 높은 벽일수록 두껍게 */
export function copingOf(sort: WallSort, h: number, paved: boolean): { th: number; lip: number } {
  if (sort === 'stone') return { th: Math.max(0.25, Math.min(0.5, 0.25 + 0.05 * h)), lip: paved ? 0.2 : 0.06 }
  return { th: Math.max(0.2, Math.min(0.5, 0.15 + 0.07 * h)), lip: paved ? 0.25 : 0.12 }
}

/** 벽 윗머리 삼각형 (제방은 없음). show = 그 구간을 그릴지, paved = 벽 바로 위가 인도·차도인지 (포장이 턱을 덮지 않게 더 높게) */
export function copingTris(w: WallRun, show: (x: number, y: number) => boolean, paved: (x: number, y: number) => boolean): number[] {
  const out: number[] = []
  if (w.sort === 'levee') return out
  const quad = (a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d)
  const hs = w.top.map((_, i) => w.hi[i] - w.lo[i])
  // 두께는 벽 하나에 하나 (가장 높은 데 기준)
  const { th } = copingOf(w.sort, Math.max(...hs), false)
  const near = w.top.map((q, i) => paved(q[0] + w.up[i][0] * 0.6, q[1] + w.up[i][1] * 0.6))
  const lip = w.top.map((_, i) => copingOf(w.sort, hs[i], near[i] || !!near[i - 1] || !!near[i + 1]).lip)
  const at = (i: number, d: number, v: number) => [w.top[i][0] + w.up[i][0] * d, w.top[i][1] + w.up[i][1] * d, v]
  const seen = w.top.slice(1).map((b, i) => show((w.top[i][0] + b[0]) / 2, (w.top[i][1] + b[1]) / 2))
  const SUNK = 0.15
  for (let i = 0; i + 1 < w.top.length; i++) {
    if (!seen[i]) continue
    const j = i + 1
    const [t0, t1] = [w.hi[i] + lip[i], w.hi[j] + lip[j]]
    quad(at(i, 0, w.hi[i]), at(j, 0, w.hi[j]), at(j, 0, t1), at(i, 0, t0))
    quad(at(i, 0, t0), at(j, 0, t1), at(j, th, t1), at(i, th, t0))
    quad(at(i, th, t0), at(j, th, t1), at(j, th, w.hi[j] - SUNK), at(i, th, w.hi[i] - SUNK))
    for (const [k, e] of [[i, i - 1], [j, j]]) if (!seen[e]) quad(at(k, 0, w.hi[k] - SUNK), at(k, th, w.hi[k] - SUNK), at(k, th, w.hi[k] + lip[k]), at(k, 0, w.hi[k] + lip[k]))
  }
  return out
}

/** 벽 선이 고리(대지 경계)를 지나는 자리에 점을 넣음 — 윗머리를 경계에서 꼭 맞게 끊게 (2026-12-24: 비운 대지 안으로 윗머리 끝이 떠 있었음) */
export function splitRunAt(w: WallRun, rings: XY[][]): WallRun {
  const add = w.top.slice(1).map((b, i) => {
    const a = w.top[i]
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    return rings
      .flatMap((r) =>
        r.flatMap((c, k) => {
          const e = r[(k + 1) % r.length]
          const [sx, sy] = [e[0] - c[0], e[1] - c[1]]
          const D = dx * sy - dy * sx
          if (Math.abs(D) < 1e-9) return []
          const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / D
          const s = ((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / D
          return s >= 0 && s <= 1 && t > 1e-4 && t < 1 - 1e-4 ? [t] : []
        }),
      )
      .sort((p, q) => p - q)
  })
  if (!add.some((l) => l.length)) return w
  const mix = <T,>(v: T[], f: (a: T, b: T, t: number) => T): T[] => v.flatMap((a, i) => [a, ...(add[i] ?? []).map((t) => f(a, v[i + 1], t))])
  const xy = (a: XY, b: XY, t: number): XY => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]
  const unit = (a: XY, b: XY, t: number): XY => {
    const q = xy(a, b, t)
    const L = Math.hypot(q[0], q[1]) || 1
    return [q[0] / L, q[1] / L]
  }
  return { ...w, top: mix(w.top, xy), foot: mix(w.foot, xy), hi: mix(w.hi, lerp), lo: mix(w.lo, lerp), up: mix(w.up, unit) }
}

/** 구간의 벽면 자리 (제방 비탈을 풀로 칠할 때) */
export function bandPoly(w: WallRun): XY[][] {
  // 구간마다 네모 하나 (골에서 뒤집힌 것은 뺌)
  const out: XY[][] = []
  for (let i = 0; i + 1 < w.top.length; i++) {
    const r: XY[] = [w.top[i], w.top[i + 1], w.foot[i + 1], w.foot[i]]
    let a = 0
    for (let k = 0; k < 4; k++) a += r[k][0] * r[(k + 1) % 4][1] - r[(k + 1) % 4][0] * r[k][1]
    if (Math.abs(a) > 1e-3) out.push(a > 0 ? r : r.reverse())
  }
  return out
}

/** 대지 경계가 지나는 칸 (실측 단이 선 대지에서는 그 칸의 땅을 건드리지 않음) */
export function cellsOnRings(t: ModelTerrain, rings: XY[][]): Set<number> {
  const out = new Set<number>()
  for (const r of rings)
    r.forEach((a, i) => {
      const b = r[(i + 1) % r.length]
      const n = Math.max(1, Math.ceil((Math.hypot(b[0] - a[0], b[1] - a[1]) / t.cell) * 8))
      for (let k = 0; k <= n; k++) {
        const [x, y] = [lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]
        const [c, w] = [Math.floor((x - t.x0) / t.cell), Math.floor((t.y0 - y) / t.cell)]
        if (c >= 0 && w >= 0 && c < t.cols && w < t.rows) out.add(w * t.cols + c)
      }
    })
  return out
}

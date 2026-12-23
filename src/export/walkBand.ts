// 인도 (2026-12-23 사용자 지적: 인도가 차도를 넘고, 다리에서 난간과 벌어짐).
// ① 1:1,000 보도 선은 가운데가 아니라 '차도 쪽 연석선'이고, 인도는 거기서 바깥으로 폭만큼.
//    광주 여섯 곳에서 잼: 선 ↔ 정밀도로지도 난간·연석 가운데값 4~13cm, 선 → 도로경계 바깥 변 거리 - 적힌 폭 = 가운데값 5cm.
//    예전엔 가운데로 보고 양쪽으로 넓혀 폭의 절반이 차도로 넘어갔음. 폭이 빈 선은 인도 안의 구분선(자전거·보행).
// ② 1:5,000 보도 면은 차도 쪽 변이 1.5~2.5m 어긋남 → 연석 자리(정밀도로지도 길가 차선·난간·연석 → 없으면 1:1,000 연석선)에 맞춤.
// ③ 다리에서는 난간까지.

import type { Poly, XY } from './siteModel'
import { densifyLine } from './streetDetail'

type OnFn = (x: number, y: number) => boolean

/** 연석선: 인도가 늘 왼쪽 */
export interface Kerb {
  pts: XY[]
  /** 인도 폭 (m, 1:1,000에 적힌 것) */
  w?: number
}

const dist = (a: XY, b: XY) => Math.hypot(b[0] - a[0], b[1] - a[1])
const lengthOf = (l: XY[]) => l.reduce((s, p, i) => (i ? s + dist(l[i - 1], p) : 0), 0)
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]

/** 곧은 데의 점을 뺌 (어긋남 2cm까지) — 면 겹침 계산이 빨라짐 */
export function slim(p: XY[]): XY[] {
  if (p.length < 3) return p
  const keep = new Set([0, p.length - 1])
  const todo: [number, number][] = [[0, p.length - 1]]
  while (todo.length) {
    const [i, j] = todo.pop()!
    const [vx, vy] = [p[j][0] - p[i][0], p[j][1] - p[i][1]]
    const q = vx * vx + vy * vy
    let far = 0.02
    let at = -1
    for (let k = i + 1; k < j; k++) {
      const [wx, wy] = [p[k][0] - p[i][0], p[k][1] - p[i][1]]
      const t = q ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / q)) : 0
      const d = Math.hypot(wx - vx * t, wy - vy * t)
      if (d > far) [far, at] = [d, k]
    }
    if (at < 0) continue
    keep.add(at)
    todo.push([i, at], [at, j])
  }
  return p.filter((_, i) => keep.has(i))
}

/** 점마다 왼쪽을 보는 단위 벡터 (앞뒤 토막의 평균) */
function lefts(p: XY[]): XY[] {
  return p.map((_, i) => {
    const a = p[Math.max(0, i - 1)]
    const b = p[Math.min(p.length - 1, i + 1)]
    const L = dist(a, b) || 1
    return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]
  })
}

/** 선분을 칸(10m)에 담아 가까운 것만 봄 */
export class Segs {
  private cells = new Map<string, { a: XY; b: XY; u: XY; id: number }[]>()
  add(l: XY[], id: number) {
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1], l[i]]
      const L = dist(a, b)
      if (L < 0.01) continue
      const s = { a, b, u: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] as XY, id }
      for (let c = Math.floor(Math.min(a[0], b[0]) / 10); c <= Math.floor(Math.max(a[0], b[0]) / 10); c++)
        for (let r = Math.floor(Math.min(a[1], b[1]) / 10); r <= Math.floor(Math.max(a[1], b[1]) / 10); r++) {
          const k = `${c},${r}`
          const v = this.cells.get(k)
          if (v) v.push(s)
          else this.cells.set(k, [s])
        }
    }
  }
  /** 점에서 방향 n으로 그은 선(lo~hi m)이 만나는 선분들의 자리. along을 주면 그 방향과 나란한 것만 */
  cross(p: XY, n: XY, lo: number, hi: number, along?: XY): { t: number; id: number }[] {
    const [x0, x1] = [p[0] + n[0] * lo, p[0] + n[0] * hi]
    const [y0, y1] = [p[1] + n[1] * lo, p[1] + n[1] * hi]
    const out: { t: number; id: number }[] = []
    const seen = new Set<unknown>()
    for (let c = Math.floor(Math.min(x0, x1) / 10); c <= Math.floor(Math.max(x0, x1) / 10); c++)
      for (let r = Math.floor(Math.min(y0, y1) / 10); r <= Math.floor(Math.max(y0, y1) / 10); r++)
        for (const s of this.cells.get(`${c},${r}`) ?? []) {
          if (seen.has(s)) continue
          seen.add(s)
          if (along && Math.abs(s.u[0] * along[0] + s.u[1] * along[1]) < 0.94) continue
          const [vx, vy] = [s.b[0] - s.a[0], s.b[1] - s.a[1]]
          const det = n[0] * vy - n[1] * vx
          if (Math.abs(det) < 1e-9) continue
          const [wx, wy] = [s.a[0] - p[0], s.a[1] - p[1]]
          const t = (wx * vy - wy * vx) / det
          const q = (wx * n[1] - wy * n[0]) / det
          // 꼭짓점을 지날 때 두 번 세지 않게 한쪽 끝만
          if (q >= 0 && q < 1 && t >= lo && t <= hi) out.push({ t, id: s.id })
        }
    return out
  }
}

/** 점이 면들 안인지: 변을 5m 높이 줄마다 나눠 담아 그 줄의 변만 봄 (온 동네 도로 면을 매번 훑으면 반경 1km에서 17초) */
export function insideOf(polys: Poly[]): OnFn {
  const rows = new Map<number, Map<number, number[]>>()
  polys.forEach((p, id) => {
    for (const r of [p.outer, ...p.holes])
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [a, b] = [r[i], r[j]]
        if (a[1] === b[1]) continue
        for (let k = Math.floor(Math.min(a[1], b[1]) / 5); k <= Math.floor(Math.max(a[1], b[1]) / 5); k++) {
          const row = rows.get(k) ?? new Map<number, number[]>()
          if (!row.size) rows.set(k, row)
          const e = row.get(id)
          if (e) e.push(a[0], a[1], b[0], b[1])
          else row.set(id, [a[0], a[1], b[0], b[1]])
        }
      }
  })
  return (x, y) => {
    const row = rows.get(Math.floor(y / 5))
    if (!row) return false
    for (const e of row.values()) {
      let c = false
      for (let i = 0; i < e.length; i += 4) if (e[i + 1] > y !== e[i + 3] > y && x < ((e[i + 2] - e[i]) * (y - e[i + 1])) / (e[i + 3] - e[i + 1]) + e[i]) c = !c
      if (c) return true
    }
    return false
  }
}

/** 한쪽으로 도로 면이 이어지는 길이 (25m까지) */
function runOf(on: OnFn, p: XY, n: XY): number {
  const at = (t: number) => on(p[0] + n[0] * t, p[1] + n[1] * t)
  if (!at(0.3) && !at(0.8)) return 0
  let t = 0.8
  while (t < 25 && at(t)) t += 0.5
  // 끝을 5cm까지 좁힘
  let [a, b] = [Math.max(0, t - 0.5), t]
  if (t < 25) while (b - a > 0.05) at((a + b) / 2) ? (a = (a + b) / 2) : (b = (a + b) / 2)
  return b
}

/**
 * 연석선의 어느 쪽이 인도인지 (1 왼쪽, -1 오른쪽, 0 모름).
 * 도로경계는 인도까지 담으므로, 바깥 변까지의 거리가 적힌 폭에 가까운 쪽이 인도.
 */
export function walkSide(pts: XY[], w: number, on: OnFn): 1 | -1 | 0 {
  const p = densifyLine(pts, 2)
  if (p.length < 2) return 0
  const n = lefts(p)
  let [l, r, all] = [0, 0, 0]
  p.forEach((q, i) => {
    const a = runOf(on, q, n[i])
    const b = runOf(on, q, [-n[i][0], -n[i][1]])
    if (!a && !b) return
    all++
    const [ea, eb] = [Math.abs(a - w), Math.abs(b - w)]
    if (ea < eb - 0.3) l++
    else if (eb < ea - 0.3) r++
  })
  if (all < p.length * 0.3 || Math.max(l, r) < 1.5 * Math.min(l, r) + 1) return 0
  return l > r ? 1 : -1
}

/** 진입로에서 뒤로(왼쪽으로) 꺾여 들어간 꼬리: 꼬리가 시작하는 꼭짓점 번호 */
function tailAt(p: XY[], w: number): number {
  let len = 0
  let at = p.length - 1
  const head = (i: number) => Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0])
  for (let k = p.length - 2; k >= 1; k--) {
    len += dist(p[k], p[k + 1])
    if (len > 1.6 * w + 2) break
    const base = head(k - 1)
    const turn = (i: number) => {
      const d = head(i) - base
      return Math.atan2(Math.sin(d), Math.cos(d))
    }
    if (turn(p.length - 2) > 0.85 && Array.from({ length: p.length - 1 - k }, (_, j) => turn(k + j)).every((t) => t > 0.15)) at = k
  }
  return at
}

/** 진입로 꼬리를 뺀 몸통 (차도를 따라가는 부분) */
function trunk(k: Kerb): XY[] {
  const w = k.w ?? 2
  const back = tailAt(k.pts, w)
  // 거꾸로 걸으면 왼쪽이 오른쪽이 되므로 좌우를 뒤집어 같은 함수로
  const front = k.pts.length - 1 - tailAt([...k.pts].reverse().map(([x, y]): XY => [-x, y]), w)
  return front < back ? k.pts.slice(front, back + 1) : k.pts
}

const toLine = (x: number, y: number, l: XY[]) => {
  let d = Infinity
  for (let i = 1; i < l.length; i++) {
    const [a, b] = [l[i - 1], l[i]]
    const [vx, vy] = [b[0] - a[0], b[1] - a[1]]
    const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy || 1)))
    d = Math.min(d, Math.hypot(x - a[0] - vx * t, y - a[1] - vy * t))
  }
  return d
}

/**
 * 연석선에서 바깥(왼쪽)으로 폭만큼의 인도 면. 도로경계·다리 가장자리가 폭과 거의 같은 자리면 거기까지 (뒤에 도로 띠나 난간 앞 틈이 남지 않게).
 */
export function walkBand(k: Kerb, on: OnFn, onDeck: OnFn = () => false): Poly | null {
  const w = k.w ?? 2
  const main = densifyLine(trunk(k), 2)
  if (main.length < 2) return null
  const n = lefts(main)
  const run = main.map((p, i) => {
    const r = runOf(on, p, n[i])
    // 다리와 끝(모퉁이·진입로로 돌아 들어가는 데)에서는 적힌 폭보다 좁아도 도로경계까지만
    const end = Math.min(i, main.length - 1 - i) * 2 < w + 2
    const tight = r > 0.8 && r < w && (end || onDeck(p[0] + n[i][0] * (r - 0.3), p[1] + n[i][1] * (r - 0.3)))
    return tight || (r > 0 && Math.abs(r - w) <= Math.max(0.8, 0.35 * w)) ? r : w
  })
  const reach = run.map((_, i) => median(run.slice(Math.max(0, i - 2), i + 3)))
  // 안쪽으로 굽은 데서 꼬인 점은 뺌
  const outer = main.map((p, i): XY => [p[0] + n[i][0] * reach[i], p[1] + n[i][1] * reach[i]]).filter((q, i) => toLine(q[0], q[1], main) > reach[i] * 0.93)
  if (!outer.length) return null
  const ring = [...k.pts, ...slim(outer.reverse())].filter((q, i, v) => dist(q, v[(i + v.length - 1) % v.length]) > 0.02)
  let a = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  if (ring.length < 3 || Math.abs(a) < 1) return null
  return { outer: a > 0 ? ring : ring.reverse(), holes: [] }
}

/** 보도 선들을 연석선(인도가 왼쪽)과 나머지로. centre = 예전처럼 가운데 선으로 쓸 것 (연석선은 폭의 절반만큼 옮김) */
export function readWalkLines(lines: { pts: XY[]; width: number | null }[], on: OnFn): { kerbs: Kerb[]; loose: { pts: XY[]; w: number }[]; centre: { pts: XY[]; w: number }[] } {
  const kerbs: Kerb[] = []
  const loose: { pts: XY[]; w: number }[] = []
  const bare: XY[][] = []
  for (const { pts, width } of lines) {
    if (pts.length < 2) continue
    if (!width || width <= 0.5 || width >= 15) {
      bare.push(pts)
      continue
    }
    const side = walkSide(pts, width, on)
    if (side) kerbs.push({ pts: side > 0 ? pts : [...pts].reverse(), w: width })
    else loose.push({ pts, w: width })
  }
  const segs = new Segs()
  kerbs.forEach((k, i) => segs.add(k.pts, i))
  // 폭이 빈 선: 인도 안의 구분선이면 버리고, 따로 있는 길이면 2m 띠
  for (const pts of bare) {
    const p = densifyLine(pts, 2)
    const n = lefts(p)
    const inside = p.filter((q, i) => [n[i], [-n[i][0], -n[i][1]] as XY].some((v) => segs.cross(q, v, 0, 15).some(({ t, id }) => t < kerbs[id].w! + 0.5))).length
    if (inside < p.length * 0.6) loose.push({ pts, w: 2 })
  }
  const centre = kerbs.map((k) => {
    const n = lefts(k.pts)
    return { pts: k.pts.map((p, i): XY => [p[0] + (n[i][0] * k.w!) / 2, p[1] + (n[i][1] * k.w!) / 2]), w: k.w! }
  })
  return { kerbs, loose, centre: [...centre, ...loose] }
}

/** 길가 차선 가운데 ↔ 연석 (m) — 잰 값의 가운데 */
const GUTTER = 0.55

/**
 * 정밀도로지도에서 연석 자리: 길가 차선(505 길가장자리·515 주정차금지)의 바깥, 난간·연석이 2.2m 안에 나란하면 그 자리.
 * 바깥 = 다른 차선이 없는 쪽.
 */
export function kerbsOfHd(lanes: { pts: XY[]; kind: string }[], hard: XY[][]): Kerb[] {
  const all = new Segs()
  lanes.forEach((l, i) => {
    if (!/^(530|525|531)/.test(l.kind)) all.add(l.pts, i)
  })
  const wall = new Segs()
  hard.forEach((l, i) => wall.add(l, i))
  const out: Kerb[] = []
  lanes.forEach((l, id) => {
    if (!/^(505|515)/.test(l.kind)) return
    const p = densifyLine(l.pts, 2)
    if (p.length < 2) return
    const n = lefts(p)
    const near = p.map((q, i) => {
      const u: XY = [n[i][1], -n[i][0]]
      const hits = all.cross(q, n[i], -7, 7, u).filter((h) => h.id !== id && Math.abs(h.t) > 1.2)
      return { l: hits.some((h) => h.t > 0), r: hits.some((h) => h.t < 0) }
    })
    // 바깥이 어느 쪽인지는 선 전체로 정함
    const left = near.filter((q) => q.r && !q.l).length
    const right = near.filter((q) => q.l && !q.r).length
    if (Math.max(left, right) < 2 * Math.min(left, right) + 2) return
    const s = left > right ? 1 : -1
    const off = p.map((q, i) => {
      const v: XY = [n[i][0] * s, n[i][1] * s]
      const h = wall.cross(q, v, 0.05, 2.2, [v[1], -v[0]]).map((c) => c.t)
      return h.length ? Math.min(...h) : null
    })
    // 난간이 끊긴 자리는 앞뒤 난간 자리로, 아예 없으면 차선에서 0.55m
    const seen = off.filter((v): v is number => v !== null)
    const usual = seen.length > 2 ? median(seen) : GUTTER
    const reach = off.map((v) => v ?? usual)
    const even = reach.map((_, i) => median(reach.slice(Math.max(0, i - 2), i + 3)))
    let cur: XY[] = []
    const flush = () => {
      if (cur.length > 2) out.push({ pts: s > 0 ? cur : cur.reverse() })
      cur = []
    }
    p.forEach((q, i) => {
      // 바깥에 다른 차선이 있는 자리(갈라지는 길)는 연석이 아님
      if (s > 0 ? near[i].l : near[i].r) return flush()
      cur.push([q[0] + n[i][0] * s * even[i], q[1] + n[i][1] * s * even[i]])
    })
    flush()
  })
  return joinKerbs(out)
}

/** 횡단보도·정지선에서 끊긴 연석선을 곧게 이음 (14m 안, 방향 25° 안, 옆으로 1.5m 안) */
export function joinKerbs(ks: Kerb[]): Kerb[] {
  const list = ks.map((k) => ({ ...k }))
  const dir = (p: XY[], end: boolean): XY => {
    const [a, b] = end ? [p[Math.max(0, p.length - 4)], p[p.length - 1]] : [p[0], p[Math.min(p.length - 1, 3)]]
    const L = dist(a, b) || 1
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
  }
  for (;;) {
    let best: { i: number; j: number; d: number } | null = null
    for (let i = 0; i < list.length; i++) {
      const a = list[i].pts[list[i].pts.length - 1]
      for (let j = 0; j < list.length; j++) {
        if (i === j) continue
        const b = list[j].pts[0]
        const d = dist(a, b)
        if (d > 14 || (best && d >= best.d)) continue
        const u = dir(list[i].pts, true)
        const v = dir(list[j].pts, false)
        if (u[0] * v[0] + u[1] * v[1] < 0.9) continue
        const fwd = (b[0] - a[0]) * u[0] + (b[1] - a[1]) * u[1]
        const side = Math.abs(-(b[0] - a[0]) * u[1] + (b[1] - a[1]) * u[0])
        if (fwd < -1 || side > 1.5) continue
        best = { i, j, d }
      }
    }
    if (!best) return list
    const [a, b] = [list[best.i], list[best.j]]
    a.pts = [...a.pts, ...b.pts.slice(best.d < 0.5 ? 1 : 0)]
    list.splice(best.j, 1)
  }
}

/** 두 번째 연석선에서 첫 번째(더 믿는 것)가 5m 안에 나란한 자리는 뺌 */
export function restKerbs(first: Kerb[], second: Kerb[]): Kerb[] {
  if (!first.length) return second.map((k) => ({ ...k, pts: k.w ? trunk(k) : k.pts }))
  const segs = new Segs()
  first.forEach((k, i) => segs.add(k.pts, i))
  return second.flatMap((k) => {
    const p = densifyLine(k.w ? trunk(k) : k.pts, 2)
    const n = lefts(p)
    const out: Kerb[] = []
    let cur: XY[] = []
    const flush = () => {
      if (lengthOf(cur) > 3) out.push({ ...k, pts: cur })
      cur = []
    }
    // 진입로에서 꺾여 들어간 꼬리는 차도 가장자리가 아님
    p.forEach((q, i) => {
      if (segs.cross(q, n[i], -5, 5, [n[i][1], -n[i][0]]).length) flush()
      else cur.push(q)
    })
    flush()
    return out
  })
}

const LO = -6
const HI = 8

/** 선의 법선(왼쪽 +) 위에서 인도가 놓인 구간들 (LO~HI m) */
function spansOf(walks: Poly[]): (p: XY, n: XY) => [number, number][] {
  const segs = new Segs()
  const box = walks.map((p) => {
    const b = [Infinity, Infinity, -Infinity, -Infinity]
    for (const [x, y] of p.outer) {
      b[0] = Math.min(b[0], x)
      b[1] = Math.min(b[1], y)
      b[2] = Math.max(b[2], x)
      b[3] = Math.max(b[3], y)
    }
    return b
  })
  walks.forEach((p, i) => [p.outer, ...p.holes].forEach((r) => segs.add([...r, r[0]], i)))
  const has = (x: number, y: number, p: Poly) => {
    let c = false
    for (const r of [p.outer, ...p.holes]) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c
    return c
  }
  return (p, n) => {
    const by = new Map<number, number[]>()
    for (const { t, id } of segs.cross(p, n, LO, HI)) by.set(id, [...(by.get(id) ?? []), t])
    const [x, y] = [p[0] + n[0] * LO, p[1] + n[1] * LO]
    const iv: [number, number][] = []
    walks.forEach((w, id) => {
      const b = box[id]
      const ts = by.get(id)
      const start = x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && has(x, y, w)
      if (!ts && !start) return
      const cuts = [...(start ? [LO] : []), ...(ts ?? []).sort((a, c) => a - c)]
      for (let i = 0; i < cuts.length; i += 2) iv.push([cuts[i], cuts[i + 1] ?? HI])
    })
    iv.sort((a, c) => a[0] - c[0])
    const out: [number, number][] = []
    for (const [s, e] of iv) {
      const last = out[out.length - 1]
      if (last && s <= last[1] + 0.1) last[1] = Math.max(last[1], e)
      else out.push([s, e])
    }
    return out
  }
}

/** 연석선마다 걸어가며: 인도가 차도 쪽으로 넘은 자리(cut)와 연석까지 모자란 자리(fill, reach m까지) */
export function kerbFix(walks: Poly[], kerbs: Kerb[], reach = 2.5, onDeck: OnFn = () => false): { cut: Poly[]; fill: Poly[] } {
  const spans = spansOf(walks)
  /** 그 자리 인도의 [차도 쪽 끝, 바깥 끝] — 없거나 광장처럼 넓으면 null */
  const spot = (p: XY, n: XY): [number, number] | null => {
    let best: [number, number] | null = null
    let score = 0
    for (const s of spans(p, n)) {
      const o = Math.min(s[1], 3) - Math.max(s[0], -4.5)
      if (o > score) [best, score] = [s, o]
    }
    return best && best[0] > LO + 0.05 ? best : null
  }
  const cut: Poly[] = []
  const fill: Poly[] = []
  const strips = (p: XY[], n: XY[], from: (number | null)[], to: (number | null)[], out: Poly[]) => {
    for (let i = 0; i < p.length; ) {
      if (from[i] === null) {
        i++
        continue
      }
      let j = i
      while (j + 1 < p.length && from[j + 1] !== null) j++
      if (j > i) {
        const at = (k: number, t: number): XY => [p[k][0] + n[k][0] * t, p[k][1] + n[k][1] * t]
        const ids = Array.from({ length: j - i + 1 }, (_, k) => i + k)
        out.push({ outer: [...slim(ids.map((k) => at(k, from[k]!))), ...slim(ids.reverse().map((k) => at(k, to[k]!)))], holes: [] })
      }
      i = j + 1
    }
  }
  for (const k of kerbs) {
    const body = densifyLine(k.pts, 1)
    if (body.length < 3) continue
    // 끝에서는 6m에 걸쳐 원래 변으로 서서히 이어 줌
    const T = 6
    const ext = (a: XY, b: XY) => {
      const L = dist(a, b) || 1
      return Array.from({ length: T }, (_, i): XY => [b[0] + ((b[0] - a[0]) / L) * (i + 1), b[1] + ((b[1] - a[1]) / L) * (i + 1)])
    }
    const p = [...ext(body[Math.min(3, body.length - 1)], body[0]).reverse(), ...body, ...ext(body[Math.max(0, body.length - 4)], body[body.length - 1])]
    const n = lefts(p)
    const fade = p.map((_, i) => (i < T ? (T - i) / T : i >= p.length - T ? (i - (p.length - T) + 1) / T : 0))
    const off = new Set<number>()
    const at = p.map((q, i) => {
      const s = spot(q, n[i])
      if (!s || !onDeck(q[0] - n[i][0] * 1.5, q[1] - n[i][1] * 1.5)) return s
      // 다리: 연석 바깥에 상판이 거의 없으면 두 지도의 다리가 어긋난 곳 — 그대로 둠
      const room = runOf(onDeck, q, n[i])
      if (room >= Math.min(1.5, s[1] - s[0]) - 0.2) return [s[0], Math.min(s[1], room)] as [number, number]
      off.add(i)
      return null
    })
    // 그대로 둔 다리로 이어지는 데서도 서서히
    if (off.size)
      for (let i = 0; i < p.length; i++)
        for (let t = 1; t <= T; t++) if (off.has(i - t) || off.has(i + t)) fade[i] = Math.max(fade[i], (T + 1 - t) / (T + 1))
    // 넘은 만큼을 이웃까지 봐서 넉넉히
    const over = at.map((s, i) => (s && s[0] < -0.08 ? Math.min(...[i - 1, i, i + 1].map((j) => at[j]?.[0] ?? 0)) - 0.25 : null))
    strips(p, n, over, over.map((v, i) => (v === null ? null : v * fade[i])), cut)
    // 끊기는 데서는 4m에 걸쳐 원래 변으로 (턱이 지지 않게)
    const ease = (v: (number | null)[]) =>
      v.map((_, i) => {
        let q = 0
        while (q < 4 && v[i - q - 1] != null && v[i + q + 1] != null) q++
        return q / 4
      })
    const gap = at.map((s, i) => (s && s[0] > 0.08 && s[0] <= reach && !fade[i] ? s[0] : null))
    const g = ease(gap)
    strips(p, n, gap.map((v, i) => (v === null ? null : v * (1 - g[i]))), gap.map((v) => (v === null ? null : v + 0.1)), fill)
    // 차도 쪽으로 밀려 있던 인도: 잘라 낸 만큼 바깥으로 (적힌 폭이나 원래 폭, 3m까지, 다리에서는 상판까지)
    const short = at.map((s, i) => {
      if (!s || s[0] >= -0.08 || fade[i]) return null
      const keep = Math.min(3, k.w ?? s[1] - s[0], s[1] - s[0])
      return s[1] < keep - 0.3 ? keep : null
    })
    const thin = short.map((v, i) => {
      if (!at[i] || fade[i] || at[i]![0] >= -0.08) return null
      const near = short.slice(Math.max(0, i - 3), i + 4).filter((q): q is number => q !== null)
      return near.length > 3 || (v !== null && near.length > 2) ? median(near) : null
    })
    const h = ease(thin)
    strips(p, n, thin.map((v) => (v === null ? null : 0)), thin.map((v, i) => {
      if (v === null) return null
      const e = Math.max(0, at[i]![1])
      const room = onDeck(...p[i]) ? runOf(onDeck, p[i], n[i]) : Infinity
      return Math.max(e, Math.min(room, e + (v - e) * h[i])) + 0.02
    }), fill)
  }
  const ccw = (q: Poly): Poly => {
    let a = 0
    for (let i = 0, j = q.outer.length - 1; i < q.outer.length; j = i++) a += q.outer[j][0] * q.outer[i][1] - q.outer[i][0] * q.outer[j][1]
    return a > 0 ? q : { outer: [...q.outer].reverse(), holes: [] }
  }
  return { cut: cut.map(ccw), fill: fill.map(ccw) }
}

/**
 * 새 지도(1:5,000)에 빠진 인도: 1:1,000 연석선 둘레에 인도가 전혀 없고, 도로경계 바깥 변이 적힌 폭보다 멀지 않은 곳만.
 * (인도나 도로경계가 더 뒤에 있으면 그사이 도로가 넓어진 것이라 넣지 않음)
 */
export function missingBands(walks: Poly[], olds: Kerb[], on: OnFn, onDeck: OnFn): Poly[] {
  const spans = spansOf(walks)
  return olds.flatMap((k) => {
    const w = k.w ?? 2
    const p = densifyLine(trunk(k), 2)
    if (p.length < 3) return []
    const n = lefts(p)
    const ok = p.map((q, i) => {
      if (spans(q, n[i]).some(([a, b]) => b > -4.5 && a < Math.max(w + 2, 6))) return false
      return runOf(on, q, n[i]) <= w + Math.max(0.8, 0.35 * w)
    })
    // 한두 점 빠진 것은 이음
    const fine = ok.map((v, i) => v || (!!(ok[i - 1] || ok[i - 2]) && !!(ok[i + 1] || ok[i + 2])))
    const out: Poly[] = []
    for (let i = 0; i < p.length; ) {
      if (!fine[i]) {
        i++
        continue
      }
      let j = i
      while (j + 1 < p.length && fine[j + 1]) j++
      const part = p.slice(i, j + 1)
      if (lengthOf(part) > 8) {
        const b = walkBand({ pts: part, w }, on, onDeck)
        if (b) out.push(b)
      }
      i = j + 1
    }
    return out
  })
}

/** 다리: 인도와 난간(상판 변) 사이에 남은 도로 띠(3.5m까지)를 인도로 */
export function deckGaps(walks: Poly[], edges: [XY, XY][]): Poly[] {
  // 상판 고리는 반시계라 안쪽이 왼쪽 → 변을 연석선처럼 두면 인도가 왼쪽
  const segs = edges.filter(([a, b]) => dist(a, b) > 1).map(([a, b]): Kerb => ({ pts: [a, b] }))
  return kerbFix(walks, segs, 3.5).fill
}

/**
 * 다리 난간 밖으로 삐져나온 실 같은 인도를 잘라 낼 띠: 난간 바깥 0.9m 안에서 끝나는 곳만 (땅 인도가 난간 곁으로 이어지면 그대로).
 * inner 는 난간 옆면과 같은 자리에 겹쳐 얼룩지지 않게 안쪽으로 6cm 물리는 띠.
 */
export function deckTrim(ground: Poly[], edges: [XY, XY][]): { outer: Poly[]; inner: Poly[] } {
  const on = insideOf(ground)
  const outer: Poly[] = []
  const inner: Poly[] = []
  for (const [a, b] of edges) {
    const L = dist(a, b)
    if (L < 0.5) continue
    const [ux, uy] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
    // 상판 고리는 반시계 → 바깥은 오른쪽 (uy, -ux)
    const at = (t: number, o: number): XY => [a[0] + ux * t + uy * o, a[1] + uy * t - ux * o]
    const quad = (s: number, e: number, i: number, o: number): Poly => ({ outer: [at(s, i), at(s, o), at(e, o), at(e, i)], holes: [] })
    inner.push(quad(0, L, -0.06, 0.02))
    const n = Math.max(1, Math.round(L))
    let from: number | null = null
    for (let i = 0; i <= n; i++) {
      const thin = i < n && !on(...at(((i + 0.5) * L) / n, 0.9))
      if (thin && from === null) from = i
      if (!thin && from !== null) {
        outer.push(quad((from * L) / n - 0.02, (i * L) / n + 0.02, -0.02, 0.9))
        from = null
      }
    }
  }
  return { outer, inner }
}

// 내 대지의 땅을 주변 지형에서 떼어 냄 (2026-12-23 사용자: "내 대지는 편집하기 편하게 분리해주면 좋겠어",
// "내 필지 가장 낮은 레벨에 맞춰서 플랫하게 만드는 옵션도").
//  - 지형 면을 대지 경계선에서 정확히 잘라 구멍을 내고, 대지는 밑면·옆면까지 막힌 덩어리로 따로 둠
//  - 평평하게: 주변 땅과 맞닿은 경계에서 가장 낮은 곳을 높이 0으로 삼아(siteModel) 고르게 하고, 더 낮은 안쪽은 메우고, 더 높은 주변 땅과는 수직 벽으로 이음

import earcut from 'earcut'
import { inPoly, type Poly, type XY } from './deckLevels'
import type { GroundPatch } from './wallGround'

/** 덩어리 두께: 가장 낮은 땅에서 아래로 (m) */
export const SITE_DEPTH = 1

export interface SiteGround {
  flat: boolean
  /** 덩어리 밑면 높이 (모형 높이) */
  bottom: number
  /** 대지 경계 (바깥 고리는 반시계, 구멍은 시계 방향) */
  polys: Poly[]
  /** 윗면 삼각형 (평평하면 높이 0) */
  top: number[]
  /** 옆면·밑면 삼각형 */
  side: number[]
  /** 지형 면에서 뺄 삼각형 — 칸(행 × 열 수 + 열)마다 1 = 남서쪽, 2 = 북동쪽 */
  skip: Uint8Array
  /** 경계에 걸린 지형 삼각형의 대지 밖 조각 */
  rim: number[]
  /** 평평한 대지를 둘러싼 벽 (잘린 주변 땅 ~ 대지 바닥) */
  wall: number[]
  /** 경계에 걸린 석축·옹벽 벽면의 대지 밖 조각 (구간 번호 → 삼각형) */
  rimFace?: Map<number, number[]>
  /** 대지 안 석축·옹벽 벽면 (평평하게 하면 없음) */
  ownFace?: Map<number, number[]>
}

/** 안쪽·바깥쪽 면: 지형과 같은 칸의 높이와, 같은 보간의 높이 함수 */
export interface SiteStep {
  inner: Float32Array
  outer: Float32Array
  zIn: (x: number, y: number) => number
  zOut: (x: number, y: number) => number
}

interface Grid {
  cols: number
  rows: number
  x0: number
  y0: number
  cell: number
  z: Float32Array
}

const EPS = 1e-7
const area2 = (r: XY[]) => r.reduce((s, q, k) => s + q[0] * r[(k + 1) % r.length][1] - q[1] * r[(k + 1) % r.length][0], 0)

/** 고리 방향을 고르게, 겹친 점은 하나로, 곧은 변 가운데 점(0.1mm 안)은 뺌 (삼각형 나누기가 건너뛰어 틈이 생김) */
function tidy(p: Poly): Poly | null {
  const ring = (r: XY[], ccw: boolean): XY[] => {
    const o = r.filter((q, i) => {
      const b = r[(i + 1) % r.length]
      return Math.hypot(b[0] - q[0], b[1] - q[1]) > 1e-4
    })
    for (let i = 0; i < o.length && o.length > 3; ) {
      const [a, b] = [o[(i + o.length - 1) % o.length], o[(i + 1) % o.length]]
      const L = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (Math.abs((b[0] - a[0]) * (o[i][1] - a[1]) - (b[1] - a[1]) * (o[i][0] - a[0])) < 1e-4 * L) o.splice(i, 1)
      else i++
    }
    return area2(o) > 0 === ccw ? o : [...o].reverse()
  }
  const outer = ring(p.outer, true)
  return outer.length < 3 ? null : { outer, holes: p.holes.map((h) => ring(h, false)).filter((h) => h.length > 2) }
}

/** 고리를 안쪽으로 d만큼 (아주 조금일 때만 — 모서리를 이등분선으로 옮김) */
export function insetPoly(p: Poly, d: number): Poly {
  const move = (r: XY[]): XY[] =>
    r.map((q, i) => {
      const a = r[(i + r.length - 1) % r.length]
      const b = r[(i + 1) % r.length]
      const [l1, l2] = [Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, Math.hypot(b[0] - q[0], b[1] - q[1]) || 1]
      // 진행 방향의 왼쪽 = 안쪽
      const [n1, n2]: XY[] = [
        [-(q[1] - a[1]) / l1, (q[0] - a[0]) / l1],
        [-(b[1] - q[1]) / l2, (b[0] - q[0]) / l2],
      ]
      const k = d / Math.max(0.3, 1 + n1[0] * n2[0] + n1[1] * n2[1])
      return [q[0] + (n1[0] + n2[0]) * k, q[1] + (n1[1] + n2[1]) * k]
    })
  return { outer: move(p.outer), holes: p.holes.map(move) }
}

/** 다시 나눈 칸의 삼각형 (칸 번호 → x,y,z 셋씩) */
type Bent = Map<number, { v: [number, number, number][]; run: number }[]>
function bentCells(p: GroundPatch | null | undefined): Bent {
  const out: Bent = new Map()
  p?.keys.forEach((key, i) => {
    const o: { v: [number, number, number][]; run: number }[] = []
    for (let n = p.at[i]; n < p.at[i + 1]; n++) o.push({ v: [0, 3, 6].map((k): [number, number, number] => [p.xyz[n * 9 + k], p.xyz[n * 9 + k + 1], p.xyz[n * 9 + k + 2]]), run: p.run[n] })
    out.set(key, o)
  })
  return out
}

/** 고리의 변마다, 지형 칸·대각선(다시 나눈 칸은 그 삼각형)과 만나는 곳에서 끊은 점들 (벽 윗선이 잘린 땅과 꼭 맞게) */
function onGrid(t: Grid, r: XY[], bent: Bent = new Map()): XY[][] {
  return r.map((a, i) => {
    const b = r[(i + 1) % r.length]
    const out: XY[] = []
    const g = ([x, y]: XY) => {
      const c = (x - t.x0) / t.cell
      const w = (t.y0 - y) / t.cell
      return [c, w, w - c]
    }
    const [p, q] = [g(a), g(b)]
    const ts = [0]
    for (let k = 0; k < 3; k++) {
      const [lo, hi] = [Math.min(p[k], q[k]), Math.max(p[k], q[k])]
      if (hi - lo < EPS) continue
      for (let v = Math.ceil(lo + EPS); v < hi - EPS; v++) ts.push((v - p[k]) / (q[k] - p[k]))
    }
    if (bent.size) {
      const [c0, c1] = [Math.floor(Math.min(p[0], q[0]) - EPS), Math.floor(Math.max(p[0], q[0]) + EPS)]
      const [w0, w1] = [Math.floor(Math.min(p[1], q[1]) - EPS), Math.floor(Math.max(p[1], q[1]) + EPS)]
      for (let w = w0; w <= w1; w++)
        for (let c = c0; c <= c1; c++)
          for (const { v } of (c >= 0 && c < t.cols && bent.get(w * t.cols + c)) || [])
            for (let e = 0; e < 3; e++) {
              const [m, n] = [v[e], v[(e + 1) % 3]]
              const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], n[0] - m[0], n[1] - m[1]]
              const det = rx * sy - ry * sx
              if (Math.abs(det) < 1e-9) continue
              const u = ((m[0] - a[0]) * sy - (m[1] - a[1]) * sx) / det
              const s = ((m[0] - a[0]) * ry - (m[1] - a[1]) * rx) / det
              if (u > 0 && u < 1 && s > -1e-9 && s < 1 + 1e-9) ts.push(u)
            }
    }
    ts.sort((u, v) => u - v)
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    let last = -1
    for (const u of ts) {
      if (last >= 0 && ((u - last) * len < 1e-4 || (1 - u) * len < 1e-4)) continue
      out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u])
      last = u
    }
    return [...out, b]
  })
}

/** 삼각형 평면 위 높이 */
function planeOf([[ax, ay, az], [bx, by, bz], [cx, cy, cz]]: [number, number, number][]): (x: number, y: number) => number {
  const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
  const gx = ((bz - az) * (cy - ay) - (cz - az) * (by - ay)) / det
  const gy = ((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) / det
  return (px, py) => az + gx * (px - ax) + gy * (py - ay)
}

/** 볼록한 조각을 선 ab로 둘로 */
function halve(p: XY[], a: XY, b: XY): XY[][] {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1])
  const s = p.map((q) => ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / L)
  if (s.every((v) => v > -EPS) || s.every((v) => v < EPS)) return [p]
  const [l, r]: XY[][] = [[], []]
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length
    if (s[i] > -EPS) l.push(p[i])
    if (s[i] < EPS) r.push(p[i])
    if ((s[i] > EPS && s[j] < -EPS) || (s[i] < -EPS && s[j] > EPS)) {
      const k = s[i] / (s[i] - s[j])
      const m: XY = [p[i][0] + (p[j][0] - p[i][0]) * k, p[i][1] + (p[j][1] - p[i][1]) * k]
      l.push(m)
      r.push(m)
    }
  }
  return [l, r].filter((q) => q.length > 2 && Math.abs(area2(q)) > 1e-9)
}

/** 선분이 볼록한 조각 안을 지나는지 */
function passes(p: XY[], a: XY, b: XY): boolean {
  let [t0, t1] = [0, 1]
  for (let i = 0; i < p.length; i++) {
    const [u, v] = [p[i], p[(i + 1) % p.length]]
    const f = (q: XY) => (v[0] - u[0]) * (q[1] - u[1]) - (v[1] - u[1]) * (q[0] - u[0])
    const [fa, fb] = [f(a), f(b)]
    if (fa <= EPS && fb <= EPS) return false
    if (fa < 0) t0 = Math.max(t0, fa / (fa - fb))
    else if (fb < 0) t1 = Math.min(t1, fa / (fa - fb))
  }
  return t1 - t0 > 1e-9
}

/** 한쪽 조각에만 생긴 점(모서리를 넘어간 자른 선)이 옆 삼각형의 변 가운데에 놓이면 그 삼각형도 나눔 — 덩어리가 막힌 메시가 되게 */
function stitch(tris: number[], onRing: (x: number, y: number) => boolean): number[] {
  const key = (i: number) => `${Math.round(tris[i] * 1e4)},${Math.round(tris[i + 1] * 1e4)}`
  const seen = new Map<string, number>()
  for (let i = 0; i < tris.length; i += 9)
    for (let e = 0; e < 3; e++) {
      const [a, b] = [key(i + e * 3), key(i + ((e + 1) % 3) * 3)]
      const k = a < b ? `${a}|${b}` : `${b}|${a}`
      seen.set(k, (seen.get(k) ?? 0) + 1)
    }
  /** 짝이 없는 변 (대지 경계 위는 뺌) */
  const lone: { t: number; e: number }[] = []
  const tips = new Map<string, number>()
  for (let i = 0; i < tris.length; i += 9)
    for (let e = 0; e < 3; e++) {
      const [p, q] = [i + e * 3, i + ((e + 1) % 3) * 3]
      const [a, b] = [key(p), key(q)]
      if (seen.get(a < b ? `${a}|${b}` : `${b}|${a}`) !== 1) continue
      if (onRing((tris[p] + tris[q]) / 2, (tris[p + 1] + tris[q + 1]) / 2)) continue
      lone.push({ t: i, e })
      tips.set(a, p).set(b, q)
    }
  if (!lone.length) return tris
  const add: number[] = []
  const done = new Set<number>()
  for (const { t, e } of lone) {
    if (done.has(t)) continue
    const [p, q, o] = [t + e * 3, t + ((e + 1) % 3) * 3, t + ((e + 2) % 3) * 3]
    const [ax, ay, bx, by] = [tris[p], tris[p + 1], tris[q], tris[q + 1]]
    const L = Math.hypot(bx - ax, by - ay)
    const cuts = [...tips.values()]
      .map((i) => ({ i, u: ((tris[i] - ax) * (bx - ax) + (tris[i + 1] - ay) * (by - ay)) / (L * L), d: Math.abs((tris[i] - ax) * (by - ay) - (tris[i + 1] - ay) * (bx - ax)) / L }))
      .filter((c) => c.d < 1e-4 && c.u * L > 1e-3 && (1 - c.u) * L > 1e-3)
      .sort((c, d) => c.u - d.u)
    if (!cuts.length) continue
    done.add(t)
    const pt = (i: number) => [tris[i], tris[i + 1], tris[i + 2]]
    const chain = [pt(p), ...cuts.map((c) => pt(c.i)), pt(q)]
    for (let k = 0; k + 1 < chain.length; k++) add.push(...chain[k], ...chain[k + 1], ...pt(o))
  }
  if (!done.size) return tris
  const out: number[] = []
  for (let i = 0; i < tris.length; i += 9) if (!done.has(i)) for (let k = 0; k < 9; k++) out.push(tris[i + k])
  for (const v of add) out.push(v)
  return out
}

/** 고리들을 삼각형으로 (높이 z, up = 위를 봄) */
function lid(p: Poly, z: number, up: boolean, out: number[]): void {
  const pts = [p.outer, ...p.holes].flat()
  const holes: number[] = []
  let n = p.outer.length
  for (const h of p.holes) {
    holes.push(n)
    n += h.length
  }
  const ids = earcut(
    pts.flatMap((q) => [q[0], q[1]]),
    holes,
  )
  const tris: XY[][] = []
  for (let i = 0; i + 2 < ids.length; i += 3) tris.push([pts[ids[i]], pts[ids[i + 1]], pts[ids[i + 2]]])
  // 방향은 전체로 한 번만 (한 줄로 놓인 점들의 넓이 0 삼각형은 저마다 재면 뒤집힘)
  const flip = tris.reduce((s, t) => s + area2(t), 0) > 0 !== up
  for (const t of tris) for (const q of flip ? [...t].reverse() : t) out.push(q[0], q[1], z)
}

/**
 * 지형 면을 대지에서 자름
 * @param zAt 자르기 전 땅 높이 (지형 삼각형과 같은 보간)
 * @param flat 평평하게 — 대지 바닥 = 높이 0
 * @param step 경계에 단이 있을 때 (실측 높이): 안쪽·바깥쪽 면의 높이 — 윗면은 안쪽, 밖 조각은 바깥쪽, 더 높은 바깥 땅과는 수직 벽으로
 */
export function cutSite(t: Grid, site: Poly[], zAt: (x: number, y: number) => number, flat: boolean, step?: SiteStep | null, patch?: GroundPatch | null): SiteGround | null {
  const polys = site.map(tidy).filter((p): p is Poly => !!p)
  if (!polys.length) return null
  const W = t.cols - 1
  const H = t.rows - 1
  const skip = new Uint8Array(t.cols * t.rows)
  const bent = bentCells(patch)
  const rimFace = new Map<number, number[]>()
  const ownFace = new Map<number, number[]>()
  const into = (m: Map<number, number[]>, run: number) => m.get(run) ?? (m.set(run, []), m.get(run)!)
  const rings = polys.flatMap((p) => [p.outer, ...p.holes])
  // 경계선이 지나는 칸
  const lines = new Map<number, [XY, XY][]>()
  for (const r of rings)
    for (let i = 0; i < r.length; i++) {
      const [a, b] = [r[i], r[(i + 1) % r.length]]
      const c0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - t.x0) / t.cell - EPS))
      const c1 = Math.min(W - 1, Math.floor((Math.max(a[0], b[0]) - t.x0) / t.cell + EPS))
      const r0 = Math.max(0, Math.floor((t.y0 - Math.max(a[1], b[1])) / t.cell - EPS))
      const r1 = Math.min(H - 1, Math.floor((t.y0 - Math.min(a[1], b[1])) / t.cell + EPS))
      for (let row = r0; row <= r1; row++)
        for (let c = c0; c <= c1; c++) {
          const [x, y] = [t.x0 + c * t.cell, t.y0 - row * t.cell]
          const box: XY[] = [
            [x, y],
            [x, y - t.cell],
            [x + t.cell, y - t.cell],
            [x + t.cell, y],
          ]
          if (!passes(box, a, b)) continue
          const k = row * t.cols + c
          lines.set(k, [...(lines.get(k) ?? []), [a, b]])
        }
    }
  const within = (x: number, y: number) => polys.some((p) => inPoly([x, y], p))
  let top: number[] = []
  const rim: number[] = []
  const xs = polys.flatMap((p) => p.outer.map((q) => q[0]))
  const ys = polys.flatMap((p) => p.outer.map((q) => q[1]))
  const c0 = Math.max(0, Math.floor((Math.min(...xs) - t.x0) / t.cell))
  const c1 = Math.min(W - 1, Math.floor((Math.max(...xs) - t.x0) / t.cell))
  const r0 = Math.max(0, Math.floor((t.y0 - Math.max(...ys)) / t.cell))
  const r1 = Math.min(H - 1, Math.floor((t.y0 - Math.min(...ys)) / t.cell))
  for (let row = r0; row <= r1; row++)
    for (let c = c0; c <= c1; c++) {
      const k = row * t.cols + c
      const cut = lines.get(k)
      const [x, y] = [t.x0 + c * t.cell, t.y0 - row * t.cell]
      const inside = !cut && within(x + t.cell / 2, y - t.cell / 2)
      if (!cut && !inside) continue
      const own = bent.get(k)
      if (own) {
        // 석축·제방 선대로 나눈 칸: 그 삼각형들을 경계에서 자름
        const bits = own.flatMap(({ v, run }) => {
          let parts: XY[][] = [v.map((q) => [q[0], q[1]] as XY)]
          for (const [a, b] of cut ?? []) if (passes(v.map((q) => [q[0], q[1]] as XY), a, b)) parts = parts.flatMap((p) => halve(p, a, b))
          return parts.map((p) => ({ p, run, z: planeOf(v), own: inside || within(p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length) }))
        })
        if (!bits.some((b) => b.own)) continue
        skip[k] = 3
        for (const { p, run, z, own: mine } of bits) {
          const p3 = p.map(([px, py]) => [px, py, z(px, py)])
          const outs = [mine ? top : run >= 0 ? into(rimFace, run) : rim, ...(mine && run >= 0 ? [into(ownFace, run)] : [])]
          for (const o of outs) for (let j = 1; j + 1 < p3.length; j++) o.push(...p3[0], ...p3[j], ...p3[j + 1])
        }
        continue
      }
      const face = (z: Float32Array) => {
        const at = (dr: number, dc: number): [number, number, number] => [x + dc * t.cell, y - dr * t.cell, z[k + dr * t.cols + dc]]
        const [tl, tr, bl, br] = [at(0, 0), at(0, 1), at(1, 0), at(1, 1)]
        return [
          [tl, bl, br],
          [tl, br, tr],
        ]
      }
      const outs = step ? face(step.outer) : null
      face(step ? step.inner : t.z).forEach((v, half) => {
        if (v.some((q) => Number.isNaN(q[2]))) return
        const bit = half ? 2 : 1
        if (inside) {
          skip[k] |= bit
          for (const q of v) top.push(...q)
          return
        }
        let parts: XY[][] = [v.map((q) => [q[0], q[1]] as XY)]
        for (const [a, b] of cut!) if (passes(parts.length === 1 ? parts[0] : v.map((q) => [q[0], q[1]] as XY), a, b)) parts = parts.flatMap((p) => halve(p, a, b))
        const marks = parts.map((p) => within(p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length))
        if (!marks.some(Boolean)) return
        skip[k] |= bit
        const zin = planeOf(v)
        const zout = outs ? planeOf(outs[half]) : zin
        parts.forEach((p, i) => {
          const out = marks[i] ? top : rim
          const p3 = p.map(([px, py]) => [px, py, (marks[i] ? zin : zout)(px, py)])
          for (let j = 1; j + 1 < p3.length; j++) out.push(...p3[0], ...p3[j], ...p3[j + 1])
        })
      })
    }
  if (!top.length) return null
  const side: number[] = []
  const wall: number[] = []
  /** 변마다 세운 벽: 밑변은 곧게 한 번에(lo), 윗변은 지형을 따라 */
  const stand = (r: XY[], lo: number, hi: ((q: XY) => number) | null) => {
    const edges = hi ? onGrid(t, r, bent) : r.map((a, i) => [a, r[(i + 1) % r.length]])
    for (const e of edges) {
      const [a, b] = [e[0], e[e.length - 1]]
      const h = hi ?? (() => 0)
      side.push(a[0], a[1], lo, b[0], b[1], lo, b[0], b[1], h(b))
      for (let k = e.length - 1; k > 0; k--) side.push(a[0], a[1], lo, e[k][0], e[k][1], h(e[k]), e[k - 1][0], e[k - 1][1], h(e[k - 1]))
    }
  }
  /** 둘레 벽: 대지 쪽 높이(lo)에서 잘린 바깥 땅(hi)까지, 대지 안쪽을 봄 */
  const fence = (lo: (q: XY) => number, hi: (q: XY) => number) => {
    for (const p of polys)
      for (const r of [p.outer, ...p.holes])
        for (const e of onGrid(t, r, bent))
          for (let k = 0; k + 1 < e.length; k++) {
            const [b, a] = [e[k], e[k + 1]]
            const [al, bl] = [lo(a), lo(b)]
            const [ah, bh] = [Math.max(al, hi(a)), Math.max(bl, hi(b))]
            if (ah - al < 1e-3 && bh - bl < 1e-3) continue
            wall.push(a[0], a[1], al, b[0], b[1], bl, b[0], b[1], bh)
            wall.push(a[0], a[1], al, b[0], b[1], bh, a[0], a[1], ah)
          }
  }
  /** 경계 바로 밖에서 가장 낮은 땅 — 덩어리 옆면이 거기까지 내려가 옹벽 면이 됨 */
  const outAt = step?.zOut ?? (flat ? zAt : null)
  const outLow = outAt ? rings.reduce((s, r) => onGrid(t, r, bent).reduce((v, e) => e.reduce((w, q) => Math.min(w, outAt(q[0], q[1])), v), s), Infinity) : Infinity
  let bottom: number
  if (flat) {
    bottom = Math.min(0, outLow) - SITE_DEPTH
    top = []
    for (const p of polys) lid(p, 0, true, top)
    for (const p of polys) for (const r of [p.outer, ...p.holes]) stand(r, bottom, null)
    const zo = step?.zOut ?? zAt
    fence(() => 0, (q) => zo(q[0], q[1]))
  } else {
    let low = Infinity
    for (let i = 2; i < top.length; i += 3) low = Math.min(low, top[i])
    bottom = Math.min(low, outLow) - SITE_DEPTH
    const near = (x: number, y: number) =>
      rings.some((r) =>
        r.some((a, i) => {
          const b = r[(i + 1) % r.length]
          const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
          const u = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / (sx * sx + sy * sy)))
          return Math.hypot(a[0] + sx * u - x, a[1] + sy * u - y) < 1e-3
        }),
      )
    top = stitch(top, near)
    for (const p of polys) for (const r of [p.outer, ...p.holes]) stand(r, bottom, (q) => (step?.zIn ?? zAt)(q[0], q[1]))
    if (step) fence((q) => step.zIn(q[0], q[1]), (q) => step.zOut(q[0], q[1]))
  }
  for (const p of polys) lid(p, bottom, false, side)
  return { flat, bottom, polys, top, side, skip, rim, wall, ...(rimFace.size ? { rimFace } : {}), ...(ownFace.size && !flat ? { ownFace } : {}) }
}

/** 경계 바로 바깥도 내 대지인지 보는 거리 (m) */
const BESIDE = 0.5

/**
 * 주변 땅과 맞닿은 대지 경계에서 가장 낮은 땅 (25cm마다). 자료 없는 자리(NaN)는 건너뜀
 *  - 대지 안쪽은 보지 않음: 한가운데가 꺼져 있으면 대지 전체가 둘레보다 낮게 파였음 (2026-12-23 사용자)
 *  - 양쪽이 모두 내 대지인 선(필지 사이에 남은 가는 틈, 맞붙은 두 덩이 사이)도 안쪽으로 봄
 */
export function lowestEdge(site: Poly[], zAt: (x: number, y: number) => number): number | null {
  let low = Infinity
  const mine = (x: number, y: number) => site.some((p) => inPoly([x, y], p))
  /** 정말 바깥인지 (폭 50cm가 안 되는 틈은 안쪽) */
  const out = (x: number, y: number) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([u, v]) => !mine(x + (u * BESIDE) / 2, y + (v * BESIDE) / 2))
  for (const p of site)
    for (const r of [p.outer, ...p.holes])
      for (let i = 0; i < r.length; i++) {
        const [a, b] = [r[i], r[(i + 1) % r.length]]
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
        const L = Math.hypot(dx, dy)
        if (L < 1e-6) continue
        const [ox, oy] = [(-dy / L) * BESIDE, (dx / L) * BESIDE]
        const n = Math.ceil(L / 0.25)
        for (let k = 0; k <= n; k++) {
          const [x, y] = [a[0] + (dx * k) / n, a[1] + (dy * k) / n]
          const z = zAt(x, y)
          if (z < low && (out(x + ox, y + oy) || out(x - ox, y - oy))) low = z
        }
      }
  return Number.isFinite(low) ? low : null
}

/** 선에서 대지 안 부분을 뺌 (평평하게 한 대지에는 등고선이 없음). inside = 거꾸로 대지 안 부분만 */
export function lineOutside(pts: XY[], site: Poly[], inside = false): XY[][] {
  const rings = site.flatMap((p) => [p.outer, ...p.holes])
  const out: XY[][] = []
  let cur: XY[] = []
  const end = () => {
    if (cur.length > 1) out.push(cur)
    cur = []
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]]
    const ts = [0, 1]
    for (const r of rings)
      for (let k = 0; k < r.length; k++) {
        const [c, d] = [r[k], r[(k + 1) % r.length]]
        const det = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])
        if (Math.abs(det) < 1e-12) continue
        const u = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / det
        const v = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / det
        if (u > 0 && u < 1 && v >= 0 && v <= 1) ts.push(u)
      }
    ts.sort((p, q) => p - q)
    for (let k = 0; k + 1 < ts.length; k++) {
      if (ts[k + 1] - ts[k] < 1e-9) continue
      const at = (u: number): XY => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
      const m = at((ts[k] + ts[k + 1]) / 2)
      if (site.some((p) => inPoly(m, p)) !== inside) {
        end()
        continue
      }
      if (!cur.length) cur.push(at(ts[k]))
      cur.push(at(ts[k + 1]))
    }
  }
  end()
  return out
}

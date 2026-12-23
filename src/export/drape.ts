// 땅에 꼭 맞게 얹는 면 (2026-12-23): 면을 지형 칸 삼각형대로 잘라, 잔디·제방·산책로가 지형 면과 한 치도 어긋나지 않게 함
// (예전 방식은 면을 따로 3m 삼각형으로 나눠 비탈에서 지형이 군데군데 뚫고 나왔음).

import earcut from 'earcut'
import type { ModelTerrain, Poly, XY } from './siteModel'

/** 땅에서 띄우는 높이 (m): 겹치는 데가 얼룩지지 않게 잔디 < 둔치 < 제방 < 산책로 순서 */
export const BANK_LIFT = { berm: 0.03, bank: 0.045, levee: 0.06, trail: 0.08 }

const areaOf = (r: XY[]) => {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return a / 2
}

/** 지형 격자의 점 위면 그 번호, 아니면 −1 */
export function onCorner(t: Pick<ModelTerrain, 'cols' | 'rows' | 'x0' | 'y0' | 'cell'>, x: number, y: number): number {
  const [c, r] = [Math.round((x - t.x0) / t.cell), Math.round((t.y0 - y) / t.cell)]
  if (c < 0 || r < 0 || c >= t.cols || r >= t.rows) return -1
  return Math.abs(t.x0 + c * t.cell - x) < 1e-4 && Math.abs(t.y0 - r * t.cell - y) < 1e-4 ? r * t.cols + c : -1
}

/** 고리를 반평면 ax + by ≤ c 로 자름 */
export function cut(r: XY[], a: number, b: number, c: number): XY[] {
  const out: XY[] = []
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const p = r[j]
    const q = r[i]
    const dp = a * p[0] + b * p[1] - c
    const dq = a * q[0] + b * q[1] - c
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) {
      const t = dp / (dp - dq)
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
    }
    if (dq <= 0) out.push(q)
  }
  return out
}
const cutAll = (rs: XY[][], a: number, b: number, c: number) => rs.map((r) => cut(r, a, b, c)).filter((r) => r.length > 2 && Math.abs(areaOf(r)) > 1e-6)

/** 면 → 지형 칸(북서–남동 대각선)대로 나눈 삼각형 (모두 반시계). 지형 밖 부분은 뺌 */
export function gridTris(p: Poly, t: Pick<ModelTerrain, 'cols' | 'rows' | 'x0' | 'y0' | 'cell' | 'patch'>): { pts: XY[]; tris: number[] } {
  const pts: XY[] = []
  const tris: number[] = []
  const ids = new Map<string, number>()
  const id = (q: XY) => {
    const k = `${Math.round(q[0] * 1000)}_${Math.round(q[1] * 1000)}`
    let i = ids.get(k)
    if (i === undefined) {
      i = pts.length
      pts.push(q)
      ids.set(k, i)
    }
    return i
  }
  const add = (a: XY, b: XY, c: XY) => {
    const [i, j, k] = [id(a), id(b), id(c)]
    if (i === j || j === k || i === k) return
    const s = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    if (Math.abs(s) < 1e-5) return
    if (s > 0) tris.push(i, j, k)
    else tris.push(i, k, j)
  }
  const { x0, y0, cell } = t
  const X = (c: number) => x0 + c * cell
  const Y = (r: number) => y0 - r * cell
  /** 석축·제방 선대로 다시 나눈 칸은 그 삼각형대로 (wallGround.ts) */
  const bent = new Map<number, number>()
  t.patch?.keys.forEach((k, i) => bent.set(k, i))
  const bits = (i: number): XY[][] => {
    const { at, xyz } = t.patch!
    return Array.from({ length: at[i + 1] - at[i] }, (_, n) => (at[i] + n) * 9).map((k): XY[] => [[xyz[k], xyz[k + 1]], [xyz[k + 3], xyz[k + 4]], [xyz[k + 6], xyz[k + 7]]])
  }
  const fill = (rs: XY[][]) => {
    if (!rs.length) return
    if (rs.length === 1) {
      const [r] = rs
      const idx = earcut(r.flat(), undefined, 2)
      let sum = 0
      for (let i = 0; i < idx.length; i += 3) sum += Math.abs(areaOf([r[idx[i]], r[idx[i + 1]], r[idx[i + 2]]]))
      if (Math.abs(sum - Math.abs(areaOf(r))) < 1e-4) {
        for (let i = 0; i < idx.length; i += 3) add(r[idx[i]], r[idx[i + 1]], r[idx[i + 2]])
        return
      }
      // 석축을 도려낸 자리처럼 변이 왔던 길을 되돌아가면 earcut이 빈 데까지 메움 (돌면 위에 잔디 세모) → 아래 사다리꼴로
    }
    // 구멍이 칸 변에 닿으면 earcut이 구멍을 메우는 일이 있어, 가로 띠의 사다리꼴로 나눔 (짝수 번째 사이는 구멍)
    const ys = [...new Set(rs.flat().map((q) => q[1]))].sort((a, b) => a - b)
    const edges = rs.flatMap((r) => r.map((q, i) => [q, r[(i + 1) % r.length]] as const)).filter(([a, b]) => a[1] !== b[1])
    for (let k = 0; k + 1 < ys.length; k++) {
      const [lo, hi] = [ys[k], ys[k + 1]]
      if (hi - lo < 1e-6) continue
      const at = ([a, b]: readonly [XY, XY], y: number) => a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])
      const on = edges.filter(([a, b]) => Math.min(a[1], b[1]) <= lo && Math.max(a[1], b[1]) >= hi).sort((p, q) => at(p, (lo + hi) / 2) - at(q, (lo + hi) / 2))
      for (let i = 0; i + 1 < on.length; i += 2) {
        const [a, b, c, d]: XY[] = [[at(on[i], lo), lo], [at(on[i + 1], lo), lo], [at(on[i + 1], hi), hi], [at(on[i], hi), hi]]
        add(a, b, c)
        add(a, c, d)
      }
    }
  }
  // 칸 범위 [c0, c1) × [r0, r1)을 반씩 나눔 — 통째로 찬 데서 멈추므로 가장자리 칸만 자름
  const split = (rs: XY[][], c0: number, c1: number, r0: number, r1: number): void => {
    if (!rs.length || !rs[0].length) return
    let a = 0
    rs.forEach((r, i) => (a += (i ? -1 : 1) * Math.abs(areaOf(r))))
    if (a < 1e-6) return
    if (a > (c1 - c0) * (r1 - r0) * cell * cell - 1e-5) {
      for (let r = r0; r < r1; r++)
        for (let c = c0; c < c1; c++) {
          const n = bent.get(r * t.cols + c)
          if (n !== undefined) {
            for (const [a, b, d] of bits(n)) add(a, b, d)
            continue
          }
          add([X(c), Y(r)], [X(c), Y(r + 1)], [X(c + 1), Y(r + 1)])
          add([X(c), Y(r)], [X(c + 1), Y(r + 1)], [X(c + 1), Y(r)])
        }
      return
    }
    const part = (na: number, nb: number, k: number) => {
      const outer = cut(rs[0], na, nb, k)
      return outer.length > 2 && Math.abs(areaOf(outer)) > 1e-6 ? [outer, ...cutAll(rs.slice(1), na, nb, k)] : []
    }
    if (c1 - c0 === 1 && r1 - r0 === 1) {
      const n = bent.get(r0 * t.cols + c0)
      if (n !== undefined) {
        for (const v of bits(n)) {
          let q = rs
          for (let e = 0; e < 3 && q.length; e++) {
            // 변의 왼쪽만
            const [a, b] = [v[e], v[(e + 1) % 3]]
            const [na, nb] = [b[1] - a[1], -(b[0] - a[0])]
            const L = Math.hypot(na, nb)
            const k = (na * a[0] + nb * a[1]) / L
            const outer = cut(q[0], na / L, nb / L, k)
            q = outer.length > 2 && Math.abs(areaOf(outer)) > 1e-6 ? [outer, ...cutAll(q.slice(1), na / L, nb / L, k)] : []
          }
          fill(q)
        }
        return
      }
      // 대각선 (X(c0), Y(r0)) – (X(c1), Y(r1)): 아래쪽은 dx + dy ≤ 0
      const k = X(c0) + Y(r0)
      fill(part(1, 1, k))
      fill(part(-1, -1, -k))
      return
    }
    if (c1 - c0 >= r1 - r0) {
      const m = (c0 + c1) >> 1
      split(part(1, 0, X(m)), c0, m, r0, r1)
      split(part(-1, 0, -X(m)), m, c1, r0, r1)
    } else {
      const m = (r0 + r1) >> 1
      split(part(0, -1, -Y(m)), c0, c1, r0, m)
      split(part(0, 1, Y(m)), c0, c1, m, r1)
    }
  }
  const xs = p.outer.map((q) => q[0])
  const ys = p.outer.map((q) => q[1])
  const c0 = Math.max(0, Math.floor((Math.min(...xs) - x0) / cell))
  const c1 = Math.min(t.cols - 1, Math.ceil((Math.max(...xs) - x0) / cell))
  const r0 = Math.max(0, Math.floor((y0 - Math.max(...ys)) / cell))
  const r1 = Math.min(t.rows - 1, Math.ceil((y0 - Math.min(...ys)) / cell))
  if (c1 <= c0 || r1 <= r0) return { pts, tris }
  let rs: XY[][] = [p.outer, ...p.holes]
  for (const [a, b, k] of [[1, 0, X(c1)], [-1, 0, -X(c0)], [0, -1, -Y(r1)], [0, 1, Y(r0)]]) {
    const o = cut(rs[0] ?? [], a, b, k)
    rs = o.length > 2 ? [o, ...cutAll(rs.slice(1), a, b, k)] : []
  }
  split(rs, c0, c1, r0, r1)
  return { pts, tris }
}

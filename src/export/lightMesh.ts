// 가벼운 면 (2026-12-23 사용자: "쓸모 없는 점이 많다, 퀄리티를 유지하면서 가볍게"): 도로·인도·상판·공원처럼 거의 평평한 면을 필요한 만큼만 나눔.
// 예전(siteModel.triangulate)은 길고 가는 삼각형을 정해진 길이(3~6m)까지 무조건 반씩 쪼개, 평평한 데도 삼각형이 빽빽했음.
//   ① 테두리에서 거의 곧은 점을 빼고(2cm 안) ② 가는 삼각형이 줄게 변을 뒤집고(제약 들로네) ③ 실제 높이와 tol 넘게 어긋나는 데만 점을 더 넣음.

import earcut from 'earcut'
import { ROAD_FIT } from './modelQuality'
import type { Poly, SiteModel, XY } from './siteModel'

export interface LightMesh {
  pts: XY[]
  /** 꼭짓점 높이 (z를 물어본 값 그대로) */
  zs: number[]
  /** 삼각형 꼭짓점 번호 (반시계 = 위를 향함) */
  tris: number[]
}

export interface LightOpts {
  /** 실제 높이와의 차이 허용 (m) */
  tol: number
  /** 높이를 재어 보는 간격 (m) — 지형 칸의 절반 */
  step: number
  /** 이보다 짧은 변은 더 나누지 않음 (m) */
  min: number
  /** 테두리 점을 빼도 되는 어긋남 (m) — 없으면 2cm */
  flat?: number
  /** 실제 높이가 면보다 이만큼(m) 넘게 위로 나오는 데는 0.7m 간격으로 다시 보고 더 잘게 나눔 — 벽 옆에서 잘게 꺾인 땅이 도로 위로 뚫고 나왔음 */
  poke?: number
}

/** 면 품질 '도로'에 맞춰 더 촘촘히 (modelQuality.ts). 보통이면 그대로 */
const finer = (o: LightOpts, m: Pick<SiteModel, 'quality'>): LightOpts => {
  const k = ROAD_FIT[m.quality?.road ?? 'normal']
  return k === 1 ? o : { ...o, tol: o.tol * k, flat: FLAT * k }
}

/** 도로 면은 땅보다 7~8cm 위 → 이보다 많이 나오면 비침 */
const POKE = 0.04

/** 땅에 얹는 면을 나누는 잣대. 2cm: 도로 위 표시(도로 면보다 3~4cm 위)가 도로에 묻히지 않게 */
export const groundOpts = (m: Pick<SiteModel, 'samp' | 'quality'>, tol = 0.02): LightOpts => {
  const cell = m.samp.ground?.g.cell ?? 10
  return finer({ tol, step: cell / 2, min: cell * 0.4, poke: POKE }, m)
}
/** 상판과 그 위에 얹는 면 */
export const DECK_OPTS: LightOpts = { tol: 0.02, step: 2, min: 1 }
export const deckOpts = (m: Pick<SiteModel, 'quality'>): LightOpts => finer(DECK_OPTS, m)
/** 도로 바로 위 1.5cm에 얹는 얇은 면 (어린이보호구역) */
export const THIN = 0.01

/** 인도·교통섬 옆면 밑을 도로 면보다 이만큼 (m) 묻음 — 도로 면은 2cm까지 낮을 수 있음 */
export const SINK = 0.03

/** 테두리 점을 빼도 되는 어긋남 (m) */
const FLAT = 0.02

/** 닫힌 고리에서 거의 곧은 점을 뺌 (더글러스–포이커) */
export function trimRing(r: XY[], tol = FLAT): XY[] {
  if (r.length < 5) return r
  // 시작점: 가장 왼쪽 아래 (모서리가 확실한 점)와 거기서 가장 먼 점
  let a = 0
  for (let i = 1; i < r.length; i++) if (r[i][0] < r[a][0] || (r[i][0] === r[a][0] && r[i][1] < r[a][1])) a = i
  const q = [...r.slice(a), ...r.slice(0, a), r[a]]
  let b = 1
  const d2 = (i: number) => (q[i][0] - q[0][0]) ** 2 + (q[i][1] - q[0][1]) ** 2
  for (let i = 2; i + 1 < q.length; i++) if (d2(i) > d2(b)) b = i
  const out = [...trimLine(q.slice(0, b + 1), tol).slice(0, -1), ...trimLine(q.slice(b), tol).slice(0, -1)]
  return out.length > 2 ? out : r
}

/** 열린 선에서 거의 곧은 점을 뺌 */
export function trimLine(p: XY[], tol = FLAT): XY[] {
  if (p.length < 3) return p
  const keep = new Uint8Array(p.length)
  keep[0] = keep[p.length - 1] = 1
  const todo: [number, number][] = [[0, p.length - 1]]
  while (todo.length) {
    const [i, j] = todo.pop()!
    const [sx, sy] = [p[j][0] - p[i][0], p[j][1] - p[i][1]]
    const L2 = sx * sx + sy * sy
    let far = tol * tol
    let at = -1
    for (let k = i + 1; k < j; k++) {
      const [ax, ay] = [p[k][0] - p[i][0], p[k][1] - p[i][1]]
      const t = L2 ? Math.max(0, Math.min(1, (ax * sx + ay * sy) / L2)) : 0
      const d = (ax - sx * t) ** 2 + (ay - sy * t) ** 2
      if (d > far) {
        far = d
        at = k
      }
    }
    if (at < 0) continue
    keep[at] = 1
    todo.push([i, at], [at, j])
  }
  return p.filter((_, i) => keep[i])
}

const area = (r: XY[]) => {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return a / 2
}

/** 삼각형 그물: 면을 테두리로 이은 뒤 점을 하나씩 더 넣음 (제약 들로네 — 가는 삼각형을 줄임). 삼각형은 반시계 */
class Net {
  pts: XY[] = []
  /** 삼각형 꼭짓점 (변 e는 T[e] → 다음 꼭짓점) */
  T: number[] = []
  /** 변의 건너편 변 (−1 = 테두리) */
  twin: number[] = []
  /** 바뀐 삼각형 (다시 볼 것) */
  dirty: number[] = []
  private marked: boolean[] = []

  constructor(p: Poly) {
    const flat: number[] = []
    const holes: number[] = []
    ;[p.outer, ...p.holes].forEach((r, i) => {
      if (i) holes.push(this.pts.length)
      for (const q of r) {
        this.pts.push(q)
        flat.push(q[0], q[1])
      }
    })
    const idx = earcut(flat, holes, 2)
    const { T, twin } = this
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]]
      const s = this.s2(a, b, c)
      if (Math.abs(s) < 1e-7) continue
      if (s > 0) T.push(a, b, c)
      else T.push(a, c, b)
    }
    const N = this.pts.length
    const seen = new Map<number, number>()
    for (let e = 0; e < T.length; e++) twin.push(-1)
    const all: number[] = []
    for (let e = 0; e < T.length; e++) {
      const o = seen.get(T[nxt(e)] * N + T[e])
      if (o !== undefined && twin[o] < 0) {
        twin[e] = o
        twin[o] = e
        all.push(e)
      } else seen.set(T[e] * N + T[nxt(e)], e)
    }
    for (let t = 0; t * 3 < T.length; t++) this.mark(t)
    this.flip(all, 30 * T.length + 100)
  }

  s2(a: number, b: number, c: number): number {
    const [A, B, C] = [this.pts[a], this.pts[b], this.pts[c]]
    return (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])
  }

  private mark(t: number) {
    if (this.marked[t]) return
    this.marked[t] = true
    this.dirty.push(t)
  }

  /** 모든 삼각형을 다시 봄 */
  all(): void {
    for (let t = 0; t * 3 < this.T.length; t++) this.mark(t)
  }

  take(): number | undefined {
    const t = this.dirty.pop()
    if (t !== undefined) this.marked[t] = false
    return t
  }

  private set(e: number, v: number, o: number) {
    this.T[e] = v
    this.twin[e] = o
    if (o >= 0) this.twin[o] = e
  }

  /** 건너편 꼭짓점이 외접원 안이면 변을 뒤집음 */
  private flip(todo: number[], left: number) {
    const { pts, T, twin } = this
    while (todo.length && left-- > 0) {
      const e = todo.pop()!
      const f = twin[e]
      if (f < 0) continue
      // 삼각형 (a, b, c) · (b, a, d) → (c, d, b) · (d, c, a)
      const [a, b, c, d] = [T[e], T[nxt(e)], T[prv(e)], T[prv(f)]]
      if (c === d) continue
      const [ax, ay] = [pts[a][0] - pts[d][0], pts[a][1] - pts[d][1]]
      const [bx, by] = [pts[b][0] - pts[d][0], pts[b][1] - pts[d][1]]
      const [cx, cy] = [pts[c][0] - pts[d][0], pts[c][1] - pts[d][1]]
      const [aa, bb, cc] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy]
      const inside = ax * (by * cc - bb * cy) - ay * (bx * cc - bb * cx) + aa * (bx * cy - by * cx)
      // 거의 한 원 위면 그대로 (끝없이 뒤집지 않게)
      if (inside <= 1e-13 * (aa + bb + cc) * (aa + bb + cc)) continue
      if (this.s2(c, d, b) < 1e-6 || this.s2(d, c, a) < 1e-6) continue
      const [e1, e2, f1, f2] = [nxt(e), prv(e), nxt(f), prv(f)]
      const [bc, ca, ad, db] = [twin[e1], twin[e2], twin[f1], twin[f2]]
      this.set(e, c, f)
      this.set(e1, d, db)
      this.set(e2, b, bc)
      this.set(f, d, e)
      this.set(f1, c, ca)
      this.set(f2, a, ad)
      this.mark((e / 3) | 0)
      this.mark((f / 3) | 0)
      todo.push(e1, e2, f1, f2)
    }
  }

  /** 삼각형 t 안에 점을 넣음 */
  into(t: number, p: XY): number {
    const { T, twin } = this
    const e = t * 3
    const [a, b, c] = [T[e], T[e + 1], T[e + 2]]
    const [bc, ca] = [twin[e + 1], twin[e + 2]]
    const v = this.pts.push(p) - 1
    const n = T.length
    T.push(b, c, v, c, a, v)
    twin.push(-1, -1, -1, -1, -1, -1)
    T[e + 2] = v
    this.set(n, b, bc)
    this.set(n + 3, c, ca)
    this.set(e + 1, b, n + 2)
    this.set(n + 1, c, n + 5)
    this.set(n + 4, a, e + 2)
    for (const q of [t, n / 3, n / 3 + 1]) this.mark(q)
    this.flip([e, n, n + 3], 1e5)
    return v
  }

  /** 변 e 위에 점을 넣음 (양쪽 삼각형을 둘씩으로) */
  onto(e: number, p: XY): number {
    const { T, twin } = this
    const f = twin[e]
    const v = this.pts.push(p) - 1
    /** (a → b, c)를 (a → v, c)와 (v → b, c)로. 새 변 v → b 번호 */
    const half = (h: number): number => {
      const [h1, h2] = [nxt(h), prv(h)]
      const [b, c] = [T[h1], T[h2]]
      const bc = twin[h1]
      const n = T.length
      T.push(v, b, c)
      twin.push(-1, -1, -1)
      this.set(n + 1, b, bc)
      this.set(h1, v, n + 2)
      this.mark((h / 3) | 0)
      this.mark(n / 3)
      return n
    }
    const n = half(e)
    const edges = [prv(e), nxt(n)]
    twin[e] = -1
    if (f >= 0) {
      const k = half(f)
      // e: a → v, n: v → b, f: b → v, k: v → a
      this.set(e, T[e], k)
      this.set(n, v, f)
      edges.push(prv(f), nxt(k))
    }
    this.flip(edges, 1e5)
    return v
  }
}
const nxt = (e: number) => (e % 3 === 2 ? e - 2 : e + 1)
const prv = (e: number) => (e % 3 === 0 ? e + 2 : e - 1)

export function lightMesh(poly: Poly, z: (x: number, y: number) => number, o: LightOpts): LightMesh {
  const slim: Poly = { outer: trimRing(poly.outer, o.flat), holes: poly.holes.map((h) => trimRing(h, o.flat)) }
  // 아주 가는 면이 뒤집히거나 없어지면 원래 테두리로
  const want = Math.abs(area(poly.outer)) - poly.holes.reduce((s, h) => s + Math.abs(area(h)), 0)
  let net = new Net(slim)
  let got = 0
  for (let e = 0; e < net.T.length; e += 3) got += net.s2(net.T[e], net.T[e + 1], net.T[e + 2]) / 2
  if (Math.abs(got - want) > 0.05 + 0.01 * want) net = new Net(poly)
  const { pts, T } = net
  const zs = pts.map(([x, y]) => z(x, y))
  const refine = (tol: number, step: number, min: number, off: (d: number) => number) => {
    // 점끼리 min의 절반보다 가까워지지 않게 (단차가 있는 땅에서 끝없이 넣지 않게)
    const gap = min / 2
    const held = new Map<number, XY[]>()
    const slot = (x: number, y: number) => Math.floor(x / gap) * 1e7 + Math.floor(y / gap)
    const hold = (q: XY) => {
      const k = slot(q[0], q[1])
      const a = held.get(k)
      if (a) a.push(q)
      else held.set(k, [q])
    }
    /** 변 e에서 실제 높이와 가장 어긋나는 자리 (tol보다 클 때만) */
    const worstOn = (e: number, tol: number, skip?: (x: number, y: number) => boolean) => {
      const [p, q] = [T[e], T[nxt(e)]]
      const [sx, sy, sz] = [pts[q][0] - pts[p][0], pts[q][1] - pts[p][1], zs[q] - zs[p]]
      const L = Math.hypot(sx, sy)
      if (L < min) return null
      const n = Math.max(2, Math.ceil(L / step))
      let best: { x: number; y: number; v: number; e: number; d: number } | null = null
      for (let i = 1; i < n; i++) {
        const [x, y] = [pts[p][0] + (sx * i) / n, pts[p][1] + (sy * i) / n]
        const v = z(x, y)
        const d = off(v - zs[p] - (sz * i) / n)
        if (d > (best?.d ?? tol) && !skip?.(x, y)) best = { x, y, v, e, d }
      }
      return best
    }
    // 테두리부터 (안쪽 점이 먼저 테두리 곁에 붙으면 테두리를 나눌 자리가 없어짐). 뒤집기로 변 번호가 바뀌므로 더 나눌 것이 없을 때까지 돌아봄
    const done = new Set<string>()
    for (let more = true; more; ) {
      more = false
      for (let e = 0; e < T.length; e++) {
        if (net.twin[e] >= 0) continue
        const key = `${T[e]},${T[nxt(e)]}`
        if (done.has(key)) continue
        const q = worstOn(e, tol)
        if (!q) {
          done.add(key)
          continue
        }
        zs.push(q.v)
        net.onto(e, [q.x, q.y])
        more = true
      }
    }
    pts.forEach(hold)
    const near = (x: number, y: number) => {
      for (let i = -1; i < 2; i++)
        for (let j = -1; j < 2; j++) for (const q of held.get(slot(x + i * gap, y + j * gap)) ?? []) if ((q[0] - x) ** 2 + (q[1] - y) ** 2 < gap * gap) return true
      return false
    }
    for (let t = net.take(); t !== undefined; t = net.take()) {
      const [a, b, c] = [T[t * 3], T[t * 3 + 1], T[t * 3 + 2]]
      const [A, B, C] = [pts[a], pts[b], pts[c]]
      let worst = tol
      let best: { x: number; y: number; v: number; e: number } | null = null
      // 변 위 (테두리는 위에서 끝냄)
      for (let k = 0; k < 3; k++) {
        const q = net.twin[t * 3 + k] < 0 ? null : worstOn(t * 3 + k, worst, near)
        if (q) [worst, best] = [q.d, q]
      }
      // 안쪽
      const D = net.s2(a, b, c)
      const longest = Math.max(Math.hypot(B[0] - A[0], B[1] - A[1]), Math.hypot(C[0] - B[0], C[1] - B[1]), Math.hypot(A[0] - C[0], A[1] - C[1]))
      if (D / longest > min) {
        const s = step * 1.5
        const [x0, x1] = [Math.min(A[0], B[0], C[0]), Math.max(A[0], B[0], C[0])]
        const [y0, y1] = [Math.min(A[1], B[1], C[1]), Math.max(A[1], B[1], C[1])]
        for (let y = (Math.floor(y0 / s) + 0.5) * s; y < y1; y += s)
          for (let x = (Math.floor(x0 / s) + 0.5) * s; x < x1; x += s) {
            const u = ((x - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y - A[1])) / D
            const w = ((B[0] - A[0]) * (y - A[1]) - (x - A[0]) * (B[1] - A[1])) / D
            // 변에 너무 붙은 점은 변에서 봄
            if ((Math.min(u, w, 1 - u - w) * D) / longest < 0.2 * min) continue
            const v = z(x, y)
            const d = off(v - (zs[a] * (1 - u - w) + zs[b] * u + zs[c] * w))
            if (d > worst && !near(x, y)) {
              worst = d
              best = { x, y, v, e: -1 }
            }
          }
      }
      if (!best) continue
      zs.push(best.v)
      const q: XY = [best.x, best.y]
      hold(q)
      if (best.e < 0) net.into(t, q)
      else net.onto(best.e, q)
    }
  }
  refine(o.tol, o.step, o.min, Math.abs)
  if (o.poke) {
    net.all()
    refine(o.poke, Math.min(0.7, o.step), Math.min(0.5, o.min), (d) => d)
  }
  return { pts, zs, tris: T }
}

/** 면의 테두리 변 (한 삼각형에만 있는 변, 면이 왼쪽) — 옆면을 윗면과 같은 점으로 세울 때 */
export function rimOf(m: LightMesh): [number, number][] {
  const N = m.pts.length
  const seen = new Set<number>()
  for (let i = 0; i < m.tris.length; i += 3) for (let k = 0; k < 3; k++) seen.add(m.tris[i + k] * N + m.tris[i + ((k + 1) % 3)])
  const out: [number, number][] = []
  for (const e of seen) {
    const [a, b] = [Math.floor(e / N), e % N]
    if (!seen.has(b * N + a)) out.push([a, b])
  }
  return out
}

/** 선을 높이가 tol 넘게 어긋나는 데만 나눔 (난간 등) */
export function lightLine(p: XY[], z: (x: number, y: number) => number, o: LightOpts): [number, number, number][] {
  const line = trimLine(p, o.flat)
  const out: [number, number, number][] = []
  const go = (a: [number, number, number], b: [number, number, number]) => {
    const [sx, sy, sz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const L = Math.hypot(sx, sy)
    const n = Math.ceil(L / o.step)
    let worst = o.tol
    let best: [number, number, number] | null = null
    if (L > o.min)
      for (let k = 1; k < n; k++) {
        const t = k / n
        const [x, y] = [a[0] + sx * t, a[1] + sy * t]
        const v = z(x, y)
        const e = Math.abs(v - a[2] - sz * t)
        if (e > worst) {
          worst = e
          best = [x, y, v]
        }
      }
    if (!best) return void out.push(b)
    go(a, best)
    go(best, b)
  }
  const q = line.map(([x, y]): [number, number, number] => [x, y, z(x, y)])
  if (!q.length) return out
  out.push(q[0])
  for (let i = 0; i + 1 < q.length; i++) go(q[i], q[i + 1])
  return out
}

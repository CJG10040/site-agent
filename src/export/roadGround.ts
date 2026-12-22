// 땅이 길을 따라가게 (2026-12-22 ⑩ 모형 리뉴얼 첫 판).
// 예전(groundShape.ts)은 도로 면 안을 상자 평균으로 흐리기만 해 길이 출렁이고 옆으로 기울었음. 여기서는
//  - 길: roadNet이 푼 높이를 도로 면 칸에 그대로 (폭 방향으로 평평, 교차로는 만나는 길들을 거리로 섞음)
//  - 길 밖: 길 가장자리 높이에서 시작해 완충 사면(1:2)보다 가파르게 오르내리지 않게 — 옹벽이 있으면 그 너머는 그대로(옹벽이 높이차를 맡음)
//  - 시가지(건물·길 둘레의 완만한 곳): 등고선에서 생긴 까닭 없는 골·단을 고름. 산비탈·둔치·옹벽은 그대로
// 순수 계산 — 높이는 모두 해발(격자)이고 길 높이는 모형 높이라 z0을 더함.

import type { TerrainGrid } from '../lib/terrain'
import type { NetEdge, XY } from './roadNet'

interface Poly {
  outer: XY[]
  holes: XY[][]
}

export interface RoadGroundInput {
  X0: number
  Y0: number
  z0: number
  half: number
  /** 도로 면 (수치지도 도로경계 등) */
  roads: Poly[]
  /** 도로 면으로 보지 않을 곳 (다리 상판 — 밑을 지나는 길은 중심선 폭으로) */
  noRoad: Poly[]
  edges: NetEdge[]
  water: Poly[]
  /** 물 높이 (모형 높이, 물이 아니면 null) */
  waterAt?: (x: number, y: number) => number | null
  /** 고르지 않을 곳 (둔치) */
  banks: Poly[]
  buildings: Poly[][]
  walls: { pts: XY[]; h: number | null }[]
  /** 완충 사면 기울기 (0.5 = 1:2) */
  slope: number
  /** 시가지 땅을 고르는 반경 (m), 0이면 그대로 */
  city: number
}

export interface RoadGroundResult {
  grid: TerrainGrid
  /** 도로로 다룬 칸 (건물 자리 판이 건드리지 않게) */
  road: Uint8Array
  /** 길(1)·둔치(2) 면이 덮는 칸 (지형 면을 살짝 낮춰 흙이 비치지 않게) */
  cover: Uint8Array
  win: { c0: number; r0: number; W: number; H: number }
  stats: { roadCells: number; cityCells: number }
}

const MARGIN = 40
/** 도로 면이 선로보다 이만큼 넘게 높으면 도로가 위로 지나는 것으로 봄 (m) */
export const RAIL_TUNNEL = 2.5

export function roadGround(g: TerrainGrid, inp: RoadGroundInput): RoadGroundResult {
  const { X0, Y0, z0, half } = inp
  const cell = g.cell
  const c0 = Math.max(0, Math.floor((X0 - half - MARGIN - g.x0) / cell))
  const c1 = Math.min(g.nx - 1, Math.ceil((X0 + half + MARGIN - g.x0) / cell))
  const r0 = Math.max(0, Math.floor((g.y0 - (Y0 + half + MARGIN)) / cell))
  const r1 = Math.min(g.ny - 1, Math.ceil((g.y0 - (Y0 - half - MARGIN)) / cell))
  const W = Math.max(0, c1 - c0 + 1)
  const H = Math.max(0, r1 - r0 + 1)
  const N = W * H
  const win = { c0, r0, W, H }
  const out: TerrainGrid = { ...g, z: g.z.slice() }
  if (W < 3 || H < 3) return { grid: out, road: new Uint8Array(N), cover: new Uint8Array(N), win, stats: { roadCells: 0, cityCells: 0 } }
  const lx = (c: number) => g.x0 + (c0 + c + 0.5) * cell - X0
  const ly = (r: number) => g.y0 - (r0 + r + 0.5) * cell - Y0
  const colOf = (x: number) => (x + X0 - g.x0) / cell - 0.5 - c0
  const rowOf = (y: number) => (g.y0 - Y0 - y) / cell - 0.5 - r0
  const Z = new Float32Array(N)
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) Z[r * W + c] = g.z[(r0 + r) * g.nx + c0 + c]

  /** 면 → 칸 */
  const raster = (polys: Poly[], put: (i: number) => void) => {
    for (const p of polys) {
      const rings = [p.outer, ...p.holes]
      let lo = Infinity
      let hi = -Infinity
      for (const [, y] of p.outer) {
        lo = Math.min(lo, y)
        hi = Math.max(hi, y)
      }
      for (let r = Math.max(0, Math.ceil(rowOf(hi))); r <= Math.min(H - 1, Math.floor(rowOf(lo))); r++) {
        const y = ly(r)
        const xs: number[] = []
        for (const ring of rings)
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[j][1] > y !== ring[i][1] > y) xs.push(ring[j][0] + ((y - ring[j][1]) * (ring[i][0] - ring[j][0])) / (ring[i][1] - ring[j][1]))
        xs.sort((a, b) => a - b)
        for (let k = 0; k + 1 < xs.length; k += 2) for (let c = Math.max(0, Math.ceil(colOf(xs[k]))); c <= Math.min(W - 1, Math.floor(colOf(xs[k + 1]))); c++) put(r * W + c)
      }
    }
  }
  const mW = new Uint8Array(N)
  raster(inp.water, (i) => (mW[i] = 1))
  const mB = new Uint8Array(N)
  raster(inp.banks, (i) => (mB[i] = 1))
  // 길 칸: 도로 면 − 다리 상판 + 땅 길의 폭
  const mR = new Uint8Array(N)
  raster(inp.roads, (i) => (mR[i] = 1))
  raster(inp.noRoad, (i) => (mR[i] = 0))

  // ── 땅 길 선분 표
  const S = 16
  /** 길 중심선 폭 안 칸 (도로 면만 있는 칸과 가름 — 선로가 도로 면 밑에 묻히지 않게) */
  const mC = new Uint8Array(N)
  type Seg = { ax: number; ay: number; dx: number; dy: number; L2: number; za: number; zb: number; hw: number; e: number; rail: boolean }
  const segs: Seg[] = []
  const hash = new Map<number, number[]>()
  const hk = (i: number, j: number) => i * 100003 + j
  inp.edges.forEach((e, k) => {
    for (let i = 0; i + 1 < e.pts.length; i++) {
      if (e.lv[i] >= 0 && e.lv[i + 1] >= 0) continue
      const [ax, ay] = e.pts[i]
      const [bx, by] = e.pts[i + 1]
      segs.push({ ax, ay, dx: bx - ax, dy: by - ay, L2: (bx - ax) ** 2 + (by - ay) ** 2, za: e.z[i] + z0, zb: e.z[i + 1] + z0, hw: e.hw, e: k, rail: e.rail })
      const id = segs.length - 1
      for (let p = Math.floor(Math.min(ax, bx) / S); p <= Math.floor(Math.max(ax, bx) / S); p++)
        for (let q = Math.floor(Math.min(ay, by) / S); q <= Math.floor(Math.max(ay, by) / S); q++) {
          const a = hash.get(hk(p, q))
          if (a) a.push(id)
          else hash.set(hk(p, q), [id])
        }
      // 길 폭 안 칸
      if (e.rail) continue
      const w = Math.max(e.hw, cell * 0.6)
      for (let r = Math.max(0, Math.floor(rowOf(Math.max(ay, by) + w))); r <= Math.min(H - 1, Math.ceil(rowOf(Math.min(ay, by) - w))); r++)
        for (let c = Math.max(0, Math.floor(colOf(Math.min(ax, bx) - w))); c <= Math.min(W - 1, Math.ceil(colOf(Math.max(ax, bx) + w))); c++) {
          const x = lx(c)
          const y = ly(r)
          const s = segs[id]
          const t0 = s.L2 ? ((x - ax) * s.dx + (y - ay) * s.dy) / s.L2 : 0
          // 토막 끝 너머로는 1.5m까지만 (폭 40m 길 끝이 반원으로 옆 선로를 덮지 않게 — 굽은 곳의 틈은 도로 면이 채움)
          const over = 1.5 / Math.sqrt(s.L2 || 1)
          if (t0 < -over || t0 > 1 + over) continue
          const t = Math.max(0, Math.min(1, t0))
          if (Math.hypot(x - ax - t * s.dx, y - ay - t * s.dy) <= w) mR[r * W + c] = mC[r * W + c] = 1
        }
    }
  })
  for (let i = 0; i < N; i++) if (mW[i] || !Number.isFinite(Z[i])) mR[i] = 0

  /** 이 자리의 길 높이 (해발): 길마다 가장 가까운 곳의 높이를 '거리 ÷ 폭'으로 섞음. range 안에 길이 없으면 NaN */
  const bestD = new Map<number, { d: number; z: number; hw: number }>()
  const roadZ = (x: number, y: number, range: number, rail: boolean): number => {
    bestD.clear()
    const R = Math.ceil(range / S)
    const p0 = Math.floor(x / S)
    const q0 = Math.floor(y / S)
    for (let p = p0 - R; p <= p0 + R; p++)
      for (let q = q0 - R; q <= q0 + R; q++) {
        const ids = hash.get(hk(p, q))
        if (!ids) continue
        for (const id of ids) {
          const s = segs[id]
          if (s.rail !== rail) continue
          let t = s.L2 ? ((x - s.ax) * s.dx + (y - s.ay) * s.dy) / s.L2 : 0
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const d = Math.hypot(x - s.ax - t * s.dx, y - s.ay - t * s.dy)
          if (d > range) continue
          const o = bestD.get(s.e)
          if (!o || d < o.d) bestD.set(s.e, { d, z: s.za + (s.zb - s.za) * t, hw: s.hw })
        }
      }
    let sw = 0
    let sz = 0
    for (const o of bestD.values()) {
      const k = o.d / (o.hw + 1.5)
      const f = 1 - o.d / range
      const w = (f * f) / (k * k + 0.04) ** 2
      sw += w
      sz += w * o.z
    }
    return sw > 0 ? sz / sw : NaN
  }

  // ── 시가지 땅 고르기 (길을 얹기 전 자연 땅에서): 옹벽을 건너지 않는 번짐
  const wallCell = new Uint8Array(N)
  for (const w of inp.walls) {
    if (w.h !== null && w.h < 0.7) continue
    for (let i = 0; i + 1 < w.pts.length; i++) {
      const [ax, ay] = w.pts[i]
      const [bx, by] = w.pts[i + 1]
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (cell * 0.5)))
      for (let k = 0; k <= n; k++) {
        const c = Math.round(colOf(ax + ((bx - ax) * k) / n))
        const r = Math.round(rowOf(ay + ((by - ay) * k) / n))
        if (c >= 0 && r >= 0 && c < W && r < H) wallCell[r * W + c] = 1
      }
    }
  }
  let cityCells = 0
  if (inp.city > 0 && cell <= 5) {
    // 건물·길에서 25m 안 + 넓게(약 30m) 본 땅 기울기가 완만한 곳
    const near = new Uint8Array(N)
    const src = mR.slice()
    for (const b of inp.buildings) raster(b, (i) => (src[i] = 1))
    const nd = distanceFrom(src, W, H, 25 / cell)
    const wide = blur(Z, mW, W, H, Math.round(14 / cell), 3)
    const u = new Float32Array(N)
    for (let r = 1; r + 1 < H; r++)
      for (let c = 1; c + 1 < W; c++) {
        const i = r * W + c
        if (mW[i] || mB[i] || !Number.isFinite(Z[i]) || nd[i] > 25 / cell) continue
        const sl = Math.hypot(wide[i + 1] - wide[i - 1], wide[i + W] - wide[i - W]) / (2 * cell)
        const t = Math.max(0, Math.min(1, (0.2 - sl) / 0.08))
        u[i] = t * t * (3 - 2 * t)
        if (u[i] > 0.5) {
          near[i] = 1
          cityCells++
        }
      }
    // 물·둔치·옹벽 칸은 이웃과 주고받지 않음
    const shut = new Uint8Array(N)
    for (let i = 0; i < N; i++) if (mW[i] || mB[i] || wallCell[i] || !Number.isFinite(Z[i])) shut[i] = 1
    let a = Z.slice()
    let b = Z.slice()
    const iters = Math.min(80, Math.ceil((inp.city * inp.city) / (0.4 * cell * cell)))
    for (let it = 0; it < iters; it++) {
      for (let r = 0; r < H; r++)
        for (let c = 0; c < W; c++) {
          const i = r * W + c
          if (shut[i]) {
            b[i] = a[i]
            continue
          }
          let s = a[i]
          if (c > 0 && !shut[i - 1]) s += 0.2 * (a[i - 1] - a[i])
          if (c + 1 < W && !shut[i + 1]) s += 0.2 * (a[i + 1] - a[i])
          if (r > 0 && !shut[i - W]) s += 0.2 * (a[i - W] - a[i])
          if (r + 1 < H && !shut[i + W]) s += 0.2 * (a[i + W] - a[i])
          b[i] = s
        }
      ;[a, b] = [b, a]
    }
    for (let i = 0; i < N; i++) if (u[i] > 0) Z[i] += (a[i] - Z[i]) * u[i]
  }

  // ── 길 높이
  let roadCells = 0
  const Rz = new Float32Array(N).fill(NaN)
  const range = 45
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const i = r * W + c
      if (!mR[i]) continue
      roadCells++
      const v = roadZ(lx(c), ly(r), range, false)
      // 가까운 길이 없는 도로 면(주차장 등)은 고른 땅
      Rz[i] = Number.isFinite(v) ? v : Z[i]
    }
  for (let pass = 0; pass < 2; pass++) {
    const q = Rz.slice()
    for (let r = 1; r + 1 < H; r++)
      for (let c = 1; c + 1 < W; c++) {
        const i = r * W + c
        if (!mR[i]) continue
        let s = 2 * q[i]
        let n = 2
        for (const j of [i - 1, i + 1, i - W, i + W])
          if (mR[j]) {
            s += q[j]
            n++
          }
        Rz[i] = s / n
      }
  }
  // 선로 자리 (길이 아닌 곳만): 바닥을 선로 높이로
  const mT = new Uint8Array(N)
  for (const s of segs) {
    if (!s.rail) continue
    const w = 3
    for (let r = Math.max(0, Math.floor(rowOf(Math.max(s.ay, s.ay + s.dy) + w))); r <= Math.min(H - 1, Math.ceil(rowOf(Math.min(s.ay, s.ay + s.dy) - w))); r++)
      for (let c = Math.max(0, Math.floor(colOf(Math.min(s.ax, s.ax + s.dx) - w))); c <= Math.min(W - 1, Math.ceil(colOf(Math.max(s.ax, s.ax + s.dx) + w))); c++) {
        const i = r * W + c
        if (mC[i] || mW[i] || mT[i] || !Number.isFinite(Z[i])) continue
        const x = lx(c)
        const y = ly(r)
        const t = s.L2 ? Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (y - s.ay) * s.dy) / s.L2)) : 0
        if (Math.hypot(x - s.ax - t * s.dx, y - s.ay - t * s.dy) > w) continue
        const v = roadZ(x, y, 12, true)
        // 도로 면이 덮고 선로가 훨씬 낮으면 도로 밑 굴로 지나는 것 — 도로를 파지 않음
        if (!Number.isFinite(v) || (mR[i] && Z[i] - v > RAIL_TUNNEL)) continue
        mT[i] = 1
        mR[i] = 0
        Rz[i] = v
      }
  }

  // ── 길 밖: 가장 가까운 길 칸의 높이와 거리 (옹벽·물을 건너지 않음) → 완충 사면 안으로
  const D = new Float32Array(N).fill(1e9)
  const E = new Float32Array(N).fill(NaN)
  const q: number[] = []
  for (let i = 0; i < N; i++)
    if (mR[i] || mT[i]) {
      D[i] = 0
      E[i] = Rz[i]
      Z[i] = Rz[i]
      q.push(i)
    }
  const reach = Math.max(3, Math.ceil(40 / cell))
  // 거리 순으로 (칸 1 · 대각 1.414 — 통에 나눠 담음)
  const buckets: number[][] = Array.from({ length: reach * 4 + 8 }, () => [])
  for (const i of q) buckets[0].push(i)
  for (let b = 0; b < buckets.length; b++)
    for (let k = 0; k < buckets[b].length; k++) {
      const i = buckets[b][k]
      if (Math.floor(D[i] * 4) !== b) continue
      const r = Math.floor(i / W)
      const c = i - r * W
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue
          const rr = r + dr
          const cc = c + dc
          if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue
          const j = rr * W + cc
          if (mW[j]) continue
          const nd = D[i] + (dr && dc ? 1.414 : 1)
          if (nd >= D[j] || nd > reach) continue
          D[j] = nd
          E[j] = E[i]
          // 옹벽 칸까지는 닿되 그 너머로는 넘기지 않음
          if (!wallCell[j]) buckets[Math.floor(nd * 4)]?.push(j)
        }
    }
  for (let i = 0; i < N; i++) {
    if (mR[i] || mT[i] || mW[i] || !Number.isFinite(E[i]) || !Number.isFinite(Z[i])) continue
    const d = D[i] * cell
    // 길 바로 옆(인도·갓길)은 길 높이, 그 밖은 사면 한도
    const free = Math.max(0, d - Math.max(1.5, cell * 0.75))
    const lim = free * inp.slope
    const v = Math.max(E[i] - lim, Math.min(E[i] + lim, Z[i]))
    const t = Math.min(1, free / 6)
    Z[i] = E[i] + (v - E[i]) * t * (2 - t)
  }

  // 마무리: 길·물·옹벽이 아닌 땅의 칸마다 튀는 요철을 살짝 고름 (사면이 칸 단위로 우툴두툴하지 않게)
  {
    const fixed = new Uint8Array(N)
    for (let i = 0; i < N; i++) if (mR[i] || mT[i] || mW[i] || wallCell[i] || !Number.isFinite(Z[i])) fixed[i] = 1
    let a: Float32Array = Z
    for (let it = 0; it < (cell <= 5 ? 5 : 0); it++) {
      const b = a.slice()
      for (let r = 1; r + 1 < H; r++)
        for (let c = 1; c + 1 < W; c++) {
          const i = r * W + c
          if (fixed[i]) continue
          let s = 0
          let n = 0
          for (const j of [i - 1, i + 1, i - W, i + W])
            if (!wallCell[j] && !mW[j] && Number.isFinite(a[j])) {
              s += a[j]
              n++
            }
          if (n) b[i] = a[i] + 0.5 * (s / n - a[i])
        }
      a = b
    }
    if (a !== Z) Z.set(a)
  }

  // 물가: 물 면 테두리까지의 실제 거리로 기슭을 만듦 (칸마다 파면 물가가 톱니 절벽이 됨)
  if (inp.waterAt && cell <= 5) shore(inp.water, inp.waterAt)

  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) out.z[(r0 + r) * g.nx + c0 + c] = Z[r * W + c]
  const road = new Uint8Array(N)
  const cover = new Uint8Array(N)
  for (let i = 0; i < N; i++) {
    road[i] = mR[i] || mT[i] ? 1 : 0
    cover[i] = mR[i] || mT[i] ? 1 : mB[i] && !mW[i] ? 2 : 0
  }
  return { grid: out, road, cover, win, stats: { roadCells, cityCells } }

  function shore(polys: Poly[], waterAt: (x: number, y: number) => number | null) {
    const R = 6
    const d2 = new Float32Array(N).fill(1e9)
    const px = new Float32Array(N)
    const py = new Float32Array(N)
    for (const p of polys)
      for (const ring of [p.outer, ...p.holes])
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [ax, ay] = ring[j]
          const [bx, by] = ring[i]
          // 모형 범위에서 잘린 변은 물가가 아님
          if (Math.min(Math.abs(ax), Math.abs(bx)) > half - 0.5 || Math.min(Math.abs(ay), Math.abs(by)) > half - 0.5) continue
          const L2 = (bx - ax) ** 2 + (by - ay) ** 2
          for (let r = Math.max(0, Math.floor(rowOf(Math.max(ay, by) + R))); r <= Math.min(H - 1, Math.ceil(rowOf(Math.min(ay, by) - R))); r++)
            for (let c = Math.max(0, Math.floor(colOf(Math.min(ax, bx) - R))); c <= Math.min(W - 1, Math.ceil(colOf(Math.max(ax, bx) + R))); c++) {
              const x = lx(c)
              const y = ly(r)
              const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2)) : 0
              const qx = ax + (bx - ax) * t
              const qy = ay + (by - ay) * t
              const d = (x - qx) ** 2 + (y - qy) ** 2
              const k = r * W + c
              if (d < d2[k]) {
                d2[k] = d
                px[k] = qx
                py[k] = qy
              }
            }
        }
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++) {
        const k = r * W + c
        if (d2[k] > R * R || mR[k] || mT[k] || wallCell[k] || !Number.isFinite(Z[k])) continue
        const d = Math.sqrt(d2[k])
        const x = lx(c)
        const y = ly(r)
        const ux = d > 1e-3 ? (px[k] - x) / d : 0
        const uy = d > 1e-3 ? (py[k] - y) / d : 0
        const inn = (o: number) => waterAt(px[k] + ux * o, py[k] + uy * o)
        const lv = mW[k] ? waterAt(x, y) : (inn(cell * 0.7) ?? inn(cell * 0.2) ?? inn(0))
        if (lv === null) continue
        const w = lv + z0
        if (mW[k]) {
          Z[k] = Math.max(Z[k], w - 0.12 - 0.7 * d)
          continue
        }
        // 사이에 옹벽(호안)이 있으면 그대로
        let wall = false
        for (let o = cell * 0.5; o < d && !wall; o += cell * 0.5) {
          const cc = Math.round(colOf(x + ux * o))
          const rr = Math.round(rowOf(y + uy * o))
          if (cc >= 0 && rr >= 0 && cc < W && rr < H && wallCell[rr * W + cc]) wall = true
        }
        if (wall) continue
        Z[k] = Math.min(Z[k], w + 0.1 + 0.45 * d + 0.07 * d * d)
        // 물 한 칸 밖까지 파 둔 것을 물가 위로 되돌림 — 물이 두 칸 넘게 넓은 곳만 (좁은 물길은 판 채로)
        const cc = Math.round(colOf(px[k] + ux * cell * 1.5))
        const rr = Math.round(rowOf(py[k] + uy * cell * 1.5))
        if (cc >= 0 && rr >= 0 && cc < W && rr < H && mW[rr * W + cc]) Z[k] = Math.max(Z[k], w + 0.25 * d)
      }
  }
}

/** 칸 거리 (3-4 거리 근사), max 칸까지 */
function distanceFrom(src: Uint8Array, W: number, H: number, max: number): Float32Array {
  const D = new Float32Array(W * H).fill(1e9)
  for (let i = 0; i < D.length; i++) if (src[i]) D[i] = 0
  const relax = (i: number, j: number, d: number) => {
    if (D[j] + d < D[i]) D[i] = D[j] + d
  }
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const i = r * W + c
      if (c) relax(i, i - 1, 1)
      if (r) relax(i, i - W, 1)
      if (r && c) relax(i, i - W - 1, 1.414)
      if (r && c + 1 < W) relax(i, i - W + 1, 1.414)
    }
  for (let r = H - 1; r >= 0; r--)
    for (let c = W - 1; c >= 0; c--) {
      const i = r * W + c
      if (c + 1 < W) relax(i, i + 1, 1)
      if (r + 1 < H) relax(i, i + W, 1)
      if (r + 1 < H && c + 1 < W) relax(i, i + W + 1, 1.414)
      if (r + 1 < H && c) relax(i, i + W - 1, 1.414)
      if (D[i] > max) D[i] = Math.max(D[i], max + 1)
    }
  return D
}

/** 상자 흐림을 passes번 (skip 칸은 빼고 평균) */
function blur(Z: Float32Array, skip: Uint8Array, W: number, H: number, rad: number, passes: number): Float32Array {
  const N = W * H
  let v: Float32Array = new Float32Array(N)
  let w: Float32Array = new Float32Array(N)
  for (let i = 0; i < N; i++)
    if (!skip[i] && Number.isFinite(Z[i])) {
      v[i] = Z[i]
      w[i] = 1
    }
  const run = (src: Float32Array): Float32Array => {
    const tmp = new Float32Array(N)
    const res = new Float32Array(N)
    for (let r = 0; r < H; r++) {
      let s = 0
      for (let c = 0; c <= Math.min(rad, W - 1); c++) s += src[r * W + c]
      for (let c = 0; c < W; c++) {
        tmp[r * W + c] = s
        if (c + rad + 1 < W) s += src[r * W + c + rad + 1]
        if (c - rad >= 0) s -= src[r * W + c - rad]
      }
    }
    for (let c = 0; c < W; c++) {
      let s = 0
      for (let r = 0; r <= Math.min(rad, H - 1); r++) s += tmp[r * W + c]
      for (let r = 0; r < H; r++) {
        res[r * W + c] = s / ((2 * rad + 1) * (2 * rad + 1))
        if (r + rad + 1 < H) s += tmp[(r + rad + 1) * W + c]
        if (r - rad >= 0) s -= tmp[(r - rad) * W + c]
      }
    }
    return res
  }
  for (let p = 0; p < passes; p++) {
    v = run(v)
    w = run(w)
  }
  const out = new Float32Array(N)
  for (let i = 0; i < N; i++) out[i] = w[i] > 1e-6 ? v[i] / w[i] : Z[i]
  return out
}

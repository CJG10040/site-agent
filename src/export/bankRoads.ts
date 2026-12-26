// 옹벽으로 나뉜 위아래 도로 (2026-12-27 사용자 사진 — 무진대로 유덕교: 본선이 옹벽 위로 네거리를 건너고, 옆길은 옹벽 아래에서 올라와 본선과 만남).
//
// 이런 도로가 수치지도에 적히는 법 (광주·전남·전북에서 확인):
//  - 다리 면 네 귀퉁이에서 옹벽 '상단' 선이 양쪽으로 뻗고, 그 사이가 둑 위 본선. 옆길은 그 선 바로 바깥
//  - 옹벽에 적힌 '높이'(1·2m)는 실제 높이가 아님 — 20m와 25m 등고선이 옹벽 선에 겹쳐 지나가는 것이 진짜 높이 차(수직으로 떨어지는 벽)
//  - 높이를 아는 곳은 도로 위 표고점과, 등고선이 길을 '가로지르는' 자리. 옹벽을 따라가는 등고선은 위인지 아래인지 알 수 없음
// 지형 격자는 이 등고선·표고점을 옹벽과 상관없이 삼각망으로 이어, 옆길이 2~3m 떠오르고 옹벽은 1~2m 턱으로 줄었음.
//
// → 도로 칸끼리 이어 높이를 다시 풂: 옹벽 선과 다리 끝(교대)은 넘지 못하고, 표고점과 가로지르는 등고선에 묶고, 옹벽에서 먼 곳은 원래 지형을 따름.
//   풀어 보니 옹벽 위아래가 눈에 띄게 다른 곳에만 적용 (나머지 땅은 그대로).

import type { TerrainGrid } from '../lib/terrain'
import type { UnderRoad } from './bridges'
import type { Poly, XY } from './deckLevels'
import { chamfer } from './riverGround'

export interface BankIn {
  X0: number
  Y0: number
  half: number
  roads: Poly[]
  walls: { pts: XY[]; kind: string; top: boolean }[]
  contours: { pts: XY[]; z: number }[]
  /** 표고점 (해발) */
  spots: { x: number; y: number; z: number }[]
  /** 다리·고가 (밑길을 알면 under) */
  decks: { polys: Poly[]; under?: UnderRoad[] }[]
  /** 차도 중심선 */
  lanes: { pts: XY[]; w: number }[]
  water: Poly[]
  /** 지하차도·지하주차장 경사로 둘레 — 따로 다룸 (underpass.ts) */
  skip?: (x: number, y: number) => boolean
}

/** 옹벽에서 이만큼 안의 도로만 봄 (m) */
const REACH = 120
/** 옹벽에서 이만큼 안은 원래 지형을 믿지 않음 → 이만큼 밖은 믿음 (m) */
const DOUBT = 9
const TRUST = 24
/** 높이를 아는 자리에서 길을 따라 이만큼 안은 원래 지형을 안 봄, 그 너머 이만큼에 걸쳐 다시 믿음 (m) */
const KNOWN = 40
const BLUR = 60
/** 이만큼 안은 푼 높이 그대로, 그 밖은 원래 지형으로 서서히 (m) */
const FULL = 40
const FADE = 80
/** 위아래가 이만큼 넘게 다른 옹벽만 (m) */
const RISE = 2
/** 옹벽 양쪽이 모두 도로인 길이가 이만큼은 되어야 (m) */
const BOTH = 15
/** 길을 가로지르는 쪽은 이만큼 더 세게 이음 (길은 가로로 평평함) */
const FLAT = 10

const len = (a: XY, b: XY) => Math.hypot(b[0] - a[0], b[1] - a[1])

function walk(pts: XY[], step: number, f: (p: XY, dir: XY) => void): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]]
    const L = len(a, b)
    if (L < 1e-6) continue
    const n = Math.max(1, Math.ceil(L / step))
    const d: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
    for (let t = 0; t < n; t++) f([a[0] + ((b[0] - a[0]) * (t + 0.5)) / n, a[1] + ((b[1] - a[1]) * (t + 0.5)) / n], d)
  }
}

/** 두 선분이 엇갈리는지 */
export function hits(a: XY, b: XY, c: XY, d: XY): boolean {
  const o = (p: XY, q: XY, r: XY) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return o(a, b, c) > 0 !== o(a, b, d) > 0 && o(c, d, a) > 0 !== o(c, d, b) > 0
}

/**
 * 옹벽 위아래 도로의 높이를 다시 풂 (g를 바로 고침)
 * @returns walls = 도로를 위아래로 나누는 옹벽의 번호 → 양쪽 도로의 높이 차(m) — 지도에 적힌 높이 대신 이만큼까지 세움.
 *   ends = 그 옹벽에 이어진 다리의 교대 선 (도로를 고를 때 다리 밑 길과 섞지 않게)
 */
export function bankRoads(g: TerrainGrid, inp: BankIn): { cells: number; walls: Map<number, number>; ends: XY[][] } {
  const none = { cells: 0, walls: new Map<number, number>(), ends: [] as XY[][] }
  const { X0, Y0, half } = inp
  const cell = g.cell
  const lim = half + 20
  const c0 = Math.max(0, Math.floor((X0 - lim - g.x0) / cell))
  const c1 = Math.min(g.nx - 1, Math.ceil((X0 + lim - g.x0) / cell))
  const r0 = Math.max(0, Math.floor((g.y0 - (Y0 + lim)) / cell))
  const r1 = Math.min(g.ny - 1, Math.ceil((g.y0 - (Y0 - lim)) / cell))
  const [W, H] = [c1 - c0 + 1, r1 - r0 + 1]
  if (W < 8 || H < 8) return none
  const N = W * H
  const X = (i: number) => g.x0 + (c0 + (i % W) + 0.5) * cell - X0
  const Y = (i: number) => g.y0 - (r0 + Math.floor(i / W) + 0.5) * cell - Y0
  const at = (x: number, y: number) => {
    const c = Math.floor((x + X0 - g.x0) / cell) - c0
    const r = Math.floor((g.y0 - y - Y0) / cell) - r0
    return c < 0 || r < 0 || c >= W || r >= H ? -1 : r * W + c
  }
  const fill = (polys: Poly[], v: Uint8Array) => {
    for (const p of polys) {
      const xs = p.outer.map((q) => q[0])
      const ys = p.outer.map((q) => q[1])
      const a = Math.max(0, Math.floor((Math.min(...xs) + X0 - g.x0) / cell) - c0)
      const b = Math.min(W - 1, Math.ceil((Math.max(...xs) + X0 - g.x0) / cell) - c0)
      const s = Math.max(0, Math.floor((g.y0 - Math.max(...ys) - Y0) / cell) - r0)
      const t = Math.min(H - 1, Math.ceil((g.y0 - Math.min(...ys) - Y0) / cell) - r0)
      for (let r = s; r <= t; r++) {
        // 줄마다 변과 만나는 자리로 채움
        const y = g.y0 - (r0 + r + 0.5) * cell - Y0
        const cuts: number[] = []
        for (const ring of [p.outer, ...p.holes])
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [[ax, ay], [bx, by]] = [ring[i], ring[j]]
            if (ay > y !== by > y) cuts.push(ax + ((bx - ax) * (y - ay)) / (by - ay))
          }
        cuts.sort((q, w) => q - w)
        for (let k = 0; k + 1 < cuts.length; k += 2)
          for (let c = Math.max(a, Math.ceil((cuts[k] + X0 - g.x0) / cell - 0.5) - c0); c <= Math.min(b, Math.floor((cuts[k + 1] + X0 - g.x0) / cell - 0.5) - c0); c++) v[r * W + c] = 1
      }
    }
  }
  const road = new Uint8Array(N)
  fill(inp.roads, road)
  const deck = new Uint8Array(N)
  fill(inp.decks.flatMap((d) => d.polys), deck)
  const wet = new Uint8Array(N)
  fill(inp.water, wet)

  // ── 양쪽이 모두 도로인 옹벽
  const firm = inp.walls.map((w, id) => ({ ...w, id })).filter((w) => w.pts.length > 1 && !/제방/.test(w.kind) && !(inp.skip && w.pts.filter(([x, y]) => inp.skip!(x, y)).length * 2 > w.pts.length))
  const paved = (x: number, y: number) => {
    const i = at(x, y)
    return i >= 0 && road[i] === 1 && !deck[i]
  }
  const split = firm.filter((w) => {
    let both = 0
    walk(w.pts, 2, ([x, y], [dx, dy]) => {
      if ([-1, 1].every((s) => [2, 4, 6, 8].some((d) => paved(x - dy * s * d, y + dx * s * d)))) both += 2
    })
    return both >= BOTH
  })
  if (!split.length) return none

  // ── 넘지 못하는 선: 옹벽, 그리고 다리 끝(밑길과 나란한 변 = 교대). 옹벽 끝이 다리에 닿을 듯하면 다리까지 이음
  const cuts: [XY, XY][] = []
  /** 밑길과 나란한 다리의 변 */
  const abut: [XY, XY][] = []
  for (const d of inp.decks)
    for (const p of d.polys)
      p.outer.forEach((a, i) => {
        const b = p.outer[(i + 1) % p.outer.length]
        const L = len(a, b)
        if (L < 0.5) return
        const m: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        let [best, cos] = [Infinity, 0]
        for (const u of d.under ?? [])
          for (let k = 2; k < u.pts.length; k += 2) {
            const [q, s] = [u.pts[k - 2], u.pts[k]]
            const e = Math.hypot(s[0] - m[0], s[1] - m[1])
            if (e < best) [best, cos] = [e, Math.abs(((s[0] - q[0]) * (b[0] - a[0]) + (s[1] - q[1]) * (b[1] - a[1])) / (L * (len(q, s) || 1)))]
          }
        // (밑길을 모르면 어느 변인지 알 수 없어 모두 막음 — 다리 밑은 건드리지 않음)
        if (best === Infinity || cos > 0.7) abut.push([a, b])
      })
  for (const w of firm) {
    for (let i = 0; i + 1 < w.pts.length; i++) cuts.push([w.pts[i], w.pts[i + 1]])
    for (const e of [w.pts[0], w.pts[w.pts.length - 1]]) {
      let [best, to]: [number, XY | null] = [5, null]
      for (const [a, b] of abut) {
        const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
        const t = Math.max(0, Math.min(1, ((e[0] - a[0]) * sx + (e[1] - a[1]) * sy) / (sx * sx + sy * sy || 1)))
        const q: XY = [a[0] + sx * t, a[1] + sy * t]
        if (len(e, q) < best) [best, to] = [len(e, q), q]
      }
      if (to && best > 0.05) cuts.push([e, to])
    }
  }
  cuts.push(...abut)
  const by = new Map<number, [XY, XY][]>()
  for (const s of cuts) {
    const put = new Set<number>()
    const n = Math.max(1, Math.ceil(len(s[0], s[1]) / (cell / 2)))
    for (let t = 0; t <= n; t++) {
      const i = at(s[0][0] + ((s[1][0] - s[0][0]) * t) / n, s[0][1] + ((s[1][1] - s[0][1]) * t) / n)
      if (i < 0) continue
      const [c, r] = [i % W, Math.floor(i / W)]
      for (let y = Math.max(0, r - 1); y <= Math.min(H - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(W - 1, c + 1); x++) put.add(y * W + x)
    }
    for (const i of put) by.get(i)?.push(s) ?? by.set(i, [s])
  }
  const blocked = (i: number, j: number) => {
    const s = by.get(i)
    if (!s) return false
    const [a, b]: XY[] = [[X(i), Y(i)], [X(j), Y(j)]]
    return s.some(([p, q]) => hits(a, b, p, q))
  }
  /** 위아래를 나누는 옹벽까지의 거리 (m) */
  const line = new Uint8Array(N)
  for (const w of split) walk(w.pts, cell / 2, ([x, y]) => { const i = at(x, y); if (i >= 0) line[i] = 1 })
  const far = chamfer(line, W, H).map((v) => v * cell)
  /** 교대까지의 거리 (m) */
  const lids = new Uint8Array(N)
  for (const [a, b] of abut) walk([a, b], cell / 2, ([x, y]) => { const i = at(x, y); if (i >= 0) lids[i] = 1 })
  const toEnd = chamfer(lids, W, H).map((v) => v * cell)
  /** 넘지 못하는 선까지의 거리 (칸) — 이 가까이의 등고선·표고점은 위인지 아래인지 모름 */
  const edge = new Uint8Array(N)
  for (const [a, b] of cuts) walk([a, b], cell / 2, ([x, y]) => { const i = at(x, y); if (i >= 0) edge[i] = 1 })

  // ── 푸는 칸: 옹벽 둘레의 도로와 옹벽에 붙은 좁은 띠. 밑길을 모르는 다리 밑과 물은 뺌
  const blind = new Uint8Array(N)
  fill(inp.decks.filter((d) => !d.under?.some((u) => !u.walk)).flatMap((d) => d.polys), blind)
  const D = new Uint8Array(N)
  for (let i = 0; i < N; i++) if (far[i] < REACH && !wet[i] && !blind[i] && (road[i] || far[i] < 5) && !inp.skip?.(X(i), Y(i))) D[i] = 1
  const z = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    z[i] = g.z[(r0 + Math.floor(i / W)) * g.nx + c0 + (i % W)]
    if (!Number.isFinite(z[i])) D[i] = 0
  }
  const was = z.slice()

  // ── 길 방향 (가장 가까운 중심선)
  const way = new Float32Array(N).fill(NaN)
  {
    const best = new Float32Array(N).fill(Infinity)
    for (const l of inp.lanes) {
      const R = Math.ceil(Math.max(8, l.w / 2 + 4) / cell)
      walk(l.pts, cell, ([x, y], [dx, dy]) => {
        const i = at(x, y)
        if (i < 0 || far[i] > REACH) return
        const [c, r] = [i % W, Math.floor(i / W)]
        const a = Math.atan2(dy, dx)
        for (let q = Math.max(0, r - R); q <= Math.min(H - 1, r + R); q++)
          for (let p = Math.max(0, c - R); p <= Math.min(W - 1, c + R); p++) {
            const d = (p - c) ** 2 + (q - r) ** 2
            if (d < best[q * W + p]) [best[q * W + p], way[q * W + p]] = [d, a]
          }
      })
    }
  }

  // ── 높이를 아는 자리
  const pin = new Map<number, { s: number; n: number }>()
  const setPin = (i: number, v: number) => {
    const o = pin.get(i)
    if (o) [o.s, o.n] = [o.s + v, o.n + 1]
    else pin.set(i, { s: v, n: 1 })
  }
  const nearEdge = (i: number) => {
    const [c, r] = [i % W, Math.floor(i / W)]
    for (let q = Math.max(0, r - 1); q <= Math.min(H - 1, r + 1); q++) for (let p = Math.max(0, c - 1); p <= Math.min(W - 1, c + 1); p++) if (edge[q * W + p]) return true
    return false
  }
  /** 길을 가로질러 도로 끝(또는 옹벽)까지 같은 높이로 */
  const across = (i: number, v: number) => {
    setPin(i, v)
    if (Number.isNaN(way[i])) return
    const n: XY = [-Math.sin(way[i]), Math.cos(way[i])]
    for (const s of [-1, 1]) {
      let last = i
      for (let d = cell * 0.7; d < 30; d += cell * 0.7) {
        const j = at(X(i) + n[0] * s * d, Y(i) + n[1] * s * d)
        if (j === last) continue
        if (j < 0 || !D[j] || !road[j] || deck[j] !== deck[i] || blocked(last, j)) break
        setPin(j, v)
        last = j
      }
    }
  }
  for (const s of inp.spots) {
    const i = at(s.x, s.y)
    if (i < 0 || !D[i] || !road[i] || deck[i] || edge[i]) continue
    across(i, s.z)
  }
  // (다리 끝 8m 안의 등고선은 둑 끝을 감아 도는 비탈 — 길 높이가 아님: 광주 산월 R-A2교)
  for (const c of inp.contours) {
    walk(c.pts, cell / 2, ([x, y], [dx, dy]) => {
      const i = at(x, y)
      if (i < 0 || !D[i] || !road[i] || deck[i] || toEnd[i] < 8 || nearEdge(i) || Number.isNaN(way[i])) return
      if (Math.abs(dx * Math.cos(way[i]) + dy * Math.sin(way[i])) > 0.7) return
      setPin(i, c.z)
    })
  }

  // ── 풀기: 이웃 칸과의 이음(가로로 세게) + 옹벽에서 먼 곳은 원래 지형
  const ids: number[] = []
  for (let i = 0; i < N; i++) if (D[i]) ids.push(i)
  const nb = new Int32Array(ids.length * 4).fill(-1)
  const cw = new Float32Array(ids.length * 4)
  const ww = new Float32Array(ids.length)
  ids.forEach((i, k) => {
    const [c, r] = [i % W, Math.floor(i / W)]
    const side = [c > 0 ? i - 1 : -1, c + 1 < W ? i + 1 : -1, r > 0 ? i - W : -1, r + 1 < H ? i + W : -1]
    const cos2 = Number.isNaN(way[i]) ? 0.5 : Math.cos(way[i]) ** 2
    side.forEach((j, q) => {
      if (j < 0 || !D[j] || blocked(i, j)) return
      // (다리 밑과 다리 앞뒤는 교대에서 이미 끊김)
      nb[4 * k + q] = j
      cw[4 * k + q] = 1 + FLAT * (q < 2 ? 1 - cos2 : cos2)
    })
    const t = Math.max(0, Math.min(1, (far[i] - DOUBT) / (TRUST - DOUBT)))
    // (다리 끝 둘레의 원래 지형은 다리 밑 낮은 땅과 섞여 있음 → 40m 밖부터 온전히 믿음)
    const e = Math.max(0, Math.min(1, (toEnd[i] - 10) / 30))
    ww[k] = deck[i] ? 0 : 0.6 * t * t * e * e + (far[i] > REACH - 2 * cell ? 50 : 0)
  })
  // 높이를 아는 자리에서 길을 따라 40m 안은 그 높이끼리 이음 — 원래 지형은 옹벽에 겹친 등고선 쪽으로 끌려 표고점 사이가 처져 있음
  {
    const where = new Map(ids.map((i, k) => [i, k]))
    const away = new Int32Array(ids.length).fill(-1)
    const queue: number[] = []
    for (const [i, o] of pin) {
      const k = where.get(i)
      if (k !== undefined) {
        away[k] = 0
        z[i] = o.s / o.n
        queue.push(k)
      }
    }
    for (let q = 0; q < queue.length; q++) {
      const k = queue[q]
      if (away[k] * cell > KNOWN + BLUR) continue
      for (let e = 0; e < 4; e++) {
        const j = nb[4 * k + e]
        const o = j < 0 ? undefined : where.get(j)
        if (o === undefined || away[o] >= 0) continue
        away[o] = away[k] + 1
        // (가장 가까운 아는 높이에서 풀기 시작 — 긴 길도 금방 풀림)
        z[j] = z[ids[k]]
        queue.push(o)
      }
    }
    ids.forEach((_, k) => {
      if (away[k] >= 0 && ww[k] < 1) ww[k] *= Math.max(0, Math.min(1, (away[k] * cell - KNOWN) / BLUR))
    })
  }
  const lock = new Uint8Array(N)
  for (const [i, o] of pin) {
    z[i] = o.s / o.n
    lock[i] = 1
  }
  // 아무 데도 묶이지 않은 외딴 조각은 원래 땅
  {
    const seen = new Uint8Array(N)
    const where = new Map(ids.map((i, k) => [i, k]))
    for (const s of ids) {
      if (seen[s]) continue
      const part = [s]
      seen[s] = 1
      let tied = false
      for (let q = 0; q < part.length; q++) {
        const k = where.get(part[q])!
        if (lock[part[q]] || ww[k] > 0) tied = true
        for (let e = 0; e < 4; e++) {
          const j = nb[4 * k + e]
          if (j >= 0 && !seen[j]) {
            seen[j] = 1
            part.push(j)
          }
        }
      }
      if (!tied) for (const i of part) lock[i] = 1
    }
  }
  // (되풀이 계산이 길어 필요한 칸만 이어 붙인 배열로)
  {
    const slot = new Int32Array(N).fill(-1)
    ids.forEach((i, k) => (slot[i] = k))
    const K = ids.length
    const v = new Float64Array(K + 1)
    for (let k = 0; k < K; k++) v[k] = z[ids[k]]
    const free = ids.flatMap((i, k) => (lock[i] ? [] : [k]))
    const M = free.length
    const to = new Int32Array(M * 4).fill(K)
    const c = new Float64Array(M * 4)
    const base = new Float64Array(M)
    free.forEach((k, q) => {
      let sum = ww[k]
      for (let e = 0; e < 4; e++) if (nb[4 * k + e] >= 0) sum += cw[4 * k + e]
      if (!sum) return void (base[q] = v[k])
      base[q] = (ww[k] * was[ids[k]]) / sum
      for (let e = 0; e < 4; e++)
        if (nb[4 * k + e] >= 0) {
          to[4 * q + e] = slot[nb[4 * k + e]]
          c[4 * q + e] = cw[4 * k + e] / sum
        }
    })
    for (let t = 0; t < 2000; t++) {
      let most = 0
      for (let n = 0; n < M; n++) {
        const q = t % 2 ? M - 1 - n : n
        const f = 4 * q
        const k = free[q]
        const d = (base[q] + c[f] * v[to[f]] + c[f + 1] * v[to[f + 1]] + c[f + 2] * v[to[f + 2]] + c[f + 3] * v[to[f + 3]] - v[k]) * 1.93
        v[k] += d
        if (d > most) most = d
        else if (-d > most) most = -d
      }
      if (most < 0.0004) break
    }
    for (const k of free) z[ids[k]] = v[k]
  }

  // ── 위아래가 눈에 띄게 다른 옹벽만 남김
  const kept = new Map<number, number>()
  const keptLine = new Uint8Array(N)
  for (const w of split) {
    const dz: number[] = []
    walk(w.pts, 2, ([x, y], [dx, dy]) => {
      const side = [-1, 1].map((s) => {
        for (const d of [cell, cell * 2, cell * 3]) {
          const i = at(x - dy * s * d, y + dx * s * d)
          if (i >= 0 && D[i] && !deck[i] && !edge[i]) return z[i]
        }
        return NaN
      })
      const v = Math.abs(side[0] - side[1])
      if (Number.isFinite(v)) dz.push(v)
    })
    if (dz.length < 5) continue
    dz.sort((a, b) => a - b)
    if (dz[Math.floor(dz.length * 0.75)] < RISE) continue
    kept.set(w.id, dz[Math.floor(dz.length * 0.9)])
    walk(w.pts, cell / 2, ([x, y]) => { const i = at(x, y); if (i >= 0) keptLine[i] = 1 })
  }
  if (!kept.size) return none
  const away = chamfer(keptLine, W, H)
  let cells = 0
  for (const i of ids) {
    const d = away[i] * cell
    if (d >= FADE) continue
    const k = d <= FULL ? 1 : (FADE - d) / (FADE - FULL)
    const v = was[i] + (z[i] - was[i]) * k
    if (Math.abs(v - was[i]) < 0.02) continue
    g.z[(r0 + Math.floor(i / W)) * g.nx + c0 + (i % W)] = v
    cells++
  }
  const ends = abut.filter(([a, b]) => [a, b].some((p) => { const i = at(p[0], p[1]); return i >= 0 && away[i] * cell < 8 })).map(([a, b]) => [a, b])
  return { cells, walls: kept, ends }
}

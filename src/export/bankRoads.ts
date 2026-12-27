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
import { inPoly, overDir, type UnderRoad } from './bridges'
import type { Poly, XY } from './deckLevels'
import { chamfer } from './riverGround'
import type { DeckJoin } from './roadNet'

export interface BankIn {
  X0: number
  Y0: number
  half: number
  roads: Poly[]
  walls: { pts: XY[]; kind: string; top: boolean }[]
  contours: { pts: XY[]; z: number }[]
  /** 표고점 (해발) */
  spots: { x: number; y: number; z: number }[]
  /** 둘레 지형과 안 맞아 뺀 표고점 — 다리 위에 찍힌 것만 상판 높이로 씀 (땅보다 몇 m 높아 '튀는 점'으로 걸러짐) */
  dropped?: { x: number; y: number; z: number }[]
  /** 다리·고가 (밑길을 알면 under) */
  decks: { polys: Poly[]; under?: UnderRoad[]; joins?: DeckJoin[] }[]
  /** 정밀도로지도 노면 높이 (해발) */
  hd?: { x: number; y: number; z: number }[]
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
const KNOWN = 100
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

/** 점에서 선분까지 (m) */
function toSeg(x: number, y: number, a: XY, b: XY): number {
  const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / (sx * sx + sy * sy || 1)))
  return Math.hypot(a[0] + sx * t - x, a[1] + sy * t - y)
}

/** 두 선분이 엇갈리는지 */
export function hits(a: XY, b: XY, c: XY, d: XY): boolean {
  const o = (p: XY, q: XY, r: XY) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return o(a, b, c) > 0 !== o(a, b, d) > 0 && o(c, d, a) > 0 !== o(c, d, b) > 0
}

/**
 * 옹벽 위아래 도로의 높이를 다시 풂 (g를 바로 고침)
 * @returns walls = 도로를 위아래로 나누는 옹벽의 번호 → 양쪽 도로의 높이 차(m) — 지도에 적힌 높이 대신 이만큼까지 세움.
 *   solved = 높이를 확실히 푼 도로 칸 (격자 번호). ends = 그 옹벽에 이어진 다리의 교대 선 (도로를 고를 때 다리 밑 길과 섞지 않게)
 */
export function bankRoads(g: TerrainGrid, inp: BankIn): { cells: number; walls: Map<number, number>; ends: XY[][]; solved: Set<number> } {
  const none = { cells: 0, walls: new Map<number, number>(), ends: [] as XY[][], solved: new Set<number>() }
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
  /** 원래 지형 높이 */
  const raw = (x: number, y: number) => {
    const i = at(x, y)
    return i < 0 ? NaN : g.z[(r0 + Math.floor(i / W)) * g.nx + c0 + (i % W)]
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
  /** 다리마다 그 교대 (다리 위 길을 양쪽에서 이을 때) */
  const mine = new Map<BankIn['decks'][number], [XY, XY][]>()
  /** 다리마다 밑길의 높이 (해발) */
  const under = new Map<BankIn['decks'][number], number>()
  for (const d of inp.decks) {
    const over = overDir(d.joins ?? [])
    for (const p of d.polys) {
      const end = p.outer.map(() => false)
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
        // 다리 위 길이 드나드는 끝 변은 밑길이 비스듬해도 교대
        const enters = !!over && Math.abs(((b[0] - a[0]) * over[0] + (b[1] - a[1]) * over[1]) / L) < 0.75 && d.joins!.some((j) => Math.hypot(j.x - m[0], j.y - m[1]) < j.r + 3)
        if (best !== Infinity && cos <= 0.7 && !enters) return
        abut.push([a, b])
        if (enters) mine.get(d)?.push([a, b]) ?? mine.set(d, [[a, b]])
        end[i] = enters
      })
      // 끝이 계단 모양인 다리: 같은 쪽을 보는 두 끝 변 사이의 옆면도 교대
      // (2026-12-27 유촌3교: 북쪽은 8m, 남쪽은 80m짜리 옆면으로 본선 높이가 다리 밑을 지나 옆길까지 새어 4m 솟고 상판에 구멍이 났음)
      if (!over) continue
      const n = p.outer.length
      const along = p.outer.map((q) => q[0] * over[0] + q[1] * over[1])
      const size = Math.max(...along) - Math.min(...along)
      /** 밑길의 높이 */
      const lows = (d.under ?? []).filter((u) => !u.walk).flatMap((u) => u.pts.filter((q) => inPoly(q, p)).map(([x, y]) => raw(x, y))).filter(Number.isFinite).sort((a, b) => a - b)
      const low = lows.length ? lows[lows.length >> 2] : NaN
      if (lows.length) under.set(d, Math.min(low, under.get(d) ?? Infinity))
      const ccw = p.outer.reduce((t, q, i) => t + q[0] * p.outer[(i + 1) % n][1] - p.outer[(i + 1) % n][0] * q[1], 0) > 0 ? 1 : -1
      /** 끝 변이 보는 쪽 (다리 방향 ±1, 끝 변이 아니면 0): 다리를 가로지르고, 바로 밖이 밑길보다 한참 높은 도로 */
      const facing = p.outer.map((a, i) => {
        const b = p.outer[(i + 1) % n]
        const L = len(a, b)
        if (L < 0.5) return 0
        const o: XY = [((b[1] - a[1]) / L) * ccw, (-(b[0] - a[0]) / L) * ccw]
        const f = o[0] * over[0] + o[1] * over[1]
        if (Math.abs(f) < 0.6) return 0
        if (end[i]) return Math.sign(f)
        const m: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        return L >= 3 && [5, 9].some((e) => paved(m[0] + o[0] * e, m[1] + o[1] * e) && raw(m[0] + o[0] * e, m[1] + o[1] * e) > low + 3) ? Math.sign(f) : 0
      })
      for (let i = 0; i < n; i++) {
        if (!facing[i] || facing[(i + 1) % n]) continue
        const run: [XY, XY][] = []
        let sum = 0
        let k = (i + 1) % n
        for (; !facing[k] && sum <= size * 0.7; k = (k + 1) % n) {
          run.push([p.outer[k], p.outer[(k + 1) % n]])
          sum += len(...run[run.length - 1])
        }
        if (k === i || !facing[k] || facing[k] !== facing[i]) continue
        abut.push(...run)
        // (옆면을 사이에 둔 상판과 둑길은 같은 길 → 상판에 적힌 높이에 함께 묶음)
        mine.get(d)?.push(...run) ?? mine.set(d, [...run])
        for (const q of [i, k]) if (!end[q]) {
          end[q] = true
          const e: [XY, XY] = [p.outer[q], p.outer[(q + 1) % n]]
          abut.push(e)
          mine.get(d)?.push(e) ?? mine.set(d, [e])
        }
      }
    }
  }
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
  const spans = inp.decks.flatMap((d) => d.polys).map((p) => ({ p, b: [Math.min(...p.outer.map((q) => q[0])), Math.min(...p.outer.map((q) => q[1])), Math.max(...p.outer.map((q) => q[0])), Math.max(...p.outer.map((q) => q[1]))] }))
  /** 상판 바로 앞의 점을 놓치지 않게 칸이 아니라 점의 자리로 */
  const onDeck = (x: number, y: number) => spans.some(({ p, b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inPoly([x, y], p))
  /** 상판 둘레 1.5m 안 */
  const rimmed = (x: number, y: number) =>
    spans.some(({ p, b }) => x >= b[0] - 1.5 && x <= b[2] + 1.5 && y >= b[1] - 1.5 && y <= b[3] + 1.5 && p.outer.some((a, i) => toSeg(x, y, a, p.outer[(i + 1) % p.outer.length]) < 1.5))
  /** 그 점이 놓인 쪽의 가장 가까운 도로 칸 — 칸(5m)이 옹벽에 걸치면 칸 가운데가 벽 너머일 수 있어, 벽을 넘지 않는 칸에 (2026-12-27: 넓은 범위에서 옹벽 옆 표고점을 버려 본선이 꺼졌음) */
  const place = (x: number, y: number): number => {
    const i = at(x, y)
    if (i < 0) return -1
    const [c, r] = [i % W, Math.floor(i / W)]
    let [best, to] = [Infinity, -1]
    for (let q = Math.max(0, r - 2); q <= Math.min(H - 1, r + 2); q++)
      for (let p = Math.max(0, c - 2); p <= Math.min(W - 1, c + 2); p++) {
        const j = q * W + p
        if (!D[j] || !road[j] || deck[j]) continue
        const e = Math.hypot(X(j) - x, Y(j) - y)
        if (e >= best || e > cell * 1.6) continue
        if ([i, j].some((k) => by.get(k)?.some(([a, b]) => hits([x, y], [X(j), Y(j)], a, b)))) continue
        ;[best, to] = [e, j]
      }
    return to
  }
  /** 넘지 못하는 선에서 이만큼 안인지 (m) */
  const hugs = (x: number, y: number, d: number) =>
    !!by.get(at(x, y))?.some(([a, b]) => toSeg(x, y, a, b) < d)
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
    if (onDeck(s.x, s.y)) continue
    const i = place(s.x, s.y)
    if (i >= 0) across(i, s.z)
  }
  // 정밀도로지도 노면 높이: 가장 정확한 값 (지형과의 기준 차이는 옹벽에서 먼 곳의 가운뎃값으로 뺌)
  if (inp.hd?.length) {
    const own = inp.hd.flatMap((q) => {
      // (상판 가장자리에 걸친 점은 상판 위 노면 — 밑 도로에 묶으면 흙더미가 솟음)
      if (onDeck(q.x, q.y) || rimmed(q.x, q.y)) return []
      const i = place(q.x, q.y)
      return i < 0 ? [] : [{ i, z: q.z }]
    })
    const off = own.filter((q) => far[q.i] > TRUST).map((q) => q.z - was[q.i]).sort((a, b) => a - b)
    const base = off.length > 20 ? Math.max(-2, Math.min(2, off[off.length >> 1])) : 0
    for (const q of own) setPin(q.i, q.z - base)
  }
  // (다리 끝 8m 안의 등고선은 둑 끝을 감아 도는 비탈 — 길 높이가 아님: 광주 산월 R-A2교)
  for (const c of inp.contours) {
    walk(c.pts, cell / 2, ([x, y], [dx, dy]) => {
      const i0 = at(x, y)
      if (i0 < 0 || !road[i0] || deck[i0] || toEnd[i0] < 8 || hugs(x, y, 4)) return
      const i = place(x, y)
      if (i < 0 || Number.isNaN(way[i])) return
      if (Math.abs(dx * Math.cos(way[i]) + dy * Math.sin(way[i])) > 0.7) return
      setPin(i, c.z)
    })
  }

  // ── 풀기: 이웃 칸과의 이음(가로로 세게) + 옹벽에서 먼 곳은 원래 지형
  const ids: number[] = []
  for (let i = 0; i < N; i++) if (D[i]) ids.push(i)
  // (칸마다 이웃 넷 + 다리 건너편 하나)
  const nb = new Int32Array(ids.length * 5).fill(-1)
  const cw = new Float32Array(ids.length * 5)
  const ww = new Float32Array(ids.length)
  ids.forEach((i, k) => {
    const [c, r] = [i % W, Math.floor(i / W)]
    const side = [c > 0 ? i - 1 : -1, c + 1 < W ? i + 1 : -1, r > 0 ? i - W : -1, r + 1 < H ? i + W : -1]
    const cos2 = Number.isNaN(way[i]) ? 0.5 : Math.cos(way[i]) ** 2
    side.forEach((j, q) => {
      if (j < 0 || !D[j] || blocked(i, j)) return
      // (다리 밑과 다리 앞뒤는 교대에서 이미 끊김)
      nb[5 * k + q] = j
      cw[5 * k + q] = 1 + FLAT * (q < 2 ? 1 - cos2 : cos2)
    })
    const t = Math.max(0, Math.min(1, (far[i] - DOUBT) / (TRUST - DOUBT)))
    // (다리 끝 둘레의 원래 지형은 다리 밑 낮은 땅과 섞여 있음 → 40m 밖부터 온전히 믿음)
    const e = Math.max(0, Math.min(1, (toEnd[i] - 10) / 30))
    ww[k] = deck[i] ? 0 : 0.6 * t * t * e * e + (far[i] > REACH - 2 * cell ? 50 : 0)
  })
  // 다리 위 길은 양쪽 둑이 이어진 한 길 (교대에서 끊어 따로 풀면 한쪽 25.5m, 다른 쪽 27.5m로 어긋나 상판이 기울었음 — 유덕교)
  // 상판 위에 표고점이 있으면 그 점까지, 없으면 맞은편 끝까지 거리만큼 약하게 이음
  const tieW = new Float32Array(ids.length)
  const tieZ = new Float32Array(ids.length)
  {
    const where = new Map(ids.map((i, k) => [i, k]))
    for (const [d, edges] of mine) {
      const u = overDir(d.joins ?? [])
      if (!u) continue
      const inside = (x: number, y: number) => d.polys.some((p) => inPoly([x, y], p))
      const tops = [...inp.spots, ...(inp.dropped ?? [])].filter((s) => inside(s.x, s.y) && s.z - Math.min(z[at(s.x, s.y)] ?? Infinity, under.get(d) ?? Infinity) > 3)
      const got: { k: number; x: number; y: number }[] = []
      for (const e of edges)
        walk(e, cell, ([x, y], [dx, dy]) => {
          const [nx, ny] = [-dy, dx]
          // 변의 바깥쪽으로 (끝 변이면 다리 방향, 계단 옆면이면 그 옆)
          const g1 = inside(x + nx * 0.5, y + ny * 0.5) ? -1 : 1
          const i = place(x + nx * g1 * cell * 0.6, y + ny * g1 * cell * 0.6)
          const k = i < 0 ? undefined : where.get(i)
          if (k !== undefined && !got.some((q) => q.k === k)) got.push({ k, x, y })
        })
      for (const a of got) {
        if (tops.length) {
          const s = tops.reduce((p, q) => (Math.hypot(q.x - a.x, q.y - a.y) < Math.hypot(p.x - a.x, p.y - a.y) ? q : p))
          tieW[a.k] = cell / Math.max(cell, Math.hypot(s.x - a.x, s.y - a.y))
          tieZ[a.k] = s.z
          continue
        }
        if (nb[5 * a.k + 4] >= 0) continue
        let [best, to]: [number, (typeof got)[number] | null] = [cell * 1.5, null]
        for (const b of got) {
          if (nb[5 * b.k + 4] >= 0) continue
          const [dx, dy] = [b.x - a.x, b.y - a.y]
          if (Math.abs(dx * u[0] + dy * u[1]) < 8) continue
          const side = Math.abs(dx * u[1] - dy * u[0])
          if (side < best) [best, to] = [side, b]
        }
        if (!to) continue
        const w = cell / Math.max(cell, Math.hypot(to.x - a.x, to.y - a.y))
        ;[nb[5 * a.k + 4], cw[5 * a.k + 4], nb[5 * to.k + 4], cw[5 * to.k + 4]] = [ids[to.k], w, ids[a.k], w]
      }
    }
  }
  // 높이를 아는 자리에서 길을 따라 100m 안은 그 높이끼리 이음 — 원래 지형은 옹벽에 겹친 등고선 쪽으로 끌려 표고점 사이가 처져 있음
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
        const j = nb[5 * k + e]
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
        if (lock[part[q]] || ww[k] > 0 || tieW[k] > 0) tied = true
        for (let e = 0; e < 5; e++) {
          const j = nb[5 * k + e]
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
    const to = new Int32Array(M * 5).fill(K)
    const c = new Float64Array(M * 5)
    const base = new Float64Array(M)
    free.forEach((k, q) => {
      let sum = ww[k] + tieW[k]
      for (let e = 0; e < 5; e++) if (nb[5 * k + e] >= 0) sum += cw[5 * k + e]
      if (!sum) return void (base[q] = v[k])
      base[q] = (ww[k] * was[ids[k]] + tieW[k] * tieZ[k]) / sum
      for (let e = 0; e < 5; e++)
        if (nb[5 * k + e] >= 0) {
          to[5 * q + e] = slot[nb[5 * k + e]]
          c[5 * q + e] = cw[5 * k + e] / sum
        }
    })
    for (let t = 0; t < 2000; t++) {
      let most = 0
      for (let n = 0; n < M; n++) {
        const q = t % 2 ? M - 1 - n : n
        const f = 5 * q
        const k = free[q]
        const d = (base[q] + c[f] * v[to[f]] + c[f + 1] * v[to[f + 1]] + c[f + 2] * v[to[f + 2]] + c[f + 3] * v[to[f + 3]] + c[f + 4] * v[to[f + 4]] - v[k]) * 1.93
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
  const solved = new Set<number>()
  for (const i of ids) {
    const d = away[i] * cell
    if (d >= FADE) continue
    if (d <= FULL && road[i] && !deck[i]) solved.add((r0 + Math.floor(i / W)) * g.nx + c0 + (i % W))
    const k = d <= FULL ? 1 : (FADE - d) / (FADE - FULL)
    const v = was[i] + (z[i] - was[i]) * k
    if (Math.abs(v - was[i]) < 0.02) continue
    g.z[(r0 + Math.floor(i / W)) * g.nx + c0 + (i % W)] = v
    cells++
  }
  const ends = abut.filter(([a, b]) => [a, b].some((p) => { const i = at(p[0], p[1]); return i >= 0 && away[i] * cell < 8 })).map(([a, b]) => [a, b])
  return { cells, walls: kept, ends, solved }
}

// 도로와 옆 땅이 만나는 자리 (2026-12-26 사용자: "어디서든 잘 작동하도록").
//  ① roadside — 비탈(쌓기·깎기): 산길·고속도로는 도로 칸 바로 옆 칸이 2~6m 높거나 낮아 도로 가장자리가 톱니처럼 뜯겨 보였음
//     → 길 옆 한 칸 반은 길어깨로 평평하게, 그 밖은 1:1.5 비탈로. 옹벽·건물·물·다리 앞에서는 멈춤(벽은 벽대로 섬)
//  ② levelRoads — 길 따라 고르기: 등고선(5m 간격)으로 만든 땅은 찻길 위에도 턱이 지고, 다리 끝에서 도로가 3~5m 꺼짐
//     → 차도 중심선을 따라 다닐 수 있는 기울기로 펴고(상판에 닿는 끝은 상판 높이), 그만큼 도로 칸을 옮김

import type { XY } from './deckLevels'

/** 비탈 기울기 (1:1.5 쌓기·깎기 표준) */
const SLOPE = 1 / 1.5
/** 비탈을 둘 거리 (m) */
const REACH = 14
/** 길어깨에서 봐주는 높이 차 (m) */
const SHOULDER = 0.25

export interface Field {
  W: number
  H: number
  cell: number
  z: Float32Array
}

/**
 * 도로 칸에서 밖으로 비탈을 둠 (z를 바로 고침). from = 비탈을 시작할 도로 칸(1), stop = 넘지 않을 칸(1: 옹벽·건물·물·다리)
 * 평평한 곳은 거의 바뀌지 않음(길어깨 25cm까지 봐줌).
 * 거리는 칸이 아니라 도로 면의 실제 가장자리(edge)에서 잼 — 칸으로 재면 비스듬한 길에서 비탈이 톱니가 됨
 */
export function roadside(f: Field, road: Uint8Array, stop: Uint8Array, edge: { rings: XY[][]; col: (x: number) => number; row: (y: number) => number }, from: Uint8Array = road): number {
  const { W, H, cell, z } = f
  const N = W * H
  const d = new Float32Array(N).fill(Infinity)
  const top = new Float32Array(N)
  // 가까운 차례로 퍼뜨림 (칸 거리 1·1.414 — 거리 통에 나눠 담음)
  const K = Math.ceil((REACH / cell) * 10) + 1
  const bins: number[][] = Array.from({ length: K + 16 }, () => [])
  for (let i = 0; i < N; i++)
    if (from[i] && road[i] && Number.isFinite(z[i])) {
      d[i] = 0
      top[i] = z[i]
      bins[0].push(i)
    }
  let moved = 0
  for (let b = 0; b < K; b++)
    for (let q = 0; q < bins[b].length; q++) {
      const i = bins[b][q]
      if (Math.round(d[i] * 10) !== b) continue
      const c = i % W
      const r = (i - c) / W
      for (let k = 0; k < 8; k++) {
        const [dc, dr] = NEAR[k]
        const [x, y] = [c + dc, r + dr]
        if (x < 0 || y < 0 || x >= W || y >= H) continue
        const j = y * W + x
        if (road[j] || stop[j] || !Number.isFinite(z[j])) continue
        const e = d[i] + (k < 4 ? 1 : 1.414)
        if (e >= d[j] || e * cell > REACH) continue
        d[j] = e
        top[j] = top[i]
        bins[Math.round(e * 10)].push(j)
      }
    }
  // 실제 가장자리까지의 거리 (칸)와 그 자리의 도로 높이 — 칸 하나의 높이를 쓰면 비탈진 길 옆이 빗살이 됨
  const far = new Float32Array(N).fill(Infinity)
  const rim = top.slice()
  /** 가장자리의 도로 높이: 둘레 2칸 도로 칸의 거리 무게 평균 (없으면 NaN) */
  const rimZ = (fc: number, fr: number) => {
    const [c0, r0] = [Math.round(fc), Math.round(fr)]
    let [w, v] = [0, 0]
    for (let y = Math.max(0, r0 - 2); y <= Math.min(H - 1, r0 + 2); y++)
      for (let x = Math.max(0, c0 - 2); x <= Math.min(W - 1, c0 + 2); x++) {
        const i = y * W + x
        if (!road[i] || !from[i] || !Number.isFinite(z[i])) continue
        const k = Math.max(0, 1 - Math.hypot(x - fc, y - fr) / 2.6) ** 2
        w += k
        v += z[i] * k
      }
    return w > 1e-6 ? v / w : NaN
  }
  const R = Math.ceil(REACH / cell)
  for (const ring of edge.rings)
    ring.forEach(([ax, ay], k) => {
      const [bx, by] = ring[(k + 1) % ring.length]
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (cell / 2)))
      for (let t = 0; t < n; t++) {
        const fc = edge.col(ax + ((bx - ax) * t) / n)
        const fr = edge.row(ay + ((by - ay) * t) / n)
        if (fc < -R || fr < -R || fc > W + R || fr > H + R) continue
        // (밖으로 비탈을 둘 칸이 곁에 없으면 건너뜀)
        const h = rimZ(fc, fr)
        if (!Number.isFinite(h)) continue
        for (let y = Math.max(0, Math.round(fr) - R); y <= Math.min(H - 1, Math.round(fr) + R); y++)
          for (let x = Math.max(0, Math.round(fc) - R); x <= Math.min(W - 1, Math.round(fc) + R); x++) {
            const i = y * W + x
            if (d[i] === Infinity || d[i] === 0) continue
            const e = (x - fc) ** 2 + (y - fr) ** 2
            // (옹벽 너머 다른 층 길의 가장자리는 아님)
            if (e < far[i] && Math.abs(h - top[i]) < 3) {
              far[i] = e
              rim[i] = h
            }
          }
      }
    })
  // 기준 높이를 옆 칸과 조금 섞음 (굽은 길 안쪽에서 가장 가까운 자리가 건너뛰는 데)
  for (let pass = 0; pass < 3; pass++) {
    const was = rim.slice()
    for (let i = 0; i < N; i++) {
      if (road[i] || !Number.isFinite(d[i])) continue
      const c = i % W
      let [n, v] = [2, was[i] * 2]
      for (const j of [c > 0 ? i - 1 : -1, c + 1 < W ? i + 1 : -1, i - W, i + W]) {
        if (j < 0 || j >= N || d[j] === Infinity || Math.abs(was[j] - was[i]) > 2) continue
        n++
        v += was[j]
      }
      rim[i] = v / n
    }
  }
  for (let i = 0; i < N; i++) {
    if (road[i] || !Number.isFinite(d[i])) continue
    const away = Number.isFinite(far[i]) ? Math.sqrt(far[i]) : d[i]
    const lim = SHOULDER + Math.max(0, away - 0.8) * cell * SLOPE
    const now = Math.min(rim[i] + lim, Math.max(rim[i] - lim, z[i]))
    if (now !== z[i]) {
      z[i] = now
      moved++
    }
  }
  return moved
}
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const

/** 길 폭마다 다닐 수 있는 기울기 (넓은 길일수록 완만). 10·14%로는 언덕 도시의 비탈길을 펴느라 네거리가 1m 물결쳤음 (2026-12-27 여수) */
export const maxGrade = (w: number) => (w >= 12 ? 0.13 : w >= 6 ? 0.17 : 0.25)
/**
 * 다리·고가와 그 접속부의 최대 종단경사 (도로의 구조·시설 기준에 관한 규칙 제25조, 설계속도 50~60km/h · 고가가 필요한 평지):
 * 간선도로 8%, 집산도로·연결로 10% (2026-12-27 사용자 "차도 권장 경사로"). 언덕의 보통 길에는 걸지 않음 (maxGrade의 까닭)
 */
export const rampGrade = (w: number) => (w >= 12 ? 0.08 : 0.1)
/** 표본 간격 (m) · 뾰족한 자리를 가릴 앞뒤 표본 수 */
const STEP = 2
const SPIKE = 5
/** 도로 칸과 표본이 같은 층인지 (m) */
const SAME = 2.2

export interface LaneIn {
  pts: XY[]
  w: number
}
/** 표본 자리의 지금 높이: 고정(상판 위)인지, 건너뛸 자리면 null (밑길·물 위·도로 밖) */
export type LaneAt = (x: number, y: number, line: number) => { z: number; fixed: boolean } | null

/** spike = 옆의 다른 층이 섞인 자리 (선 둘레 3m 안의 도로 칸만 옮김) */
export interface LanePt {
  x: number
  y: number
  w: number
  was: number
  z: number
  fixed: boolean
  spike?: boolean
}

/** 중심선을 따라 편 높이: 표본마다 자리·폭·지금 높이·편 높이 */
export function laneProfiles(lanes: LaneIn[], at: LaneAt, /** 두 점 사이를 위아래로 나누는 옹벽이 막는지 */ apart?: (a: XY, b: XY) => boolean, grade: (w: number) => number = maxGrade): LanePt[] {
  const pts: LanePt[] = []
  const edges: [number, number, number][] = []
  const node = new Map<string, number>()
  lanes.forEach(({ pts: l, w }, line) => {
    let last = -1
    const put = (x: number, y: number, end: boolean) => {
      const key = end ? `${Math.round(x * 2)},${Math.round(y * 2)}` : ''
      let i = end ? (node.get(key) ?? -1) : -1
      if (i < 0) {
        const h = at(x, y, line)
        if (!h || !Number.isFinite(h.z)) {
          last = -1
          return
        }
        i = pts.push({ x, y, w, was: h.z, z: h.z, fixed: h.fixed }) - 1
        if (end) node.set(key, i)
      } else pts[i].w = Math.max(pts[i].w, w)
      // (옹벽을 넘어 그려진 중심선 — 그대로 펴면 벽 위 본선이 움푹 꺼짐, 2026-12-27 제2순환로)
      if (last >= 0 && last !== i && !apart?.([pts[last].x, pts[last].y], [pts[i].x, pts[i].y])) edges.push([last, i, grade(w) * Math.max(0.5, Math.hypot(pts[i].x - pts[last].x, pts[i].y - pts[last].y))])
      last = i
    }
    for (let k = 0; k + 1 < l.length; k++) {
      const [[ax, ay], [bx, by]] = [l[k], l[k + 1]]
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / STEP))
      for (let t = k ? 1 : 0; t <= n; t++) put(ax + ((bx - ax) * t) / n, ay + ((by - ay) * t) / n, (k === 0 && t === 0) || (k + 2 === l.length && t === n))
    }
  })
  // 옆의 다른 층(옹벽 아래 길·둑 아래)이 한두 칸 섞여 뾰족한 자리는 둘레 높이로 — 그대로 펴면 앞뒤 수십 m가 끌려감
  const nb: number[][] = pts.map(() => [])
  for (const [i, j] of edges) {
    nb[i].push(j)
    nb[j].push(i)
  }
  const byDeck = pts.map(() => false)
  const mid = pts.map((p, i) => {
    if (p.fixed) return p.z
    const seen = new Set([i])
    let rim = [i]
    for (let s = 0; s < SPIKE; s++) {
      const next: number[] = []
      for (const a of rim) for (const b of nb[a]) if (!seen.has(b)) seen.add(b), next.push(b)
      rim = next
    }
    byDeck[i] = [...seen].some((k) => pts[k].fixed)
    const h = [...seen].map((k) => pts[k].was).sort((a, b) => a - b)
    return h[h.length >> 1]
  })
  pts.forEach((p, i) => {
    if (!p.fixed && Math.abs(mid[i] - p.was) > 1) {
      p.z = mid[i]
      // (상판 끝 바로 밖이 꺼진 것은 길 폭 전체가 꺼진 것)
      p.spike = !byDeck[i]
    }
  })
  // 기울기를 넘는 데마다 양쪽을 조금씩 옮김 (상판에 닿은 끝은 그대로)
  for (let pass = 0; pass < 400; pass++) {
    let worst = 0
    const run = ([i, j, lim]: [number, number, number]) => {
      const d = pts[j].z - pts[i].z
      const over = Math.abs(d) - lim
      if (over <= 0) return
      const [a, b] = [pts[i].fixed ? 0 : pts[j].fixed ? 1 : 0.5, pts[j].fixed ? 0 : pts[i].fixed ? 1 : 0.5]
      if (!a && !b) return
      worst = Math.max(worst, over)
      pts[i].z += Math.sign(d) * over * a
      pts[j].z -= Math.sign(d) * over * b
    }
    if (pass % 2) for (let k = edges.length - 1; k >= 0; k--) run(edges[k])
    else for (const e of edges) run(e)
    if (worst < 0.02) break
  }
  return pts
}

/**
 * 편 높이만큼 도로 칸을 옮김. 많이 바뀐 데는 가로로도 평평하게(지형의 턱이 비스듬히 걸려 있음), 거의 안 바뀐 데는 그대로.
 * 옮긴 칸을 돌려줌 (그 옆에 비탈을 둘 때)
 */
export function levelRoads(f: Field & { x: (c: number) => number; y: (r: number) => number; col: (x: number) => number; row: (y: number) => number }, road: (i: number) => boolean, prof: ReturnType<typeof laneProfiles>): Uint8Array {
  const { W, H, cell, z } = f
  const N = W * H
  const out = new Uint8Array(N)
  const hot = prof.filter((p) => Math.abs(p.z - p.was) > 0.1)
  if (!hot.length) return out
  // 바뀐 자리 둘레 12m 안의 표본만
  const g = new Map<string, typeof prof>()
  const G = 16
  const key = (x: number, y: number) => `${Math.floor(x / G)},${Math.floor(y / G)}`
  for (const p of prof) {
    const k = key(p.x, p.y)
    const l = g.get(k)
    if (l) l.push(p)
    else g.set(k, [p])
  }
  const seen = new Uint8Array(N)
  for (const h of hot) {
    const R = Math.ceil((h.w / 2 + 2) / cell)
    const [c0, r0] = [Math.round(f.col(h.x)), Math.round(f.row(h.y))]
    for (let r = Math.max(0, r0 - R); r <= Math.min(H - 1, r0 + R); r++) for (let c = Math.max(0, c0 - R); c <= Math.min(W - 1, c0 + R); c++) seen[r * W + c] = 1
  }
  const next = new Float32Array(N).fill(NaN)
  for (let i = 0; i < N; i++) {
    if (!seen[i] || !road(i) || !Number.isFinite(z[i])) continue
    const [x, y] = [f.x(i % W), f.y(Math.floor(i / W))]
    const near: { p: (typeof prof)[number]; d: number }[] = []
    let best = Infinity
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++)
        for (const p of g.get(`${Math.floor(x / G) + a},${Math.floor(y / G) + b}`) ?? []) {
          const d = Math.hypot(p.x - x, p.y - y)
          if (d > (p.spike ? 3 : p.w / 2 + 2)) continue
          // 이 칸과 층이 다른 길(옹벽 위아래)의 표본은 안 씀
          if (Math.abs(p.was - z[i]) > SAME) continue
          near.push({ p, d })
          best = Math.min(best, d / Math.max(2, p.w / 2))
        }
    if (!near.length) continue
    let [w, t, s, m] = [0, 0, 0, 0]
    for (const { p, d } of near) {
      const e = d / Math.max(2, p.w / 2) - best
      if (e > 0.35) continue
      const k = (1 - e / 0.35) ** 2 + 1e-6
      w += k
      t += p.z * k
      s += (p.z - p.was) * k
      m += Math.abs(p.z - p.was) * k
    }
    const flat = Math.min(1, Math.max(0, m / w - 0.1) / 0.5)
    // 옆의 다른 층 길(옹벽 아래)은 그 길의 표본이 가까우므로 여기 오지 않음
    next[i] = (z[i] + s / w) * (1 - flat) + (t / w) * flat
  }
  for (let i = 0; i < N; i++)
    if (Number.isFinite(next[i]) && Math.abs(next[i] - z[i]) > 0.02) {
      z[i] = next[i]
      out[i] = 1
    }
  return out
}

/**
 * 상판을 만든 뒤 한 번 더: 다리·고가 끝에 닿은 도로를 상판 높이에서 다닐 수 있는 기울기로 잇고, 그 옆에 비탈을 둠.
 * over = 그 자리 상판 윗면(위로 지나는 선이면) / 'under' = 밑으로 지나감 / null = 상판 밖. free = 옮겨도 되는 도로 칸, stop = 비탈이 넘지 않을 칸.
 * 바뀐 칸 수를 돌려줌
 */
export function meetDecks(f: Parameters<typeof levelRoads>[0], lanes: LaneIn[], over: (x: number, y: number, line: number) => number | 'under' | null, free: (x: number, y: number) => boolean, stop: (x: number, y: number) => boolean, rings: XY[][], apart?: (a: XY, b: XY) => boolean, /** 지도에 높이가 적힌 자리인지 (이미 그 높이인 땅 v) — 접속부를 펴도 그대로 */ kept?: (x: number, y: number, v: number) => boolean): number {
  const { W, H, z } = f
  const at = (x: number, y: number) => {
    const c = Math.round(f.col(x))
    const r = Math.round(f.row(y))
    return c >= 0 && r >= 0 && c < W && r < H ? r * W + c : -1
  }
  const prof = laneProfiles(lanes, (x, y, line) => {
    const i = at(x, y)
    if (i < 0) return null
    const o = over(x, y, line)
    if (o === 'under') return null
    if (o !== null) return { z: o, fixed: true }
    return free(x, y) ? { z: z[i], fixed: !!kept?.(x, y, z[i]) } : null
  }, apart, (w) => Math.min(maxGrade(w), rampGrade(w)))
  const N = W * H
  const known = new Int8Array(N).fill(-1)
  const road = (i: number) => (known[i] < 0 ? (known[i] = free(f.x(i % W), f.y(Math.floor(i / W))) ? 1 : 0) : known[i]) === 1
  const moved = levelRoads(f, road, prof)
  const mR = new Uint8Array(N)
  const block = new Uint8Array(N)
  const R = Math.ceil(REACH / f.cell) + 2
  const near = new Uint8Array(N)
  let n = 0
  for (let i = 0; i < N; i++) {
    if (!moved[i]) continue
    n++
    const [c0, r0] = [i % W, Math.floor(i / W)]
    for (let r = Math.max(0, r0 - R); r <= Math.min(H - 1, r0 + R); r++) near.fill(1, r * W + Math.max(0, c0 - R), r * W + Math.min(W, c0 + R + 1))
  }
  if (!n) return 0
  for (let i = 0; i < N; i++) {
    if (!near[i]) continue
    if (road(i)) mR[i] = 1
    else if (stop(f.x(i % W), f.y(Math.floor(i / W)))) block[i] = 1
  }
  roadside(f, mR, block, { rings, col: f.col, row: f.row }, moved)
  return n
}

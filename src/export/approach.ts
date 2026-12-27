// 다리 앞뒤 둑 위 길 (2026-12-26 유덕교): 길 위를 건너는 짧은 다리의 앞뒤는 옹벽 위 도로인데, 지형 자료(등고선·표고점)는 다리 밑과 옹벽 아래 높이를
// 위쪽 길 가장자리까지 번지게 이어, 다리 끝 옆에서 도로가 2~5m 꺼지거나 구덩이가 졌음.
// 다리 위 길이 드나드는 끝에서 바깥으로 30m까지, 상판 폭 안의 도로 칸이 길 가운데보다 눈에 띄게 낮으면 가운데 높이로 올린다. 높은 칸은 건드리지 않음.

import type { TerrainGrid } from '../lib/terrain'
import { inPoly, overDir, type DeckSrc } from './bridges'
import type { Poly, XY } from './deckLevels'

/** 고치는 거리 (m) — 뒤 10m는 서서히 원래 땅으로 */
const REACH = 30
const FADE = 10
/** 다리 끝에서 이만큼은 다리 밑 높이가 번진 자리로 보고, 그 너머의 길 높이를 씀 (m) */
const SMEAR = 6
/** 길의 가로 기울기로 볼 수 있는 차이 (m) */
const TILT = 0.5

/** 가운뎃값 */
const mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]

/**
 * @param g 해발 지형 격자 (바로 고침)
 * @param onRoad 다리 위로 이어지는 도로인지 (모형 좌표)
 * @returns 고친 칸 수
 */
export function levelApproaches(g: TerrainGrid, src: DeckSrc[], X0: number, Y0: number, onRoad: (x: number, y: number) => boolean): number {
  let changed = 0
  const at = (x: number, y: number) => {
    const c = Math.floor((x + X0 - g.x0) / g.cell)
    const r = Math.floor((g.y0 - y - Y0) / g.cell)
    return c < 0 || r < 0 || c >= g.nx || r >= g.ny ? NaN : g.z[r * g.nx + c]
  }
  const spans = src.filter((s) => s.deck === 'bridge')
  const covered = (x: number, y: number) => spans.some((s) => s.polys.some((p) => inPoly([x, y], p)))
  const jobs: { k: number; z: number }[] = []
  for (const s of spans) {
    if (!s.under?.some((u) => !u.walk) || !s.joins?.length) continue
    const over = overDir(s.joins)
    if (!over) continue
    const ring = s.polys.flatMap((p) => p.outer)
    const m: XY = [s.joins.reduce((a, j) => a + j.x, 0) / s.joins.length, s.joins.reduce((a, j) => a + j.y, 0) / s.joins.length]
    for (const sg of [1, -1]) {
      const u: XY = [over[0] * sg, over[1] * sg]
      const v: XY = [-u[1], u[0]]
      const S = (x: number, y: number) => (x - m[0]) * u[0] + (y - m[1]) * u[1]
      const T = (x: number, y: number) => (x - m[0]) * v[0] + (y - m[1]) * v[1]
      const ends = s.joins.filter((j) => S(j.x, j.y) > 0)
      if (!ends.length) continue
      const end = Math.max(...ends.map((j) => S(j.x, j.y)))
      // 그쪽 끝 8m 안에서 잰 상판 폭
      const near = ring.filter(([x, y]) => S(x, y) > end - 8)
      if (near.length < 2) continue
      const [t0, t1] = [Math.min(...near.map((q) => T(q[0], q[1]))), Math.max(...near.map((q) => T(q[0], q[1])))]
      const W = t1 - t0
      if (W < 6) continue
      /** 끝에서 d만큼 바깥의 길 가운데 높이 (가운데 절반에서) */
      const n = Math.ceil(REACH / 2)
      const axis: number[] = []
      for (let i = 0; i <= n; i++) {
        const d = i * 2
        const zs: number[] = []
        for (let t = t0 + W * 0.25; t <= t1 - W * 0.25 + 1e-6; t += Math.max(1, W / 12)) {
          const x = m[0] + u[0] * (end + d) + v[0] * t
          const y = m[1] + u[1] * (end + d) + v[1] * t
          const z = at(x, y)
          if (Number.isFinite(z) && onRoad(x, y) && !covered(x, y)) zs.push(z)
        }
        axis.push(zs.length > 2 ? mid(zs) : NaN)
      }
      const from = Math.ceil(SMEAR / 2)
      if (!axis.slice(from, from + 3).every(Number.isFinite)) continue
      const base = mid(axis.slice(from, from + 3))
      for (let i = 0; i < from; i++) axis[i] = Math.max(base, Number.isFinite(axis[i]) ? axis[i] : base)
      const zAxis = (d: number) => {
        const i = Math.max(0, Math.min(n - 1, Math.floor(d / 2)))
        return axis[i] + (axis[i + 1] - axis[i]) * Math.max(0, Math.min(1, d / 2 - i))
      }
      const box = [-g.cell, REACH].flatMap((d) => [t0, t1].map((t): XY => [m[0] + u[0] * (end + d) + v[0] * t, m[1] + u[1] * (end + d) + v[1] * t]))
      const [xs, ys] = [box.map((q) => q[0]), box.map((q) => q[1])]
      for (let r = Math.max(0, Math.floor((g.y0 - Math.max(...ys) - Y0) / g.cell)); r <= Math.min(g.ny - 1, Math.ceil((g.y0 - Math.min(...ys) - Y0) / g.cell)); r++)
        for (let c = Math.max(0, Math.floor((Math.min(...xs) + X0 - g.x0) / g.cell)); c <= Math.min(g.nx - 1, Math.ceil((Math.max(...xs) + X0 - g.x0) / g.cell)); c++) {
          const x = g.x0 + (c + 0.5) * g.cell - X0
          const y = g.y0 - (r + 0.5) * g.cell - Y0
          const [d, t] = [S(x, y) - end, T(x, y)]
          if (d < -g.cell || d > REACH || t < t0 || t > t1 || covered(x, y) || !onRoad(x, y)) continue
          const k = r * g.nx + c
          const want = zAxis(Math.max(0, d))
          if (!Number.isFinite(g.z[k]) || !Number.isFinite(want) || want - g.z[k] < TILT) continue
          jobs.push({ k, z: g.z[k] + (want - g.z[k]) * Math.min(1, (REACH - d) / FADE) })
        }
    }
  }
  for (const { k, z } of jobs) {
    if (z <= g.z[k]) continue
    g.z[k] = z
    changed++
  }
  return changed
}

/** 고가 끝에서 이만큼 안의 옹벽만 봄(m) */
const RAMP_NEAR = 15
/** 접속 경사로가 내려오는 경사 (어림) */
const RAMP_GRADE = 0.06

/**
 * 고가 접속 경사로의 옆벽: 고가 끝에서 시작해 고가가 뻗은 방향 그대로 바깥으로 이어지는 옹벽 → 경사로가 땅에 닿는 데까지의 선.
 * 이 벽은 모형에서 경사로 덩어리가 나타내므로 땅의 높이 차로 보지 않음
 * (2026-12-27: 옹벽 양쪽 도로를 따로 고르자 경사로 옆 도로에 톱니 같은 턱이 섰음)
 */
export function rampWalls(decks: Poly[], walls: { pts: XY[]; h: number | null; top: boolean }[]): XY[][] {
  const out: XY[][] = []
  for (const w of walls) {
    if (!w.top || !w.h || w.h < 1) continue
    const seq: XY[] = []
    for (let i = 0; i + 1 < w.pts.length; i++) {
      const [a, b] = [w.pts[i], w.pts[i + 1]]
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])))
      for (let t = i ? 1 : 0; t <= n; t++) seq.push([a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n])
    }
    if (seq.length < 2) continue
    for (const p of decks) {
      const gap = seq.map((q) => (inPoly(q, p) ? 0 : toRing(q, p.outer)))
      const near = Math.min(...gap)
      const far = Math.max(...gap)
      if (near > RAMP_NEAR || far < 6) continue
      const z = seq[gap.indexOf(far)]
      // (고가 옆을 따라오다 나가는 벽은 마지막으로 붙어 있던 자리부터)
      const from = gap.indexOf(far) > gap.length / 2 ? gap.lastIndexOf(near) : gap.indexOf(near)
      const a = seq[from]
      const L = Math.hypot(z[0] - a[0], z[1] - a[1])
      if (L < 6) continue
      const d: XY = [(z[0] - a[0]) / L, (z[1] - a[1]) / L]
      // 벽 뒤로 고가가 같은 방향으로 이어지는지 (고가 옆구리에서 가로로 나가는 벽은 폭만큼만 이어짐)
      const back = [10, 20, 30, 40].every((s) =>
        Array.from({ length: 31 }, (_, k) => k - 15).some((t) => inPoly([a[0] - d[0] * s - d[1] * t, a[1] - d[1] * s + d[0] * t], p)),
      )
      if (!back) continue
      const run = Math.max(L, w.h / RAMP_GRADE) + 10
      out.push([a, [a[0] + d[0] * run, a[1] + d[1] * run]])
      break
    }
  }
  return out
}

function toRing([x, y]: XY, ring: XY[]): number {
  let best = Infinity
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[i], ring[j]]
    const [sx, sy] = [bx - ax, by - ay]
    const t = Math.max(0, Math.min(1, ((x - ax) * sx + (y - ay) * sy) / (sx * sx + sy * sy || 1)))
    best = Math.min(best, Math.hypot(ax + sx * t - x, ay + sy * t - y))
  }
  return best
}

// 가로등이 비추는 쪽 (2026-12-27 사용자 "가로등의 방향도 조금 신경 써줬으면").
// 예전에는 가장 가까운 중심선을 봤음 → 옹벽 위 본선의 가로등이 아래 옆길을 보고, 네거리에서는 비스듬히 돌아갔음.
//  - 가로등은 길 가장자리에 섬: '가장자리'가 가장 가까운 길을 비추고, 팔은 그 길과 직각
//  - 옹벽 선 위에 찍힌 가로등은 위쪽 길의 난간에 선 것 (유덕교에서 본선 가로등이 모두 옹벽 선 위) → 위쪽 길만 봄. 옹벽 건너편 길은 보지 않음
//  - 넓은 길 한가운데(중앙분리대)에 선 것은 양쪽으로

import type { XY } from './deckLevels'

export interface LampLane {
  pts: XY[]
  w: number
}

export interface LampSpot {
  x: number
  y: number
  toRoad: XY | null
  /** 양쪽으로 팔을 냄 (중앙분리대) */
  both?: boolean
}

/** 이만큼 안의 길만 (m) */
const REACH = 30
/** 옹벽 선 위로 보는 거리 (m) */
const ON_WALL = 1.2
/** 위아래가 이만큼 다르면 위쪽에 선 것 (m) */
const STEP = 1
/** 중앙분리대가 있을 만한 길 폭 (m) */
const WIDE = 16

function toSeg([x, y]: XY, a: XY, b: XY): { d: number; q: XY } {
  const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / (sx * sx + sy * sy || 1)))
  const q: XY = [a[0] + sx * t, a[1] + sy * t]
  return { d: Math.hypot(q[0] - x, q[1] - y), q }
}

function cross(a: XY, b: XY, c: XY, d: XY): boolean {
  const o = (p: XY, q: XY, r: XY) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return o(a, b, c) > 0 !== o(a, b, d) > 0 && o(c, d, a) > 0 !== o(c, d, b) > 0
}

/**
 * @param walls 옹벽·석축 선
 * @param roadAt 그 자리의 도로 높이 (다리 위면 상판)
 */
export function aimLamps(at: XY[], lanes: LampLane[], walls: XY[][], roadAt: (x: number, y: number) => number): LampSpot[] {
  const segs = lanes.flatMap((l) => l.pts.slice(1).map((b, i) => ({ a: l.pts[i], b, w: l.w })))
  const wallSegs = walls.flatMap((l) => l.slice(1).map((b, i) => [l[i], b] as [XY, XY]))
  return at.map((p): LampSpot => {
    const near = wallSegs.filter(([a, b]) => toSeg(p, a, b).d < REACH)
    /** 옹벽 선 위에 섰으면 위쪽 방향 */
    let up: XY | null = null
    {
      let best = ON_WALL
      for (const [a, b] of near) {
        const { d } = toSeg(p, a, b)
        if (d >= best) continue
        const L = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (L < 0.5) continue
        const n: XY = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]
        const dz = roadAt(p[0] + n[0] * 2.5, p[1] + n[1] * 2.5) - roadAt(p[0] - n[0] * 2.5, p[1] - n[1] * 2.5)
        if (Math.abs(dz) < STEP) continue
        best = d
        up = dz > 0 ? n : [-n[0], -n[1]]
      }
    }
    const from: XY = up ? [p[0] + up[0] * (ON_WALL + 0.3), p[1] + up[1] * (ON_WALL + 0.3)] : p
    let [best, dir, mid]: [number, XY | null, boolean] = [Infinity, null, false]
    for (const s of segs) {
      const { d, q } = toSeg(p, s.a, s.b)
      if (d > REACH + s.w / 2) continue
      // 가장자리까지의 거리 (길 안쪽에 선 것은 절반만 침 — 보도와 차도 경계가 도로 면 안에 있음)
      const off = d > s.w / 2 ? d - s.w / 2 : (s.w / 2 - d) / 2
      if (off >= best || off > REACH) continue
      const v: XY = [q[0] - from[0], q[1] - from[1]]
      if (up && v[0] * up[0] + v[1] * up[1] < 0) continue
      if (near.some(([a, b]) => (!up || toSeg(p, a, b).d > ON_WALL) && cross(from, q, a, b) && Math.abs(roadAt(...from) - roadAt(...q)) > STEP)) continue
      const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
      if (L < 0.3) continue
      const n: XY = [-(s.b[1] - s.a[1]) / L, (s.b[0] - s.a[0]) / L]
      const side = n[0] * (q[0] - p[0]) + n[1] * (q[1] - p[1])
      ;[best, dir, mid] = [off, side >= 0 ? n : [-n[0], -n[1]], d < 1.5 && s.w >= WIDE]
    }
    // (한가운데 선 것은 가장자리로는 멀어 보임 → 그 길 위라면 양쪽 팔)
    if (!up) {
      const own = segs.find((s) => s.w >= WIDE && toSeg(p, s.a, s.b).d < 1.5)
      if (own && !mid) {
        const L = Math.hypot(own.b[0] - own.a[0], own.b[1] - own.a[1]) || 1
        ;[dir, mid] = [[-(own.b[1] - own.a[1]) / L, (own.b[0] - own.a[0]) / L], true]
      }
    }
    if (!dir) return { x: p[0], y: p[1], toRoad: up }
    if (mid) return { x: p[0], y: p[1], toRoad: dir, both: true }
    // 옹벽·다리 가장자리에 걸쳐 섰으면 위쪽 길 안으로 조금
    const here = roadAt(p[0], p[1])
    const step = [0.5, 1, 1.6].find((t) => roadAt(p[0] + dir![0] * t, p[1] + dir![1] * t) > here + STEP * 0.8)
    const t = step ? step + 0.15 : 0
    return { x: p[0] + dir[0] * t, y: p[1] + dir[1] * t, toRoad: dir }
  })
}

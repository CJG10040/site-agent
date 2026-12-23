// 옹벽·석축 벽체 (2026-12-23): 지형은 2m 칸이라 단차가 톱니처럼 비스듬해짐 → 상단 선을 따라 곧은 벽 앞면과 윗면을 세워 그 톱니를 덮음.
// 벽 위·아래 높이는 선 양옆의 땅 높이에서 재고, 선을 따라 고르게 함. 제방(풀 비탈)은 벽이 아니라 땅 모양 그대로.
// 비탈에 선 벽 (2026-12-23 사용자: "큰 제방이 도시 안에도 많다"): 양옆 땅 높이 차에는 자연 비탈도 들어 있어 1.5m 옹벽이 14m로 섰음
//   → 벽 높이는 지도에 적힌 높이까지만(없으면 양옆 비탈을 뺀 단차), 나머지는 비탈로 두고 벽 두께도 그 비율로 얇게.

import { densifyLine } from './streetDetail'
import type { WallCap } from './samplers'
import type { XY } from './siteModel'

export interface WallFace {
  kind: string
  h: number | null
  /** 벽 앞면·두께 40cm 윗면·끝 막음 삼각형 (x,y,z × 3 …) */
  tris: number[]
  /** 벽 뒤 땅 (지형 칸의 비탈을 덮는 판) — 돌이 아니라 땅으로 그림 (2026-12-23: 벽이 6m 폭 제방처럼 보였음) */
  back: number[]
}

/** 벽으로 세우는 가장 작은 단차 (m) */
const MIN = 0.5
/** 벽 윗면이 위쪽 땅보다 올라온 높이 */
const LIP = 0.1

/** 지도에 적힌 높이보다 이만큼까지는 더 높게 재어져도 벽으로 (비, m) — 적힌 높이는 0.5m 단위 */
const OVER = 1.2
const OVER_M = 0.3

/** fixed: 직접 잰 자리의 높이 — 벽 윗면이 덮는 자리면 윗면을 그 높이에 맞춤 */
export function wallFaces(walls: { pts: XY[]; kind: string; h: number | null; top: boolean }[], zAt: (x: number, y: number) => number, cell: number, onRoad: (x: number, y: number) => boolean, fixed: { x: number; y: number; z: number }[] = []): { faces: WallFace[]; caps: WallCap[] } {
  const out: WallFace[] = []
  const caps: WallCap[] = []
  const bars: { pts: XY[]; low: number }[] = []
  for (const w of walls) {
    if (!w.top || w.pts.length < 2 || /^제방/.test(w.kind)) continue
    const p = densifyLine(w.pts, 2)
    if (p.length < 2) continue
    const nor = p.map((_, i): XY => {
      const [a, b] = [p[Math.max(0, i - 1)], p[Math.min(p.length - 1, i + 1)]]
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]
    })
    const far = cell * 1.4
    const zs = p.map(([x, y], i) => [zAt(x + nor[i][0] * far, y + nor[i][1] * far), zAt(x - nor[i][0] * far, y - nor[i][1] * far)])
    const lean = zs.reduce((s, [l, r]) => s + Math.sign(l - r) * Math.min(3, Math.abs(l - r)), 0)
    /** 낮은 쪽 방향 (+1 = 왼쪽) */
    const low = lean > 0 ? -1 : 1
    const hi = smooth(zs.map((q) => (low > 0 ? q[1] : q[0])))
    const lo = smooth(zs.map((q) => (low > 0 ? q[0] : q[1])))
    /** 양옆 높이 차 가운데 벽인 몫 (0~1), 나머지는 비탈 */
    const part = wallPart(p, nor, low, far, hi, lo, zAt, w.h)
    for (let i = 0; i < p.length; i++) {
      if (part[i] >= 1) continue
      const c = Math.max(lo[i], Math.min(hi[i], zAt(p[i][0], p[i][1])))
      hi[i] = c + (hi[i] - c) * part[i]
      lo[i] = c - (c - lo[i]) * part[i]
    }
    pinTop(p, nor, low, cell * 0.7 + 0.3, hi, fixed)
    // 같은 자리에 두 번 그린 선은 한 번만
    if (bars.some((b) => p.filter((q) => b.pts.some((k) => Math.hypot(k[0] - q[0], k[1] - q[1]) < 1.2)).length > p.length * 0.7)) continue
    bars.push({ pts: p, low })
    const tris: number[] = []
    const earth: number[] = []
    const quad = (a: number[], b: number[], c: number[], d: number[], to = tris) => to.push(...a, ...b, ...c, ...a, ...c, ...d)
    /** 앞면이 나가는 거리: 지형 톱니를 덮되 아래 차도를 침범하지 않게 */
    const front = p.map(([x, y], i) => {
      let d = 0.15
      // 비탈에서는 땅이 벽 아래 높이까지 내려온 데서 멈춤
      while (d < cell * 0.6 && !onRoad(x + nor[i][0] * low * (d + 0.4), y + nor[i][1] * low * (d + 0.4)) && !(part[i] < 1 && zAt(x + nor[i][0] * low * d, y + nor[i][1] * low * d) <= lo[i])) d += 0.15
      return d
    })
    const at = (i: number, d: number, z: number) => [p[i][0] + nor[i][0] * low * d, p[i][1] + nor[i][1] * low * d, z]
    /** 벽 뒤 윗면: 비탈에서는 땅이 벽 윗면까지 올라오는 데까지만 */
    const back = p.map(([x, y], i) => {
      if (part[i] >= 1) return -cell * 0.7
      let d = 0.4
      while (d < far && zAt(x - nor[i][0] * low * d, y - nor[i][1] * low * d) < hi[i]) d += 0.2
      return -d
    })
    /** 벽 앞면 밑: 앞 땅에 묻히게 (비탈에서는 앞으로 나간 만큼 땅이 더 낮음) */
    const foot = p.map(([x, y], i) => (part[i] >= 1 ? lo[i] : Math.min(lo[i], zAt(x + nor[i][0] * low * front[i], y + nor[i][1] * low * front[i]))) - 0.6)
    for (let i = 0; i + 1 < p.length; i++) {
      if (hi[i] - lo[i] < MIN || hi[i + 1] - lo[i + 1] < MIN) continue
      const [t0, t1] = [hi[i] + LIP, hi[i + 1] + LIP]
      const m: XY = [nor[i][0] + nor[i + 1][0], nor[i][1] + nor[i + 1][1]]
      const M = Math.hypot(m[0], m[1]) || 1
      caps.push({ a: p[i], b: p[i + 1], up: [(-m[0] * low) / M, (-m[1] * low) / M], d: -Math.min(back[i], back[i + 1]) + 0.3, za: hi[i], zb: hi[i + 1] })
      const [f0, f1] = [front[i], front[i + 1]]
      quad(at(i, f0, foot[i]), at(i + 1, f1, foot[i + 1]), at(i + 1, f1, t1), at(i, f0, t0))
      quad(at(i, f0, t0), at(i + 1, f1, t1), at(i + 1, f1 - 0.4, t1), at(i, f0 - 0.4, t0))
      // 벽 뒤 땅: 벽 윗면에서 위쪽 땅까지
      quad(at(i, f0 - 0.4, t0 - LIP * 0.4), at(i + 1, f1 - 0.4, t1 - LIP * 0.4), at(i + 1, back[i + 1], hi[i + 1]), at(i, back[i], hi[i]), earth)
      quad(at(i, f0 - 0.4, t0), at(i + 1, f1 - 0.4, t1), at(i + 1, f1 - 0.4, t1 - LIP * 0.4), at(i, f0 - 0.4, t0 - LIP * 0.4))
      for (const [k, e] of [[i, i - 1], [i + 1, i + 2]]) {
        // 끝 막음
        if (e >= 0 && e < p.length && hi[e] - lo[e] >= MIN) continue
        quad(at(k, front[k], foot[k]), at(k, back[k], foot[k]), at(k, back[k], hi[k]), at(k, front[k], hi[k] + LIP))
      }
    }
    if (tris.length) out.push({ kind: w.kind, h: w.h, tris, back: earth })
  }
  return { faces: out, caps }
}

/** 양옆 높이 차에서 벽이 차지하는 몫 (0~1): 지도에 적힌 높이까지, 적힌 높이가 없으면 양옆 비탈을 선까지 이어 뺀 단차 */
function wallPart(p: XY[], nor: XY[], low: number, far: number, hi: number[], lo: number[], zAt: (x: number, y: number) => number, h: number | null): number[] {
  const step = p.map(([x, y], i) => {
    const all = hi[i] - lo[i]
    if (h !== null && h > 0) return Math.min(all, h * OVER + OVER_M)
    const z = (d: number) => zAt(x + nor[i][0] * low * d, y + nor[i][1] * low * d)
    const rise = Math.max(0, z(-far * 2) - z(-far)) + Math.max(0, z(far) - z(far * 2))
    return Math.max(0, all - rise)
  })
  return smooth(step.map((s, i) => (hi[i] - lo[i] > 1e-6 ? Math.min(1, s / (hi[i] - lo[i])) : 1)))
}

/** 벽 윗면(띠 폭 d)이 덮는 잰 자리에서 윗면 높이를 잰 값으로, 선을 따라 PIN m에 걸쳐 원래 높이로 돌아감 */
const PIN = 20
function pinTop(p: XY[], nor: XY[], low: number, d: number, hi: number[], fixed: { x: number; y: number; z: number }[]): void {
  const run = [0]
  for (let i = 1; i < p.length; i++) run.push(run[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]))
  const pins = fixed.flatMap((q) => {
    let best: { i: number; t: number; s: number; far: number; z: number } | null = null
    for (let i = 0; i + 1 < p.length; i++) {
      const [sx, sy] = [p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]]
      const L = Math.hypot(sx, sy) || 1
      const t = Math.max(0, Math.min(1, ((q.x - p[i][0]) * sx + (q.y - p[i][1]) * sy) / (L * L)))
      const [dx, dy] = [q.x - p[i][0] - sx * t, q.y - p[i][1] - sy * t]
      const far = Math.hypot(dx, dy)
      // 벽 앞(낮은 쪽)에 있는 점은 윗면이 덮지 않음
      if (far > d || (dx * nor[i][0] + dy * nor[i][1]) * low > 0.1) continue
      if (!best || far < best.far) best = { i, t, s: run[i] + L * t, far, z: q.z }
    }
    return best ? [best] : []
  })
  if (!pins.length) return
  // 점과 점 사이에 낀 자리도 맞게 몇 번 되풀이
  for (let k = 0; k < 40; k++)
    for (const q of pins) {
      const off = q.z - (hi[q.i] * (1 - q.t) + hi[q.i + 1] * q.t)
      for (let i = 0; i < p.length; i++) hi[i] += off * Math.max(0, 1 - Math.abs(run[i] - q.s) / PIN)
    }
}

/** 선을 따라 앞뒤 3점과 평균 (두 번) */
function smooth(z: number[]): number[] {
  for (let t = 0; t < 2; t++)
    z = z.map((_, i) => {
      const s = z.slice(Math.max(0, i - 3), i + 4)
      return s.reduce((a, b) => a + b, 0) / s.length
    })
  return z
}

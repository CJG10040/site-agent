// 옹벽·석축 벽체 (2026-12-23): 지형은 2m 칸이라 단차가 톱니처럼 비스듬해짐 → 상단 선을 따라 곧은 벽 앞면과 윗면을 세워 그 톱니를 덮음.
// 벽 위·아래 높이는 선 양옆의 땅 높이에서 재고, 선을 따라 고르게 함. 제방(풀 비탈)은 벽이 아니라 땅 모양 그대로.

import { densifyLine } from './streetDetail'
import type { WallCap } from './samplers'
import type { XY } from './siteModel'

export interface WallFace {
  kind: string
  h: number | null
  /** 삼각형 (x,y,z × 3 …) */
  tris: number[]
}

/** 벽으로 세우는 가장 작은 단차 (m) */
const MIN = 0.5
/** 벽 윗면이 위쪽 땅보다 올라온 높이 */
const LIP = 0.1

export function wallFaces(walls: { pts: XY[]; kind: string; h: number | null; top: boolean }[], zAt: (x: number, y: number) => number, cell: number, onRoad: (x: number, y: number) => boolean): { faces: WallFace[]; caps: WallCap[] } {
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
    // 같은 자리에 두 번 그린 선은 한 번만
    if (bars.some((b) => p.filter((q) => b.pts.some((k) => Math.hypot(k[0] - q[0], k[1] - q[1]) < 1.2)).length > p.length * 0.7)) continue
    bars.push({ pts: p, low })
    const tris: number[] = []
    const quad = (a: number[], b: number[], c: number[], d: number[]) => tris.push(...a, ...b, ...c, ...a, ...c, ...d)
    /** 앞면이 나가는 거리: 지형 톱니를 덮되 아래 차도를 침범하지 않게 */
    const front = p.map(([x, y], i) => {
      let d = 0.15
      while (d < cell * 0.6 && !onRoad(x + nor[i][0] * low * (d + 0.4), y + nor[i][1] * low * (d + 0.4))) d += 0.15
      return d
    })
    const at = (i: number, d: number, z: number) => [p[i][0] + nor[i][0] * low * d, p[i][1] + nor[i][1] * low * d, z]
    const back = -cell * 0.7
    for (let i = 0; i + 1 < p.length; i++) {
      if (hi[i] - lo[i] < MIN || hi[i + 1] - lo[i + 1] < MIN) continue
      const [t0, t1] = [hi[i] + LIP, hi[i + 1] + LIP]
      const m: XY = [nor[i][0] + nor[i + 1][0], nor[i][1] + nor[i + 1][1]]
      const M = Math.hypot(m[0], m[1]) || 1
      caps.push({ a: p[i], b: p[i + 1], up: [(-m[0] * low) / M, (-m[1] * low) / M], d: -back + 0.3, za: hi[i], zb: hi[i + 1] })
      const [f0, f1] = [front[i], front[i + 1]]
      quad(at(i, f0, lo[i] - 0.6), at(i + 1, f1, lo[i + 1] - 0.6), at(i + 1, f1, t1), at(i, f0, t0))
      quad(at(i, f0, t0), at(i + 1, f1, t1), at(i + 1, f1 - 0.4, t1), at(i, f0 - 0.4, t0))
      // 벽 뒤 땅: 벽 윗면에서 위쪽 땅까지
      quad(at(i, f0 - 0.4, t0 - LIP * 0.4), at(i + 1, f1 - 0.4, t1 - LIP * 0.4), at(i + 1, back, hi[i + 1]), at(i, back, hi[i]))
      quad(at(i, f0 - 0.4, t0), at(i + 1, f1 - 0.4, t1), at(i + 1, f1 - 0.4, t1 - LIP * 0.4), at(i, f0 - 0.4, t0 - LIP * 0.4))
      for (const [k, e] of [[i, i - 1], [i + 1, i + 2]]) {
        // 끝 막음
        if (e >= 0 && e < p.length && hi[e] - lo[e] >= MIN) continue
        quad(at(k, front[k], lo[k] - 0.6), at(k, back, lo[k] - 0.6), at(k, back, hi[k]), at(k, front[k], hi[k] + LIP))
      }
    }
    if (tris.length) out.push({ kind: w.kind, h: w.h, tris })
  }
  return { faces: out, caps }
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

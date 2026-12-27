// 등고선으로 표시된 옹벽 (2026-12-27 사용자 "다리 아래 옹벽 자료가 없을수도 있지만 … 알아서 현실성있도록" — 무진대로 유촌교 네거리 고가 동쪽).
// 수치지도 1:1,000에는 고가 앞뒤 둑의 옹벽 선이 빠진 곳이 있음. 그래도 등고선이 말해 줌:
//  - 상판이 끝나는 교대에서는 등고선 두세 줄(25·30m)이 한자리에 겹쳐 면을 가로지름 = 수직으로 떨어지는 벽
//  - 거기서 같은 등고선들이 면의 양옆 변에 붙어 둑 쪽으로 감 = 둑길 양옆의 옹벽
// → 그 자리에 옹벽 선을 만들어, 지도에 옹벽이 그려진 곳과 똑같이 다룸 (deckBanks가 둑길을 떼고 bankRoads가 위아래 높이를 풂).

import { inPoly, type Poly, type XY } from './deckLevels'
import type { BankWall } from './deckBanks'

/** 변에 붙었다고 볼 거리 (m) */
const ON = 1.6
/** 겹쳐 지나간다고 볼 거리 (m) */
const SAME = 4
/** 가로지르는 선의 길이 (m) */
const CAP: [number, number] = [5, 70]
/** 양옆에 붙어 가는 길이가 이만큼은 되어야 (m) */
const HUG = 10
/** 마지막으로 붙어 간 자리에서 이만큼 더 (낮아지는 둑길의 꼬리, m) */
const TAIL = 60

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

interface Ring {
  r: XY[]
  /** 꼭짓점까지 둘레를 따라간 거리 */
  at: number[]
  len: number
}
const ringOf = (r: XY[]): Ring => {
  const at = [0]
  r.forEach((p, i) => at.push(at[i] + dist(p, r[(i + 1) % r.length])))
  return { r, at, len: at[r.length] }
}
/** 가장 가까운 둘레 자리: 거리, 둘레를 따라간 거리, 그 변의 방향 */
function near({ r, at }: Ring, p: XY): { d: number; s: number; u: XY } {
  let best = { d: Infinity, s: 0, u: [1, 0] as XY }
  r.forEach((a, i) => {
    const b = r[(i + 1) % r.length]
    const L = dist(a, b)
    if (L < 0.01) return
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (L * L)))
    const d = Math.hypot(a[0] + (b[0] - a[0]) * t - p[0], a[1] + (b[1] - a[1]) * t - p[1])
    if (d < best.d) best = { d, s: at[i] + L * t, u: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] }
  })
  return best
}
/** 둘레 s 자리에서 dir 쪽으로 far m까지 따라간 선. 처음 방향에서 50° 넘게 꺾이면(면의 끝) 멈춤 */
function follow({ r, at, len }: Ring, s: number, dir: 1 | -1, far: number): XY[] {
  const n = r.length
  let i = at.findIndex((v, k) => k < n && s >= v && s <= at[k + 1])
  if (i < 0) i = 0
  const L0 = at[i + 1] - at[i] || 1
  const t = (s - at[i]) / L0
  const [a, b] = [r[i], r[(i + 1) % n]]
  const out: XY[] = [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]]
  let first: XY | null = null
  let run = 0
  for (let k = 0; k < n && run < Math.min(far, len); k++) {
    const q = r[(dir > 0 ? i + 1 + k : i - k + 2 * n) % n]
    const p = out[out.length - 1]
    const L = dist(p, q)
    if (L < 0.05) continue
    const u: XY = [(q[0] - p[0]) / L, (q[1] - p[1]) / L]
    if (!first && L > 1) first = u
    if (first && u[0] * first[0] + u[1] * first[1] < 0.64) break
    const w = Math.min(1, (far - run) / L)
    out.push([p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w])
    run += L * w
    if (w < 1) break
  }
  return out
}

/**
 * @param decks 다리 면 (고가차도는 땅에서 솟는 모양을 따로 어림하므로 뺌 — 삽진고가차도에서 상판 끝이 꺾였음), contours 등고선 (해발), had 지도에 있는 옹벽
 * @param spots 표고점 (해발)
 * @returns walls = 만든 옹벽 선, tops = 둑 위 높이 — 가까운 표고점이 없는 곳만, 겹친 등고선 가운데 가장 높은 것보다 1m 위로 어림 (다음 등고선은 안 나타남).
 *   bank = 교대 뒤 둑 위의 자리, deck = 교대 앞 상판 위의 자리
 */
export function contourWalls(decks: Poly[], contours: { pts: XY[]; z: number }[], had: BankWall[], spots: { x: number; y: number; z: number }[] = []): { walls: BankWall[]; tops: { bank: XY; deck: XY; z: number }[] } {
  const walls: BankWall[] = []
  const tops: { bank: XY; deck: XY; z: number }[] = []
  for (const p of decks) {
    const R = ringOf(p.outer)
    if (R.len < 80) continue
    const xs = p.outer.map((q) => q[0])
    const ys = p.outer.map((q) => q[1])
    const box = [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2]
    const caps: { a: number; b: number; m: XY; z: number }[] = []
    /** 변에 붙어 가는 등고선 자리 */
    const hugs: { s: number; z: number }[] = []
    for (const c of contours) {
      if (!c.pts.some((q, i) => i && Math.max(q[0], c.pts[i - 1][0]) > box[0] && Math.min(q[0], c.pts[i - 1][0]) < box[2] && Math.max(q[1], c.pts[i - 1][1]) > box[1] && Math.min(q[1], c.pts[i - 1][1]) < box[3])) continue
      let from: { s: number; u: XY; p: XY } | null = null
      let deep = 0
      let run: XY[] = []
      for (let i = 0; i + 1 < c.pts.length; i++) {
        const [a, b] = [c.pts[i], c.pts[i + 1]]
        const L = dist(a, b)
        const n = Math.max(1, Math.ceil(L))
        for (let k = i ? 1 : 0; k <= n; k++) {
          const q: XY = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
          if (q[0] < box[0] || q[0] > box[2] || q[1] < box[1] || q[1] > box[3]) {
            from = null
            continue
          }
          const o = near(R, q)
          if (o.d < ON) {
            if (L > 0 && Math.abs(((b[0] - a[0]) * o.u[0] + (b[1] - a[1]) * o.u[1]) / L) > 0.94) hugs.push({ s: o.s, z: c.z })
            // 면 속을 지나 다른 변에 닿음 = 가로지름 (곧고, 두 변에 수직에 가까움)
            if (from && deep > 2) {
              const w = dist(from.p, q)
              const v: XY = [(q[0] - from.p[0]) / (w || 1), (q[1] - from.p[1]) / (w || 1)]
              const straight = run.every((e) => Math.abs((e[0] - from!.p[0]) * v[1] - (e[1] - from!.p[1]) * v[0]) < Math.max(1.5, w * 0.12))
              if (w > CAP[0] && w < CAP[1] && straight && [from.u, o.u].every((e) => Math.abs(v[0] * e[0] + v[1] * e[1]) < 0.5)) caps.push({ a: from.s, b: o.s, m: [(from.p[0] + q[0]) / 2, (from.p[1] + q[1]) / 2], z: c.z })
            }
            from = { s: o.s, u: o.u, p: q }
            deep = 0
            run = []
          } else if (inPoly(q, p)) {
            deep++
            run.push(q)
          } else from = null
        }
      }
    }
    if (caps.length < 2) continue
    const gap = (s: number, t: number) => Math.min(Math.abs(s - t), R.len - Math.abs(s - t))
    const used = new Set<number>()
    caps.forEach((c, i) => {
      if (used.has(i)) return
      const mine = caps.map((q, k) => ({ q, k })).filter(({ q }) => (gap(q.a, c.a) < SAME && gap(q.b, c.b) < SAME) || (gap(q.a, c.b) < SAME && gap(q.b, c.a) < SAME))
      const levels = new Set(mine.map(({ q }) => q.z))
      if (levels.size < 2) return
      for (const { k } of mine) used.add(k)
      const [A, B] = [c.a, c.b]
      /** A에서 dir 쪽으로 (B에서는 반대쪽으로) 붙어 가는 길이와 마지막 자리 */
      const hug = (s: number, dir: 1 | -1) => {
        const d = hugs.filter((h) => levels.has(h.z)).map((h) => (((h.s - s) * dir) % R.len + R.len) % R.len).filter((v) => v < gap(A, B) + R.len / 2).sort((x, y) => x - y)
        let last = 0
        for (const v of d) if (v - last < 12) last = v
        return last
      }
      // 둑은 양옆에 등고선이 붙어 가는 쪽
      const side = ([1, -1] as const).map((dir) => ({ dir, a: hug(A, dir), b: hug(B, dir > 0 ? -1 : 1) })).sort((x, y) => Math.min(y.a, y.b) - Math.min(x.a, x.b))
      const [bank, other] = side
      if (Math.min(bank.a, bank.b) < HUG || Math.min(other.a, other.b) > Math.min(bank.a, bank.b) * 0.5) return
      const far = Math.max(bank.a, bank.b) + TAIL
      const lines = [follow(R, A, bank.dir, far), follow(R, B, bank.dir > 0 ? -1 : 1, far)]
      // (이미 지도에 옹벽이 그려진 둑은 그대로)
      const drawn = lines.every((l) => l.length > 1 && had.some((w) => w.top && !/제방/.test(w.kind) && w.pts.some((q, k) => k > 0 && segNear(l[0], l[1], w.pts[k - 1], q))))
      if (drawn || lines.some((l) => l.length < 2)) return
      for (const pts of lines) walls.push({ pts, kind: '옹벽', top: true })
      const level = Math.max(...levels)
      /** 교대에서 d m 간 자리 (+ = 둑 쪽) */
      const mid = (d: number): XY => {
        const [q, e] = lines.map((l) => {
          const L = dist(l[0], l[1]) || 1
          return [l[0][0] + ((l[1][0] - l[0][0]) / L) * d, l[0][1] + ((l[1][1] - l[0][1]) / L) * d]
        })
        return [(q[0] + e[0]) / 2, (q[1] + e[1]) / 2]
      }
      if (!spots.some((s) => s.z > level - 0.5 && Math.hypot(s.x - c.m[0], s.y - c.m[1]) < 40 && inPoly([s.x, s.y], p))) tops.push({ bank: mid(6), deck: mid(-3), z: level + 1 })
    })
  }
  return { walls, tops }
}

/** 두 선분이 나란히 붙어 있는지 */
function segNear(a: XY, b: XY, c: XY, d: XY): boolean {
  const [L, M] = [dist(a, b), dist(c, d)]
  if (L < 0.1 || M < 0.1 || Math.abs((b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1])) / (L * M) < 0.9) return false
  const t = Math.max(0, Math.min(1, ((a[0] + 3 * ((b[0] - a[0]) / L) - c[0]) * (d[0] - c[0]) + (a[1] + 3 * ((b[1] - a[1]) / L) - c[1]) * (d[1] - c[1])) / (M * M)))
  return Math.hypot(c[0] + (d[0] - c[0]) * t - a[0] - 3 * ((b[0] - a[0]) / L), c[1] + (d[1] - c[1]) * t - a[1] - 3 * ((b[1] - a[1]) / L)) < 2.5
}

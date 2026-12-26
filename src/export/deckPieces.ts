// 지도 한 장(도엽) 경계에서 잘린 다리 조각을 하나로 (2026-12-26 유촌2교·유촌3교).
// 수치지도는 다리를 도엽마다 따로 그려, 조각마다 상판 높이를 정하면 잘린 자리에 1~1.5m 턱이 지고 난간이 도로를 가로막았음.
// 이름·종류가 같은 두 조각이 다리를 가로지르는 변으로 맞닿으면 한 다리. 나란히 붙은 다리(긴 변이 맞닿은 것)는 그대로 둠.

import { featureCollection, polygon, union } from '@turf/turf'
import type { DeckSrc } from './bridges'
import type { Poly, XY } from './deckLevels'

/** 맞닿은 것으로 볼 틈 (m) */
const SNAP = 0.6
/** 맞닿은 변이 이보다 짧으면 모퉁이만 닿은 것 (m) */
const SEAM = 3

type Seam = { a: XY; b: XY; len: number; dir: XY }

/** 두 고리의 맞닿은 변 */
function seams(A: Poly, B: Poly): Seam[] {
  const out: Seam[] = []
  A.outer.forEach((p, i) => {
    const q = A.outer[(i + 1) % A.outer.length]
    const L = Math.hypot(q[0] - p[0], q[1] - p[1])
    if (L < 0.5) return
    const d: XY = [(q[0] - p[0]) / L, (q[1] - p[1]) / L]
    B.outer.forEach((r, k) => {
      const s = B.outer[(k + 1) % B.outer.length]
      const [r0, r1] = [r, s].map((v) => ({ t: (v[0] - p[0]) * d[0] + (v[1] - p[1]) * d[1], n: Math.abs((v[1] - p[1]) * d[0] - (v[0] - p[0]) * d[1]) }))
      // (안팎이 반대라 서로 거꾸로 감)
      if (r1.t >= r0.t || Math.max(r0.n, r1.n) > SNAP) return
      const [t0, t1] = [Math.max(0, r1.t), Math.min(L, r0.t)]
      if (t1 - t0 < 0.5) return
      out.push({ a: [p[0] + d[0] * t0, p[1] + d[1] * t0], b: [p[0] + d[0] * t1, p[1] + d[1] * t1], len: t1 - t0, dir: d })
    })
  })
  return out
}

/** 고리의 긴 방향 (변 길이로 잰 관성의 큰 축) */
function axis(p: Poly): XY {
  let [sx, sy, w] = [0, 0, 0]
  const mids = p.outer.map((a, i) => {
    const b = p.outer[(i + 1) % p.outer.length]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    const m = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, L, dx: b[0] - a[0], dy: b[1] - a[1] }
    sx += m.x * L
    sy += m.y * L
    w += L
    return m
  })
  const [cx, cy] = [sx / w, sy / w]
  let [xx, yy, xy] = [0, 0, 0]
  for (const m of mids) {
    const [x, y] = [m.x - cx, m.y - cy]
    xx += m.L * (x * x + (m.dx * m.dx) / 12)
    yy += m.L * (y * y + (m.dy * m.dy) / 12)
    xy += m.L * (x * y + (m.dx * m.dy) / 12)
  }
  const t = Math.atan2(2 * xy, xx - yy) / 2
  return [Math.cos(t), Math.sin(t)]
}

const spanAlong = (p: Poly, d: XY) => {
  const t = p.outer.map((q) => q[0] * d[0] + q[1] * d[1])
  return Math.max(...t) - Math.min(...t)
}

/** 다리를 가로질러 잘린 자리면 맞닿은 변들, 아니면 null */
export function cutBetween(A: Poly, B: Poly): Seam[] | null {
  const all = seams(A, B)
  const len = all.reduce((s, q) => s + q.len, 0)
  if (len < SEAM) return null
  const main = all.reduce((a, b) => (b.len > a.len ? b : a)).dir
  if (len < 0.6 * Math.min(spanAlong(A, main), spanAlong(B, main))) return null
  const across = [A, B].some((p) => {
    const u = axis(p)
    return Math.abs(u[0] * main[0] + u[1] * main[1]) < 0.5
  })
  return across ? all : null
}

const toTurf = (p: Poly) => polygon([p.outer, ...p.holes].map((r) => [...r, r[0]]))
const ringArea = (r: XY[]) => r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2
const turned = (r: XY[], ccw: boolean) => (ringArea(r) > 0 === ccw ? r : [...r].reverse())

/** 잘린 조각을 이은 다리 목록 (교량만 — 고가차도는 bridges.ts가 이름으로 묶음) */
export function joinCutPieces(src: DeckSrc[]): DeckSrc[] {
  const out: DeckSrc[] = []
  for (const s of src) {
    let cur = s
    if (s.deck === 'bridge')
      for (let i = 0; i < out.length; i++) {
        const o = out[i]
        if (o.deck !== 'bridge' || o.name !== s.name || o.kind !== s.kind) continue
        const cuts = o.polys.flatMap((p) => cur.polys.flatMap((q) => cutBetween(p, q) ?? []))
        if (!cuts.length) continue
        // 잘린 자리의 틈은 얇은 띠로 메움
        const strips = cuts.map(({ a, b, dir }): Poly => {
          const n: XY = [-dir[1] * (SNAP + 0.1), dir[0] * (SNAP + 0.1)]
          return { outer: turned([[a[0] - n[0], a[1] - n[1]], [b[0] - n[0], b[1] - n[1]], [b[0] + n[0], b[1] + n[1]], [a[0] + n[0], a[1] + n[1]]], true), holes: [] }
        })
        try {
          const g = union(featureCollection([...o.polys, ...cur.polys, ...strips].map(toTurf)))?.geometry
          if (!g) continue
          const rings = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as XY[][][]
          const polys = rings.map(([outer, ...holes]): Poly => ({ outer: turned(outer.slice(0, -1).map(([x, y]): XY => [x, y]), true), holes: holes.filter((h) => Math.abs(ringArea(h.slice(0, -1))) > 1).map((h) => turned(h.slice(0, -1).map(([x, y]): XY => [x, y]), false)) }))
          cur = { ...o, polys, length: o.length !== null && cur.length !== null ? Math.max(o.length, cur.length) : (o.length ?? cur.length), height: o.height ?? cur.height }
          out.splice(i, 1)
          i = -1
        } catch {
          // 잇기에 실패하면 따로
        }
      }
    out.push(cur)
  }
  return out
}

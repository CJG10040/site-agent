// 지도 한 장(도엽) 경계에서 잘린 다리 조각을 하나로 (2026-12-26 유촌2교·유촌3교).
// 수치지도는 다리를 도엽마다 따로 그려, 조각마다 상판 높이를 정하면 잘린 자리에 1~1.5m 턱이 지고 난간이 도로를 가로막았음.
// 이름·종류가 같은 두 조각이 다리를 가로지르는 변으로 맞닿으면 한 다리. 나란히 붙은 다리(긴 변이 맞닿은 것)는 그대로 둠.
// 1:1,000과 1:5,000이 같은 다리를 몇십 cm 어긋나게 따로 그린 것도 하나로 — 두 번 세우면 조각마다 이어지는 곳을 서로 가려
// 상판 높이를 못 정하고 밑으로 처졌음 (여수 신기교·제2산단IC1교).

import { featureCollection, intersect, polygon, union } from '@turf/turf'
import { inPoly, type DeckSrc } from './bridges'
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
  // 자른 방향으로 잰 다리 폭 (비스듬히 잘리면 폭보다 긺)
  const wide = (p: Poly) => {
    const u = axis(p)
    return Math.min(spanAlong(p, main), areaOf(p) / Math.max(1, spanAlong(p, u)) / Math.max(0.2, Math.abs(u[0] * main[1] - u[1] * main[0])))
  }
  if (len < 0.6 * Math.min(wide(A), wide(B))) return null
  const across = [A, B].some((p) => {
    const u = axis(p)
    // (도엽 경계는 늘 남북·동서라 비스듬한 다리는 60° 넘게 눕기도 함 — 25°보다 눕지만 않으면 가로지른 것. 광양 정산1교)
    return Math.abs(u[0] * main[0] + u[1] * main[1]) < 0.9
  })
  if (across) return all
  // 대각선으로 잘려 두 조각이 다 세모꼴이면(도엽 경계가 넓은 다리를 비스듬히 지남 — 광주 첨단교) 한 다리
  const full = (p: Poly) => {
    const u = [main, axis(p)].map((d) => spanAlong(p, d) * spanAlong(p, [-d[1], d[0]]))
    return areaOf(p) / Math.max(1, Math.min(...u))
  }
  return [A, B].every((p) => full(p) < 0.75) ? all : null
}

const mm = (v: number) => Math.round(v * 1000) / 1000
/** (밀리미터로 맞춰야 합치기가 거의 겹친 변에서 실패하지 않음) */
const toTurf = (p: Poly) => polygon([p.outer, ...p.holes].map((r) => [...r, r[0]].map(([x, y]) => [mm(x), mm(y)])))
/** 맞닿은 변 둘레의 꼭짓점을 그 변 위(5cm 안쪽)로 */
function weld(p: Poly, cuts: Seam[]): Poly {
  const move = (v: XY): XY => {
    for (const { a, dir, len } of cuts) {
      const t = (v[0] - a[0]) * dir[0] + (v[1] - a[1]) * dir[1]
      const n = -(v[0] - a[0]) * dir[1] + (v[1] - a[1]) * dir[0]
      if (Math.abs(n) > SNAP || t < -1 || t > len + 1) continue
      const k = Math.min(len, Math.max(0, t))
      return [a[0] + dir[0] * k - dir[1] * 0.05, a[1] + dir[1] * k + dir[0] * 0.05]
    }
    return v
  }
  return { outer: p.outer.map(move), holes: p.holes }
}
const ringArea = (r: XY[]) => r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2
const turned = (r: XY[], ccw: boolean) => (ringArea(r) > 0 === ccw ? r : [...r].reverse())

const areaOf = (p: Poly) => Math.abs(ringArea(p.outer)) - p.holes.reduce((s, h) => s + Math.abs(ringArea(h)), 0)
const boxOf = (p: Poly) => {
  const [xs, ys] = [p.outer.map((q) => q[0]), p.outer.map((q) => q[1])]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
/** 나란한 두 면이 겹친 몫 (작은 쪽 넓이에 견줌). 엇갈리는 두 층은 0 */
export function sameBridge(A: Poly, B: Poly): number {
  const [a, b] = [boxOf(A), boxOf(B)]
  if (a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]) return 0
  const [u, v] = [axis(A), axis(B)]
  // (짧고 넓은 다리는 긴 방향이 흔들려 방향을 보지 않음 — 이름이 같은 것만 여기로 옴)
  const long = [A, B].every((p) => {
    const d = axis(p)
    return spanAlong(p, d) > 1.6 * spanAlong(p, [-d[1], d[0]])
  })
  if (long && Math.abs(u[0] * v[0] + u[1] * v[1]) < 0.94) return 0
  try {
    const g = intersect(featureCollection([toTurf(A), toTurf(B)]))?.geometry
    if (!g) return 0
    const rings = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as XY[][][]
    return rings.reduce((s, [o]) => s + Math.abs(ringArea(o.slice(0, -1))), 0) / Math.max(1, Math.min(areaOf(A), areaOf(B)))
  } catch {
    return 0
  }
}

/** 더 큰 다리 면에 거의 덮인 조각을 뺌: 1:1,000은 고속도로 고가를 '고가차도'로, 1:5,000은 '교량'으로 그려 같은 상판이
 *  이름도 종류도 다르게 두 겹으로 섰음 (장성분기점). 둘 다 이름이 있고 서로 다르면 위아래 두 다리라 그대로 둠. */
function dropCovered(src: DeckSrc[]): DeckSrc[] {
  // (넓이가 비슷하면 이름 있는 쪽)
  const size = src.map((s) => s.polys.reduce((a, p) => a + areaOf(p), 0) * (s.name ? 1.4 : 1))
  return src.filter((s, i) => {
    if (s.deck === 'underpass' || !s.polys.length) return true
    // 도형 계산에 남은 실오라기
    if (s.polys.every((p) => (2 * areaOf(p)) / Math.max(1, p.outer.reduce((l, q, k) => l + Math.hypot(q[0] - p.outer[(k + 1) % p.outer.length][0], q[1] - p.outer[(k + 1) % p.outer.length][1]), 0)) < 0.8)) return false
    const hides = (o: DeckSrc, k: number) => k !== i && o.deck !== 'underpass' && (size[k] > size[i] || (size[k] === size[i] && k < i)) && !(o.name && s.name && o.name !== s.name)
    // (덮은 몫은 둘레 안쪽 점으로 어림)
    let [n, c] = [0, 0]
    for (const p of s.polys) {
      const [x0, y0, x1, y1] = boxOf(p)
      const step = Math.max(1.5, Math.sqrt(((x1 - x0) * (y1 - y0)) / 900))
      for (let y = y0 + step / 2; y < y1; y += step)
        for (let x = x0 + step / 2; x < x1; x += step) {
          if (!inPoly([x, y], p)) continue
          n++
          if (src.some((o, k) => hides(o, k) && o.polys.some((q) => inPoly([x, y], q)))) c++
        }
    }
    return !n || c / n < 0.8
  })
}

/** 잘린 조각을 이은 다리 목록 (교량만 — 고가차도는 bridges.ts가 이름으로 묶음) */
export function joinCutPieces(all: DeckSrc[]): DeckSrc[] {
  const src = dropCovered(all)
  const out: DeckSrc[] = []
  for (const s of src) {
    let cur = s
    if (s.deck === 'bridge')
      for (let i = 0; i < out.length; i++) {
        const o = out[i]
        if (o.deck !== 'bridge' || o.name !== s.name || o.kind !== s.kind) continue
        const twice = Math.max(0, ...o.polys.flatMap((p) => cur.polys.map((q) => sameBridge(p, q))))
        const cuts = twice > 0.15 ? [] : o.polys.flatMap((p) => cur.polys.flatMap((q) => cutBetween(p, q) ?? []))
        if (!cuts.length && twice <= 0.15) continue
        if (twice > 0.8 && o.polys.length === 1 && cur.polys.length === 1) {
          // 거의 덮이면 큰 쪽 하나만
          cur = areaOf(o.polys[0]) >= areaOf(cur.polys[0]) ? o : cur
          out.splice(i, 1)
          i = -1
          continue
        }
        // 잘린 자리의 틈: 한쪽 꼭짓점을 맞닿은 변 위로 옮겨 5cm 겹치게 함
        const moved = cuts.length ? cur.polys.map((q) => weld(q, cuts)) : cur.polys
        try {
          const g = union(featureCollection([...o.polys, ...moved].map(toTurf)))?.geometry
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

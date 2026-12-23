// 땅을 덮는 면은 한 자리에 하나만 (2026-12-23 사용자: "하천이 아직도 면이 여러 개 겹쳐 있다, 지금 도로인 곳까지 들어와 있다").
// 도시계획 공원·녹지(구역)는 하천과 도로까지 통째로 담고, 고수부지 잔디(어림)는 천변 도로 밑까지 번짐 → 1~2cm 차이로 겹쳐 얼룩지고 도로를 뚫고 나왔음.
// 위에 놓이는 것부터: 도로·인도 → 천변 산책로 → 제방 비탈 → 둔치 → 고수부지 잔디 → 공원·녹지. 아래 것은 위의 것이 덮는 자리를 잘라 냄.
// (둔치·잔디는 물 자리까지 남김 — 물가 칸에서 땅이 물 위로 살짝 나올 때 맨땅이 아니라 둔치가 보이게. 물은 평평한 물 높이에 있어 얼룩지지 않음)

import { bboxClip, difference, featureCollection, polygon } from '@turf/turf'
import type { Deck } from './bridges'
import type { Poly, SiteModel, XY } from './siteModel'

type Box = [number, number, number, number]

/** 자르고 남은 조각이 이보다 작거나(㎡) 가늘면(넓이 ÷ 둘레 상자 긴 변, m) 경계가 어긋난 부스러기 */
const CRUMB = 2
const THIN = 0.3

const ringArea = (r: XY[]) => {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return a / 2
}
const boxOf = (r: XY[]): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of r) {
    b[0] = Math.min(b[0], x)
    b[1] = Math.min(b[1], y)
    b[2] = Math.max(b[2], x)
    b[3] = Math.max(b[3], y)
  }
  return b
}
const hit = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

const toTurf = (p: Poly, g: number) => {
  const r = (ring: XY[]) => {
    const q = g ? ring.map(([x, y]): XY => [Math.round(x / g) * g, Math.round(y / g) * g]) : ring
    return [...q, q[0]]
  }
  return polygon([r(p.outer), ...p.holes.map(r)])
}

function fromTurf(g: { type: string; coordinates: unknown }, crumbs: boolean): Poly[] {
  const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as XY[][][]
  return polys.flatMap((q) => {
    const rs = q.map((r) => r.slice(0, -1).map(([x, y]): XY => [x, y])).filter((r) => r.length > 2 && Math.abs(ringArea(r)) > 0.05)
    if (!rs.length) return []
    const b = boxOf(rs[0])
    const a = Math.abs(ringArea(rs[0])) - rs.slice(1).reduce((s, h) => s + Math.abs(ringArea(h)), 0)
    if (crumbs ? a < 0.05 : a < CRUMB || a / Math.max(b[2] - b[0], b[3] - b[1]) < THIN) return []
    const turn = (r: XY[], ccw: boolean) => (ringArea(r) > 0 === ccw ? r : [...r].reverse())
    return [{ outer: turn(rs[0], true), holes: rs.slice(1).map((h) => turn(h, false)) }]
  })
}

/**
 * 적색 포장(어린이보호구역)이 깔린 자리를 뺀 도로 면 (2026-12-23 사용자: 빨간 포장에 회색 조각).
 * 도로 면 1.5cm 위에 얹으면 두 면의 삼각형이 달라 도로가 군데군데 뚫고 나왔음 → 도로를 도려내고 그 자리에 적색 포장을 같은 높이로. 적색 포장을 끄면 원래 도로 면.
 */
export function roadFaces(m: Pick<SiteModel, 'roads' | 'roadsPlain' | 'roadsOnDeck' | 'safety'>) {
  const red = m.safety.some((s) => s.kind === 'school')
  return {
    roads: red && m.roads.length && m.roadsPlain ? m.roadsPlain : m.roads,
    /** 고가 밑·옆 도로 */
    under: (d: Pick<Deck, 'polys' | 'foot' | 'plain'>) => (red && d.plain ? d.plain.polys : (d.foot ?? d.polys)),
    skirt: (d: Pick<Deck, 'skirt' | 'plain'>) => (red && d.plain ? d.plain.skirt : (d.skirt ?? [])),
    /** 상판 위 도로 조각마다 */
    onDeck: (o: SiteModel['roadsOnDeck'][number]) => (red && o.plain ? o.plain : [o.poly]),
  }
}

/** 면들에서 다른 면들이 덮는 자리를 잘라 냄. crumbs = 가는 부스러기도 남김 (바로 옆면과 이어져야 할 때) */
export function minus(polys: Poly[], cutters: Poly[], crumbs = false): Poly[] {
  if (!polys.length || !cutters.length) return polys
  const cs = cutters.map((p) => ({ p, b: boxOf(p.outer) }))
  return polys.flatMap((p) => {
    const b = boxOf(p.outer)
    const hits = cs.filter((c) => hit(c.b, b))
    if (!hits.length) return [p]
    // 온 동네 도로처럼 큰 면은 이 면 둘레만 잘라 견줌
    const near: Box = [b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1]
    const cut = (from: Poly[], list: typeof hits, g: number) =>
      from.flatMap((q) => {
        const parts = list.map((c) => {
          const t = toTurf(c.p, g)
          return c.b[0] < near[0] || c.b[1] < near[1] || c.b[2] > near[2] || c.b[3] > near[3] ? (bboxClip(t, near) as typeof t) : t
        })
        const left = difference(featureCollection([toTurf(q, g), ...parts.filter((t) => t.geometry.coordinates.flat().length > 3)]))
        return left ? fromTurf(left.geometry, crumbs) : []
      })
    // 변이 거의 겹치면(1e-8m) 계산이 실패할 때가 있어 1mm, 1cm로 반올림해 다시, 그래도 안 되면 하나씩
    for (const g of [0, 0.001, 0.01])
      try {
        return cut([p], hits, g)
      } catch {
        // 다음 반올림으로
      }
    let rest = [p]
    for (const c of hits)
      try {
        rest = cut(rest, [c], 0.01)
      } catch {
        // 이 면만 못 자름
      }
    return rest
  })
}

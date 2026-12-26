// 인공 구조물 둘레 (2026-12-03 사용자 결정: 지하주차장 입구·지하차도 같은 구조물은 걸러 지형을 자연스럽게, 수치지도 표시로만 — 항공사진은 안 씀).
//  - 지하주차장 출입구(수치지도 기타경계 G003 '지하주차장출입구'): 대개 경사로 둘레를 그린 U자 선(입구 쪽 6~8m가 열림, 광주 북구 52곳 확인)
//    → 열린 쪽을 이어 면으로. 그 면과 6m 안은 지형을 만들 때 옹벽·표고점·정밀도로지도 노면 높이를 빼 땅을 매끈하게.
//  - 지하차도(입체교차부 A009 '지하차도') 면과 10m 안도 같은 식.
//  - 다리·고가 상판 위의 표고점은 상판 높이라 땅 높이에서 뺌.
//  - '지하차도'로 적혔지만 실은 고가인 면 가려내기 (2026-12-26, 완주 삼례 쌍정교차로: 면 안 표고 20.3m, 둘레 도로 12m)

import type { Geometry, Position } from 'geojson'

type XY = [number, number]

const GARAGE_M = 6
const UNDERPASS_M = 10

function linesOf(g: Geometry): Position[][] {
  if (g.type === 'LineString') return [g.coordinates]
  if (g.type === 'MultiLineString') return g.coordinates
  if (g.type === 'Polygon') return g.coordinates
  if (g.type === 'MultiPolygon') return g.coordinates.flat()
  return []
}

function ringsOf(g: Geometry): Position[][] {
  if (g.type === 'Polygon') return [g.coordinates[0]]
  if (g.type === 'MultiPolygon') return g.coordinates.map((p) => p[0])
  return []
}

/**
 * 지하주차장 출입구 면 (고리들): 면은 그대로, 선은 열린 쪽이 12m 안이고 길이가 그 2배 넘으면(U자) 이어 닫음.
 * 짧은 직선(입구 폭만 그은 것)은 면이 없음 — 둘레 거리로만 씀.
 */
export function garageRings(g: Geometry, toXY: (p: Position) => XY): XY[][] {
  const out: XY[][] = []
  for (const r of ringsOf(g)) if (r.length >= 4) out.push(r.map(toXY))
  if (g.type === 'LineString' || g.type === 'MultiLineString')
    for (const l of linesOf(g)) {
      if (l.length < 3) continue
      const pts = l.map(toXY)
      let len = 0
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
      const gap = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1])
      if (gap <= 12 && len > gap * 2) out.push([...pts, pts[0]])
    }
  return out
}

function inRing([x, y]: XY, r: XY[]): boolean {
  let inside = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]
    const [xj, yj] = r[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

interface Shape {
  rings: XY[][]
  segs: [XY, XY][]
  /** 이 거리 안이면 둘레 */
  buf: number
  box: [number, number, number, number]
}

function shapeOf(g: Geometry, toXY: (p: Position) => XY, buf: number, rings: XY[][]): Shape | null {
  const segs: [XY, XY][] = []
  for (const l of linesOf(g)) {
    const pts = l.map(toXY)
    for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1], pts[i]])
  }
  if (!segs.length) return null
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [a, b] of segs)
    for (const [x, y] of [a, b]) {
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
    }
  return { rings, segs, buf, box: [x0 - buf, y0 - buf, x1 + buf, y1 + buf] }
}

function segDist([x, y]: XY, [a, b]: [XY, XY]): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const L2 = dx * dx + dy * dy
  const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2)) : 0
  return Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y)
}

function near(s: Shape, p: XY): boolean {
  const [x, y] = p
  if (x < s.box[0] || x > s.box[2] || y < s.box[1] || y > s.box[3]) return false
  if (s.rings.some((r) => inRing(p, r))) return true
  return s.segs.some((sg) => segDist(p, sg) <= s.buf)
}

export interface StructureZones {
  /** 지하주차장 출입구·지하차도 둘레 (옹벽·표고점·노면 높이를 뺄 곳) */
  nearRamp: (x: number, y: number) => boolean
  /** 다리·고가 상판 위 (표고점을 뺄 곳) */
  onDeck: (x: number, y: number) => boolean
  count: { garages: number; underpasses: number; decks: number }
}

/** 수치지도 구조물로 둘레 판정 함수 (좌표는 toXY가 돌려주는 평면 m) */
export function structureZones(
  n: { garages?: { geom: Geometry }[]; bridges?: { geom: Geometry; deck: 'bridge' | 'overpass' | 'underpass' }[] } | null,
  toXY: (p: Position) => XY,
): StructureZones {
  const ramps: Shape[] = []
  const decks: Shape[] = []
  let garages = 0
  let underpasses = 0
  for (const g of n?.garages ?? []) {
    const s = shapeOf(g.geom, toXY, GARAGE_M, garageRings(g.geom, toXY))
    if (s) {
      ramps.push(s)
      garages++
    }
  }
  for (const b of n?.bridges ?? []) {
    const rings = ringsOf(b.geom).map((r) => r.map(toXY))
    if (b.deck === 'underpass') {
      const s = shapeOf(b.geom, toXY, UNDERPASS_M, rings)
      if (s) {
        ramps.push(s)
        underpasses++
      }
    } else {
      const s = shapeOf(b.geom, toXY, 0, rings)
      if (s) decks.push(s)
    }
  }
  return {
    nearRamp: (x, y) => ramps.some((s) => near(s, [x, y])),
    onDeck: (x, y) => decks.some((s) => near(s, [x, y]) && s.rings.some((r) => inRing([x, y], r))),
    count: { garages, underpasses, decks: decks.length },
  }
}

/** '지하차도' 면인데 이름이 없고, 면 안 표고점이 가까운 바깥 표고점 셋(100m 안)보다 모두 3.5m 넘게 높으면 고가 (좌표는 경위도) */
function raisedCrossing(geom: Geometry, name: string, spots: { lon: number; lat: number; z: number }[]): boolean {
  if (/지하/.test(name)) return false
  const rings = ringsOf(geom).map((r) => r.map((p): XY => [p[0], p[1]]))
  const [x0, y0] = rings[0]?.[0] ?? [0, 0]
  const [kx, ky] = [111320 * Math.cos((y0 * Math.PI) / 180), 110950]
  const near = spots.filter((s) => Math.abs(s.lon - x0) * kx < 1500 && Math.abs(s.lat - y0) * ky < 1500).map((s) => ({ ...s, inn: rings.some((r) => inRing([s.lon, s.lat], r)) }))
  const out = near.filter((s) => !s.inn)
  return near.some((s) => {
    if (!s.inn) return false
    const by = out
      .map((o) => ({ z: o.z, d: Math.hypot((o.lon - s.lon) * kx, (o.lat - s.lat) * ky) }))
      .filter((o) => o.d < 100)
      .sort((a, b) => a.d - b.d)
      .slice(0, 3)
    return by.length >= 2 && by.every((o) => s.z - o.z > 3.5)
  })
}

/** 도엽 경계에서 나뉜 한 시설인지: 적힌 연장이 같고(0 아님) 두 면이 5m 안으로 맞닿음 (좌표는 경위도 — 전주 동산고가육교 659.5m: 한쪽 도엽만 '지하차도') */
function samePiece(a: Geometry, la: number | null, b: Geometry, lb: number | null): boolean {
  if (!la || !lb || Math.abs(la - lb) > 0.05) return false
  const [A, B] = [ringsOf(a), ringsOf(b)]
  const [x0, y0] = A[0]?.[0] ?? [0, 0]
  const kx = 111320 * Math.cos((y0 * Math.PI) / 180)
  const m = (p: Position): XY => [(p[0] - x0) * kx, (p[1] - y0) * 110950]
  const segs = (rs: Position[][]) => rs.flatMap((r) => r.slice(1).map((q, i): [XY, XY] => [m(r[i]), m(q)]))
  const touch = (rs: Position[][], ss: [XY, XY][]) => rs.some((r) => r.some((p) => ss.some((s) => segDist(m(p), s) < 5)))
  return touch(A, segs(B)) || touch(B, segs(A))
}

/** '지하차도'로 적혔지만 고가로 볼 것의 차례 번호: 표고점이 말해 주는 것 + 그것(또는 고가차도)에서 도엽 경계로 나뉜 조각 */
export function raisedPieces(
  list: { geom: Geometry; name: string; deck: string; length: number | null }[],
  spots: { lon: number; lat: number; z: number }[],
): Set<number> {
  const up = new Set<number>()
  const left = list.flatMap((b, i) => (b.deck === 'underpass' && !/지하/.test(b.name) ? [i] : []))
  for (const i of left) if (raisedCrossing(list[i].geom, list[i].name, spots)) up.add(i)
  for (let grew = left.length > 0; grew; ) {
    grew = false
    for (const i of left) {
      if (up.has(i)) continue
      const b = list[i]
      if (!list.some((o, j) => (o.deck === 'overpass' || up.has(j)) && samePiece(b.geom, b.length, o.geom, o.length))) continue
      up.add(i)
      grew = true
    }
  }
  return up
}

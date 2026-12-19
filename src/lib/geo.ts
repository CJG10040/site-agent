// 공간 계산 도우미 (Turf.js). 좌표는 모두 WGS84 경위도 [경도, 위도].

import {
  area,
  bbox,
  bboxPolygon,
  booleanIntersects,
  centroid,
  circle,
  convex,
  feature,
  featureCollection,
  intersect,
  lineString,
  point,
  pointToLineDistance,
  simplify,
  union,
} from '@turf/turf'
import type { Geometry, LineString, MultiLineString, MultiPolygon, Polygon, Position } from 'geojson'
import type { Site } from '../model/types'

export type Areal = Polygon | MultiPolygon

export function areaM2(g: Areal): number {
  return area(feature(g))
}

/** 대지 경계: 필지 합집합 또는 직접 그린 다각형 */
export function siteBoundary(site: Site): Areal | null {
  if (site.boundaryMode === 'drawn') return site.drawn
  if (site.parcels.length === 0) return null
  if (site.parcels.length === 1) return site.parcels[0].geometry
  const merged = union(featureCollection(site.parcels.map((p) => feature(p.geometry))))
  return merged ? (merged.geometry as Areal) : null
}

export function centerOf(g: Areal): [number, number] {
  const c = centroid(feature(g)).geometry.coordinates
  return [c[0], c[1]]
}

export function radiusCircle(center: [number, number], radiusM: number): Polygon {
  return circle(center, radiusM, { units: 'meters', steps: 64 }).geometry
}

/**
 * 반경을 감싼 정사각형 (한 변 = 지름) — 수집 범위 (2026-12-19 사용자 결정: 늘 정사각형으로 받고, 원형 틀은 그릴 때 원으로 자름).
 * 사각·직사각·칸 채움 틀 도판의 모서리까지 자료가 차게. 넓이는 원의 4/π ≈ 1.27배.
 */
export function radiusSquare(center: [number, number], radiusM: number): Polygon {
  const [lon, lat] = center
  // 도판 틀(위도 1° = 110,574m, 경도 1° = 111,320m × cos)과 Turf 원(구, 1° = 111,195m) 둘 다를 덮게 — 각 방향 큰 쪽
  const dLat = radiusM / Math.min(110574, 111195)
  const dLon = radiusM / (Math.min(111320, 111195) * Math.cos((lat * Math.PI) / 180))
  return bboxPolygon([lon - dLon, lat - dLat, lon + dLon, lat + dLat]).geometry
}

/** 정사각형 수집 범위에 원 넓이 대비 늘어나는 비율 */
export const SQUARE_AREA_RATIO = 4 / Math.PI

/**
 * 도형이 반경 원에 걸치는지 고르는 함수 — 정사각형으로 받은 자료에서 '반경 n m 안' 숫자를 원 기준으로 셀 때
 * (2026-12-19 사용자 결정: 숫자는 원 그대로). 꼭짓점 하나라도 원 안이면 바로 참, 상자가 원에서 멀면 바로 거짓,
 * 그 사이(원을 가로지르는 긴 선·원을 품은 큰 면)만 Turf로 정확히 봄 — 건물 2만 동도 빠르게.
 */
export function circleFilter(center: [number, number], radiusM: number): (g: Geometry | null | undefined) => boolean {
  const kx = 111320 * Math.cos((center[1] * Math.PI) / 180)
  const ky = 110574
  const R2 = radiusM * radiusM
  let circlePoly: Polygon | null = null
  return (g) => {
    if (!g) return false
    let minx = Infinity
    let miny = Infinity
    let maxx = -Infinity
    let maxy = -Infinity
    let hit = false
    const visit = (c: Position) => {
      const x = (c[0] - center[0]) * kx
      const y = (c[1] - center[1]) * ky
      if (x * x + y * y <= R2) hit = true
      if (x < minx) minx = x
      if (x > maxx) maxx = x
      if (y < miny) miny = y
      if (y > maxy) maxy = y
    }
    const walk = (x: unknown): void => {
      if (hit) return
      const a = x as unknown[]
      if (typeof a[0] === 'number') visit(a as Position)
      else for (const b of a) walk(b)
    }
    if (g.type === 'GeometryCollection') return g.geometries.some((x) => circleFilter(center, radiusM)(x))
    walk(g.coordinates)
    if (hit) return true
    if (!Number.isFinite(minx)) return false
    // 상자에서 중심까지 가장 가까운 거리가 반경보다 멀면 걸치지 않음
    const cx = Math.max(minx, Math.min(0, maxx))
    const cy = Math.max(miny, Math.min(0, maxy))
    if (cx * cx + cy * cy > R2) return false
    circlePoly ??= radiusCircle(center, radiusM)
    return booleanIntersects(feature(g), feature(circlePoly))
  }
}

/** 대지 중심에서 동서·남북으로 각각 반경 안인지 (정사각형 수집 범위 안) */
export function inSquare(center: [number, number], radiusM: number, lon: number, lat: number): boolean {
  const dx = (lon - center[0]) * 111320 * Math.cos((center[1] * Math.PI) / 180)
  const dy = (lat - center[1]) * 110574
  return Math.abs(dx) <= radiusM && Math.abs(dy) <= radiusM
}

/**
 * 브이월드 geomFilter용 POLYGON WKT.
 * 꼭짓점이 많으면 주소가 너무 길어지므로 단순화하고, 여러 조각이면 볼록 껍질로 감싼다.
 * (조회 범위가 실제보다 약간 넓어질 수 있으며, 필요하면 받은 뒤 다시 거른다.)
 */
export function queryPolygonWkt(g: Areal, maxVertices = 80): string {
  let poly: Polygon
  if (g.type === 'MultiPolygon') {
    const hull = convex(feature(g))
    poly = hull ? hull.geometry : bboxPolygon(bbox(g)).geometry
  } else {
    poly = { type: 'Polygon', coordinates: [g.coordinates[0]] }
  }
  let ring = poly.coordinates[0]
  let tolerance = 0.000005
  while (ring.length > maxVertices && tolerance < 0.01) {
    const s = simplify(feature(poly), { tolerance, highQuality: false })
    ring = (s.geometry as Polygon).coordinates[0]
    tolerance *= 2
  }
  if (ring.length > maxVertices) ring = bboxPolygon(bbox(poly)).geometry.coordinates[0]
  return `POLYGON((${ring.map(([x, y]) => `${x.toFixed(7)} ${y.toFixed(7)}`).join(',')}))`
}

function ringsOf(g: Areal): Position[][] {
  return g.type === 'Polygon' ? g.coordinates : g.coordinates.flat()
}

function linesOf(g: LineString | MultiLineString): Position[][] {
  return g.type === 'LineString' ? [g.coordinates] : g.coordinates
}

/** 선(도로 중심선 등)과 대지 경계 사이의 최소 거리(m). 겹치면 0 */
export function lineToAreaDistanceM(line: LineString | MultiLineString, area_: Areal): number {
  if (booleanIntersects(feature(line), feature(area_))) return 0
  let min = Infinity
  for (const a of linesOf(line)) {
    if (a.length < 2) continue
    const aLine = lineString(a)
    for (const ring of ringsOf(area_)) {
      if (ring.length < 2) continue
      const rLine = lineString(ring)
      for (const p of a) min = Math.min(min, pointToLineDistance(point(p), rLine, { units: 'meters' }))
      for (const p of ring) min = Math.min(min, pointToLineDistance(point(p), aLine, { units: 'meters' }))
    }
  }
  return min
}

/** 두 면 사이의 최소 거리(m). 겹치면 0 */
export function areaToAreaDistanceM(a: Areal, b: Areal): number {
  if (booleanIntersects(feature(a), feature(b))) return 0
  let min = Infinity
  for (const ra of ringsOf(a)) {
    if (ra.length < 2) continue
    const la = lineString(ra)
    for (const rb of ringsOf(b)) {
      if (rb.length < 2) continue
      const lb = lineString(rb)
      for (const p of ra) min = Math.min(min, pointToLineDistance(point(p), lb, { units: 'meters' }))
      for (const p of rb) min = Math.min(min, pointToLineDistance(point(p), la, { units: 'meters' }))
    }
  }
  return min
}

/** 도형을 감싸는 사각형을 margin(도)만큼 넓힌 브이월드 BOX 필터 */
export function expandedBoxFilter(g: Geometry, marginDeg: number): string {
  const [minx, miny, maxx, maxy] = bbox(feature(g))
  return `BOX(${(minx - marginDeg).toFixed(7)},${(miny - marginDeg).toFixed(7)},${(maxx + marginDeg).toFixed(7)},${(maxy + marginDeg).toFixed(7)})`
}

export function isAreal(g: Geometry | null | undefined): g is Areal {
  return !!g && (g.type === 'Polygon' || g.type === 'MultiPolygon')
}

export function isLinear(g: Geometry | null | undefined): g is LineString | MultiLineString {
  return !!g && (g.type === 'LineString' || g.type === 'MultiLineString')
}

export function intersects(a: Geometry, b: Geometry): boolean {
  return booleanIntersects(feature(a), feature(b))
}

/** 점과 대지 경계 사이의 최소 거리(m). 대지 안이면 0 */
export function pointToAreaDistanceM(p: Position, area_: Areal): number {
  const pt = point(p)
  if (booleanIntersects(pt, feature(area_))) return 0
  let min = Infinity
  for (const ring of ringsOf(area_)) {
    if (ring.length < 2) continue
    min = Math.min(min, pointToLineDistance(pt, lineString(ring), { units: 'meters' }))
  }
  return min
}

/** 점·선·면 어느 도형이든 대지 경계까지의 최소 거리(m). 계산할 수 없으면 null */
export function geometryToAreaDistanceM(g: Geometry | null | undefined, area_: Areal): number | null {
  if (!g) return null
  try {
    if (g.type === 'Point') return pointToAreaDistanceM(g.coordinates, area_)
    if (g.type === 'MultiPoint') return Math.min(...g.coordinates.map((c) => pointToAreaDistanceM(c, area_)))
    if (isLinear(g)) return lineToAreaDistanceM(g, area_)
    if (isAreal(g)) return areaToAreaDistanceM(g, area_)
  } catch {
    return null
  }
  return null
}

/** 두 경위도 사이의 거리(m, 구면 근사) */
export function distanceM(a: [number, number], b: [number, number]): number {
  const R = 6371008.8
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b[1] - a[1])
  const dLon = toRad(b[0] - a[0])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * 면 도형이 대지와 실제로 겹치는지 (경계선만 맞닿은 경우는 제외).
 * 용도지역처럼 도로 중심에서 나뉘는 구역이 대지에 '닿기만' 한 것을 걸친 것으로 세지 않기 위함.
 */
export function overlapsSite(g: Areal, site: Areal): boolean {
  if (!booleanIntersects(feature(g), feature(site))) return false
  try {
    const inter = intersect(featureCollection([feature(g), feature(site)]))
    if (!inter) return false
    const a = area(inter)
    // 1㎡ 이상 또는 대지 면적의 0.5% 이상 겹치면 걸친 것으로 본다
    return a >= 1 || a >= areaM2(site) * 0.005
  } catch {
    return true
  }
}

// 지형 시험용 가짜 수치지도: 대지 중심에서 m 단위(동 +x, 북 +y)로 그린 작은 등고선·표고점을 경위도로 바꿔 NgiiData 모양으로.
// 실제 측량 자료가 아니라 식으로 만든 땅(원뿔·포물면 언덕, 고른 비탈, V자 골짜기)이다 — 국토지리정보원 자료는 넣지 않음(공개 저장소).
import type { NgiiData } from '../../src/diagrams/data'
import { utmkToWgs84, wgs84ToUtmk } from '../../src/lib/proj'

/** 가짜 대지 중심 (광주 근처 아무 곳 — 실제 대지와 관계없음) */
export const CENTER: [number, number] = [126.9, 35.15]
const [CX, CY] = wgs84ToUtmk(CENTER[0], CENTER[1])

/** 중심 기준 m → 경위도 */
export function ll(dx: number, dy: number): [number, number] {
  return utmkToWgs84(CX + dx, CY + dy)
}

/** 중심 기준 m (EPSG:5179 절대 좌표) */
export function abs(dx: number, dy: number): [number, number] {
  return [CX + dx, CY + dy]
}

export type XY = [number, number]

export interface FakeMap {
  contours: { pts: XY[]; z: number }[]
  spots?: { x: number; y: number; z: number }[]
  /** 도엽 범위(중심 기준 ±m) — 이 밖은 지형을 비움 */
  sheetHalf?: number
  /** 1:1,000이면 곡면 보간을 평평한 삼각형에만 씀 */
  scale?: 1000 | 5000
}

export function circle(r: number, n = 72): XY[] {
  const pts: XY[] = []
  for (let i = 0; i <= n; i++) {
    const a = (2 * Math.PI * i) / n
    pts.push([r * Math.cos(a), r * Math.sin(a)])
  }
  return pts
}

/** 가짜 수치지도 → NgiiData (등고선·표고점만, 나머지는 빈 목록) */
export function fakeNgii(m: FakeMap): NgiiData {
  const h = m.sheetHalf ?? 1200
  const [w, s] = ll(-h, -h)
  const [e, nn] = ll(h, h)
  const scale = m.scale ?? 5000
  return {
    sheets: [{ code: 'TEST0001', year: '2025', bounds: [w, s, e, nn], scale }],
    year: '2025',
    buildings: 0,
    minor: [],
    roads: [],
    walks: [],
    walkLines: [],
    contours: m.contours.map((c) => ({ geom: { type: 'LineString', coordinates: c.pts.map(([x, y]) => ll(x, y)) }, z: c.z, major: c.z % 25 === 0 })),
    spots: (m.spots ?? []).map((p) => {
      const [lon, lat] = ll(p.x, p.y)
      return { lon, lat, z: p.z }
    }),
    walls: [],
    cutfill: [],
    alt5000: null,
    centers: [],
    crosswalks: [],
    safety: [],
    stops: [],
    trees: [],
    fences: [],
    lamps: [],
    water: [],
    bridges: [],
    tunnels: [],
    garages: [],
    rails: [],
    railCenters: [],
    railAreas: [],
    platforms: [],
    pick: { contour: scale === 1000 ? '1000' : '5000' } as unknown as NgiiData['pick'],
    pickSig: 'test',
    terrainYear: '2025',
    bldgText: null,
  }
}

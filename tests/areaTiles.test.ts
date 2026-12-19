// 넓은 범위 칸 나누기 — 브이월드 데이터 API는 한 번에 10㎢까지(넘으면 INVALID_RANGE, 2026-11-18 반경 3km 수집에서 확인).
// 실제 키로 3km 수집을 아직 못 해 봐서 계산으로라도 지킨다 (작업-방식 §2.7). 브이월드 호출(JSONP)은 가짜로 바꿔 보낸 범위만 본다.
import { area as turfArea, booleanPointInPolygon, circle as turfCircle, point } from '@turf/turf'
import type { Polygon } from 'geojson'
import { beforeEach, describe, expect, test, vi } from 'vitest'

// 브이월드에 실제로 보내지 않고, 보낸 매개변수를 모아 둠
const sent: Record<string, string>[] = []
let reply: (params: Record<string, string>) => unknown = () => ({ response: { status: 'NOT_FOUND' } })
vi.mock('../src/lib/jsonp', () => ({
  JsonpError: class JsonpError extends Error {},
  jsonp: async (_url: string, params: Record<string, string>) => {
    sent.push(params)
    return reply(params)
  },
}))

const { areaTiles, queryFeaturesInArea } = await import('../src/sources/vworld')
const { radiusSquare } = await import('../src/lib/geo')

const CENTER: [number, number] = [126.9, 35.15]
const config = { key: 'test-key', domain: 'http://localhost' }
const disk = (km: number): Polygon => turfCircle(CENTER, km, { units: 'kilometers', steps: 128 }).geometry
const km2 = (g: Polygon) => turfArea(g) / 1e6

/** 'POLYGON((x y,x y,…))' → GeoJSON */
function wktPolygon(wkt: string): Polygon {
  const m = wkt.match(/^POLYGON\(\((.*)\)\)$/)
  if (!m) throw new Error(`WKT 아님: ${wkt.slice(0, 40)}`)
  return { type: 'Polygon', coordinates: [m[1].split(',').map((p) => p.trim().split(/\s+/).map(Number))] }
}

/** 범위 안을 고르게 찍은 점 (가장자리 10m 안쪽) */
function samplePoints(rKm: number, step = 150): [number, number][] {
  const out: [number, number][] = []
  const r = rKm * 1000 - 10
  const dLat = 1 / 110574
  const dLon = 1 / (111320 * Math.cos((CENTER[1] * Math.PI) / 180))
  for (let x = -r; x <= r; x += step) for (let y = -r; y <= r; y += step) if (Math.hypot(x, y) <= r) out.push([CENTER[0] + x * dLon, CENTER[1] + y * dLat])
  return out
}

/** 정사각형 범위 안을 고르게 찍은 점 (모서리 포함, 가장자리 10m 안쪽) */
function squarePoints(rKm: number, step = 150): [number, number][] {
  const out: [number, number][] = []
  const r = rKm * 1000 - 10
  const dLat = 1 / 110574
  const dLon = 1 / (111320 * Math.cos((CENTER[1] * Math.PI) / 180))
  const xs = [...Array.from({ length: Math.floor((2 * r) / step) + 1 }, (_, i) => -r + i * step), r]
  for (const x of xs) for (const y of xs) out.push([CENTER[0] + x * dLon, CENTER[1] + y * dLat])
  return out
}

beforeEach(() => {
  sent.length = 0
  reply = () => ({ response: { status: 'NOT_FOUND' } })
})

describe('areaTiles (칸 나누기 계산)', () => {
  test('반경 3km(28㎢): 칸마다 9㎢ 이하, 한 변 2.9km 이하, 합치면 원래 넓이', () => {
    const whole = disk(3)
    const parts = areaTiles(whole)
    expect(parts.length).toBeGreaterThanOrEqual(4)
    for (const p of parts) {
      expect(km2(p)).toBeLessThanOrEqual(9)
      const xs = p.coordinates[0].map((c) => c[0])
      const ys = p.coordinates[0].map((c) => c[1])
      expect((Math.max(...ys) - Math.min(...ys)) * 110574).toBeLessThanOrEqual(2900 + 1)
      expect((Math.max(...xs) - Math.min(...xs)) * 111320 * Math.cos((CENTER[1] * Math.PI) / 180)).toBeLessThanOrEqual(2900 + 5)
    }
    // 칸은 겹치지 않으므로 넓이 합 = 원래 넓이 (0.1㎢보다 작은 자투리만 빠질 수 있음)
    const sum = parts.reduce((s, p) => s + km2(p), 0)
    expect(Math.abs(sum - km2(whole))).toBeLessThan(0.01)
  })

  test('반경 5km(78㎢)도 칸마다 9㎢ 이하', () => {
    for (const p of areaTiles(disk(5))) expect(km2(p)).toBeLessThanOrEqual(9)
  })
})

describe('queryFeaturesInArea (실제로 보내는 범위)', () => {
  test('9㎢ 이하(반경 1.5km, 7㎢)는 한 번에', async () => {
    const r = await queryFeaturesInArea(config, { layerId: 'LT_C_BLDGINFO', geometry: true, area: disk(1.5) })
    expect(r.tiles).toBe(1)
    expect(sent).toHaveLength(1)
  })

  test('반경 3km: 보낸 범위마다 브이월드 10㎢ 한도 안, 모두 합치면 대지 전체를 덮음', async () => {
    const r = await queryFeaturesInArea(config, { layerId: 'LT_C_BLDGINFO', geometry: true, area: disk(3) })
    expect(r.tiles).toBeGreaterThan(1)
    const polys = sent.map((p) => wktPolygon(p.geomFilter))
    expect(polys).toHaveLength(r.tiles)
    // 앱은 꼭짓점이 많으면 범위를 단순하게 줄여 보냄 — 줄인 뒤의 넓이로 잼
    for (const g of polys) expect(km2(g)).toBeLessThanOrEqual(10)
    const missed = samplePoints(3).filter((p) => !polys.some((g) => booleanPointInPolygon(point(p), g)))
    expect(missed).toEqual([])
  })

  // 2026-12-19: 수집은 반경을 감싼 정사각형 — 사각 틀 도판 모서리까지
  test('정사각형 반경 1km(4㎢)는 한 번에, 보낸 범위가 네 모서리까지 덮음', async () => {
    const r = await queryFeaturesInArea(config, { layerId: 'LT_C_BLDGINFO', geometry: true, area: radiusSquare(CENTER, 1000) })
    expect(r.tiles).toBe(1)
    const g = wktPolygon(sent[0].geomFilter)
    const corners = squarePoints(1)
    expect(corners.filter((p) => !booleanPointInPolygon(point(p), g))).toEqual([])
  })

  for (const rKm of [1.6, 3])
    test(`정사각형 반경 ${rKm}km: 칸마다 10㎢ 한도 안, 합치면 정사각형 전체(모서리 포함)를 덮음`, async () => {
      const r = await queryFeaturesInArea(config, { layerId: 'LT_C_BLDGINFO', geometry: true, area: radiusSquare(CENTER, rKm * 1000) })
      expect(r.tiles).toBeGreaterThan(1)
      const polys = sent.map((p) => wktPolygon(p.geomFilter))
      expect(polys).toHaveLength(r.tiles)
      for (const g of polys) expect(km2(g)).toBeLessThanOrEqual(10)
      const missed = squarePoints(rKm).filter((p) => !polys.some((g) => booleanPointInPolygon(point(p), g)))
      expect(missed).toEqual([])
    })

  test('칸 경계에 걸친 도형은 두 칸에서 와도 한 번만', async () => {
    const shared = { type: 'Feature', id: 'B-1', properties: { bld_nm: '경계 건물' }, geometry: { type: 'Point', coordinates: CENTER } }
    let n = 0
    reply = () => {
      n++
      const own = { type: 'Feature', id: `B-own-${n}`, properties: {}, geometry: { type: 'Point', coordinates: CENTER } }
      return { response: { status: 'OK', record: { total: '2' }, result: { featureCollection: { features: [shared, own] } } } }
    }
    const r = await queryFeaturesInArea(config, { layerId: 'LT_C_BLDGINFO', geometry: true, area: disk(3) })
    expect(r.tiles).toBeGreaterThan(1)
    expect(r.features.filter((f) => (f as unknown as { id: string }).id === 'B-1')).toHaveLength(1)
    expect(r.features).toHaveLength(r.tiles + 1)
  })
})

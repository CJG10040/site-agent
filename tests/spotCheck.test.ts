// 튀는 표고점·높이 오타 등고선 거르기 (model/spotCheck) — 2026-12-13 빠르게 고치면서(칸 열쇠·옹벽 칸) 결과가 그대로인지 지키는 시험.
// 지어낸 평평한 땅: 1:1,000 등고선 20~22m 사이에 혼자 40m로 튀는 표고점, 옆에 25m 옹벽이 있는 튀는 점, 높이 칸이 빈 0m 등고선.
import { describe, expect, test } from 'vitest'
import type { PickCtx } from '../src/model/sourcePick'
import { checkContours, checkSpots } from '../src/model/spotCheck'
import type { CollectedLayer } from '../src/model/types'
import { fakeSiteProject } from './fixtures/fakeSite'
import { ll, type XY } from './fixtures/fakeTerrain'

const layer = (id: string, features: { geometry: unknown; properties: Record<string, unknown> }[]): CollectedLayer => ({
  dataset_id: id,
  retrieved_at: '2026-12-13T00:00:00Z',
  features: features.map((f) => ({ type: 'Feature', geometry: f.geometry as CollectedLayer['features'][number]['geometry'], properties: f.properties })),
})
const line = (pts: XY[]) => ({ type: 'LineString', coordinates: pts.map(([x, y]) => ll(x, y)) })
const point = (x: number, y: number) => ({ type: 'Point', coordinates: ll(x, y) })

function flatSite() {
  const p = fakeSiteProject()
  const contours = [
    [-150, 20],
    [-100, 20.5],
    [-50, 21],
    [50, 21],
    [100, 21.5],
    [150, 22],
  ].map(([y, z]) => ({ geometry: line([[-300, y], [300, y]]), properties: { z, sheet: 'T1' } }))
  // 높이 칸이 비어 0m로 적힌 선 (둘레는 21m)
  contours.push({ geometry: line([[-250, 0], [-150, 0]]), properties: { z: 0, sheet: 'T1' } })
  const spots = [
    { geometry: point(0, 0), properties: { z: 40, sheet: 'T1' } }, // 혼자 튐 → 뺌
    { geometry: point(150, 0), properties: { z: 40, sheet: 'T1' } }, // 20m 옆 25m 옹벽 → 단차로 인정해 둠
    { geometry: point(-50, 20), properties: { z: 21, sheet: 'T1' } }, // 둘레와 맞음
  ]
  p.collected = {
    ...p.collected,
    'ngii:sheets': layer('ngii:sheets', [{ geometry: null, properties: { code: 'T1', scale: 1000 } }]),
    'ngii:contour': layer('ngii:contour', contours),
    'ngii:spot': layer('ngii:spot', spots),
    'ngii:wall': layer('ngii:wall', [{ geometry: line([[140, -20], [160, -20]]), properties: { h: 25 } }]),
  }
  const ctx = { scaleOf: new Map([['T1', 1000]]) } as unknown as PickCtx
  return { p, ctx }
}

describe('튀는 표고점·높이 오타 등고선', () => {
  test('평평한 곳에서 혼자 튀는 표고점만 빼고, 옹벽 옆 점과 맞는 점은 둠', () => {
    const { p, ctx } = flatSite()
    const spots = p.collected['ngii:spot'].features
    const r = checkSpots(p, ctx, spots)
    expect(r.keep.map((f) => f.properties.z)).toEqual([40, 21])
    expect(r.keep[0]).toBe(spots[1])
    expect(r.dropped).toHaveLength(1)
    expect(r.dropped[0].z).toBe(40)
    expect(r.dropped[0].near).toBe(21.5)
    expect(r.dropped[0].spread).toBe(1)
  })

  test('높이 칸이 빈 0m 등고선만 뺌', () => {
    const { p, ctx } = flatSite()
    const contours = p.collected['ngii:contour'].features
    const r = checkContours(p, ctx, contours)
    expect(r.keep).toHaveLength(6)
    expect(r.keep.some((f) => f.properties.z === 0)).toBe(false)
    expect(r.dropped).toHaveLength(1)
    expect(r.dropped[0].z).toBe(0)
    expect(r.dropped[0].near).toBe(21)
    expect(r.dropped[0].len).toBe(100)
  })
})

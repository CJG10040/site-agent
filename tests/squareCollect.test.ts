// 정사각형 수집 (2026-12-19 사용자 결정): 자료는 늘 반경을 감싼 정사각형으로 받고, 원형 틀은 그릴 때 원으로 자름.
// '반경 n m 안' 숫자(사실 카드·도판 요약)는 원 기준 그대로 — 모서리 자료는 그림에만.
// 가짜 대지(tests/fixtures/fakeSite.ts)의 북동 모서리에 원 밖·정사각형 안 건물·필지·상가가 하나씩 있음.
import { area as turfArea, booleanIntersects, booleanPointInPolygon, circle as turfCircle, feature, point } from '@turf/turf'
import type { Geometry } from 'geojson'
import { describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { clearDiagramDataCache } from '../src/diagrams/dataCache'
import { PANELS } from '../src/diagrams/panels'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { circleFilter, inSquare, radiusSquare, siteBoundary, SQUARE_AREA_RATIO } from '../src/lib/geo'
import { applyCollection } from '../src/model/applyCollection'
import { createProject } from '../src/model/project'
import type { CollectOutcome, LayerOutcome } from '../src/sources/collect'
import { ALL_LAYERS } from '../src/sources/vworldLayers'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, ll } from './fixtures/fakeTerrain'

const AT = '2026-12-01T00:00:00Z'

describe('정사각형 수집 범위', () => {
  test('반경을 감싼 정사각형: 한 변 = 지름, 넓이는 원의 4/π배', () => {
    for (const R of [250, 1000, 3000]) {
      const sq = radiusSquare(CENTER, R)
      const circle = turfCircle(CENTER, R, { units: 'meters', steps: 256 }).geometry
      // 지구 반지름 어림 차이로 1% 안
      expect(Math.abs(turfArea(sq) / turfArea(circle) / SQUARE_AREA_RATIO - 1)).toBeLessThan(0.01)
      // 원이 정사각형 안에 다 들어감 (원형 틀 도판이 예전과 같게)
      for (const c of circle.coordinates[0]) expect(booleanPointInPolygon(point(c), sq)).toBe(true)
      // 모서리(동북 R, R)와 네 변 가운데가 범위 안, 그 바깥은 밖
      const kx = 111320 * Math.cos((CENTER[1] * Math.PI) / 180)
      const at = (dx: number, dy: number): [number, number] => [CENTER[0] + dx / kx, CENTER[1] + dy / 110574]
      expect(inSquare(CENTER, R, ...at(R - 1, R - 1))).toBe(true)
      expect(inSquare(CENTER, R, ...at(-R + 1, R - 1))).toBe(true)
      expect(inSquare(CENTER, R, ...at(R + 5, 0))).toBe(false)
    }
  })

  test('원에 걸치는지 고르기 = Turf 정확한 계산과 같음 (빠른 길이 틀리지 않게)', () => {
    const R = 500
    const isIn = circleFilter(CENTER, R)
    const disk = turfCircle(CENTER, R, { units: 'meters', steps: 64 }).geometry
    const P = (x: number, y: number) => ll(x, y)
    const cases: Geometry[] = [
      { type: 'Point', coordinates: P(100, 100) },
      { type: 'Point', coordinates: P(420, 420) }, // 모서리 (원 밖·정사각형 안)
      { type: 'LineString', coordinates: [P(-900, 300), P(900, 300)] }, // 꼭짓점은 모두 밖, 원을 가로지름
      { type: 'LineString', coordinates: [P(380, 600), P(600, 380)] }, // 모서리를 비스듬히 — 원에 안 닿음
      { type: 'Polygon', coordinates: [[P(-2000, -2000), P(2000, -2000), P(2000, 2000), P(-2000, 2000), P(-2000, -2000)]] }, // 원을 품은 큰 면
      { type: 'Polygon', coordinates: [[P(400, 400), P(480, 400), P(480, 480), P(400, 480), P(400, 400)]] }, // 모서리 면
      { type: 'Polygon', coordinates: [[P(300, 300), P(480, 300), P(480, 480), P(300, 480), P(300, 300)]] }, // 원 가장자리에 걸친 면
      { type: 'MultiPolygon', coordinates: [[[P(900, 900), P(950, 900), P(950, 950), P(900, 950), P(900, 900)]], [[P(-10, -10), P(10, -10), P(10, 10), P(-10, 10), P(-10, -10)]]] },
    ]
    // 고르게 흩은 작은 면들도
    for (let x = -700; x <= 700; x += 140)
      for (let y = -700; y <= 700; y += 140) cases.push({ type: 'Polygon', coordinates: [[P(x, y), P(x + 30, y), P(x + 30, y + 30), P(x, y + 30), P(x, y)]] })
    for (const g of cases) expect(isIn(g), JSON.stringify(g).slice(0, 80)).toBe(booleanIntersects(feature(g), feature(disk)))
    expect(isIn(null)).toBe(false)
  })
})

/** 가짜 대지의 원자료를 '방금 받은 수집 결과' 모양으로 (모서리 상가 포함) */
function fakeOutcome(): { p: ReturnType<typeof createProject>; o: CollectOutcome } {
  const src = fakeSiteProject()
  const p = createProject()
  p.id = 'square-test'
  p.site = structuredClone(src.site)
  const layers: LayerOutcome[] = Object.entries(src.collected)
    .map(([id, c]) => ({ c, layer: ALL_LAYERS.find((l) => l.id === id) }))
    .filter((x) => x.layer)
    .map(({ c, layer }) => ({ layer: layer!, state: 'ok', features: c.features, total: c.features.length, truncated: false, url: '', error: null, retrievedAt: AT, scopeLabel: '반경 300m(감싼 정사각형)' }))
  const stores = src.collected['sbiz:stores'].features.map((f) => {
    const [lon, lat] = (f.geometry as unknown as { coordinates: [number, number] }).coordinates
    return { name: String(f.properties.name), lcls: String(f.properties.lcls), mcls: String(f.properties.mcls), scls: '', floor: '', bldNm: '', addr: '', lon, lat }
  })
  const o: CollectOutcome = {
    radiusM: 300,
    center: ll(0, 0),
    address: { road: '시험로 1' },
    addressError: null,
    addressAt: AT,
    layers,
    stores: { retrievedAt: AT, result: { stdrYm: '202609', radiusM: 425, total: stores.length, stores, truncated: false }, error: null },
    selection: ['zoning', 'buildings', 'roads', 'land', 'stores'],
    finishedAt: AT,
  }
  return { p, o }
}

describe('숫자는 원 그대로, 원자료는 정사각형 전부', () => {
  test('사실 카드: 모서리 건물·상가는 세지 않고, 저장한 원자료에는 남음', () => {
    clearDiagramDataCache()
    const { p, o } = fakeOutcome()
    applyCollection(p, o, siteBoundary(p.site)!, [])
    // 원자료: 건물 12동(모서리 1동 포함), 상가 7곳(모서리 1곳 포함)
    expect(p.collected.LT_C_BLDGINFO.features).toHaveLength(12)
    expect(p.collected['sbiz:stores'].features).toHaveLength(7)
    // 카드: 반경 300m 원 안만
    expect(p.cards.find((c) => c.auto_key === 'bldg-count')!.text).toContain('건물 11동')
    const stores = p.cards.find((c) => c.auto_key === 'stores-count')!.text
    expect(stores).toContain('반경 300m 안에 상가업소 6곳')
  })

  test('도판: 사각 틀은 모서리 건물까지 그리고, 원형 틀은 원으로 자름 — 요약 숫자는 둘 다 원 안', async () => {
    clearDiagramDataCache()
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const def = PANELS.find((x) => x.id === 'figure')!
    const square = await renderPanel(def, d, { ...DEFAULT_SETTINGS, frame: 'square' }, '', '2026-12-01', null)
    const round = await renderPanel(def, d, { ...DEFAULT_SETTINGS, frame: 'circle' }, '', '2026-12-01', null)
    // 자르는 틀: 사각 틀은 사각형, 원형 틀은 원
    expect(square.svg).toMatch(/<clipPath id="[^"]+"><rect /)
    expect(round.svg).toMatch(/<clipPath id="[^"]+"><circle /)
    // 모서리 건물(북동 235~285m)은 정사각형 틀 안 — 틀 판정으로 확인
    const kx = 111320 * Math.cos((d.center[1] * Math.PI) / 180)
    const corner = [d.center[0] + 260 / kx, d.center[1] + 260 / 110574] as [number, number]
    expect(Math.hypot(260, 260)).toBeGreaterThan(300)
    expect(inSquare(d.center, 300, ...corner)).toBe(true)
    // 요약은 틀과 상관없이 같은 숫자 (원 안 11동)
    expect(square.out.summary).toEqual(round.out.summary)
    expect(square.out.summary.join(' ')).toContain('11동')
  })
})

// ⑩ 담장·철책 종류별 모양 · 빈 대지의 옛 담장 · 빨간 포장의 회색 조각 (2026-12-23 사용자 요청·지적): 지어낸 대지로 봄.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { inPoly } from '../src/export/bridges'
import { fenceHeight, fenceMesh, fenceSort } from '../src/export/fenceShape'
import { roadFaces } from '../src/export/groundCover'
import { DEFAULT_DIMS } from '../src/export/modelDims'
import { previewSpec } from '../src/export/previewScene'
import { buildSiteModel, modelDataOf, type Poly, type SiteModel, type XY } from '../src/export/siteModel'
import { splitAtSite } from '../src/export/siteClear'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll } from './fixtures/fakeTerrain'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const has = (ps: Poly[], x: number, y: number) => ps.some((p) => inPoly([x, y], p))
const len = (p: XY[]) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0)

describe('담장 종류별 모양', () => {
  test('지도에 적힌 이름과 재질로 모양을 고름', () => {
    const cases: [string, string, string][] = [
      ['담장', '콘크리트', 'wall'],
      ['담', '', 'wall'],
      ['판자담', '철', 'panel'],
      ['철책', '철', 'iron'],
      ['울타리', '나무', 'wood'],
      ['울타리', '철', 'iron'],
      ['가드펜스', '철', 'guard'],
      ['가드펜스', '콘크리트', 'block'],
      ['가드레일', '철', 'rail'],
      ['소음방지책', '복합', 'noise'],
      ['문주', '콘크리트', 'gate'],
      ['', '', 'wall'],
    ]
    for (const [k, m, s] of cases) expect(fenceSort(k, m), `${k}/${m}`).toBe(s)
  })

  test('비탈을 따라 서고, 종류마다 높이·두께가 다름 (밑은 땅에 묻힘)', () => {
    const z = (x: number) => x * 0.1
    for (const [kind, material, thick] of [['담장', '콘크리트', 0.28], ['판자담', '철', 0.08], ['철책', '철', 0.06], ['울타리', '나무', 0.1], ['가드레일', '철', 0.1], ['소음방지책', '복합', 0.18]] as const) {
      const { v, q } = fenceMesh({ pts: [[0, 0], [20, 0]], kind, material }, DEFAULT_DIMS, z)
      const h = fenceHeight(fenceSort(kind, material), DEFAULT_DIMS)
      const P = Array.from({ length: v.length / 3 }, (_, i) => [v[3 * i], v[3 * i + 1], v[3 * i + 2] - z(v[3 * i])])
      const top = Math.max(...P.map((p) => p[2]))
      expect(top, kind).toBeGreaterThan(h - 0.02)
      expect(top, kind).toBeLessThan(h + 0.08)
      expect(Math.min(...P.map((p) => p[2])), kind).toBeLessThan(-0.2)
      expect(Math.max(...P.map((p) => p[1])) - Math.min(...P.map((p) => p[1])), kind).toBeCloseTo(thick, 2)
      expect(Math.max(...q)).toBeLessThan(P.length)
    }
  })

  test('곧은 담은 점을 줄여도 비탈이 꺾이는 데는 남음', () => {
    const flat = fenceMesh({ pts: [[0, 0], [60, 0]], kind: '담장' }, DEFAULT_DIMS, () => 5).q.length
    const bent = fenceMesh({ pts: [[0, 0], [60, 0]], kind: '담장' }, DEFAULT_DIMS, (x) => (x < 30 ? 5 : 5 + (x - 30) * 0.2)).q.length
    expect(bent).toBeGreaterThan(flat)
    // 옆면 둘 + 갓돌 셋 + 끝 막음 넷 = 사각형 9개
    expect(flat / 4).toBe(9)
  })
})

describe('빈 대지의 담장', () => {
  const site = [box(-20, -15, 20, 15)]
  /** 남쪽만 길 */
  const street = (_: number, y: number) => y < -15.5
  const parts = (pts: XY[]) => splitAtSite(pts, site, street).map((r) => [r.old, Math.round(len(r.pts))])

  test('안의 담은 헐고, 길 쪽 경계 담도 헐고, 이웃 쪽 경계 담은 남김', () => {
    expect(parts([[-10, 0], [10, 0]])).toEqual([[true, 20]])
    expect(parts([[-19, -15.3], [19, -15.3]])).toEqual([[true, 38]])
    expect(parts([[-19, 15.3], [19, 15.3]])).toEqual([[false, 38]])
    expect(parts([[-19, 14.6], [19, 14.6]])).toEqual([[false, 38]])
    expect(parts([[-60, 40], [60, 40]])).toEqual([[false, 120]])
  })
  test('가로지르는 담은 대지 안 토막만, 이어 붙이면 길이가 그대로', () => {
    const r = splitAtSite([[-50, 0], [50, 0]], site, street)
    expect(r.map((q) => q.old)).toEqual([false, true, false])
    expect(r.reduce((s, q) => s + len(q.pts), 0)).toBeCloseTo(100, 6)
    expect(Math.abs(len(r[1].pts) - 40)).toBeLessThan(1.1)
  })
})

describe('모형에서', () => {
  const HALF = 200
  let m: SiteModel
  const ring = (pts: XY[]) => ({ type: 'Polygon' as const, coordinates: [[...pts, pts[0]].map(([x, y]) => ll(x, y))] })
  const rect = (x0: number, y0: number, x1: number, y1: number) => ring([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
  const line = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
  const at = (x: number, y: number) => ({ lon: ll(x, y)[0], lat: ll(x, y)[1] })
  beforeAll(async () => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const n = fakeNgii({ contours: [10, 11].map((z, i) => ({ pts: circle(400 - i * 150), z })), scale: 1000 })
    n.roads = [rect(-300, -40, 300, -18)]
    n.centers = [{ geom: line([[-300, -29], [300, -29]]), width: 16, lanes: 4, name: '' }]
    n.fences = [
      { geom: line([[-12, 0], [12, 0]]), kind: '담장', material: '콘크리트' },
      { geom: line([[60, 40], [90, 40]]), kind: '철책', material: '철' },
      { geom: line([[60, 60], [90, 60]]), kind: '판자담', material: '철' },
    ]
    n.lamps = [{ ...at(0, 5), kind: '가로등' }, { ...at(60, -16), kind: '가로등' }]
    // 옆 도엽과 겹쳐 두 번 그려진 어린이보호구역
    n.safety = [{ geom: rect(20, -40, 80, -18), kind: '어린이보호구역' }, { geom: rect(60, -40, 120, -18), kind: '어린이보호구역' }]
    m = await buildSiteModel(modelDataOf({ ...d, ngii: n } as DiagramData), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
  })

  test('대지 안 담장은 헌 것으로 두고 미리보기에서 빼며, 대지 안 가로등도 비움', () => {
    expect(m.fences.filter((f) => f.old).length).toBe(1)
    expect(m.fences.filter((f) => !f.old).map((f) => f.kind).sort()).toEqual(['철책', '판자담'])
    const items = previewSpec(m).items.filter((i) => i.name?.startsWith('담장 '))
    expect(items.map((i) => i.name).sort()).toEqual(['담장 iron', '담장 panel'])
    expect(m.lamps.length).toBe(1)
  })

  test('빨간 포장은 두 도엽 구역을 이은 양 끝 입구에만, 그 밑 도로는 도려내 겹치지도 비지도 않음', () => {
    const red = m.safety.filter((s) => s.kind === 'school').map((s) => s.poly)
    // 구역은 20~120m 하나: 이어진 60~80m에는 입구가 생기지 않음
    expect(red.length).toBe(2)
    for (const [x, on] of [[25, false], [35, true], [50, false], [70, false], [90, false], [105, true], [115, false]] as const) expect(has(red, x, -29), `${x}`).toBe(on)
    const f = roadFaces(m)
    for (let x = -100; x <= 150; x += 3.7) for (let y = -39; y < -19; y += 2.3) expect(Number(has(red, x, y)) + Number(has(f.roads, x, y)), `${x},${y}`).toBe(1)
    // 적색 포장을 끄면 도로가 온전히
    const off = roadFaces({ ...m, safety: [] })
    expect(has(off.roads, 70, -30)).toBe(true)
  })
})

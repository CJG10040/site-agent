// ⑩ 땅을 덮는 면은 한 자리에 하나 (2026-12-23 사용자: "하천이 아직도 면이 여러 개 겹쳐 있다"): 지어낸 하천·공원·도로로 봄.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { inPoly } from '../src/export/bridges'
import { minus } from '../src/export/groundCover'
import { buildSiteModel, modelDataOf, type Poly, type SiteModel, type XY } from '../src/export/siteModel'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, fakeNgii, ll } from './fixtures/fakeTerrain'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const ringArea = (r: XY[]) => r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - p[1] * r[(i + 1) % r.length][0], 0) / 2
const area = (ps: Poly[]) => ps.reduce((s, p) => s + Math.abs(ringArea(p.outer)) - p.holes.reduce((q, h) => q + Math.abs(ringArea(h)), 0), 0)

describe('덮인 자리 잘라 내기', () => {
  test('가로지르는 도로만큼 빼고 둘로, 안에 든 연못은 구멍으로, 닿지 않으면 그대로', () => {
    const cut = minus([box(0, 0, 100, 40)], [box(45, -500, 55, 500)])
    expect(cut.length).toBe(2)
    expect(area(cut)).toBeCloseTo(3600, 3)
    const hole = minus([box(0, 0, 100, 40)], [box(20, 10, 40, 20)])
    expect(hole.length).toBe(1)
    expect(area(hole)).toBeCloseTo(3800, 3)
    // 바깥은 반시계, 구멍은 시계 방향
    expect(ringArea(hole[0].outer)).toBeGreaterThan(0)
    expect(ringArea(hole[0].holes[0])).toBeLessThan(0)
    const far = [box(0, 0, 10, 10)]
    expect(minus(far, [box(20, 20, 30, 30)])[0]).toBe(far[0])
  })

  test('경계가 조금 어긋나 남는 가는 부스러기는 버리고, 다 덮이면 없어짐', () => {
    expect(minus([box(0, 0, 100, 40)], [box(-1, 0.1, 101, 41)])).toEqual([])
    expect(minus([box(0, 0, 100, 40)], [box(-1, -1, 60, 41), box(60, -1, 101, 41)])).toEqual([])
  })
})

describe('하천 둘레 모형', () => {
  let m: SiteModel
  beforeAll(async () => {
    const E = 320
    const S = -90
    const ring = (pts: XY[]) => ({ type: 'Polygon' as const, coordinates: [[...pts, pts[0]].map(([x, y]) => ll(x, y + S))] })
    const rect = (x0: number, y0: number, x1: number, y1: number) => ring([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
    const line = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y + S)) })
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const n = fakeNgii({
      contours: [-88, 28].map((y) => ({ pts: [[-E, y + S], [E, y + S]] as XY[], z: 10 })).concat([-155, 150].map((y) => ({ pts: [[-E, y + S], [E, y + S]] as XY[], z: 15 }))),
      // 둔치의 표고점과, 남쪽 제방 도로 위에 적힌 높이 하나 (둘레를 이은 값보다 1m 높음)
      spots: [...[-200, -100, 0, 100, 200].flatMap((x) => [{ x, y: -76 + S, z: 10 }, { x, y: 12 + S, z: 10 }]), { x: -120, y: -102 + S, z: 14 }],
      scale: 1000,
    })
    n.roads = [rect(-E, -106, E, -98), rect(-E, -84, E, -77), rect(-E, 42, E, 50)]
    n.centers = [-102, -80.5, 46].map((y) => ({ geom: line([[-E, y], [E, y]]), width: 7, lanes: 2, name: '' }))
    n.walkLines = [{ geom: line([[-E, -60], [E, -60]]), width: 3 }] as typeof n.walkLines
    n.water = [
      { geom: rect(-E, -40, E, -10), kind: 'water' },
      { geom: rect(-E, -46, E, -4), kind: 'bank' },
    ]
    n.walls = [
      { geom: line([[E, -90], [-E, -90]]), kind: '옹벽', h: 3, top: true },
      { geom: line([[E, 38], [-E, 38]]), kind: '제방', h: 3.5, top: true },
      { geom: line([[E, 30], [-E, 30]]), kind: '제방', h: null, top: false },
    ] as typeof n.walls
    // 하천·도로까지 통째로 덮은 옛 공원 구역
    const parks = [{ geom: rect(-180, -110, 180, 60), name: '시험공원', layer: 'x', extra: { kind: 'park' } }] as unknown as DiagramData['parks']
    m = await buildSiteModel(modelDataOf({ ...d, buildings: [], parks, ngii: n } as DiagramData), 250, { grid: fineTerrain(n, CENTER, 270) })
  })

  test('어느 자리에서도 풀·공원 면은 많아야 하나, 도로·인도 위에는 없음', () => {
    const covers = [...m.banks.map((b) => ({ k: b.kind ?? '둔치', ps: b.polys })), { k: '산책로', ps: m.trails }, ...m.parks.map((p) => ({ k: '공원', ps: p.polys }))]
    const seen = new Set<string>()
    for (let x = -240; x <= 240; x += 7)
      for (let y = -230; y <= 0; y += 1.7) {
        const on = covers.filter((c) => c.ps.some((p) => inPoly([x, y], p))).map((c) => c.k)
        on.forEach((k) => seen.add(k))
        expect(on.length, `${x},${y} ${on}`).toBeLessThan(2)
        if ([...m.roads, ...m.walks].some((p) => inPoly([x, y], p))) expect(on, `도로 위 ${x},${y}`).toEqual([])
      }
    expect([...seen].sort()).toEqual(['berm', 'levee', '공원', '둔치', '산책로'].sort())
  })

  test('도로 위에 적힌 높이를 지킴 (예전엔 낮은 쪽으로 끌려 내려앉음), 그 둘레도 매끈하게', () => {
    const z = (x: number) => m.zAt(x, -192) + (m.origin.elev ?? 0)
    expect(z(-120)).toBeCloseTo(14, 1)
    for (let x = -200; x < -40; x += 4) expect(Math.abs(z(x + 4) - z(x)) / 4, `x ${x}`).toBeLessThan(0.1)
  })
})

// ⑩ 빈 대지에는 땅만 (2026-12-24 사용자 '아직도 대지 안에 뭔가가 남아 있어'): 대지 안의 길·인도·노면 표시·난간·나무·옛 고가를 비우고 밖은 그대로. 지어낸 대지로 봄.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData, type HdData, type NgiiData } from '../src/diagrams/data'
import { inPoly } from '../src/export/bridges'
import { previewSpec } from '../src/export/previewScene'
import { offSiteDecks, offSiteLines, offSitePoint, offSiteRail } from '../src/export/siteClear'
import { buildSiteModel, modelDataOf, type Poly, type SiteModel, type XY } from '../src/export/siteModel'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll } from './fixtures/fakeTerrain'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const site = [box(-20, -15, 20, 15)]

describe('자리 고르기', () => {
  test('깊이 든 것은 비우고, 경계 1m 안쪽에 걸친 것은 경계 밖으로, 밖의 것은 그대로', () => {
    expect(offSitePoint(site, [0, 0])).toBeNull()
    expect(offSitePoint(site, [0, -13.5])).toBeNull()
    const at = offSitePoint(site, [3, -14.4])!
    expect(at[0]).toBeCloseTo(3, 6)
    expect(at[1]).toBeCloseTo(-15.3, 6)
    expect(offSitePoint(site, [3, -15.2])).toEqual([3, -15.2])
  })
  test('선은 경계에서 끊고(벽에 늘어지지 않게 3cm 밖까지), 멀리 있는 선은 손대지 않음', () => {
    const cut = offSiteLines<XY[]>([[[-50, 0], [50, 0]]], site)
    expect(cut.map((l) => [l[0][0], l[l.length - 1][0]].map((v) => Math.round(v * 100) / 100))).toEqual([[-50, -20.03], [20.03, 50]])
    const away: XY[] = [[-50, 40], [50, 40]]
    expect(offSiteLines([{ pts: away, color: 'white' }], site)[0].pts).toBe(away)
  })
  test('난간: 경계에 걸친 것은 밖으로, 대지를 가로지르는 토막은 비움', () => {
    const edge = offSiteRail([[-19, -14.5], [19, -14.5]], site)
    expect(edge.length).toBe(1)
    for (const q of edge[0]) expect(q[1]).toBeCloseTo(-15.3, 6)
    const cross = offSiteRail([[0, -40], [0, 40]], site)
    expect(cross.length).toBe(2)
    for (const l of cross) for (const q of l) expect(Math.abs(q[1])).toBeGreaterThanOrEqual(15)
  })
  test('고가: 통째로 대지 안이면 비우고, 밖으로 이어지는 고가의 가운데 토막은 남김', () => {
    const [inner, mid, out] = [box(-10, 5, 10, 12), box(-18, -8, 18, -2), box(18, -8, 90, -2)].map((p) => ({ polys: [p] }))
    expect(offSiteDecks([inner, mid, out], site)).toEqual([mid, out])
    expect(offSiteDecks([inner, mid], site)).toEqual([])
  })
})

describe('모형에서', () => {
  const HALF = 120
  const ring = (pts: XY[]) => ({ type: 'Polygon' as const, coordinates: [[...pts, pts[0]].map(([x, y]) => ll(x, y))] })
  const rect = (x0: number, y0: number, x1: number, y1: number) => ring([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
  const line = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
  const at = (x: number, y: number) => ({ lon: ll(x, y)[0], lat: ll(x, y)[1] })
  const W = 30
  const H = 20
  const models: Record<string, SiteModel> = {}
  beforeAll(async () => {
    const p = fakeSiteProject()
    p.site = { ...p.site!, boundaryMode: 'drawn', drawn: rect(-W, -H, W, H) }
    const d = buildDiagramData(p) as DiagramData
    const n: NgiiData = fakeNgii({ contours: [10, 11].map((z, i) => ({ pts: circle(300 - i * 120), z })), scale: 1000 })
    // 남쪽 큰길과 그 길에서 대지 안으로 들어오는 길, 안쪽 보행로
    n.roads = [ring([[-150, -45], [150, -45], [150, -23], [6, -23], [6, 10], [-6, 10], [-6, -23], [-150, -23]])]
    n.centers = [{ geom: line([[-150, -34], [150, -34]]), width: 16, lanes: 4, name: '' }]
    n.walks = [rect(-150, -23, -6, -18), rect(10, 0, 25, 6), rect(60, 40, 80, 44)]
    n.crosswalks = [rect(-6, -20, 6, -12), rect(40, -45, 46, -23)]
    n.safety = [{ geom: rect(-20, 5, -12, 9), kind: '평면' }, { geom: rect(60, -36, 80, -32), kind: '평면' }]
    n.stops = [{ ...at(12, -8), name: '안', use: '' }, { ...at(50, -21), name: '밖', use: '' }]
    n.trees = [at(0, 12), at(20, -19.4), at(70, 50)].map((q) => ({ ...q, kind: '가로수', species: '', h: 6 }))
    n.walls = [{ geom: line([[-25, -5], [-25, 5]]), kind: '옹벽', top: true, h: 0.8 }, { geom: line([[60, 60], [90, 60]]), kind: '옹벽', top: true, h: 1.5 }]
    n.bridges = [{ geom: rect(-4, 13, 24, 18), name: '옛 램프', kind: '고가차도', length: null, width: 5, height: null, deck: 'overpass', river: '' }]
    const hd = {
      lanes: [{ geom: line([[-150, -34], [150, -34]]), color: 'yellow', dashed: false, double: false, kind: '501' }, { geom: line([[0, -23], [0, 10]]), color: 'white', dashed: false, double: false, kind: '503' }],
      marks: [rect(-1, 0, 1, 5)],
      glyphs: [],
      paths: [rect(10, 8, 25, 11)],
      borders: [line([[6, -23], [6, 10]])],
      crosswalks: [],
      barriers: [{ geom: line([[-28, -10], [-10, -10]]), central: false }, { geom: line([[-100, -24], [-40, -24]]), central: false }],
      bumps: [rect(-6, -8, 6, -5)],
      posts: [{ pid: 'a', ...at(15, 10) }, { pid: 'b', ...at(45, -22) }],
      lights: [],
      signs: [],
    } as unknown as HdData
    const data = modelDataOf({ ...d, ngii: n, hd } as DiagramData)
    const grid = fineTerrain(n, CENTER, HALF + 20)
    for (const siteFlat of [true, false]) models[String(siteFlat)] = await buildSiteModel(data, HALF, { grid, siteFlat })
  })

  for (const flat of ['true', 'false'])
    test(`대지 안에는 땅만 남음 (평평하게: ${flat})`, () => {
      const m = models[flat]
      const left = new Set<string>()
      for (const it of previewSpec(m).items) {
        if (it.kind !== 'mesh') continue
        const P = it.position
        for (let k = 0; k + 8 < P.length; k += 9) {
          const [x, y] = [(P[k] + P[k + 3] + P[k + 6]) / 3, (P[k + 1] + P[k + 4] + P[k + 7]) / 3]
          if (Math.abs(x) < W - 0.3 && Math.abs(y) < H - 0.3) left.add(it.name)
        }
      }
      // (평평하게 하지 않으면 대지 안 옹벽은 땅의 단이라 남음)
      expect([...left].filter((n) => !/^대지/.test(n) && !(flat === 'false' && /옹벽/.test(n)))).toEqual([])
      expect(m.walls.filter((w) => w.pts.some(([x]) => Math.abs(x) < W)).length).toBe(flat === 'true' ? 0 : 1)
      expect(m.trees.filter((t) => t.src === 'map').map((t) => t.y > -H && t.y < H && Math.abs(t.x) < W)).toEqual([false, false])
      expect(m.decks.length).toBe(0)
    })

  test('대지 밖의 길·인도·표시·난간·나무는 그대로', () => {
    const m = models.true
    const has = (ps: Poly[], x: number, y: number) => ps.some((p) => inPoly([x, y], p))
    expect(has(m.roads, 0, -21.5)).toBe(true)
    expect(has(m.roads, 0, -30)).toBe(true)
    expect(has(m.walks, -60, -20)).toBe(true)
    expect(has(m.walks, 70, 42)).toBe(true)
    expect(m.crosswalks.length).toBe(1)
    expect(m.hatch.length).toBeGreaterThan(3)
    expect(m.stops.map((s) => s.name)).toEqual(['밖'])
    expect(m.lanes.length).toBeGreaterThan(0)
    expect(m.barriers.length).toBe(1)
    expect(m.poles.length).toBe(1)
    expect(m.walls.length).toBe(1)
  })

  test('대지 위로 고가가 지나가면: 고가 위 차선은 두고, 그 밑 대지의 길·차선은 비움', async () => {
    const p = fakeSiteProject()
    p.site = { ...p.site!, boundaryMode: 'drawn', drawn: rect(-W, -H, W, H) }
    const d = buildDiagramData(p) as DiagramData
    const n: NgiiData = fakeNgii({ contours: [10, 11].map((z, i) => ({ pts: circle(300 - i * 120), z })), scale: 1000 })
    n.roads = [rect(-150, -6, 150, 6)]
    n.centers = [{ geom: line([[-150, 0], [150, 0]]), width: 12, lanes: 2, name: '' }]
    n.crosswalks = [rect(-3, -6, 3, 6)]
    n.bridges = [{ geom: rect(-5, -118, 5, 118), name: '시험고가', kind: '고가차도', length: null, width: 10, height: null, deck: 'overpass', river: '' }]
    const lane = (pts: XY[], color: string) => ({ geom: line(pts), color, dashed: false, double: false, kind: '501' })
    const hd = { lanes: [lane([[0, -110], [0, 110]], 'yellow'), lane([[-150, 3], [150, 3]], 'white')], marks: [], glyphs: [], paths: [], borders: [], crosswalks: [], barriers: [], bumps: [], posts: [], lights: [], signs: [] } as unknown as HdData
    const m = await buildSiteModel(modelDataOf({ ...d, ngii: n, hd } as DiagramData), HALF, { grid: fineTerrain(n, CENTER, HALF + 20), siteFlat: true })
    expect(m.decks.length).toBe(1)
    const inSite = (color: string) => m.lanes.filter((l) => l.color === color && l.pts.some(([x, y], i) => i > 0 && Math.abs((x + l.pts[i - 1][0]) / 2) < W - 1 && Math.abs((y + l.pts[i - 1][1]) / 2) < H - 1)).length
    expect(inSite('yellow')).toBe(1)
    expect(inSite('white')).toBe(0)
    expect(m.lanes.filter((l) => l.color === 'white').length).toBe(2)
    expect(m.crosswalks.length + m.zebra.length).toBe(0)
    // 고가 밑에 이어 그리는 도로 면도 대지에서는 비움
    expect(m.decks[0].foot!.some((q) => inPoly([0, 0], q))).toBe(false)
    expect(m.decks[0].foot!.some((q) => inPoly([0, 60], q))).toBe(true)
    expect(m.decks[0].polys.some((q) => inPoly([0, 0], q))).toBe(true)
  })
})

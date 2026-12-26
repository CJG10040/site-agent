// ⑩ 옹벽 위로 네거리를 건너는 길·다리 위 표고점·가로등 방향 (2026-12-27 사용자 "현실과 비슷하게, 다른 비슷한 곳에서도"). 모두 지어낸 자리.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData, type NgiiData } from '../src/diagrams/data'
import type { Poly, XY } from '../src/export/deckLevels'
import { pickDeckSpots, seamHeight } from '../src/export/deckSpots'
import { aimLamps } from '../src/export/lampAim'
import { buildSiteModel, modelDataOf, type SiteModel } from '../src/export/siteModel'
import { wallSider } from '../src/export/wallSide'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, fakeNgii, ll } from './fixtures/fakeTerrain'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const poly = (p: Poly) => ({ type: 'Polygon' as const, coordinates: [[...p.outer, p.outer[0]].map(([x, y]) => ll(x, y))] })
const line = (...pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
const model = async (n: NgiiData): Promise<SiteModel> => {
  const d = buildDiagramData(fakeSiteProject()) as DiagramData
  return buildSiteModel(modelDataOf({ ...d, centers: [], links: [], ngii: n } as DiagramData), 250, { grid: fineTerrain(n, CENTER, 270) })
}

describe('옹벽 위 본선이 네거리를 건너는 곳', () => {
  // 본선: y=100 동서, 폭 24m, 28m 높이. 다리 x -20~20. 네거리 길 x=0 남북, 20m. 옆길: 본선 남쪽 옹벽 바로 아래, 20m
  let m: SiteModel
  const wall = (y: number, a: number, b: number) => ({ geom: line([a, y], [b, y]), kind: '옹벽', h: 1, top: true })
  beforeAll(async () => {
    const spots = [
      ...[-200, -120, -60, 60, 120, 200].map((x) => ({ x, y: 100, z: 28 })),
      ...Array.from({ length: 15 }, (_, i) => i * 30 - 210).flatMap((x) => [-200, -140, -80, -20, 30, 60, 77, 150, 200].map((y) => ({ x, y, z: 20 }))),
    ]
    // 20m·25m 등고선이 옹벽 선에 겹쳐 지나감 (수직 벽이라는 표시)
    const hug = [87.5, 112.5].flatMap((y) => [[-240, -20], [20, 240]].flatMap(([a, b]) => [20, 25].map((z) => ({ z, pts: Array.from({ length: 23 }, (_, i): XY => [a + ((b - a) * i) / 22, y]) }))))
    const n = fakeNgii({ contours: hug, spots })
    n.roads = [poly(box(-300, 88, -20, 112)), poly(box(20, 88, 300, 112)), poly(box(-8, -300, 8, 300)), poly(box(-300, 74, 300, 87))]
    n.centers = [
      { geom: line([-300, 100], [300, 100]), width: 24, lanes: 6, name: '본선' },
      { geom: line([0, -300], [0, 300]), width: 16, lanes: 4, name: '네거리길' },
      { geom: line([-300, 80], [0, 80]), width: 12, lanes: 2, name: '옆길' },
      { geom: line([0, 80], [300, 80]), width: 12, lanes: 2, name: '옆길' },
    ]
    n.walls = [wall(88, -240, -20), wall(88, 20, 240), wall(112, -240, -20), wall(112, 20, 240)] as NgiiData['walls']
    n.bridges = [{ geom: poly(box(-20, 88, 20, 112)), name: '시험교', kind: '도로교', length: 40, width: 24, height: null, deck: 'bridge', river: '하천없음' }]
    n.lamps = [{ lon: ll(100, 88)[0], lat: ll(100, 88)[1], kind: '가로등' }]
    m = await model(n)
  })
  const z = (x: number, y: number) => m.zAt(x, y) + m.origin.elev!

  test('본선은 가장자리까지 제 높이, 옆길은 옹벽 바로 밑까지 낮게', () => {
    for (const x of [-120, -60, -30, 30, 60, 120]) {
      for (const y of [90, 100, 110]) expect(Math.abs(z(x, y) - 28), `${x},${y}`).toBeLessThan(0.6)
      for (const y of [76, 80, 84]) expect(Math.abs(z(x, y) - 20), `${x},${y}`).toBeLessThan(0.7)
    }
  })
  test('다리 밑은 네거리 높이로 트이고, 상판은 본선 높이', () => {
    const dk = m.decks.find((k) => k.name === '시험교')!
    expect(Math.abs(dk.zTop(0, 100) + m.origin.elev! - 28)).toBeLessThan(0.5)
    expect(dk.zTop(0, 100) - dk.thick - m.zAt(0, 100)).toBeGreaterThan(5)
  })
  test('옹벽은 지도에 적힌 1m가 아니라 실제 차이만큼 섬', () => {
    const tall = m.wallFaces.filter((w) => /옹벽/.test(w.kind)).flatMap((w) => {
      const zs: number[] = []
      for (let i = 2; i < w.tris.length; i += 3) zs.push(w.tris[i])
      return zs.length ? [Math.max(...zs) - Math.min(...zs)] : []
    })
    expect(Math.max(...tall)).toBeGreaterThan(6.5)
  })
  test('옹벽 선 위의 가로등은 본선 위에서 본선을 봄', () => {
    const [l] = m.lamps
    expect(l.toRoad![1]).toBeGreaterThan(0.95)
    expect(Math.abs(m.roadAt(l.x, l.y) + m.origin.elev! - 28)).toBeLessThan(0.6)
  })
})

describe('다리 위 표고점', () => {
  const ground = () => 20
  test('땅 가까이 찍힌 점(밑길)과 튀는 점은 빼고, 나머지는 상판 높이로', () => {
    const p = (x: number, z: number) => ({ x, y: 0, z })
    expect(pickDeckSpots([p(0, 30), p(50, 31), p(25, 20.5)], ground, () => 27, true).map((q) => q.z)).toEqual([30, 31])
    // 둘이 크게 어긋나면 땅에서 더 뜬 쪽
    expect(pickDeckSpots([p(0, 34), p(40, 23.5)], ground, () => 23, true).map((q) => q.z)).toEqual([34])
    expect(pickDeckSpots([p(0, 30), p(30, 30.5), p(60, 45), p(90, 31)], ground, () => 27, true).map((q) => q.z)).toEqual([30, 30.5, 31])
  })
  test('맞닿은 두 조각은 이음매에서 같은 높이', () => {
    const [a, b] = [[{ x: -20, y: 0, z: 30 }], [{ x: 40, y: 0, z: 33 }]]
    expect(seamHeight({ x: 0, y: 0 }, a, b)).toBeCloseTo(31, 5)
    expect(seamHeight({ x: 0, y: 0 }, b, a)).toBeCloseTo(31, 5)
    expect(seamHeight({ x: 0, y: 0 }, [], b)).toBe(33)
    expect(seamHeight({ x: 0, y: 0 }, [], [])).toBeNull()
  })
  test('고가가 표고점 높이로 뜨고, 밑을 지나는 길은 땅에 그대로', async () => {
    const spots = Array.from({ length: 169 }, (_, i) => ({ x: ((i % 13) - 6) * 45 + 3, y: (Math.floor(i / 13) - 6) * 45 + 4, z: 20 })).filter((s) => Math.abs(s.x + 100) > 20)
    const n = fakeNgii({ contours: [], spots: [...spots, { x: -100, y: 40, z: 33 }, { x: -100, y: -30, z: 32.6 }] })
    n.roads = [poly(box(-107, -300, -93, -160)), poly(box(-107, 160, -93, 300)), poly(box(-300, -6, 300, 6))]
    n.centers = [line([-300, 0], [300, 0]), line([-100, -300], [-100, 300])].map((geom) => ({ geom, width: 12, lanes: 2, name: '' }))
    n.bridges = [{ geom: poly(box(-107, -160, -93, 160)), name: '시험고가', kind: '고가차도', length: null, width: null, height: null, deck: 'overpass', river: '' }]
    const m = await model(n)
    const dk = m.decks.find((k) => k.kind === 'overpass')!
    expect(Math.abs(dk.zTop(-100, 40) + m.origin.elev! - 33)).toBeLessThan(0.4)
    expect(Math.abs(dk.zTop(-100, -30) + m.origin.elev! - 32.6)).toBeLessThan(0.4)
    for (const x of [-120, -100, -80]) expect(Math.abs(m.zAt(x, 0) + m.origin.elev! - 20)).toBeLessThan(0.4)
  })
})

describe('가로등이 비추는 쪽', () => {
  const lanes = [
    { pts: [[-100, 0], [100, 0]] as XY[], w: 20 },
    { pts: [[-100, 18], [100, 18]] as XY[], w: 6 },
  ]
  test('가장자리가 가까운 길을 직각으로. 넓은 길 가운데는 양쪽', () => {
    const [a, b, c] = aimLamps([[10, -11], [20, 22], [0, 0.4]], lanes, [], () => 0)
    expect(a.toRoad![1]).toBeCloseTo(1, 5)
    expect(b.toRoad![1]).toBeCloseTo(-1, 5)
    expect(c.both).toBe(true)
    expect(Math.abs(c.toRoad![1])).toBeCloseTo(1, 5)
  })
  test('옹벽 선 위에 서면 위쪽 길만, 옹벽 밑에 서면 건너편 위쪽 길은 안 봄', () => {
    const wall: XY[][] = [[[-100, 12], [100, 12]]]
    const at = (_: number, y: number) => (y < 12 ? 7 : 0)
    const [a, b] = aimLamps([[0, 12.2], [0, 14.5]], lanes, wall, at)
    expect(a.toRoad![1]).toBeLessThan(-0.95)
    expect(at(a.x, a.y)).toBe(7)
    expect(b.toRoad![1]).toBeGreaterThan(0.95)
  })
})

describe('옹벽에 붙은 선', () => {
  const side = wallSider([[[-100, 0], [100, 0]]], (_, y) => (y > 0 ? 7 : 0))
  test('넘나드는 선은 주로 있는 쪽으로, 겹친 선은 위쪽으로', () => {
    const low = side([[-60, -3], [-40, -0.3], [-20, 0.2], [0, -0.4], [20, -0.2], [40, -3]])
    expect(low.every(([, y]) => y < 0)).toBe(true)
    expect(side([[-50, 0], [50, 0]]).every(([, y]) => y > 0.5)).toBe(true)
  })
  test('정말로 가로지르는 선과 먼 선은 그대로', () => {
    const cross: XY[] = [[0, -20], [0, 20]]
    const out = side(cross)
    expect(out[0]).toEqual([0, -20])
    expect(out[out.length - 1]).toEqual([0, 20])
    expect(out.every(([x]) => x === 0)).toBe(true)
    const far: XY[] = [[-50, 9], [50, 9]]
    expect(side(far)).toBe(far)
  })
})

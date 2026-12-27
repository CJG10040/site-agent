// ⑩ 옹벽 위로 네거리를 건너는 길·다리 위 표고점·가로등 방향 (2026-12-27 사용자 "현실과 비슷하게, 다른 비슷한 곳에서도"). 모두 지어낸 자리.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData, type NgiiData } from '../src/diagrams/data'
import type { Poly, XY } from '../src/export/deckLevels'
import { pickDeckSpots, seamHeight } from '../src/export/deckSpots'
import { bankRoads } from '../src/export/bankRoads'
import { buildDecks, ownSurface, type DeckSrc } from '../src/export/bridges'
import { rampGrade } from '../src/export/roadSlopes'
import { shapeGround } from '../src/export/groundShape'
import { aimLamps } from '../src/export/lampAim'
import { buildSiteModel, modelDataOf, type SiteModel } from '../src/export/siteModel'
import { wallSider } from '../src/export/wallSide'
import { cutBanks } from '../src/export/deckBanks'
import { compositeGrid, fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, fakeNgii, ll } from './fixtures/fakeTerrain'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const poly = (p: Poly) => ({ type: 'Polygon' as const, coordinates: [[...p.outer, p.outer[0]].map(([x, y]) => ll(x, y))] })
const line = (...pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
/** @param cell 땅 칸 (반경 300m까지 2m, 1000m는 5m) */
const model = async (n: NgiiData, cell = 2): Promise<SiteModel> => {
  const d = buildDiagramData(fakeSiteProject()) as DiagramData
  const fine = fineTerrain(n, CENTER, 270)
  return buildSiteModel(modelDataOf({ ...d, centers: [], links: [], ngii: n } as DiagramData), 250, { grid: cell === 2 ? fine : compositeGrid(null, fine, CENTER, 270, cell) })
}

// (2026-12-27: 2m 칸으로만 시험해, 넓은 범위 5m 칸에서 본선이 처지고 상판이 휘는 것을 놓쳤음)
describe.each([2, 5])('옹벽 위 본선이 네거리를 건너는 곳 (땅 %dm 칸)', (cell) => {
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
    m = await model(n, cell)
  })
  const z = (x: number, y: number) => m.zAt(x, y) + m.origin.elev!

  test('본선은 가장자리까지 제 높이, 옆길은 옹벽 바로 밑까지 낮게', () => {
    for (const x of [-120, -60, -30, 30, 60, 120]) {
      // (북쪽 옹벽 너머는 길이 아니라, 5m 칸이면 벽에서 한 칸은 섞임)
      for (const y of [90, 100, cell === 2 ? 110 : 106]) expect(Math.abs(z(x, y) - 28), `${x},${y}`).toBeLessThan(0.6)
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

// 1:1,000 지도는 고가 면을 옹벽 사이 둑길까지 한 면으로 그리고, 위아래 차로를 네거리 한 점에서 이어 그리기도 함 (무진대로 유촌교 네거리)
describe.each([2, 5])('둑길까지 다리로 그린 고가 (땅 %dm 칸)', (cell) => {
  let m: SiteModel
  beforeAll(async () => {
    const low = Array.from({ length: 15 }, (_, i) => i * 30 - 210).flatMap((x) => [-200, -140, -80, -20, 30, 60, 77, 125, 150, 200].map((y) => ({ x, y, z: 20 })))
    const hug = [87, 113].flatMap((y) => [20, 25].map((z) => ({ z, pts: Array.from({ length: 23 }, (_, i): XY => [21 + i * 10, y]) })))
    const n = fakeNgii({ contours: hug, spots: [...low, { x: -60, y: 102, z: 29 }, { x: 23, y: 98, z: 28.5 }, { x: 120, y: 100, z: 27 }] })
    n.roads = [poly(box(-300, 70, 300, 130)), poly(box(-10, -300, 10, 300))]
    const lane = (w: number, ...pts: XY[]) => ({ geom: line(...pts), width: w, lanes: 2, name: '' })
    n.centers = [lane(20, [-300, 100], [0, 100]), lane(20, [0, 100], [300, 100]), lane(14, [0, -300], [0, 100]), lane(14, [0, 100], [0, 300]), lane(7, [0, 100], [22, 78]), lane(7, [22, 78], [300, 78]), lane(7, [0, 100], [-22, 78]), lane(7, [-22, 78], [-300, 78])]
    n.walls = [{ geom: line([300, 88], [20, 88], [20, 112], [300, 112]), kind: '옹벽', h: 1.5, top: true }] as NgiiData['walls']
    n.bridges = [{ geom: poly(box(-300, 88, 300, 112)), name: '시험고가', kind: '도로교', length: 600, width: 24, height: null, deck: 'bridge', river: '' }]
    m = await model(n, cell)
  })
  const z = (x: number, y: number) => m.zAt(x, y) + m.origin.elev!

  test('상판은 옹벽이 막은 데서 끝나고, 돌아 나가는 밑 차로 쪽으로 처지지 않음', () => {
    const dk = m.decks.filter((k) => k.name === '시험고가')
    expect(Math.max(...dk.map((k) => k.bbox[2]))).toBeLessThan(21)
    for (const x of [-40, -20, 0, 15]) for (const y of [90, 100, 110]) {
      const top = Math.max(...dk.filter((k) => x < k.bbox[2]).map((k) => k.zTop(x, y))) + m.origin.elev!
      expect(top, `${x},${y}`).toBeGreaterThan(28)
      expect(top, `${x},${y}`).toBeLessThan(29.5)
    }
  })
  test('둑길은 상판 끝 높이에서 이어지고, 네거리와 옆길은 낮은 그대로', () => {
    for (const y of [92, 100, 108]) expect(Math.abs(z(30, y) - 28.4), `${y}`).toBeLessThan(0.7)
    for (const [x, y] of [[0, 100], [0, 80], [40, 80], [-40, 80], [60, 78], [60, 122]]) expect(Math.abs(z(x, y) - 20), `${x},${y}`).toBeLessThan(0.8)
  })
})

describe('둑길 떼어 내기', () => {
  const src = () => [{ polys: [box(-100, 0, 200, 20)], name: '고가', kind: '', deck: 'bridge' as const, length: null, height: null }]
  const walls = [{ pts: [[200, 0], [40, 0], [40, 20], [200, 20]] as XY[], kind: '옹벽', top: true }]
  test('둑 위 표고점이 옆 땅보다 높을 때만 자름', () => {
    const cut = cutBanks(src(), walls, [{ x: 45, y: 10, z: 9 }], () => 0)
    expect(cut.banks.length).toBe(1)
    expect(Math.max(...cut.src[0].polys[0].outer.map((p) => p[0]))).toBeCloseTo(40, 5)
    // 높이를 모르면 그대로 (고가 규칙이 경사로를 어림함)
    expect(cutBanks(src(), walls, [], () => 0).banks.length).toBe(0)
    expect(cutBanks(src(), walls, [{ x: 45, y: 10, z: 1 }], () => 0).banks.length).toBe(0)
  })
  test('따로 그린 두 옹벽도 끝을 이어 자르고, 한쪽만 옹벽이거나 제방이면 그대로', () => {
    const two = [{ pts: [[40, 0], [200, 0]] as XY[], kind: '옹벽', top: true }, { pts: [[200, 20], [40, 20]] as XY[], kind: '석축', top: true }]
    const spot = [{ x: 45, y: 10, z: 9 }]
    expect(cutBanks(src(), two, spot, () => 0).banks.length).toBe(1)
    expect(cutBanks(src(), two.slice(0, 1), spot, () => 0).banks.length).toBe(0)
    expect(cutBanks(src(), two.map((w) => ({ ...w, kind: '제방' })), spot, () => 0).banks.length).toBe(0)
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

// 1:1,000 지도의 다리 면은 직사각형을 이어 붙인 계단 모양이고, 방음벽 선은 다리 면보다 1m쯤 밖이고, 옆길에는 높이가 드문드문만 있음
// (2026-12-27 유촌3교: 옆길이 4m 솟아 흙더미가 되고 방음벽이 강바닥에 섰음)
describe.each([2, 5])('끝이 계단 모양인 다리와 방음벽 (땅 %dm 칸)', (cell) => {
  let m: SiteModel
  beforeAll(async () => {
    const hug = [87.5, 112.5].flatMap((y) => [[-240, -20], [20, 240]].flatMap(([a, b]) => [20, 25].map((z) => ({ z, pts: Array.from({ length: 23 }, (_, i): XY => [a + ((b - a) * i) / 22, y]) }))))
    const n = fakeNgii({ contours: hug, spots: [...[-200, -120, -60, 60, 120, 200].map((x) => ({ x, y: 100, z: 28 })), ...[-200, -120, -40, 40, 120, 200].flatMap((x) => [-200, 80, 200].map((y) => ({ x, y, z: 20 })))] })
    n.roads = [poly(box(-300, 88, 300, 112)), poly(box(-8, -300, 8, 300)), poly(box(-300, 74, 300, 87))]
    n.centers = [
      { geom: line([-300, 100], [300, 100]), width: 24, lanes: 6, name: '본선' },
      { geom: line([0, -300], [0, 300]), width: 16, lanes: 4, name: '네거리길' },
      { geom: line([-300, 80], [0, 80]), width: 12, lanes: 2, name: '옆길' },
      { geom: line([0, 80], [300, 80]), width: 12, lanes: 2, name: '옆길' },
    ]
    const wall = (y: number, a: number, b: number) => ({ geom: line([a, y], [b, y]), kind: '옹벽', h: 1, top: true })
    n.walls = [wall(88, -240, -20), wall(88, 20, 240), wall(112, -240, -20), wall(112, 20, 240)] as NgiiData['walls']
    const deck: Poly = { outer: [[-20, 88], [20, 88], [20, 100], [28, 100], [28, 112], [-28, 112], [-28, 100], [-20, 100]], holes: [] }
    n.bridges = [{ geom: poly(deck), name: '계단교', kind: '도로교', length: 56, width: 24, height: null, deck: 'bridge', river: '하천없음' }]
    n.fences = [{ geom: line([-60, 87.2], [60, 87.2]), kind: '소음방지책', material: '콘크리트' }] as NgiiData['fences']
    m = await model(n, cell)
  })
  const z = (x: number, y: number) => m.zAt(x, y) + m.origin.elev!

  test('옆길은 다리 모서리 앞에서도 낮고, 본선은 계단 자리에서도 이어짐', () => {
    for (const x of [-120, -40, -24, -15, 15, 24, 40, 120]) expect(Math.abs(z(x, 80) - 20), `옆길 ${x}`).toBeLessThan(0.8)
    for (const x of [-60, -40, -31, -24, 24, 31, 40, 60]) for (const y of [93, 107]) expect(Math.abs(m.roadAt(x, y) + m.origin.elev! - 28), `본선 ${x},${y}`).toBeLessThan(0.7)
  })
  test('다리 옆 변에 붙은 방음벽은 다리 위에', () => {
    const on = m.fences.filter((w) => w.deck !== undefined)
    expect(on.length).toBeGreaterThan(0)
    const xs = on.flatMap((w) => w.pts.map((p) => p[0]))
    expect(Math.min(...xs)).toBeLessThan(-19)
    expect(Math.max(...xs)).toBeGreaterThan(19)
  })
})

describe('끝이 계단 모양인 다리의 옆면', () => {
  // 옆면 8m(북쪽 끝)와 60m(남쪽 끝) — 길이로 가리면 긴 쪽을 놓침
  const N = 120
  const at = (x: number, y: number) => Math.floor((300 - y) / 5) * N + Math.floor((x + 300) / 5)
  const solve = (tip: number, dropped: { x: number; y: number; z: number }[] = []) => {
    // 5m 칸. 둑길 y 88~112 (28m), 나머지 20m. 다리는 x -20~20, 오른쪽 위만 tip까지 나온 계단
    const g = { nx: N, ny: N, x0: -300, y0: 300, cell: 5, z: new Float32Array(N * N) } as Parameters<typeof bankRoads>[0]
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) g.z[r * N + c] = Math.abs(300 - (r + 0.5) * 5 - 100) < 12 && Math.abs(-300 + (c + 0.5) * 5) > 20 ? 28 : 20
    const deck: Poly = { outer: [[-20, 88], [20, 88], [20, 100], [tip, 100], [tip, 112], [-20, 112]], holes: [] }
    const wall = (y: number, a: number, b: number) => ({ pts: [[a, y], [b, y]] as XY[], kind: '옹벽', top: true })
    const under = Array.from({ length: 121 }, (_, i): XY => [0, i + 40])
    const r = bankRoads(g, {
      X0: 0, Y0: 0, half: 250,
      roads: [box(-300, 88, 300, 112), box(-8, -300, 8, 300), box(-300, 74, 300, 87)],
      walls: [wall(88, -240, -20), wall(88, 20, 240), wall(112, -240, -20), wall(112, tip, 240)],
      contours: [],
      dropped,
      spots: [...[-200, -60, 60, 200].map((x) => ({ x, y: 100, z: 28 })), ...[-200, 200].map((x) => ({ x, y: 80, z: 20 }))],
      decks: [{ polys: [deck], under: [{ pts: under, w: 16 }], joins: [{ x: -20, y: 100, r: 12 }, { x: 24, y: 100, r: 12 }] }],
      lanes: [{ pts: [[-300, 100], [300, 100]], w: 24 }, { pts: [[0, -300], [0, 300]], w: 16 }, { pts: [[-300, 80], [300, 80]], w: 12 }],
      water: [],
    })
    return { g, r }
  }
  test.each([28, 80])('둑 위 길의 높이가 계단 옆면으로 새어 다리 밑길·옆길을 올리지 않음 (계단 끝 x %d)', (tip) => {
    const { g, r } = solve(tip)
    expect(r.walls.size).toBeGreaterThan(0)
    for (const x of [-60, -20, 0, 22, 60]) expect(Math.abs(g.z[at(x, 80)] - 20), `옆길 ${x}`).toBeLessThan(0.3)
    for (const x of [-60, -30, 24, 34, 60, tip + 10]) expect(Math.abs(g.z[at(x, 93)] - 28), `둑길 ${x}`).toBeLessThan(0.3)
  })
  test('튀는 점으로 걸러진 상판 위 표고점도 둑길 높이에 씀', () => {
    // 상판에 30m — 걸러진 채 두면 둑길이 28m에 머물러 상판과 2m 어긋남
    const { g } = solve(80, [{ x: 40, y: 106, z: 30 }])
    expect(g.z[at(40, 93)]).toBeGreaterThan(28.8)
    expect(Math.abs(g.z[at(40, 80)] - 20)).toBeLessThan(0.3)
  })
})

describe('하천 둘레의 둑길', () => {
  // 5m 칸. 본선 y 88~112 (28m), 그 아래 옆길 20m, 강 y 0~40. 하천 단계는 본선까지 물가 높이로 끌어내림
  // (2026-12-27 무진교 서쪽: 본선 가장자리가 1m 꺼졌다 솟아 차선이 휘었음)
  const N = 120
  const grid = () => {
    const g = { nx: N, ny: N, x0: -300, y0: 300, cell: 5, z: new Float32Array(N * N) } as Parameters<typeof bankRoads>[0]
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) g.z[r * N + c] = Math.abs(200 - (r + 0.5) * 5) < 12 ? 28 : 20
    return g
  }
  const at = (x: number, y: number) => Math.floor((300 - y) / 5) * N + Math.floor((x + 300) / 5)
  const shape = (solved: boolean) => {
    const g = grid()
    const keep = new Set<number>()
    g.z.forEach((v, k) => v > 25 && keep.add(k))
    const wall: XY[] = [[-300, 88], [300, 88]]
    return shapeGround(g, {
      X0: 0, Y0: 0, half: 200,
      roads: [box(-300, 88, 300, 112), box(-300, 74, 300, 87)], noRoad: [],
      water: [box(-300, 0, 300, 40)], banks: [box(-300, -10, 300, 60)], hd: [],
      lanes: [{ pts: [[-300, 100], [300, 100]], w: 24 }, { pts: [[-300, 80], [300, 80]], w: 12 }],
      split: [[wall[0], wall[1]]],
      ...(solved ? { solved: keep } : {}),
      river: {
        walls: [{ pts: wall, top: true, h: 1, kind: '옹벽' }, { pts: [[300, 70], [-300, 70]], top: true, h: 1, kind: '제방' }],
        fills: [], spots: [-150, -50, 50, 150].flatMap((x) => [{ x, y: 80, z: 20 }, { x, y: 60, z: 20 }]),
        contours: [{ pts: [[0, 88], [0, 112]], z: 25 }], decks: [], spans: [],
      },
    }).grid.z
  }
  test('높이를 이미 푼 본선은 하천 단계가 끌어내리지 않음', () => {
    const [was, now] = [shape(false), shape(true)]
    for (const x of [-120, -60, 0, 60, 120]) for (const y of [93, 100, 107]) expect(Math.abs(now[at(x, y)] - 28), `${x},${y}`).toBeLessThan(0.3)
    for (const x of [-120, 120]) expect(Math.abs(now[at(x, 80)] - 20), `옆길 ${x}`).toBeLessThan(0.7)
    // 지키지 않으면 꺼짐 (이 시험이 그 버그를 정말 겨누는지)
    expect(Math.min(...[-120, -60, 0, 60, 120].map((x) => was[at(x, 93)]))).toBeLessThan(27)
  })
})

describe('다리에서 내려가는 경사로', () => {
  // 길이 250m·폭 16m 경사로 다리 (x −125~125). 서쪽 끝 29m, 동쪽 끝 25m. 북쪽 변에 29m 본선 다리가 붙어 있음
  // (2026-12-27 사용자 "경사가 실제보다 좀 급한것 같은데" — 무진교 양옆 경사로)
  const src: DeckSrc[] = [{ polys: [box(-125, -8, 125, 8)], name: '경사로', kind: '도로교', deck: 'bridge', length: 250, height: null }]
  const grade = (z: (x: number, y: number) => number) => Math.max(...Array.from({ length: 24 }, (_, i) => Math.abs(z(-115 + i * 10 + 10, 0) - z(-115 + i * 10, 0)) / 10).slice(0, 23))
  const ground = (x: number) => (x < -125 ? 29 : x > 125 ? 25 : 15)
  const onRoad = (x: number, y: number) => Math.abs(y) < 8 && Math.abs(x) > 125

  test('옆 다리 노면 점 몇 개가 변에 걸쳐도 제 노면을 씀', () => {
    const own = Array.from({ length: 150 }, (_, i) => ({ x: -122 + (i % 50) * 5, y: -5 + Math.floor(i / 50) * 5, z: 0 }))
    const leak = [{ x: 80, y: 6.5, z: 29 }, { x: 85, y: 7, z: 29 }]
    expect(ownSurface(leak, own, src[0].polys, [1, 0])).toEqual([])
    // 진짜 위층(한가운데에도 있음)이나 넉넉한 위층은 그대로
    expect(ownSurface([...leak, { x: 0, y: 0, z: 29 }], own, src[0].polys, [1, 0]).length).toBe(3)
    expect(ownSurface(leak, own.slice(0, 10), src[0].polys, [1, 0]).length).toBe(2)
  })
  test('잰 노면이 있으면 그 경사 (끝에서 뚝 떨어지지 않게)', () => {
    const hd = Array.from({ length: 150 }, (_, i) => ({ x: -122 + (i % 50) * 5, y: -5 + Math.floor(i / 50) * 5 })).map((q) => ({ ...q, z: 29 - ((q.x + 125) / 250) * 4 }))
    const [dk] = buildDecks(src, ground, { onRoad, hd, hdDeck: [{ x: 80, y: 6.5, z: 29 }, { x: 85, y: 7, z: 29 }] })
    expect(grade(dk.zTop)).toBeLessThan(0.03)
    expect(Math.abs(dk.zTop(60, 0) - 26)).toBeLessThan(0.4)
  })
  test('잰 노면이 없어도 설계 기준(폭 12m 넘으면 8%)을 넘지 않음', () => {
    const short: DeckSrc[] = [{ ...src[0], polys: [box(-15, -8, 15, 8)], length: 30 }]
    const low = (x: number) => (x < -15 ? 29 : x > 15 ? 24.5 : 15)
    const [dk] = buildDecks(short, low, { onRoad: (x, y) => Math.abs(y) < 8 && Math.abs(x) > 15 })
    expect(rampGrade(16)).toBe(0.08)
    expect(rampGrade(8)).toBe(0.1)
    for (let x = -14; x < 4; x += 2) expect(Math.abs(dk.zTop(x + 10, 0) - dk.zTop(x, 0)) / 10, `${x}`).toBeLessThan(0.1)
  })
})

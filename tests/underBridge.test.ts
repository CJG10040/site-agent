// ⑩ 다리 밑 도로·끊긴 고가·고가 입구 (2026-12-23 사용자 그림 네 장): 지어낸 하천 다리와 고가로 봄.
//  - 다리 밑을 지나는 길이 상판에 붙거나 지워지지 않고 땅에 남는지, 상판이 밑길로 꺼지지 않는지
//  - 중심선이 잇는 고가 조각 사이 틈이 메워지는지
//  - 접속 경사로가 옆길과 합쳐지는 곳을 넘어가지 않는지
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { deckAt, evenDeck, inPoly, railZ, type Deck } from '../src/export/bridges'
import { packModel, unpackModel } from '../src/export/modelTransfer'
import { previewSpec } from '../src/export/previewScene'
import { deckGaps, openRun, roadNet } from '../src/export/roadNet'
import { buildSiteModel, modelDataOf, type SiteModel, type XY } from '../src/export/siteModel'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll } from './fixtures/fakeTerrain'

const HALF = 250
const ring = (pts: XY[]) => ({ type: 'Polygon' as const, coordinates: [[...pts, pts[0]].map(([x, y]) => ll(x, y))] })
const rect = (x0: number, y0: number, x1: number, y1: number) => ring([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
const line = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
const box = (x0: number, y0: number, x1: number, y1: number) => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as XY[], holes: [] })

describe('다리 밑 도로', () => {
  let m: SiteModel
  let dk: Deck
  /** 밑길이 다리를 지나는 자리 */
  const [ux, uy]: XY = [30, -92]
  beforeAll(async () => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const n = fakeNgii({ contours: [10, 11, 12].map((z, i) => ({ pts: circle(420 - i * 120).map(([x, y]): XY => [x + 60, y + 60]), z })) })
    // 남북 길이 하천을 건너고, 하천 남쪽 둔치 옆길이 다리 밑을 마디 없이 지나감
    n.roads = [rect(24, -300, 36, 300), rect(-220, -95, 220, -89)]
    n.centers = [
      { geom: line([[30, -300], [30, -104], [30, -16], [30, 300]]), width: 12, lanes: 4, name: '' },
      { geom: line([[-220, -92], [220, -92]]), width: 6, lanes: 2, name: '' },
    ]
    n.water = [
      { geom: rect(-300, -65, 300, -40), kind: 'water' },
      { geom: rect(-300, -85, 300, -25), kind: 'bank' },
    ]
    n.bridges = [{ geom: rect(24, -104, 36, -16), name: '시험교', kind: '도로교', length: 88, width: 12, height: null, deck: 'bridge', river: '시험천' }]
    // 다리 위 가드레일(북쪽 끝은 땅까지 이어짐) · 상판 난간을 한 번 더 그린 선 · 다리 밑 옆길의 가드레일
    n.fences = [
      { geom: line([[32, -98], [32, 40]]), kind: '가드레일' },
      { geom: line([[24.1, -98], [24.1, -20]]), kind: '가드레일' },
      { geom: line([[-60, -88.5], [120, -88.5]]), kind: '가드레일' },
    ] as typeof n.fences
    m = await buildSiteModel(modelDataOf({ ...d, ngii: n } as DiagramData), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
    dk = m.decks.find((k) => k.kind === 'bridge')!
  })

  test('밑길로 알아보고, 도로 면은 땅에 남음', () => {
    expect(dk.under?.filter((u) => !u.walk).length).toBe(1)
    expect(m.roads.some((p) => inPoly([ux, uy], p))).toBe(true)
    // 다리 위 길은 상판 위에
    expect(m.roadsOnDeck.some((o) => inPoly([ux, -52], o.poly))).toBe(true)
    // 도로 면을 이은 자료(십자 한 면)에서도 상판 자리는 땅에서 빠짐
    expect(m.roads.some((p) => inPoly([ux, -52], p))).toBe(false)
  })

  test('상판 밑에 지나다닐 높이가 나옴 (길 폭 안 어디서나 2.2m 넘게)', () => {
    for (let x = 25; x <= 35; x += 2) for (const y of [-94, -92, -90]) expect(dk.zTop(x, y) - dk.thick - m.zAt(x, y), `${x},${y}`).toBeGreaterThan(2.2)
  })

  test('상판은 밑길 쪽으로 꺼지지 않고 양 끝 도로와 이어짐', () => {
    for (let y = -102; y <= -24; y += 6) expect(Math.abs(dk.zTop(30, y + 6) - dk.zTop(30, y)) / 6, `y ${y}`).toBeLessThan(0.08)
    for (const [y, o] of [[-103, -108], [-17, -12]]) expect(Math.abs(dk.zTop(30, y) - m.zAt(30, o))).toBeLessThan(0.6)
  })

  test('밑길은 다리 밖에서 완만하게 원래 높이로 (10% 안팎)', () => {
    for (let x = -60; x < 120; x += 4) expect(Math.abs(m.zAt(x + 4, uy) - m.zAt(x, uy)) / 4, `x ${x}`).toBeLessThan(0.16)
  })

  test('땅이 상판을 뚫고 나오지 않음 — 양 끝에서도 (2026-12-23 광운교 끝: 도로가 풀·맨땅으로 끊겨 보였음)', () => {
    for (let x = 24.5; x < 36; x += 1) for (let y = -103.5; y < -16; y += 0.5) expect(m.zAt(x, y) - dk.zTop(x, y), `${x},${y}`).toBeLessThan(0.02)
  })

  test('교각이 밑길을 막지 않음', () => {
    for (const p of dk.piers) for (let t = -p.half; t <= p.half; t += 0.5) expect(Math.abs(p.c[1] + p.along[0] * t - uy)).toBeGreaterThan(3)
  })

  test('다리 위 가드레일은 상판 위에, 밑길의 가드레일은 땅에, 상판 난간과 겹친 선은 뺌 (2026-12-23 사용자: 하천 바닥에 섬)', () => {
    /** x(또는 y) 자리를 지나는 가드레일 조각의 바닥 높이 */
    const at = (x: number, y: number) =>
      m.fences.filter((f) => f.pts.some((q, i) => i && Math.abs((q[0] - f.pts[i - 1][0]) * (y - q[1]) - (q[1] - f.pts[i - 1][1]) * (x - q[0])) < 1e-2 * Math.hypot(q[0] - f.pts[i - 1][0], q[1] - f.pts[i - 1][1]) && (x - q[0]) * (x - f.pts[i - 1][0]) + (y - q[1]) * (y - f.pts[i - 1][1]) <= 0)).map((f) => railZ(m.decks, f, m.zAt)(x, y))
    for (const y of [-90, -52, -30]) expect(at(32, y), `상판 위 ${y}`).toEqual([dk.zTop(32, y)])
    expect(at(32, 20)).toEqual([m.zAt(32, 20)])
    for (const x of [0, 30, 60]) expect(at(x, -88.5), `밑길 ${x}`).toEqual([m.zAt(x, -88.5)])
    for (const y of [-90, -52, -30]) expect(at(24.1, y), `겹친 난간 ${y}`).toEqual([])
    // 미리보기에서도 다리 가운데 가드레일 밑이 상판에 있음 (기둥 밑은 30cm 묻음)
    const low = previewSpec(m)
      .items.filter((i) => i.name === '담장 rail')
      .flatMap((i) => Array.from({ length: i.position.length / 3 }, (_, k) => [i.position[k * 3], i.position[k * 3 + 1], i.position[k * 3 + 2]]))
      .filter(([x, y]) => Math.abs(x - 32) < 0.5 && y > -70 && y < -20)
    expect(low.length).toBeGreaterThan(0)
    for (const [x, y, z] of low) expect(z).toBeGreaterThan(dk.zTop(x, y) - 0.31)
  })

  test('일꾼을 거쳐도 상판 높이가 같음', () => {
    const back = unpackModel(structuredClone(packModel(m))).decks.find((k) => k.kind === 'bridge')!
    for (let y = -100; y < -16; y += 7) expect(back.zTop(29, y)).toBeCloseTo(dk.zTop(29, y), 5)
  })
})

describe('모형 가장자리에서 잘린 긴 다리', () => {
  // 무진교처럼 동서로 모형을 가로지르는 다리 — 끝은 잘려 길이 안 보이고 가운데 밑으로 큰 교차로가 지나감
  test('방향이 90° 돌아가지 않아 난간이 긴 변에 서고 가드레일도 상판 위에 (2026-12-23)', async () => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const n = fakeNgii({ contours: [10, 11, 12].map((z, i) => ({ pts: circle(420 - i * 120).map(([x, y]): XY => [x + 60, y + 60]), z })) })
    n.roads = [rect(-400, 70, 400, 96), rect(-22, -300, 22, 300)]
    n.centers = [
      { geom: line([[-400, 83], [400, 83]]), width: 26, lanes: 6, name: '' },
      { geom: line([[0, -300], [0, 300]]), width: 44, lanes: 8, name: '' },
    ]
    n.bridges = [{ geom: rect(-400, 70, 400, 96), name: '긴다리', kind: '도로교', length: 800, width: 26, height: null, deck: 'bridge', river: '' }]
    n.fences = [{ geom: line([[-240, 83], [240, 83]]), kind: '가드레일' }] as typeof n.fences
    const m = await buildSiteModel(modelDataOf({ ...d, ngii: n } as DiagramData), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
    const dk = m.decks.find((k) => k.name === '긴다리')!
    expect(Math.abs(dk.u[0])).toBeGreaterThan(0.95)
    for (const [a, b] of dk.railSegs) expect(Math.abs(b[0] - a[0])).toBeGreaterThan(Math.abs(b[1] - a[1]))
    expect(m.fences.filter((f) => f.pts.some((q) => Math.abs(q[1] - 83) < 0.1)).map((f) => m.decks[f.deck!]?.name)).toEqual(['긴다리'])
  })
})

describe('나란한 다리 둘 밑의 한 길', () => {
  // 유촌2교·유촌3교처럼 다리 둘이 12m 떨어져 나란하고, 그 사이 땅은 제방 높이로 남아 있음
  test('사이 틈에서 솟거나 다리마다 따로 골라 턱이 지지 않음', async () => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const n = fakeNgii({ contours: [10, 11, 12].map((z, i) => ({ pts: circle(420 - i * 120).map(([x, y]): XY => [x + 60, y + 60]), z })) })
    const at = [50, 74]
    n.roads = [...at.map((x) => rect(x - 6, -300, x + 6, 300)), rect(-220, -95, 220, -89)]
    n.centers = [
      ...at.map((x) => ({ geom: line([[x, -300], [x, -104], [x, -16], [x, 300]]), width: 12, lanes: 4, name: '' })),
      { geom: line([[-220, -92], [220, -92]]), width: 6, lanes: 2, name: '' },
    ]
    n.water = [
      { geom: rect(-300, -65, 300, -40), kind: 'water' },
      { geom: rect(-300, -85, 300, -25), kind: 'bank' },
    ]
    n.bridges = at.map((x, i) => ({ geom: rect(x - 6, -104, x + 6, -16), name: `시험${i + 1}교`, kind: '도로교', length: 88, width: 12, height: null, deck: 'bridge' as const, river: '시험천' }))
    const m = await buildSiteModel(modelDataOf({ ...d, ngii: n } as DiagramData), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
    const decks = m.decks.filter((k) => /시험/.test(k.name))
    expect(decks.length).toBe(2)
    for (const k of decks) expect(k.under?.length, k.name).toBeGreaterThan(0)
    for (let x = -40; x < 160; x += 2) expect(Math.abs(m.zAt(x + 2, -92) - m.zAt(x, -92)) / 2, `x ${x}`).toBeLessThan(0.18)
    for (const k of decks) for (let x = k.bbox[0] + 1; x < k.bbox[2]; x += 2) expect(k.zTop(x, -92) - k.thick - m.zAt(x, -92), `${k.name} ${x}`).toBeGreaterThan(2.2)
  })
})

describe('끊긴 고가', () => {
  test('중심선이 잇는 4m 틈은 좁은 쪽 폭으로 메우고, 잇는 선이 없으면 그대로', () => {
    const [a, b] = [box(-6, 0, 6, 50), box(-4, 54, 4, 100)]
    const gaps = deckGaps([a, b], roadNet([[[0, -20], [0, 120]]]))
    expect(gaps.length).toBe(1)
    expect(inPoly([0, 52], gaps[0].fill)).toBe(true)
    expect(inPoly([5.5, 52], gaps[0].fill)).toBe(false)
    expect(deckGaps([a, b], roadNet([[[30, -20], [30, 120]]]))).toEqual([])
  })

  test('모형에서도 한 상판으로 이어짐', async () => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const n = fakeNgii({ contours: [10, 12].map((z, i) => ({ pts: circle(420 - i * 200), z })) })
    n.roads = [rect(-20, -300, 20, 300)]
    n.centers = [{ geom: line([[0, -300], [0, 300]]), width: 16, lanes: 4, name: '' }]
    const part = (geom: ReturnType<typeof rect>) => ({ geom, name: '시험고가', kind: '고가차도', length: null, width: null, height: null, deck: 'overpass' as const, river: '' })
    n.bridges = [part(rect(-8, -150, 8, 0)), part(rect(-8, 4, 8, 150))]
    const m = await buildSiteModel(modelDataOf({ ...d, ngii: n } as DiagramData), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
    const over = m.decks.filter((k) => k.kind === 'overpass')
    expect(deckAt(over, 0, 2)).not.toBeNull()
    expect(Math.abs(over[0].zTop(0, 5) - over[0].zTop(0, -1))).toBeLessThan(0.5)
  })
})

describe('고가 입구', () => {
  // 고가 끝 (0,0)에서 북쪽으로 나가는 길
  test('옆길이 합쳐지는 마디에서 멈춤', () => {
    const net = roadNet([[[0, -50], [0, 18]], [[0, 18], [0, 120]], [[12, -30], [0, 18]]])
    const r = openRun(net, [0, 0], [0, 1], 10, 100)
    expect(r).toBeGreaterThan(10)
    expect(r).toBeLessThanOrEqual(18.5)
  })
  test('가로지르는 길과 만나면 그 길 가장자리 앞에서 멈춤 — 교차로 한가운데까지 가지 않음', () => {
    const lines: XY[][] = [[[0, 40], [0, -40]], [[-60, -40], [0, -40]], [[0, -40], [60, -40]], [[0, -40], [0, -120]]]
    const width = (i: number) => (i === 1 || i === 2 ? 20 : 8)
    // 끝(y 0)에서 교차로 가운데(y -40)까지 40m, 가로지르는 길 반 폭 10m + 정지선 자리 4m
    expect(openRun(roadNet(lines), [0, 0], [0, -1], 8, 200, width)).toBeCloseTo(26, 0)
    expect(openRun(roadNet(lines), [0, -30], [0, -1], 8, 200, width)).toBe(0)
  })

  test('곧게 이어지면 끝까지, 휘면 휘는 곳 앞까지', () => {
    expect(openRun(roadNet([[[0, -50], [0, 150]]]), [0, 0], [0, 1], 10, 60)).toBeCloseTo(60, 0)
    const bend = openRun(roadNet([[[0, -50], [0, 20], [40, 50]]]), [0, 0], [0, 1], 10, 60)
    expect(bend).toBeGreaterThan(15)
    expect(bend).toBeLessThan(30)
  })
})

describe('상판 경사 고르기', () => {
  const polys = [box(-5, 0, 5, 100)]
  const at = (y: number, z: number) => [-4, 0, 4].map((x) => ({ x, y, z }))
  test('끝과 끝 사이를 S자가 아닌 고른 경사로 폄', () => {
    const s = evenDeck({ t: 'idw', conn: [...at(-1, 0), ...at(101, 6)], wet: [] }, polys, [-5, 0, 5, 100], () => 0)
    expect(s.t).toBe('grid')
  })
  test('완만하면 손대지 않음', () => {
    const s = evenDeck({ t: 'idw', conn: [...at(-1, 0), ...at(101, 0.5)], wet: [] }, polys, [-5, 0, 5, 100], () => 0)
    expect(s.t).toBe('idw')
  })
})

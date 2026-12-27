// ⑩ 다리와 땅이 헷갈리던 곳 (2026-12-27 사용자 "다리와 지형이 헷갈려하는 경우가 많은 것 같아 … 다리 아래도 확실하게 구분 … 울타리도"). 모두 지어낸 자리.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData, type NgiiData } from '../src/diagrams/data'
import type { Poly, XY } from '../src/export/deckLevels'
import { cliffs, contourWalls, growEnds, missingWalls } from '../src/export/contourWalls'
import { offDeckTops } from '../src/export/deckSpots'
import { clearRoads, clearWide, outsideWide } from '../src/export/fenceGaps'
import { laneProfiles } from '../src/export/roadSlopes'
import { buildSiteModel, modelDataOf, type SiteModel } from '../src/export/siteModel'
import { alongSide, clearHaze, exitsBelow, walksBeneath } from '../src/export/underBridge'
import { stitchRuns, type WallRun } from '../src/export/wallGround'
import { compositeGrid, fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, fakeNgii, ll } from './fixtures/fakeTerrain'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const poly = (p: Poly) => ({ type: 'Polygon' as const, coordinates: [[...p.outer, p.outer[0]].map(([x, y]) => ll(x, y))] })
const line = (...pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })

/** 교대에서 겹쳐 가로지르고 둑 양옆에 붙어 가는 등고선 한 줄: x0에서 시작해 x1에서 닫힘 */
const loop = (x0: number, x1: number, off = 0): XY[] => {
  const n = 40
  const at = (i: number) => x0 + ((x1 - x0) * i) / n
  return [...Array.from({ length: n + 1 }, (_, i): XY => [at(n - i), 88 - off]), ...Array.from({ length: n + 1 }, (_, i): XY => [at(i), 112 + off]), [x1, 88 - off]]
}

describe('등고선으로만 표시된 옹벽', () => {
  const deck = box(-300, 88, 300, 112)
  const levels = [{ z: 25, pts: loop(20, 260) }, { z: 20.5, pts: loop(21, 280, 0.5) }]
  test('등고선 둘이 겹쳐 가로지르고 양옆에 붙어 가면 그 자리부터 옹벽 두 줄', () => {
    const { walls, tops } = contourWalls([deck], levels, [])
    expect(walls.length).toBe(2)
    for (const w of walls) {
      expect(Math.min(...w.pts.map((p) => p[0]))).toBeGreaterThan(17)
      expect(Math.min(...w.pts.map((p) => p[0]))).toBeLessThan(24)
      expect(Math.max(...w.pts.map((p) => p[0]))).toBeGreaterThan(250)
    }
    expect(tops).toEqual([expect.objectContaining({ z: 26 })])
    // 둑 위 표고점이 있으면 어림하지 않음
    expect(contourWalls([deck], levels, [], [{ x: 30, y: 100, z: 27 }]).tops).toEqual([])
  })
  test('한 줄만 가로지르거나(보통 비탈길) 이미 옹벽이 그려져 있으면 만들지 않음', () => {
    expect(contourWalls([deck], levels.slice(0, 1), []).walls).toEqual([])
    const had = [{ pts: [[20, 88], [290, 88]] as XY[], kind: '옹벽', top: true }, { pts: [[20, 112], [290, 112]] as XY[], kind: '옹벽', top: true }]
    expect(contourWalls([deck], levels, had).walls).toEqual([])
  })
})

describe.each([2, 5])('옹벽 자료가 없는 고가 뒤 둑 (땅 %dm 칸)', (cell) => {
  let m: SiteModel
  beforeAll(async () => {
    const low = Array.from({ length: 15 }, (_, i) => i * 30 - 210).flatMap((x) => [-200, -140, -80, -20, 30, 60, 77, 125, 150, 200].map((y) => ({ x, y, z: 20 })))
    const n = fakeNgii({ contours: [{ z: 25, pts: loop(20, 200) }, { z: 22, pts: loop(21, 235, 0.4) }], spots: [...low, { x: -60, y: 102, z: 29 }, { x: 30, y: 98, z: 28.5 }, { x: 120, y: 100, z: 27 }] })
    n.roads = [poly(box(-300, 70, 300, 130)), poly(box(-10, -300, 10, 300))]
    const lane = (w: number, ...pts: XY[]) => ({ geom: line(...pts), width: w, lanes: 2, name: '' })
    n.centers = [lane(20, [-300, 100], [300, 100]), lane(14, [0, -300], [0, 300]), lane(7, [-300, 78], [300, 78]), lane(7, [-300, 122], [300, 122])]
    n.bridges = [{ geom: poly(box(-300, 88, 300, 112)), name: '시험고가', kind: '도로교', length: 600, width: 24, height: null, deck: 'bridge', river: '' }]
    // 상판 변에서 1.5m 밖에 그려진 난간 (밑길을 가로지름), 본선을 가로지르는 울타리
    n.fences = [
      { geom: line([-60, 86.5], [15, 86.5]), kind: '가드레일' },
      { geom: line([100, 60], [100, 140]), kind: '울타리' },
    ] as NgiiData['fences']
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const fine = fineTerrain(n, CENTER, 270)
    m = await buildSiteModel(modelDataOf({ ...d, centers: [], links: [], ngii: n } as DiagramData), 250, { grid: cell === 2 ? fine : compositeGrid(null, fine, CENTER, 270, cell) })
  })
  const z = (x: number, y: number) => m.zAt(x, y) + m.origin.elev!

  test('네거리 바닥은 교대 바로 앞까지 평평하고, 둑 위 길은 제 높이', () => {
    for (const x of [-30, 0, 10, 14]) for (const y of [92, 100, 108]) expect(Math.abs(z(x, y) - 20), `밑 ${x},${y}`).toBeLessThan(0.6)
    for (const x of [30, 60, 100]) for (const y of [92, 100, 108]) expect(z(x, y), `둑 ${x},${y}`).toBeGreaterThan(26)
    for (const x of [30, 60, 100]) for (const y of [78, 122]) expect(Math.abs(z(x, y) - 20), `옆길 ${x},${y}`).toBeLessThan(0.7)
  })
  test('교대와 옹벽이 모서리에서 만나 틈이 없음', () => {
    const ends = m.wallFaces.filter((w) => /교대|옹벽/.test(w.kind)).flatMap((w) => Array.from({ length: w.tris.length / 3 }, (_, i) => [w.tris[i * 3], w.tris[i * 3 + 1], w.tris[i * 3 + 2]]))
    for (const y of [88, 112]) {
      const near = ends.filter((p) => Math.hypot(p[0] - 20, p[1] - y) < 1.2).map((p) => p[2])
      expect(Math.max(...near) - Math.min(...near), `모서리 ${y}`).toBeGreaterThan(5.5)
    }
  })
  test('난간과 울타리가 길을 막지 않음', () => {
    const on = (x: number, y: number) => m.fences.some((f) => f.pts.some((q, i) => i > 0 && Math.min(q[0], f.pts[i - 1][0]) <= x + 0.1 && Math.max(q[0], f.pts[i - 1][0]) >= x - 0.1 && Math.min(q[1], f.pts[i - 1][1]) <= y + 0.1 && Math.max(q[1], f.pts[i - 1][1]) >= y - 0.1))
    expect(on(0, 86.5)).toBe(false)
    expect(on(100, 100)).toBe(false)
    expect(on(100, 65)).toBe(true)
  })
})

describe('밑길의 높이', () => {
  test('다리 옆 변 밖으로 나온 상판 노면 점만 뺌 (드나드는 끝 밖과 밑 도로 점은 그대로)', () => {
    const d = [{ polys: [box(0, 0, 40, 30)], joins: [{ x: 0, y: 15, r: 10 }, { x: 40, y: 15, r: 10 }], under: [{}] }]
    const p = (x: number, y: number, z: number) => ({ x, y, z })
    const pts = [p(20, 28, 25), p(20, 32, 25.2), p(20, 33, 17), p(44, 15, 25.1), p(20, 45, 25)]
    expect(offDeckTops(pts, d)).toEqual([pts[0], pts[2], pts[3], pts[4]])
    expect(offDeckTops(pts, [{ polys: d[0].polys }])).toBe(pts)
  })
  test('다리 쪽으로 솟은 땅은 먼 데서 이은 높이로, 꺼지는 길과 표고점이 받치는 길은 그대로', () => {
    const n = 141
    const bump = Array.from({ length: n }, (_, i) => 20 + 4 * Math.max(0, 1 - Math.abs(i - 70) / 30))
    expect(Math.max(...clearHaze(bump, 60, 80))).toBeLessThan(20.8)
    const dip = Array.from({ length: n }, (_, i) => 20 - 3 * Math.max(0, 1 - Math.abs(i - 70) / 30))
    expect(clearHaze(dip, 60, 80)).toEqual(dip)
    expect(clearHaze(bump, 60, 80, [{ i: 70, z: 24 }])[70]).toBeCloseTo(24, 5)
    // 다리 앞뒤가 짧아 잴 데가 없으면 그대로
    expect(clearHaze(bump.slice(55, 86), 5, 25)).toEqual(bump.slice(55, 86))
  })
  test('옹벽을 넘어 그려진 중심선으로 위아래 길을 펴지 않음', () => {
    const at = (x: number) => ({ z: x < 0 ? 30 : 22, fixed: false })
    const lane = [{ pts: [[-40, 0], [40, 0]] as XY[], w: 6 }]
    expect(laneProfiles(lane, at, (a, b) => a[0] < 0 !== b[0] < 0).every((p) => p.z === p.was)).toBe(true)
    expect(laneProfiles(lane, at).some((p) => Math.abs(p.z - p.was) > 1)).toBe(true)
  })
})

describe('찻길을 가로막는 울타리', () => {
  const open = clearRoads([{ pts: [[-100, 0], [100, 0]] }], (x, y) => Math.abs(x) < 100 && Math.abs(y) < 10)
  test('이쪽 끝에서 저쪽 끝까지 가로지르는 토막만 비움', () => {
    const out = open([[0, -30], [0, 30]])
    expect(out.length).toBe(2)
    expect(out.flat().every(([, y]) => Math.abs(y) >= 9.9)).toBe(true)
    expect(open([[0, -9], [0, 9]])).toEqual([])
  })
  test('길을 따라가는 난간과 길 안에서 끝나는 유도 난간은 그대로', () => {
    for (const l of [[[-80, 2], [80, 2]], [[-10, -30], [5, 4]], [[-50, 20], [50, 20]]] as XY[][]) expect(open(l)).toEqual([l])
  })
})

describe('넓은 길을 비스듬히 가로지르는 울타리', () => {
  const open = clearWide([{ pts: [[-100, 0], [100, 0]], w: 20 }, { pts: [[-100, 40], [100, 40]], w: 6 }])
  test('길 안에서 시작해 길 안에서 끝나도 길 폭만큼 비움 (좁은 길은 그대로)', () => {
    const out = open([[-50, -30], [50, 30]])
    expect(out.length).toBe(2)
    expect(out.flat().every(([, y]) => Math.abs(y) > 10)).toBe(true)
    const narrow: XY[] = [[0, 30], [0, 50]]
    expect(open(narrow)).toEqual([narrow])
  })
  test('길 폭 안에 비스듬히 들어온 강둑 선은 중심선에 닿지 않아도 뺌', () => {
    const cut = outsideWide([{ pts: [[-100, 0], [100, 0]], w: 26 }])
    const out = cut([[-60, -40], [0, -4]])
    expect(out.length).toBe(1)
    expect(Math.max(...out[0].map((p) => p[1]))).toBeLessThan(-12)
    const along: XY[] = [[-60, -8], [60, -8]]
    expect(cut(along)).toEqual([along])
  })
  test('길과 나란한 울타리는 그대로', () => {
    const along: XY[] = [[-80, 3], [80, -3]]
    expect(open(along)).toEqual([along])
  })
})

describe('교대와 옹벽의 모서리', () => {
  const run = (kind: string, top: XY[], up: XY, hi: number[], lo: number): WallRun => ({ wall: 0, kind, h: null, sort: 'concrete', top, foot: top.map(([x, y]) => [x - up[0] * 0.1, y - up[1] * 0.1]), hi, lo: hi.map(() => lo), up: top.map(() => up) })
  /** 교대: x=0에서 y 0→20, 둑은 왼쪽. 옹벽: y=-1에서 왼쪽으로 */
  const make = () => [run('교대', [[0, 0.5], [0, 5], [0, 19]], [-1, 0], [24, 27, 27], 20), run('옹벽', [[-60, -1], [-1.2, -1]], [0, 1], [27, 27], 20)]
  test('떨어져 끝난 두 벽이 한 점에서 만나고, 교대 끝이 둑 높이로', () => {
    const [a, w] = make()
    stitchRuns([a, w], 5)
    expect(a.top[0]).toEqual(w.top[w.top.length - 1])
    expect(a.top[0][0]).toBeCloseTo(0, 5)
    expect(a.top[0][1]).toBeCloseTo(-1, 5)
    expect(a.foot[0]).toEqual(w.foot[w.foot.length - 1])
    expect(Math.min(...a.hi)).toBeGreaterThan(26.9)
  })
  test('높이가 다른 벽·몇 m짜리 짧은 벽과는 잇지 않음', () => {
    const [a, w] = make()
    stitchRuns([a, { ...w, hi: [23, 23] }], 5)
    expect(a.tied).toBeUndefined()
    const [b, s] = make()
    stitchRuns([b, { ...s, top: [[-5, -1], [-1.2, -1]] }], 5)
    expect(b.tied).toBeUndefined()
  })
})

describe('겹친 등고선에서 옹벽·교대 찾기', () => {
  const step = (l: XY[]): XY[] => l.slice(1).flatMap((b, i) => Array.from({ length: 10 }, (_, k): XY => [l[i][0] + ((b[0] - l[i][0]) * (k + 1)) / 10, l[i][1] + ((b[1] - l[i][1]) * (k + 1)) / 10]))
  test('높이가 다른 등고선이 겹쳐 가는 데만, 꺾이는 데서 나눠', () => {
    const c = cliffs([
      { z: 25, pts: [[0, 0], [60, 0], [60, 30]] },
      { z: 20, pts: [[0, -0.6], [60.6, -0.6], [60.6, 30]] },
      { z: 30, pts: [[0, 20], [40, 20]] },
    ])
    expect(c.length).toBe(2)
    expect(c.every((q) => q.lo === 20 && q.hi === 25)).toBe(true)
    // 비탈처럼 떨어져 있으면 아님
    expect(cliffs([{ z: 25, pts: [[0, 0], [60, 0]] }, { z: 20, pts: [[0, 5], [60, 5]] }])).toEqual([])
  })
  test('길과 길 사이에서 끊긴 옹벽을 이어 줌. 이미 옹벽이 있거나 한쪽이 길이 아니면 만들지 않음', () => {
    const line = [{ pts: step([[0, 0], [100, 0]]), lo: 20, hi: 25 }]
    const had = [{ pts: [[-80, 0], [-5, 0]] as XY[], kind: '옹벽', top: true }]
    const [w, ...more] = missingWalls(line, had, (_, y) => Math.abs(y) < 12, () => false)
    expect(more).toEqual([])
    expect(w.pts[0]).toEqual([-5, 0])
    expect(w.pts[w.pts.length - 1][0]).toBeCloseTo(100, 5)
    expect(missingWalls(line, had, (_, y) => y > 0 && y < 12, () => false)).toEqual([])
    expect(missingWalls(line, [{ pts: [[-5, 0.5], [105, 0.5]], kind: '석축', top: true }], () => true, () => false)).toEqual([])
  })
  test('계단 모양으로 끝난 다리 면을 비스듬한 교대까지 메움', () => {
    // 다리 끝: 왼쪽은 y=0, 오른쪽은 y=12에서 끝남. 교대는 (0,4)에서 (30,16)으로 비스듬히
    const deck: Poly = { outer: [[0, -60], [30, -60], [30, 12], [15, 12], [15, 0], [0, 0]], holes: [] }
    const cap = [{ pts: step([[0, 4], [30, 16]]), lo: 25, hi: 30 }]
    const add = growEnds(deck, cap, (x, y) => x > -1 && x < 31 && y < 60)
    expect(add.length).toBe(1)
    const xs = add[0].outer.map((p) => p[1])
    expect(Math.max(...xs)).toBeGreaterThan(14)
    // 길이 아닌 데를 지나거나 다리에서 멀면 그대로
    expect(growEnds(deck, cap, () => false)).toEqual([])
    expect(growEnds(deck, [{ ...cap[0], pts: cap[0].pts.map(([x, y]): XY => [x, y + 60]) }], () => true)).toEqual([])
  })
})

describe('밑길의 인도', () => {
  // 다리 x −60~60 (동서), y −12~12. 밑길은 비스듬히 가로지름 (2026-12-27 무진교: 천변좌하로 인도가 본선 위에 띠로 얹혔음)
  const under = Array.from({ length: 81 }, (_, i): XY => [(i - 40) * 0.7, (i - 40) * 0.7])
  const deck = (sub = '도로교') => ({ kind: 'bridge', sub, name: '시험교', polys: [box(-60, -12, 60, 12)], u: [1, 0], v: [0, 1], under: [{ pts: under, w: 8 }] }) as unknown as Parameters<typeof walksBeneath>[1]
  const strip = (off: number): Poly => ({ outer: [[-12 + off, -12], [-9 + off, -12], [15 + off, 12], [12 + off, 12]], holes: [] })
  test('밑길을 따라 상판을 가로지르는 띠만 아래로', () => {
    expect(walksBeneath(strip(8), deck())).toBe(true)
    // 다리를 따라가는 진짜 다리 위 인도, 밑길에서 먼 띠, 보도교는 그대로
    expect(walksBeneath(box(-60, 9, 60, 12), deck())).toBe(false)
    expect(walksBeneath(strip(35), deck())).toBe(false)
    expect(walksBeneath(strip(8), deck('보도교'))).toBe(false)
  })
  test('옆 변에 붙어 다리를 따라가는 것만 다리 위 인도', () => {
    const dk = { ...deck(), c: [0, 0] } as Parameters<typeof alongSide>[1]
    expect(alongSide(box(-60, 9, 60, 12), dk)).toBe(true)
    expect(alongSide(strip(8), dk)).toBe(false)
    expect(alongSide(box(-60, -2, 60, 1), dk)).toBe(false)
  })
  test('나란히 붙은 낮은 옆 다리로 나가는 면은 밑길로 보지 않음', () => {
    const dk = { ...deck(), c: [0, 0], bbox: [-60, -12, 60, 12], zTop: () => 10 } as unknown as Parameters<typeof exitsBelow>[1]
    const wide = box(-50, 5, 50, 20)
    expect(exitsBelow(wide, dk, () => 5, 1.5)).toBe(true)
    // 값 없음 = 옆 다리 (siteModel의 exitZ)
    expect(exitsBelow(wide, dk, () => NaN, 1.5)).toBe(false)
  })
})

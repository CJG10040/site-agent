// ⑩ 지하차도 (2026-12-26 사용자: "고가도로·지하차도·다리를 어디서든 잘 만들게"). 모두 지어낸 자리.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import type { Poly, XY } from '../src/export/deckLevels'
import { previewSpec } from '../src/export/previewScene'
import { buildSiteModel, modelDataOf, type SiteModel } from '../src/export/siteModel'
import { offUnderpass, underpassCuts, type UnderpassIn } from '../src/export/underpass'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, fakeNgii, ll } from './fixtures/fakeTerrain'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const seg = (...pts: XY[]) => pts
/** 동서로 400m, 폭 12m. 가운데(-20~20)를 남북 길이 넘어감. 옹벽은 트인 두 구간에 */
const base = (o: Partial<UnderpassIn> = {}): UnderpassIn => ({
  src: [{ polys: [box(-200, -6, 200, 6)], name: '시험지하차도' }],
  lines: [{ pts: seg([0, -100], [0, 100]), w: 16 }],
  walls: [seg([-200, 6], [-20, 6]), seg([-200, -6], [-20, -6]), seg([20, 6], [200, 6]), seg([20, -6], [200, -6])],
  contours: [],
  spots: [],
  zAt: () => 0,
  ...o,
})
const xs = (c: { secs: { c: XY }[] }) => [Math.min(...c.secs.map((s) => s.c[0])), Math.max(...c.secs.map((s) => s.c[0]))]
/** 트인 구간들의 x 범위 (작은 것부터) */
const open = (o?: Partial<UnderpassIn>) => underpassCuts(base(o)).map(xs).sort((a, b) => a[0] - b[0])
const near = (got: number[][], want: number[][], by = 4) => {
  expect(got.length).toBe(want.length)
  got.forEach((g, i) => g.forEach((v, k) => expect(Math.abs(v - want[i][k]), `${JSON.stringify(got)}`).toBeLessThan(by)))
}

describe('트인 구간과 덮인 구간', () => {
  test('옹벽이 선 데가 트인 구간, 가운데는 덮임. 바닥은 6m 아래, 경사 10% 안', () => {
    const cuts = underpassCuts(base())
    near(open(), [[-200, -20], [20, 200]])
    for (const c of cuts) {
      const z = c.secs.map((s) => s.z)
      expect(Math.min(...z)).toBeCloseTo(-6, 0)
      expect(Math.max(...z)).toBeCloseTo(0, 1)
      for (let i = 1; i < z.length; i++) expect(Math.abs(z[i] - z[i - 1])).toBeLessThan(0.105)
      // 바깥 끝은 땅에 닿고 안쪽 끝만 입구
      expect([c.from, c.to].filter(Boolean).length).toBe(1)
    }
  })

  test('교차로에서 둘로 나뉘어 그려진 면도 하나로 이어 깊이를 정함', () => {
    near(open({ src: [{ polys: [box(-200, -6, -22, 6)], name: '시험지하차도' }, { polys: [box(22, -6, 200, 6)], name: '' }] }), [[-200, -22], [22, 200]])
  })

  test('도엽 경계의 2m 틈은 덮개가 아님', () => {
    near(open({ src: [{ polys: [box(-200, -6, -100, 6), box(-98, -6, 200, 6)], name: '시험지하차도' }] }), [[-200, -20], [20, 200]])
  })

  test('옹벽이 안 그려진 도엽: 첫 길부터 마지막 길까지 다 덮인 것으로', () => {
    near(open({ walls: [], lines: [{ pts: seg([-50, -100], [-50, 100]), w: 10 }, { pts: seg([60, -100], [60, 100]), w: 10 }] }), [[-200, -56], [66, 200]])
  })

  test('옹벽이 끝에 조금만 걸친 지하차도: 길 사이를 파지 않음', () => {
    // 다 덮인 지하차도 — 옹벽은 면 바깥 경사로의 끝 5m만 겹침
    const lines = [-150, -60, 0, 70, 150].map((x) => ({ pts: seg([x, -100], [x, 100]), w: 12 }))
    for (const [a, b] of open({ lines, walls: [seg([195, 6], [260, 6]), seg([195, -6], [260, -6])] })) expect(Math.min(Math.abs(a), Math.abs(b))).toBeGreaterThan(140)
  })
  test('한쪽에만 옹벽: 높이가 다른 등고선 둘이 겹쳐 가로지르는 데가 반대쪽 입구', () => {
    const u = (z: number, d: number) => ({ z, pts: seg([190, 6 + d], [80 + d, 6 + d], [80 + d, -6 - d], [190, -6 - d]) })
    const walls = [seg([-200, 6], [-20, 6]), seg([-200, -6], [-20, -6])]
    near(open({ walls }), [[-200, -20], [9, 200]])
    near(open({ walls, contours: [u(15, -0.5), u(20, 0.5)] }), [[-200, -20], [80, 200]])
    // 하나만 가로지르면 경사로를 넘는 등고선일 수 있어 그대로
    near(open({ walls, contours: [u(15, -0.5)] }), [[-200, -20], [9, 200]])
  })

  test('면 안 표고점이 바닥 높이를 정하고, 둘레보다 높으면(고가를 잘못 적은 것) 만들지 않음', () => {
    const floor = (z: number) => Math.min(...underpassCuts(base({ spots: [{ x: 0, y: 0, z }] })).flatMap((c) => c.secs.map((s) => s.z)))
    expect(floor(-7.5)).toBeCloseTo(-7.5, 0)
    expect(underpassCuts(base({ spots: [{ x: 0, y: 0, z: 7 }] }))).toEqual([])
  })

  test('40m가 안 되는 토막이나 위로 지나는 길이 없는 것은 만들지 않음', () => {
    expect(underpassCuts(base({ src: [{ polys: [box(-18, -6, 18, 6)], name: '토끼굴' }] }))).toEqual([])
    expect(underpassCuts(base({ walls: [], lines: [] }))).toEqual([])
  })
})

describe('땅 위의 길만 고르기', () => {
  const lines = [{ pts: seg([-300, 0], [300, 0]) }, { pts: seg([0, -100], [0, 100]) }, { pts: seg([-300, 9], [300, 9]) }]
  test('파낸 지하차도 속 토막은 빼고, 위로 지나는 길·옆길은 그대로', () => {
    const b = base()
    const left = offUnderpass(lines, b.src, underpassCuts(b))
    expect(left.length).toBe(4)
    expect(left).toContain(lines[1])
    expect(left).toContain(lines[2])
    for (const l of left.filter((q) => q !== lines[1] && q !== lines[2])) expect(l.pts.every(([x]) => Math.abs(x) > 198)).toBe(true)
  })
  test('파지 않은 지하차도에서는 길을 그대로 둠 (길이 땅 위에 그려짐)', () => {
    expect(offUnderpass(lines, base().src, [])).toEqual(lines)
  })
})

describe('모형 전체', () => {
  const geo = (p: Poly) => ({ type: 'Polygon' as const, coordinates: [[...p.outer, p.outer[0]].map(([x, y]) => ll(x, y))] })
  const line = (...pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
  let m: SiteModel
  beforeAll(async () => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const spots = Array.from({ length: 121 }, (_, i) => ({ x: ((i % 11) - 5) * 80 + 7, y: (Math.floor(i / 11) - 5) * 80 + 9, z: 20 }))
    const n = fakeNgii({ contours: [], spots: spots.filter((s) => Math.abs(s.y - 80) > 12) })
    n.roads = [geo(box(-300, 62, 300, 98)), geo(box(-10, -300, 10, 300))]
    n.centers = [
      { geom: line([-300, 80], [300, 80]), width: 12, lanes: 4, name: '밑길' },
      { geom: line([0, -300], [0, 300]), width: 16, lanes: 4, name: '윗길' },
    ]
    n.bridges = [{ geom: geo(box(-180, 74, 180, 86)), name: '시험지하차도', kind: '지하차도', length: 360, width: 12, height: 4.5, deck: 'underpass', river: '' }]
    n.walls = [[-180, -16], [16, 180]].flatMap(([a, b]) => [74, 86].map((y) => ({ geom: line([a, y], [b, y]), kind: '옹벽', h: 0, top: true })))
    m = await buildSiteModel(modelDataOf({ ...d, ngii: n } as DiagramData), 250, { grid: fineTerrain(n, CENTER, 270) })
  })

  test('트인 구간은 파이고, 위로 지나는 길과 옆길은 그대로', () => {
    for (const x of [-30, 30]) expect(m.zAt(x, 80)).toBeLessThan(-4)
    for (const [x, y] of [[0, 80], [-60, 67], [60, 93], [0, 20]]) expect(Math.abs(m.zAt(x, y)), `${x},${y}`).toBeLessThan(0.3)
    // 끝은 땅까지 올라옴
    expect(Math.abs(m.zAt(-176, 80))).toBeLessThan(0.5)
  })

  test('옹벽·입구가 서고, 바닥에도 도로 면이 깔림', () => {
    const items = previewSpec(m).items
    const kinds = m.wallFaces.map((w) => w.kind)
    expect(kinds.filter((k) => k.includes('지하차도 옹벽')).length).toBeGreaterThan(0)
    expect(kinds.filter((k) => k.includes('입구')).length).toBeGreaterThan(0)
    const road = items.filter((i) => /도로/.test(i.name))
    const low = road.some((i) => {
      for (let k = 0; k < i.position.length; k += 3) if (Math.abs(i.position[k] + 30) < 25 && Math.abs(i.position[k + 1] - 80) < 6 && i.position[k + 2] < -3) return true
      return false
    })
    expect(low, items.map((i) => i.name).join()).toBe(true)
  })
})

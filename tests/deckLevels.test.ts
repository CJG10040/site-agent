// ⑩ 고가끼리 위아래로 엇갈리는 곳 (2026-12-22 사용자: 동운고가 북쪽 고리는 본선 위로 지나감 — 다른 고가에서도 되게). 모두 지어낸 고가.
import { featureCollection, polygon, union } from '@turf/turf'
import { describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { buildDecks, deckAt, lineZ, type Deck } from '../src/export/bridges'
import { crossingPairs, inPoly, layersOf, type Poly, type XY } from '../src/export/deckLevels'
import { packModel, unpackModel } from '../src/export/modelTransfer'
import { previewSpec } from '../src/export/previewScene'
import { buildSiteModel, modelDataOf, modelNotes } from '../src/export/siteModel'
import { is3dmComplete, siteModelTo3dm } from '../src/export/to3dm'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll } from './fixtures/fakeTerrain'

/** 가운데 줄을 폭만큼 넓힌 조각 */
function strip(line: XY[], w: number): Poly {
  const side = (s: number): XY[] =>
    line.map(([x, y], i) => {
      const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]]
      const L = Math.hypot(b[0] - a[0], b[1] - a[1])
      return [x + (s * w * (b[1] - a[1])) / L / 2, y - (s * w * (b[0] - a[0])) / L / 2]
    })
  return { outer: [...side(1), ...side(-1).reverse()], holes: [] }
}
const arc = (c: XY, r: number, a0: number, a1: number, n = 24): XY[] => Array.from({ length: n + 1 }, (_, i) => [c[0] + r * Math.cos(a0 + ((a1 - a0) * i) / n), c[1] + r * Math.sin(a0 + ((a1 - a0) * i) / n)])
const merge = (ps: Poly[]): Poly[] => {
  if (ps.length < 2) return ps
  const g = union(featureCollection(ps.map((p) => polygon([p.outer, ...p.holes].map((r) => [...r, r[0]])))))!.geometry
  return (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((q) => ({ outer: q[0].slice(0, -1) as XY[], holes: q.slice(1).map((r) => r.slice(0, -1) as XY[]) }))
}
const build = (pieces: Poly[], lines: XY[][] = []) =>
  buildDecks(
    pieces.map((p) => ({ polys: [p], name: '시험고가', kind: '고가차도', deck: 'overpass' as const, length: null, height: null })),
    () => 0,
    { merge, lines },
  )
const at = (ds: Deck[], [x, y]: XY) =>
  ds
    .filter((d) => d.polys.some((p) => inPoly([x, y], p)))
    .map((d) => d.zTop(x, y))
    .sort((a, b) => a - b)
/** 가운데 줄을 따라 가장 가파른 경사 (8m마다) */
const steepest = (d: (p: XY) => number, line: XY[]) => {
  let m = 0
  for (let i = 0; i + 1 < line.length; i++) {
    const L = Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1])
    for (let s = 0; s + 8 <= L; s += 4) {
      const q = (t: number): XY => [line[i][0] + ((line[i + 1][0] - line[i][0]) * t) / L, line[i][1] + ((line[i + 1][1] - line[i][1]) * t) / L]
      m = Math.max(m, Math.abs(d(q(s + 8)) - d(q(s))) / 8)
    }
  }
  return m
}

const EW: XY[] = [[-230, 0], [230, 0]]
const NS: XY[] = [[0, -130], [0, 130]]

describe('엇갈리는 조각 알아보기', () => {
  test('서로를 가로지르면 위아래, 옆으로 붙거나 합류하거나 두 번 그린 것은 아님', () => {
    expect(crossingPairs([strip(EW, 12), strip(NS, 12)])).toEqual([[0, 1]])
    // 나란히 1m 겹침 · 본선에 비스듬히 합류하며 겹침 · 1m 어긋나게 두 번 그림 · 끝과 끝이 겹침
    expect(crossingPairs([strip(EW, 12), strip([[-100, 11], [100, 11]], 12)])).toEqual([])
    expect(crossingPairs([strip(EW, 16), strip([[-160, 60], [-20, 6]], 8)])).toEqual([])
    expect(crossingPairs([strip(EW, 12), strip([[-230, 1], [230, 1]], 12)])).toEqual([])
    expect(crossingPairs([strip([[-200, 0], [3, 0]], 12), strip([[-3, 0], [200, 0]], 12)])).toEqual([])
  })

  test('조각이 엇갈리는 자리에서 잘려 있으면 교차점 없이 엇갈리는 중심선으로 알아봄 — 교차점이 있으면 만나는 길', () => {
    const cut = [strip([[-230, 0], [2, 0]], 12), strip([[2, 0], [230, 0]], 12), strip([[0, -130], [0, 1]], 12), strip([[0, 1], [0, 130]], 12)]
    expect(crossingPairs(cut)).toEqual([])
    expect(crossingPairs(cut, [EW, NS]).length).toBeGreaterThan(0)
    expect(crossingPairs(cut, [[[-230, 0], [0, 0]], [[0, 0], [230, 0]], [[0, -130], [0, 0]], [[0, 0], [0, 130]]])).toEqual([])
  })

  test('층 나누기: 서로 엇갈리는 셋은 세 층', () => {
    expect(new Set(layersOf([30, 20, 10], [[0, 1], [1, 2], [0, 2]])).size).toBe(3)
    expect(layersOf([30, 20, 10], [[0, 2]])).toEqual([0, 0, 1])
  })
})

describe('엇갈리는 고가의 높이', () => {
  test('열십자로 엇갈리는 두 고가: 땅에 먼저 닿는 길이 아래, 통과 높이만큼 벌어지고 네 끝은 땅에', () => {
    const ds = build([strip(NS, 12), strip(EW, 12)])
    const [lo, hi] = at(ds, [0, 0])
    expect(hi - lo).toBeGreaterThan(5.9)
    const up = ds.find((d) => d.over)!
    expect(up.polys.some((p) => inPoly([100, 0], p))).toBe(true)
    for (const e of [[-228, 0], [228, 0], [0, -128], [0, 128]] as XY[]) expect(at(ds, e)[0], String(e)).toBeLessThan(0.6)
    expect(steepest((p) => at(ds, p).at(-1)!, [[-225, 0], [-8, 0]])).toBeLessThan(0.1)
    // 위 길의 기둥이 아래 길을 뚫지 않음, 엇갈리는 자리에서 두 길 모두 난간이 있음
    for (const p of up.piers) expect(inPoly(p.c, strip(NS, 14))).toBe(false)
    for (const d of ds) expect(d.railSegs.some(([a, b]) => Math.hypot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) < 12)).toBe(true)
  })

  // 동운고가 꼴: 남쪽 본선이 북쪽으로 이어지고(땅에 닿음), 고리가 서쪽으로 갈라져 본선 위를 넘어 동쪽 길로 이어짐
  const loop: XY[] = [[-14, -60], [-32, -10], ...arc([0, 0], 32, Math.PI, Math.PI / 2, 12), [60, 34], [110, 20]]
  const main: XY[] = [[0, -60], [-4, 0], [-40, 60], [-120, 150]]
  const junction: Poly = { outer: [[-20, -80], [12, -80], [8, -58], [-20, -58]], holes: [] }
  const loopSet = [strip([[-4, -260], [-4, -79]], 26), junction, strip(main, 13), strip(loop, 10), strip([[108, 20.5], [260, -10]], 12)]

  test('고리가 본선 위로: 갈림목에서는 이어지고, 엇갈리는 자리에서는 벌어짐', () => {
    const ds = build(loopSet)
    // 고리의 서북쪽 자리에서 본선과 겹침
    const X = (() => {
      for (let y = 0; y < 60; y++) for (let x = -50; x < 10; x++) if (inPoly([x, y], strip(loop, 6)) && inPoly([x, y], strip(main, 6))) return [x, y] as XY
      throw new Error('겹친 자리 없음')
    })()
    const [lo, hi] = at(ds, X)
    expect(hi - lo).toBeGreaterThan(5.5)
    expect(deckAt(ds.filter((d) => d.over), 60, 34)).toBeTruthy()
    // 갈림목에서 두 상판 높이가 이어짐
    const up = ds.find((d) => d.over)!
    const low = ds.find((d) => !d.over)!
    expect(Math.abs(up.zTop(-15, -57) - low.zTop(-13, -59))).toBeLessThan(0.5)
    expect(Math.abs(up.zTop(107, 21) - low.zTop(110, 20))).toBeLessThan(0.5)
    // 땅에 닿는 끝
    expect(low.zTop(-4, -258)).toBeLessThan(0.6)
    expect(low.zTop(-119, 149)).toBeLessThan(0.8)
    // 곳 수는 하나로
    expect(ds.filter((d) => !d.part).length).toBe(1)
    // 차선: 고리를 따라가는 선은 위 상판, 본선을 따라가는 선은 아래 상판
    const road = (x: number, y: number) => deckAt(ds, x, y)?.zTop(x, y) ?? 0
    expect(lineZ(ds, loop, road, () => 0)(...X)).toBeCloseTo(hi, 5)
    expect(lineZ(ds, main, road, () => 0)(...X)).toBeCloseTo(lo, 5)
  })

  test('세 길이 한곳에서 엇갈리면 세 층', () => {
    const ds = build([strip(EW, 12), strip(NS, 12), strip([[-190, -190], [190, 190]], 12)])
    const z = at(ds, [0, 0])
    expect(z.length).toBe(3)
    expect(z[1] - z[0]).toBeGreaterThan(5.3)
    expect(z[2] - z[1]).toBeGreaterThan(5.3)
  })

  test('위 길이 짧아 다 오르지 못하면 아래 길을 낮춤 (너무 가파르지 않게)', () => {
    const ds = build([strip([[-90, 0], [90, 0]], 10), strip([[0, -80], [0, 80]], 10)])
    const [lo, hi] = at(ds, [0, 0])
    expect(hi - lo).toBeGreaterThan(4)
    expect(steepest((p) => at(ds, p).at(-1)!, [[-86, 0], [-6, 0]])).toBeLessThan(0.13)
    expect(at(ds, [88, 0])[0]).toBeLessThan(0.6)
  })

  test('끝이 넓은 고가도 끝 변 전체가 땅에 닿음', () => {
    for (const w of [10, 18, 26, 34]) {
      const [d] = build([strip([[0, -260], [0, 0]], w)])
      for (const x of [-w / 2 + 1, 0, w / 2 - 1]) expect(d.zTop(x, -258), `${w} ${x}`).toBeLessThan(0.3)
    }
  })

  test('다리 위에서 갈라져 오르는 고가: 다리 윗면에서부터 경사로 오름 (밑의 강바닥이 깊어도 솟지 않음)', () => {
    // 강바닥은 -5m, 다리·둔치는 0m. 고가는 다리 한가운데서 시작해 북쪽 땅으로 (2026-12-22 광암고가교: 28% 경사로 솟았음)
    const river = (_: number, y: number) => (y < -40 ? 0 : y < -30 ? -(y + 40) / 2 : y < 30 ? -5 : y < 40 ? (y - 40) / 2 : 0)
    const src = (p: Poly, deck: 'bridge' | 'overpass') => ({ polys: [p], name: deck === 'bridge' ? '시험교' : '시험고가', kind: deck === 'bridge' ? '도로교' : '고가차도', deck, length: null, height: null })
    const line: XY[] = [[0, -10], [0, 260]]
    const ds = buildDecks([src(strip([[0, -45], [0, 45]], 24), 'bridge'), src(strip(line, 9), 'overpass')], river, { merge })
    const bridge = ds.find((d) => d.kind === 'bridge')!
    const over = ds.find((d) => d.kind === 'overpass')!
    expect(Math.abs(over.zTop(0, -9) - bridge.zTop(0, -9))).toBeLessThan(0.5)
    expect(steepest((p) => over.zTop(...p), [[0, -8], [0, 255]])).toBeLessThan(0.1)
    expect(over.zTop(0, 100)).toBeGreaterThan(5)
  })

  test('엇갈리지 않는 고가는 층이 하나', () => {
    const ds = build([strip([[-230, 0], [0, 0]], 12), strip([[0, 0], [230, 0]], 12)])
    expect(ds.length).toBe(1)
    expect(ds[0].over).toBeUndefined()
  })
})

describe('모형 전체에서', () => {
  const META = { title: '시험', address: '', collected: '' }
  const geo = (p: Poly) => ({ type: 'Polygon' as const, coordinates: [[...p.outer, p.outer[0]].map(([x, y]) => ll(x, y))] })
  const line = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
  const base = () => buildDiagramData(fakeSiteProject()) as DiagramData
  const HALF = 250
  const gapAt = (ds: Deck[], x: number, y: number) => {
    const z = at(ds.filter((d) => d.kind === 'overpass'), [x, y])
    return z.length < 2 ? 0 : z[1] - z[0]
  }

  test('수치지도: 겹쳐 그려진 두 고가 — 미리보기·라이노 파일·일꾼 넘기기까지, 설명에 곳 수', async () => {
    const n = fakeNgii({ contours: [10, 12, 15, 16].map((z, i) => ({ pts: circle(420 - i * 100).map(([x, y]): XY => [x + 90, y + 40]), z })) })
    const part = (p: Poly) => ({ geom: geo(p), name: '시험고가', kind: '고가차도', length: null, width: null, height: null, deck: 'overpass' as const, river: '' })
    n.roads = [geo(strip([[-300, 40], [300, 40]], 24)), geo(strip([[-300, 0], [300, 0]], 16)), geo(strip([[0, -300], [0, 300]], 18))]
    n.bridges = [part(strip([[-220, 0], [220, 0]], 12)), part(strip([[0, -140], [0, 140]], 14))]
    const m = await buildSiteModel(modelDataOf({ ...base(), ngii: n }), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
    expect(gapAt(m.decks, 0, 0)).toBeGreaterThan(5.5)
    expect(JSON.stringify(modelNotes(m, META))).toContain('위아래로 엇갈리는 곳 1곳')
    // 위·아래 길 모두 도로 면이 제 상판에 얹힘
    expect(new Set(m.roadsOnDeck.filter((o) => inPoly([0.5, 0.5], o.poly)).map((o) => o.deck)).size).toBe(2)
    expect(previewSpec(m).items.length).toBeGreaterThan(3)
    const back = unpackModel(structuredClone(packModel(m)))
    expect(gapAt(back.decks, 0, 0)).toBeCloseTo(gapAt(m.decks, 0, 0), 5)
    expect(is3dmComplete(await siteModelTo3dm(m, META))).toBe(true)
  }, 60000)

  test('수치지도 없이 표준노드링크만: 교차점 없이 엇갈리는 고가 링크는 위아래로, 교차점에서 만나면 한 층', async () => {
    const link = (pts: XY[], id: string) => ({ geom: line(pts), id, name: '시험로', maxSpd: 60, roadType: '001', lanes: 2 })
    const make = (links: ReturnType<typeof link>[]) => buildSiteModel(modelDataOf({ ...base(), ngii: null, roads: [], links } as DiagramData), HALF, {})
    const a = await make([link([[-220, 0], [220, 0]], '1'), link([[0, -140], [0, 140]], '2')])
    expect(gapAt(a.decks, 0, 0)).toBeGreaterThan(5.5)
    const b = await make([link([[-220, 0], [0, 0]], '1'), link([[0, 0], [220, 0]], '2'), link([[0, -140], [0, 0]], '3'), link([[0, 0], [0, 140]], '4')])
    expect(b.decks.some((d) => d.kind === 'overpass')).toBe(true)
    expect(gapAt(b.decks, 0, 0)).toBeLessThan(0.5)
  }, 60000)
})

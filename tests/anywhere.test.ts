// ⑩ 새 자리에서도 다리·고가·터널이 제대로 서는지 (2026-12-26 사용자: "이 주소에서만이 아니라 어디서든"). 모두 지어낸 자리.
import { describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData, type NgiiData } from '../src/diagrams/data'
import { rampWalls } from '../src/export/approach'
import { joinCutPieces } from '../src/export/deckPieces'
import { deckAt, type Deck, type DeckSrc } from '../src/export/bridges'
import type { Poly, XY } from '../src/export/deckLevels'
import { splitLevels } from '../src/export/groundShape'
import { roadNet, underPaths } from '../src/export/roadNet'
import { buildSiteModel, modelDataOf, type SiteModel } from '../src/export/siteModel'
import { underStrips } from '../src/export/underBridge'
import { openParts, portalsOf, type TunnelSrc } from '../src/export/tunnels'
import { deckContourCutter, drawsContours } from '../src/lib/deckContours'
import { raisedPieces } from '../src/lib/structures'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, fakeNgii, ll } from './fixtures/fakeTerrain'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const poly = (p: Poly) => ({ type: 'Polygon' as const, coordinates: [[...p.outer, p.outer[0]].map(([x, y]) => ll(x, y))] })
const line = (...pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })

describe('지하차도로 잘못 적힌 고가', () => {
  const spot = (x: number, y: number, z: number) => ({ lon: ll(x, y)[0], lat: ll(x, y)[1], z })
  const under = (p: Poly, name = '', length = 300) => ({ geom: poly(p), name, deck: 'underpass', length })
  const low = [spot(40, 0, 12), spot(-40, 10, 12.3), spot(0, 60, 11.8)]

  test('면 안 표고점이 둘레보다 크게 높으면 고가. 이름에 지하가 있거나 둘레와 비슷하면 그대로', () => {
    const p = box(-8, -100, 8, 100)
    expect(raisedPieces([under(p)], [spot(0, 0, 20), ...low])).toEqual(new Set([0]))
    expect(raisedPieces([under(p, '시험지하차도')], [spot(0, 0, 20), ...low]).size).toBe(0)
    expect(raisedPieces([under(p)], [spot(0, 0, 13), ...low]).size).toBe(0)
    expect(raisedPieces([under(p)], low).size).toBe(0)
  })

  test('도엽 경계에서 나뉜 조각은 연장이 같고 맞닿으면 같은 고가 — 이어서 번짐', () => {
    const parts = [under(box(-8, 100, 8, 200)), under(box(-8, -100, 8, 100)), under(box(-8, 200, 8, 300)), under(box(200, 0, 216, 100)), under(box(-8, -300, 8, -100), '', 120)]
    expect(raisedPieces(parts, [spot(0, 0, 20), ...low])).toEqual(new Set([1, 0, 2]))
  })
})

describe('상판을 따라 그린 등고선', () => {
  const deck: XY[][] = [[[-100, -6], [100, -6], [100, 6], [-100, 6]]]
  const cut = deckContourCutter([deck])
  test('변을 따라 길게 붙은 토막만 뺌', () => {
    const hug: XY[] = [[-160, 40], [-100, 6.5], [100, 6.5], [160, 40]]
    const left = cut(hug)
    expect(left.length).toBe(2)
    expect(left.flat().every(([x]) => Math.abs(x) > 90)).toBe(true)
  })
  test('가로지르거나 다리 끝에 짧게 붙은 등고선은 그대로', () => {
    for (const l of [[[0, -80], [0, 80]], [[100.5, -40], [100.5, 40]], [[-100, 60], [100, 60]]] as XY[][]) expect(cut(l)).toEqual([l])
  })
  test('지하차도는 긴 것만', () => {
    const r = (L: number): XY[][] => [[[0, 0], [L, 0], [L, 10], [0, 10]]]
    expect([drawsContours('bridge', r(20)), drawsContours('underpass', r(20)), drawsContours('underpass', r(200))]).toEqual([true, false, true])
  })
})

describe('나뉘거나 두 번 그려진 다리', () => {
  const src = (p: Poly, name = '시험교', deck: DeckSrc['deck'] = 'bridge'): DeckSrc => ({ polys: [p], name, kind: '도로교', deck, length: null, height: null })
  const xr = (s: DeckSrc) => [Math.min(...s.polys.flatMap((p) => p.outer.map((q) => q[0]))), Math.max(...s.polys.flatMap((p) => p.outer.map((q) => q[0])))]

  test('도엽에서 잘린 조각은 하나로 (비스듬히 잘려도), 나란한 두 다리는 그대로', () => {
    const one = joinCutPieces([src(box(-60, 0, 0, 12)), src(box(0.2, 0, 60, 12))])
    expect(one.length).toBe(1)
    expect(one[0].polys.length).toBe(1)
    expect(xr(one[0])).toEqual([-60, 60])
    const slant = (a: XY[]): Poly => ({ outer: a, holes: [] })
    expect(joinCutPieces([src(slant([[-60, 0], [-6, 0], [6, 12], [-60, 12]])), src(slant([[-6, 0], [60, 0], [60, 12], [6, 12]]))]).length).toBe(1)
    expect(joinCutPieces([src(box(-60, 0, 60, 12)), src(box(-60, 12, 60, 24))]).length).toBe(2)
  })

  test('조금 어긋나게 두 번 그린 다리는 하나, 이름이 다른 위아래 다리는 둘', () => {
    expect(joinCutPieces([src(box(-60, 0, 60, 12)), src(box(-59.5, 0.4, 60.3, 12.4))]).length).toBe(1)
    expect(joinCutPieces([src(box(-60, 0, 60, 14)), src(box(-40, 1, 40, 13), '', 'overpass')]).length).toBe(1)
    expect(joinCutPieces([src(box(-60, 0, 60, 14), '윗다리'), src(box(-40, 1, 40, 13), '아랫다리')]).length).toBe(2)
  })
})

describe('터널', () => {
  const t: TunnelSrc = { polys: [box(-100, -6, 100, 6)], name: '시험터널', height: 5 }
  test('터널 속 길은 빼고, 산 위를 넘는 길은 남김. 입구는 양 끝 하나씩', () => {
    const { open } = openParts([[-200, 0], [200, 0]], (p) => [p[0], p[1]], [t])
    expect(open.length).toBe(2)
    expect(open.flat().every(([x]) => Math.abs(x) > 98)).toBe(true)
    const hill = openParts([[0, -80], [0, 80]], (p) => [p[0], p[1]], [t])
    expect(hill.open.length).toBe(1)
    expect(hill.over.length).toBe(1)
    const ps = portalsOf([t], [[[-200, 0], [200, 0]], [[-200, 1], [200, 1]], [[0, -80], [0, 80]]], 250)
    expect(ps.map((p) => Math.round(p.x)).sort((a, b) => a - b)).toEqual([-100, 100])
    for (const p of ps) {
      expect(Math.abs(p.w - 12)).toBeLessThan(0.6)
      expect(p.dir[0] * Math.sign(-p.x)).toBe(1)
    }
  })
})

describe('옹벽을 사이에 둔 위아래 도로', () => {
  const [W, H] = [60, 60]
  const at = (r: number, c: number) => r * W + c
  /** 왼쪽 길은 5m, 오른쪽 길은 0m. 벽은 40줄까지, 그 아래로는 서서히 이어짐 */
  const run = (end: number) => {
    const z = new Float32Array(W * H)
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) z[at(r, c)] = c < 30 ? 5 * Math.max(0, Math.min(1, 1 - (r - end) / 12)) : 0
    const w = new Float32Array(W * H).fill(1)
    return { z, out: splitLevels({ W, H, cell: 2, z, road: new Uint8Array(W * H).fill(1), rr: 5, w, v: z.slice(), blend: 4 }) }
  }
  test('벽 양쪽이 섞이지 않음', () => {
    const { out } = run(60)
    expect(out.get(at(30, 28))).toBeCloseTo(5, 3)
    expect(out.get(at(30, 31))).toBeCloseTo(0, 3)
    // 벽에서 먼 칸은 건드리지 않음
    expect(out.has(at(30, 2))).toBe(false)
  })
  test('지도에 옹벽이 없는 자리의 급한 비탈은 나누지 않음', () => {
    const z = new Float32Array(W * H).map((_, i) => (i % W < 30 ? 5 : 0))
    const go = (drawn: number) => splitLevels({ W, H, cell: 2, z, road: new Uint8Array(W * H).fill(1), rr: 5, w: new Float32Array(W * H).fill(1), v: z.slice(), blend: 4, drawn: new Uint8Array(W * H).fill(drawn) })
    expect(go(1).size).toBeGreaterThan(0)
    expect(go(0).size).toBe(0)
  })
  test('벽이 끝나는 곳에서 한 칸 만에 확 바뀌지 않음', () => {
    const { out } = run(30)
    for (const c of [22, 28, 32]) for (let r = 12; r < 50; r++) {
      const [a, b] = [out.get(at(r, c)), out.get(at(r + 1, c))]
      if (typeof a === 'number' && typeof b === 'number') expect(Math.abs(a - b), `${r},${c}`).toBeLessThan(0.7)
    }
  })
})

describe('다리 밑길', () => {
  const deck = [box(-30, -10, 30, 10)]
  test('밑길에서 갈라진 길은 다리로 올라오는 길이 아님', () => {
    // 다리 앞뒤는 10m 높은 땅, 밑은 낮은 네거리. 지도는 위아래 길을 한 마디로 이어 둠
    const lines: XY[][] = [[[-100, 0], [0, 0]], [[0, 0], [100, 0]], [[0, -100], [0, 0]], [[0, 0], [0, 100]], [[0, 0], [40, -40]]]
    const { joins, under } = underPaths([deck], roadNet(lines), () => 8, (x, y) => (Math.abs(x) > 30 && Math.abs(y) < 15 ? 10 : 0), () => false)
    expect(under.length).toBeGreaterThan(0)
    expect(joins[0]!.map((j) => Math.round(Math.abs(j.x) / 10) * 10)).toEqual([30, 30])
  })
  test('지도가 다리에서 끊어 그린 밑 도로는 앞뒤 도로 폭으로 메움 (한쪽만 넓은 네거리는 좁은 쪽으로)', () => {
    const pts = Array.from({ length: 81 }, (_, i): XY => [0, i - 40])
    const wide = (half: (y: number) => number) => {
      const [p] = underStrips(deck, [{ pts, w: 7 }], [], (x, y) => Math.abs(y) > 10 && Math.abs(x) < half(y))
      const xs = p.outer.map(([x]) => x)
      return Math.max(...xs) - Math.min(...xs)
    }
    expect(wide(() => 15.5)).toBeGreaterThan(28)
    expect(wide(() => 15.5)).toBeLessThan(32)
    // 다리에 붙은 옆길(폭 6m)이 양옆으로 뻗어도 따라가지 않음
    expect(wide((y) => (Math.abs(y) < 16 ? 200 : 5.5))).toBeLessThan(14)
    expect(wide(() => 0)).toBeCloseTo(7, 1)
  })
  test('모형 가장자리에서 몇 cm 나간 차선도 상판 위', () => {
    const dk = { polys: [box(-30, -10, 220, 10)], bbox: [-30, -10, 220, 10] } as unknown as Deck
    expect(deckAt([dk], 220.05, 3)).toBe(dk)
    expect(deckAt([dk], 220.4, 3)).toBeNull()
  })
})

describe('고가 접속 경사로의 옆벽', () => {
  const deck = [box(-8, -100, 8, 100)]
  const wall = (pts: XY[], h: number | null = 3, top = true) => ({ pts, h, top })
  test('고가 끝에서 같은 방향으로 이어지는 옹벽만, 땅에 닿는 데까지', () => {
    for (const x of [-9, 9]) {
      const [l] = rampWalls(deck, [wall([[x, -112], [x, -88]])])
      expect(l[0][0]).toBeCloseTo(x, 3)
      // 3m 높이를 6%로 내려오면 50m, 여유 10m
      expect(l[1][1]).toBeLessThan(-150)
      expect(l[1][1]).toBeGreaterThan(-165)
    }
  })
  test('고가 옆을 나란히 따라가거나 옆구리에서 가로로 나가는 벽, 먼 벽, 낮은 벽, 아랫선은 아님', () => {
    const not: XY[][] = [[[12, -60], [12, 60]], [[9, 0], [60, 0]], [[60, -140], [60, -90]]]
    for (const w of not) expect(rampWalls(deck, [wall(w)])).toEqual([])
    expect(rampWalls(deck, [wall([[9, -112], [9, -88]], 0.6), wall([[9, -112], [9, -88]], 3, false), wall([[9, -112], [9, -88]], null)])).toEqual([])
  })
})

describe('모형 전체', () => {
  const spots = (z: (x: number, y: number) => number, skip: (x: number, y: number) => boolean = () => false) =>
    Array.from({ length: 169 }, (_, i) => ({ x: ((i % 13) - 6) * 45 + 3, y: (Math.floor(i / 13) - 6) * 45 + 4 })).filter((s) => !skip(s.x, s.y)).map((s) => ({ ...s, z: z(s.x, s.y) }))
  const model = async (n: NgiiData, more: Partial<DiagramData> = {}): Promise<SiteModel> => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    return buildSiteModel(modelDataOf({ ...d, centers: [], links: [], ...more, ngii: n } as DiagramData), 250, { grid: fineTerrain(n, CENTER, 270) })
  }
  const bridge = (p: Poly, name: string, deck: 'bridge' | 'overpass' = 'bridge') => ({ geom: poly(p), name, kind: deck === 'bridge' ? '도로교' : '고가차도', length: null, width: null, height: null, deck, river: '' })

  test('온라인 도로 선이 지도의 다리에서 비껴 있어도 다리가 하나 더 생기지 않음', async () => {
    const n = fakeNgii({ contours: [], spots: spots(() => 20) })
    n.water = [{ geom: poly(box(-300, 90, 300, 130)), kind: 'water' }]
    n.roads = [poly(box(-8, -300, 8, 92)), poly(box(-8, 128, 8, 300)), poly(box(-300, 70, 300, 82))]
    n.centers = [{ geom: line([0, -300], [0, 300]), width: 16, lanes: 4, name: '시험로' }]
    n.bridges = [bridge(box(-8, 86, 8, 134), '시험교')]
    const link = (dx: number) => ({ geom: line([dx, -300], [dx, 300]), id: 'a', name: '시험로', maxSpd: 60, roadType: '000', lanes: 2 })
    const count = async (links: DiagramData['links']) => (await model(n, { links })).decks.length
    expect(await count([])).toBe(1)
    expect(await count([link(9)])).toBe(1)
    expect(await count([link(-20)])).toBe(1)
  })

  test('중심선이 안 그려진 긴 고가: 밑을 가로지르는 길 위로 뜨고, 밑길은 땅에', async () => {
    const n = fakeNgii({ contours: [], spots: spots((_, y) => 20 + Math.max(0, Math.abs(y) - 90) * 0.06, (x) => Math.abs(x + 100) < 20) })
    n.roads = [poly(box(-107, -300, -93, -120)), poly(box(-107, 120, -93, 300)), poly(box(-300, -6, 300, 6)), poly(box(-300, 54, 300, 66))]
    n.centers = [line([-300, 0], [300, 0]), line([-300, 60], [300, 60]), line([-100, -300], [-100, -121]), line([-100, 121], [-100, 300])].map((geom) => ({ geom, width: 12, lanes: 2, name: '' }))
    n.bridges = [bridge(box(-107, -120, -93, 120), '시험고가', 'overpass')]
    const m = await model(n)
    const dk = m.decks.find((k) => k.kind === 'overpass')!
    for (const [y, room] of [[0, 5.5], [60, 3.5]]) {
      expect(dk.zTop(-100, y) - m.zAt(-100, y)).toBeGreaterThan(room)
      expect(Math.abs(m.zAt(-100, y) - m.zAt(-60, y))).toBeLessThan(0.6)
    }
    expect(Math.abs(dk.zTop(-100, 118) - m.zAt(-100, 124))).toBeLessThan(1.2)
  })

  test('고가 밑에서 짧게 토막 난 중심선이 있어도 고가 옆 땅이 솟지 않음', async () => {
    const n = fakeNgii({ contours: [], spots: spots(() => 20) })
    n.roads = [poly(box(-107, -300, -93, -120)), poly(box(-107, 120, -93, 300)), poly(box(-300, -106, 300, -94))]
    n.centers = [line([-300, -100], [-109, -100]), line([-109, -100], [-104, -100]), line([-104, -100], [-98, -100]), line([-98, -100], [300, -100]), line([-100, -300], [-100, 300])].map((geom) => ({ geom, width: 8, lanes: 2, name: '' }))
    n.bridges = [bridge(box(-107, -120, -93, 120), '시험고가', 'overpass')]
    const m = await model(n)
    for (const x of [-112, -90, -85]) expect(Math.abs(m.zAt(x, -100) - m.zAt(-40, -100)), String(x)).toBeLessThan(0.3)
  })

  test('골짜기를 건너는 고가: 끝의 네거리가 골짜기 바닥 쪽으로 끌려 내려가지 않음', async () => {
    const rows = [60, 72, 86, 98, 110, 122].flatMap((y) => [-y, y]).flatMap((y) => Array.from({ length: 40 }, (_, i) => ({ x: i * 15 - 293, y, z: Math.abs(y) < 90 ? 10 : 20 })))
    const n = fakeNgii({ contours: [], spots: [...spots((_, y) => (Math.abs(y) < 90 ? 10 : 20)), ...rows] })
    // 고가 끝 가까이에서 밑에 붙은 낮은 도로(10m 땅)와, 고가 끝의 네거리(20m 땅)
    n.roads = [poly(box(-107, -300, -93, -100)), poly(box(-107, 100, -93, 300)), poly(box(-300, 104, 300, 116)), poly(box(-125, 60, -75, 104))]
    n.centers = [line([-100, -300], [-100, 110]), line([-100, 110], [-100, 300]), line([-300, 110], [-100, 110]), line([-100, 110], [300, 110])].map((geom) => ({ geom, width: 12, lanes: 2, name: '' }))
    n.bridges = [bridge(box(-107, -100, -93, 100), '시험고가', 'overpass')]
    const m = await model(n)
    expect(Math.abs(m.zAt(-100, 112) - m.zAt(-100, 200))).toBeLessThan(0.6)
  })

  test('도로 위를 지나는 철교: 옆 도로 높이에 붙지 않고 떠서, 밑길을 파지 않음', async () => {
    const n = fakeNgii({ contours: [], spots: spots(() => 20) })
    n.roads = [poly(box(-300, -6, 300, 6)), poly(box(-86, -300, -76, 300))]
    n.centers = [line([-300, 0], [-81, 0]), line([-81, 0], [300, 0]), line([-81, -300], [-81, 0]), line([-81, 0], [-81, 300])].map((geom) => ({ geom, width: 10, lanes: 2, name: '' }))
    n.bridges = [{ ...bridge(box(-106, -280, -94, 280), '시험선'), kind: '철교' }]
    const m = await model(n)
    const dk = m.decks.find((k) => /철/.test(k.sub))!
    expect(dk.zTop(-100, 0) - dk.thick - m.zAt(-100, 0)).toBeGreaterThan(4)
    expect(Math.abs(m.zAt(-100, 0) - m.zAt(-150, 0))).toBeLessThan(0.3)
    for (const y of [-200, -100, 100, 200]) expect(Math.abs(dk.zTop(-100, y) - dk.zTop(-100, 0)), String(y)).toBeLessThan(6.1)
  })

  test('산을 뚫는 터널: 도로가 산을 타고 넘지 않고 입구가 둘', async () => {
    const hill = (x: number, y: number) => 20 + 40 * Math.max(0, 1 - Math.hypot(x, y - 120) / 110)
    const n = fakeNgii({ contours: [30, 40, 50].map((z) => ({ z, pts: Array.from({ length: 49 }, (_, i): XY => [Math.cos((i * Math.PI) / 24) * 110 * (1 - (z - 20) / 40), 120 + Math.sin((i * Math.PI) / 24) * 110 * (1 - (z - 20) / 40)]) })), spots: spots(hill) })
    n.roads = [poly(box(-300, 114, 300, 126))]
    n.centers = [{ geom: line([-300, 120], [300, 120]), width: 12, lanes: 2, name: '' }]
    n.tunnels = [{ geom: poly(box(-90, 114, 90, 126)), name: '시험터널', height: 5 }]
    const m = await model(n)
    expect(m.zAt(0, 120) - m.zAt(-200, 120)).toBeGreaterThan(25)
    const has = (p: Poly, x: number, y: number) => {
      let inn = false
      p.outer.forEach(([ax, ay], i) => {
        const [bx, by] = p.outer[(i + 1) % p.outer.length]
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inn = !inn
      })
      return inn
    }
    expect(m.roads.some((p) => has(p, 0, 120))).toBe(false)
    expect(m.roads.some((p) => has(p, -150, 120))).toBe(true)
    expect(m.wallFaces.filter((w) => /터널/.test(w.kind)).length).toBeGreaterThanOrEqual(2)
  })
})

// 다리 끝 (2026-12-23 사용자 그림 세 장: 다리와 옆길이 만나는 곳의 턱, 다리 밑에 늘어진 면·솟은 흙): 지어낸 다리로 봄.
import { describe, expect, test } from 'vitest'
import { belowAtFn, calmDeck, deckZFn, type Deck } from '../src/export/bridges'
import { abutments, deckJoints, hangsOff, insideShare, lidGround } from '../src/export/deckEnds'
import type { Poly, XY } from '../src/export/deckLevels'
import { groundZ } from '../src/export/samplers'
import { splitLanes } from '../src/export/underBridge'
import { bendGround, patchZ, settleGround } from '../src/export/wallGround'
import type { ModelTerrain } from '../src/export/siteModel'
import type { TerrainGrid } from '../src/lib/terrain'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as XY[], holes: [] })
const within = (b: Poly, x: number, y: number) => x > b.outer[0][0] && x < b.outer[2][0] && y > b.outer[0][1] && y < b.outer[2][1]

/** 남북으로 놓인 다리: x −6~6, y −40~40, 윗면 높이 10 */
const deck = (o: Partial<Deck> = {}): Deck => {
  const zTop = o.zTop ?? (() => 10)
  return {
    kind: 'bridge', sub: '도로교', name: '시험교', polys: [box(-6, -40, 6, 40)], c: [0, 0], u: [0, 1], v: [1, 0], L: 40, W: 6,
    zTop, zSpec: { t: 'idw', conn: [], wet: [] } as unknown as Deck['zSpec'], thick: 1.2, rail: 1, piers: [], railSegs: [], bbox: [-6, -40, 6, 40], ...o,
  }
}

const CELL = 5
/** 5m 칸 격자 (가운데가 0,0). z = 높이 함수 */
const gridOf = (z: (x: number, y: number) => number): TerrainGrid => {
  const n = 40
  const g = { nx: n, ny: n, x0: -100, y0: 100, cell: CELL, z: new Float32Array(n * n) } as TerrainGrid
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) g.z[r * n + c] = z(-100 + (c + 0.5) * CELL, 100 - (r + 0.5) * CELL)
  return g
}
const terrainOf = (g: TerrainGrid): ModelTerrain => ({ cols: g.nx, rows: g.ny, x0: g.x0 + CELL / 2, y0: g.y0 - CELL / 2, cell: CELL, z: g.z.slice() })

describe('이음점', () => {
  // 북쪽 끝으로 도로가 이어지고, 동쪽 옆에 나란한 길이 하나
  const north = box(-6, 40, 6, 90)
  const side = box(6, -40, 14, 40)
  const onRoad = (x: number, y: number) => within(north, x, y) || within(side, x, y)

  test('도로가 이어지는 끝에서만 — 나란한 옆길은 높이가 거의 같을 때만 (무진교 옆길이 상판 높이로 끌려 올라갔음)', () => {
    const at = (sideZ: number) => deckJoints(deck(), [deck()], (_x, y) => (y > 40 ? 9.6 : sideZ), onRoad)
    expect(at(9.2).length).toBeGreaterThan(3)
    expect(at(9.2).every((j) => j.y > 40)).toBe(true)
    expect(at(9.9).some((j) => j.x > 6)).toBe(true)
  })

  test('밑길과 그 옆 차로는 잇지 않고, 밑길 위를 지나는 네거리는 그대로 이음', () => {
    // 다리 북쪽 끝 6m 앞을 가로지르는 밑길 — 옆 차로(남쪽)까지면 다리 끝에 닿음
    const pts = Array.from({ length: 60 }, (_, i): XY => [i - 30, 46])
    const n = (d: Deck) => deckJoints(d, [d], () => 9.8, (x, y) => within(north, x, y)).length
    const wide = (h: number) => new Float32Array(60).fill(h)
    expect(n(deck())).toBeGreaterThan(3)
    expect(n(deck({ under: [{ pts, w: 4 }] }))).toBeGreaterThan(3)
    expect(n(deck({ under: [{ pts, w: 4, side: [wide(0), wide(6)] }] }))).toBe(0)
  })
})

describe('교대', () => {
  /** 다리 북쪽 끝에 높이 10인 도로, 상판 밑은 6까지 파인 5m 칸 땅 */
  const make = (road: (x: number, y: number) => boolean, rawZ: (x: number, y: number) => number) => {
    const dk = deck()
    const under = (x: number, y: number) => within(dk.polys[0], x, y)
    const raw = gridOf(rawZ)
    const sg = gridOf((x, y) => (under(x, y) ? Math.min(rawZ(x, y), 7) : rawZ(x, y)))
    const joints = new Map([[dk, deckJoints(dk, [dk], groundZ({ g: raw, X0: 0, Y0: 0, z0: 0 }), road)]])
    const lid = lidGround(sg, raw.z, sg.z.slice(), [dk], joints, 0, 0, 0)
    const now = groundZ({ g: sg, X0: 0, Y0: 0, z0: 0 })
    const runs = abutments([dk], joints, groundZ({ g: { ...sg, z: lid }, X0: 0, Y0: 0, z0: 0 }), now, CELL, road)
    const t = terrainOf(sg)
    const patch = runs.length ? bendGround(t, runs, settleGround(t, runs)) : null
    const bent = patch && patchZ(patch)
    const after = groundZ({ g: { ...sg, z: t.z }, X0: 0, Y0: 0, z0: 0 })
    return { runs, now, at: (x: number, y: number) => bent?.(x, y) ?? after(x, y) }
  }

  test('5m 칸에서도 상판 바로 밖 도로가 꺼지지 않고, 안쪽은 파낸 바닥 그대로', () => {
    const { runs, now, at } = make((x, y) => within(box(-6, 40, 6, 90), x, y), (_x, y) => (y > 30 ? 9.9 : 7))
    expect(runs.length).toBeGreaterThan(0)
    // 고치기 전: 파낸 칸에 끌려 40cm 넘게 꺼져 있었음
    expect(10 - now(0, 40.3)).toBeGreaterThan(0.4)
    for (const x of [-4, -2, 0, 2, 4]) {
      expect(Math.abs(at(x, 40.3) - 9.9), `바로 밖 x ${x}`).toBeLessThan(0.15)
    }
    for (const x of [-2, 0, 2]) expect(at(x, 35), `상판 밑 x ${x}`).toBeLessThan(7.6)
  })

  test('끝 변의 모서리 옆이 낮은 길이어도 다리로 이어지는 도로에 구멍이 나지 않음 (무진교 경사로)', () => {
    // 도로 바로 동쪽(x > 6)은 6까지 낮은 옆길
    const { at } = make((x, y) => within(box(-6, 40, 6, 90), x, y), (x, y) => (x > 6 ? 6 : y > 30 ? 9.9 : 7))
    for (const x of [0, 2, 4, 5, 5.7]) expect(at(x, 40.1), `끝 변 x ${x}`).toBeGreaterThan(9.4)
  })

  test('길이 닿지 않는 옆 변에는 세우지 않음 — 강가 비탈이 텐트처럼 솟지 않게', () => {
    const { runs } = make((x, y) => within(box(-6, 40, 6, 90), x, y), (_x, y) => (y > 30 ? 9.9 : 7))
    for (const w of runs) for (const [x, y] of w.top) expect(y > 39 || Math.abs(x) < 5.5, `${x},${y}`).toBe(true)
  })

  test('다리로 이어지지 않는 낮은 옆길은 끌어 올리지 않음', () => {
    // 상판 밑 원래 땅(접속부 흙)은 9까지 높지만 옆길은 7
    const { at } = make((x, y) => within(box(6, -40, 20, 40), x, y), (x) => (Math.abs(x) < 6 ? 9 : 7))
    for (const y of [-20, 0, 20]) for (const x of [6.5, 8, 11]) expect(at(x, y), `${x},${y}`).toBeLessThan(7.5)
  })
})

describe('상판 윗면 고르기', () => {
  const polys = [box(-10, -40, 10, 40)]
  const bbox: [number, number, number, number] = [-10, -40, 10, 40]
  /** 격자로 준 높이 */
  const spec = (z: (x: number, y: number) => number) => {
    const [W, H, cell] = [30, 90, 1]
    const a = new Float32Array(W * H)
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) a[r * W + c] = z(-15 + c + 0.5, -45 + r + 0.5)
    return { t: 'grid' as const, x0: -15, y0: -45, cell, W, H, z: a }
  }
  const flat = () => 0

  test('5m 간격의 울퉁불퉁함은 펴고 고른 경사는 그대로 (교통섬이 상판에 뚫렸음)', () => {
    const z = deckZFn(calmDeck(spec((x, y) => 10 + 0.03 * y + 0.2 * Math.sin((2 * Math.PI * x) / 5) * Math.sin((2 * Math.PI * y) / 5)), polys, bbox, flat), flat)
    for (let y = -36; y <= 36; y += 3) for (const x of [-8, -4, 0, 4, 8]) expect(Math.abs(z(x, y) - (10 + 0.03 * y)), `${x},${y}`).toBeLessThan(0.05)
  })

  test('이미 매끈하면 손대지 않고, 물 위 여유는 지킴', () => {
    const s = spec((_x, y) => 10 + 0.02 * y)
    expect(calmDeck(s, polys, bbox, flat)).toBe(s)
    const bump = spec((x, y) => 10 + Math.max(0, 0.6 - 0.08 * Math.hypot(x, y)))
    const z = deckZFn(calmDeck(bump, polys, bbox, flat, [{ x: 0, y: 0, z: 10.6 }]), flat)
    expect(z(0, 0)).toBeGreaterThan(10.5)
  })
})

describe('상판 가장자리에 걸친 면', () => {
  const dk = deck()

  test('상판 밖으로 조금 삐져나온 조각만 버림 (보도 면이 밑길까지 천처럼 늘어졌음)', () => {
    const low = () => 6
    expect(hangsOff(box(5.9, 0, 7.5, 6), [dk], low)).toBe(true)
    // 몇 cm 폭의 실 조각
    expect(hangsOff(box(6, 0, 6.03, 4), [dk], low)).toBe(true)
    // 멀리 이어지는 길, 상판과 같은 높이의 땅 위에 있는 것은 남김
    expect(hangsOff(box(5.9, 0, 30, 6), [dk], low)).toBe(false)
    expect(hangsOff(box(5.9, 0, 7.5, 6), [dk], () => 9.8)).toBe(false)
  })

  test('겹친 몫', () => {
    expect(insideShare(box(0, 0, 12, 10), dk.polys)).toBeCloseTo(0.5, 1)
    expect(insideShare(box(20, 0, 30, 10), dk.polys)).toBe(0)
  })

  test('다리 밑 횡단보도는 통째로 땅에 — 반은 상판, 반은 땅에 붙지 않음 (무진교)', () => {
    const at = belowAtFn([dk], () => 3, [box(0, -5, 12, 5)])
    expect([at(2, 0), at(10, 0)]).toEqual([3, 3])
    // 자리 밖의 상판 위는 그대로 상판
    expect(at(2, 20)).toBe(10)
  })
})

describe('밑길 옆 차로', () => {
  // 밑길: 남→북으로 다리(y 0~20) 밑을 지남, 폭 7. 서쪽 4.5~8.5m에 섬 하나 건너 다른 차로
  const pts = Array.from({ length: 81 }, (_, i): XY => [0, i - 30])
  const lid = (_x: number, y: number) => (y >= 0 && y <= 20 ? 10 : null)
  const lane = (x: number, y: number) => y < 0 && ((x > -8.5 && x < -4.5) || Math.abs(x) < 3.5)
  /** 다리 남쪽 끝 바로 앞의 [왼쪽(서), 오른쪽] 반 폭 */
  const at = (z: (x: number, y: number) => number, road = lane, walk = (_x: number, _y: number) => false) => splitLanes(pts, 3.5, lid, z, road, walk).map((w) => w[25])

  test('상판보다 훨씬 낮게 닿는 차로는 밑길과 같이', () => {
    expect(at(() => 7.5)).toEqual([8, 0])
  })

  test('높이가 상판과 비슷해도 인도로 막혀 있으면 밑으로 들어가는 길 (1:5,000 제2광천교)', () => {
    expect(at(() => 9.7)).toEqual([0, 0])
    expect(at(() => 9.7, lane, (_x, y) => y >= 0 && y < 3)).toEqual([8, 0])
  })

  test('다리 앞을 가로지르는 길·둑 너머의 길은 아님', () => {
    expect(at(() => 7.5, (x, y) => y < 0 && (y > -7 || Math.abs(x) < 3.5))).toEqual([0, 0])
    expect(at((x) => (x < -3.5 && x > -4.5 ? 9.5 : 7.5))).toEqual([0, 0])
    // 밑길보다 한 층 위의 길 (다리 앞 네거리가 꺼졌음)
    expect(at((x) => (x < -3.5 ? 9.7 : 5), lane, (_x, y) => y >= 0 && y < 3)).toEqual([0, 0])
  })
})

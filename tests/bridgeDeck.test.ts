// 다리 상판 높이에 상판 위 표고점 쓰기 (2026-12-13 사용자 결정, 고라니 #2).
// 시험 자료는 모두 지어낸 가짜 다리·땅 — 국토지리정보원 자료 아님.
import { describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { buildDecks, dropSpikes, type DeckOpts, type DeckSrc } from '../src/export/bridges'
import { buildSiteModel, modelDataOf } from '../src/export/siteModel'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll, type XY } from './fixtures/fakeTerrain'

type P = [number, number]
const poly = (pts: P[]) => ({ outer: pts, holes: [] })
const bridge = (pts: P[], name = '가짜교'): DeckSrc => ({ polys: [poly(pts)], name, kind: '도로교', deck: 'bridge', length: null, height: null })

// 가짜 골짜기: 다리 밑(|x| < 60)은 2m, 양쪽 둑은 10m. 다리(x −100~100, 폭 12m) 양 끝 너머로 도로
const zAt = (x: number) => (Math.abs(x) < 60 ? 2 : 10)
const Z = (x: number, _y: number) => zAt(x)
const straight = bridge([
  [-100, -6],
  [100, -6],
  [100, 6],
  [-100, 6],
])
const onRoad = (x: number, y: number) => Math.abs(y) <= 6 && Math.abs(x) >= 100 && Math.abs(x) < 300
const base: DeckOpts = { onRoad }

describe('다리 상판 높이 — 상판 위 표고점', () => {
  test('상판 위 표고점 → 상판 높이 (끝은 이어지는 도로, 가운데는 표고점, 그 사이는 곧게)', () => {
    const [dk] = buildDecks([straight], Z, { ...base, spots: [{ x: 0, y: 0, z: 14 }] })
    expect(dk.zTop(0, 0)).toBeCloseTo(14, 1)
    // 끝(도로 10m, 끝 밖 3m)에서 표고점까지 곧게: x=50이면 14 − 4 × 50/103
    expect(dk.zTop(50, 0)).toBeCloseTo(14 - (4 * 50) / 103, 1)
    expect(dk.zTop(-50, 3)).toBeCloseTo(14 - (4 * 50) / 103, 1)
    // 상판 끝(x=100)과 바로 밖 도로(10m)는 같은 경사로 이어짐 — 끊기지 않음
    expect(Math.abs(dk.zTop(100, 0) - 10)).toBeLessThan(0.15)
    expect(dk.zNote).toMatch(/^실측: 상판 위 표고점 1개/)
  })

  test('표고점이 없거나 상판 밖이면 예전 어림 그대로', () => {
    const [none] = buildDecks([straight], Z, base)
    const [outside] = buildDecks([straight], Z, { ...base, spots: [{ x: 0, y: 40, z: 30 }] })
    expect(none.zSpec.t).toBe('idw')
    expect(outside.zSpec).toEqual(none.zSpec)
    for (const x of [-90, -30, 0, 45, 99]) expect(outside.zTop(x, 1)).toBe(none.zTop(x, 1))
    // 예전 방식(이어지는 도로 높이를 거리로 섞음)의 값 — 바꾸기 전 코드로 잰 것
    expect(none.zTop(0, 0)).toBeCloseTo(10, 5)
    expect(none.zNote).toMatch(/^어림/)
  })

  test('튀는 값 거르기: 이웃과 경사 8% 넘는 점·땅보다 낮은 점은 빼고 근거에 적음', () => {
    const spots = [
      { x: -40, y: 0, z: 12.4 },
      { x: 0, y: 0, z: 14 },
      { x: 40, y: 0, z: 12.4 },
      { x: 20, y: 2, z: 22 }, // 이웃보다 8m 높음 (경사 40%)
      { x: 70, y: -2, z: 8 }, // 둑 위 땅(10m)보다 낮음
    ]
    const [dk] = buildDecks([straight], Z, { ...base, spots, z0: 0 })
    expect(dk.zTop(20, 0)).toBeCloseTo(13.2, 1)
    expect(dk.zTop(70, 0)).toBeGreaterThan(10)
    expect(dk.zNote).toMatch(/상판 위 표고점 3개/)
    expect(dk.zNote).toMatch(/표고점 22m 이웃과 경사 \d+%/)
    expect(dk.zNote).toMatch(/표고점 8m 땅보다 낮음/)
  })

  test('튀는 값 거르기: 붙어 있는 틀린 점 묶음(다리 밑 도로)도 뺌', () => {
    const line = Array.from({ length: 101 }, (_, i) => -100 + i * 2).map((x) => ({ x, y: 0, z: Math.abs(x) <= 5 ? 2 : 10 + 0.02 * x }))
    const { keep, dropped } = dropSpikes(line, [], (a, b) => Math.abs(a.x - b.x))
    expect(dropped.map((d) => d.p.x).sort((a, b) => a - b)).toEqual([-4, -2, 0, 2, 4])
    expect(keep.length).toBe(96)
  })

  test('정밀도로지도 먼저: 10m 안에 노면 높이가 있으면 표고점은 안 씀 (다리 위 한 층 점도 씀)', () => {
    const [dk] = buildDecks([straight], Z, { ...base, hd: [{ x: 0, y: 0, z: 15 }], hdDeck: [{ x: -60, y: 0, z: 13 }], spots: [{ x: 4, y: 0, z: 12 }, { x: 60, y: 0, z: 13 }] })
    expect(dk.zTop(0, 0)).toBeCloseTo(15, 1)
    expect(dk.zTop(60, 0)).toBeCloseTo(13, 1)
    expect(dk.zTop(-60, 0)).toBeCloseTo(13, 1)
    expect(dk.zNote).toMatch(/^실측: 정밀도로지도 노면 2점 · 상판 위 표고점 1개/)
  })

  test('비스듬한 다리도 끝 변 어디서나 도로와 맞물림', () => {
    // 끝 변이 다리 방향과 약 68° (30m 비켜남)
    const skew = bridge([
      [-100, -6],
      [70, -6],
      [100, 6],
      [-70, 6],
    ])
    const road = (x: number, y: number) => Math.abs(y) <= 12 && Math.abs(x) < 300 && (x > 85 + 2.5 * y || x < -85 + 2.5 * y)
    const [dk] = buildDecks([skew], Z, { onRoad: road, spots: [{ x: 0, y: 0, z: 14 }] })
    expect(dk.zTop(0, 0)).toBeCloseTo(14, 1)
    // 끝 변 1m 안쪽 (도로 10m)
    for (const y of [-5, 0, 5]) {
      expect(Math.abs(dk.zTop(85 + 2.5 * y - 1, y) - 10)).toBeLessThan(0.3)
      expect(Math.abs(dk.zTop(-85 + 2.5 * y + 1, y) - 10)).toBeLessThan(0.3)
    }
  })
})

describe('고가 상판 높이 — 상판 위 표고점', () => {
  const over: DeckSrc = { polys: [poly([[-150, -5], [150, -5], [150, 5], [-150, 5]])], name: '가짜고가', kind: '고가차도', deck: 'overpass', length: null, height: null }
  const flat = () => 0

  test('표고점이 없으면 가지 끝에서 6%로 땅 위 6.4m까지 (예전 그대로)', () => {
    const [dk] = buildDecks([over], flat, {})
    expect(dk.zSpec.t).toBe('ramp')
    expect(dk.zTop(0, 0)).toBeCloseTo(6.4, 1)
    expect(dk.zNote).toMatch(/^어림/)
  })

  test('오른 높이를 표고점에 맞추고, 가운데인데 땅 높이인 점(밑 도로)은 뺌', () => {
    const [dk] = buildDecks([over], flat, { spots: [{ x: 0, y: 0, z: 9 }, { x: 60, y: 2, z: 1 }], z0: 0 })
    expect(dk.zTop(0, 0)).toBeCloseTo(9, 1)
    // 밑 도로 점 자리도 상판은 높게
    expect(dk.zTop(60, 0)).toBeGreaterThan(5)
    // 가지 끝은 땅에서 시작, 경사는 8%를 넘지 않음
    expect(dk.zTop(-149, 0)).toBeLessThan(0.5)
    for (let x = -148; x < 0; x += 4) expect(Math.abs(dk.zTop(x + 4, 0) - dk.zTop(x, 0)) / 4).toBeLessThanOrEqual(0.081)
    expect(dk.zNote).toMatch(/^실측: 상판 위 표고점 1개/)
    expect(dk.zNote).toMatch(/표고점 1m 고가 가운데인데 땅 높이\(밑 도로\)/)
  })
})

describe('모형에 이어짐', () => {
  test('수치지도 상판 위 표고점이 모형 다리 높이로 (땅 만들기에서는 그대로 뺌)', async () => {
    const rect = (x0: number, y0: number, x1: number, y1: number) => ({ type: 'Polygon' as const, coordinates: [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]] })
    const make = (spotZ: number | null) => {
      const d = buildDiagramData(fakeSiteProject()) as DiagramData
      const n = fakeNgii({ contours: [10, 20, 30, 40].map((z, i) => ({ pts: circle(220 - i * 50).map(([x, y]): XY => [x + 60, y + 80]), z })), spots: spotZ === null ? [] : [{ x: 30, y: -50, z: spotZ }] })
      n.roads = [rect(24, -300, 36, 300)]
      n.water = [
        { geom: rect(-300, -60, 300, -40), kind: 'water' },
        { geom: rect(-300, -75, 300, -25), kind: 'bank' },
      ]
      n.bridges = [{ geom: rect(24, -80, 36, -20), name: '시험교', kind: '도로교', length: 60, width: 12, height: null, deck: 'bridge', river: '시험천' }]
      return { ...d, ngii: n }
    }
    const d0 = make(null)
    const g0 = fineTerrain(d0.ngii!, CENTER, 270)
    const m0 = await buildSiteModel(modelDataOf(d0), 250, { grid: g0 })
    const dk0 = m0.decks.find((k) => k.name === '시험교')!
    const z0 = m0.origin.elev ?? 0
    const spotZ = Math.round((dk0.zTop(30, -50) + z0 + 1.5) * 10) / 10
    const d1 = make(spotZ)
    const g1 = fineTerrain(d1.ngii!, CENTER, 270)
    const m1 = await buildSiteModel(modelDataOf(d1), 250, { grid: g1 })
    const dk1 = m1.decks.find((k) => k.name === '시험교')!
    // 표고점은 다리 위라 땅에서 빠짐 → 땅은 같음
    expect(m1.zAt(0, 120)).toBe(m0.zAt(0, 120))
    expect(dk0.zNote).toMatch(/^어림/)
    expect(dk1.zNote).toMatch(/^실측: 상판 위 표고점 1개/)
    // 모형의 다리 중심 좌표는 대지 중심 기준이라 경위도로 넣은 표고점 자리 근처에서 높이를 봄
    let best = Infinity
    for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) best = Math.min(best, Math.abs(dk1.zTop(30 + dx, -50 + dy) + (m1.origin.elev ?? 0) - spotZ))
    expect(best).toBeLessThan(0.1)
  })
})

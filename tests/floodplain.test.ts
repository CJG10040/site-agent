// 정밀 지도 없이 만든 모형의 하천 (2026-12-23 사용자 화면: 강과 동네를 가로지르는 긴 기둥 줄무늬).
// 하천 구역 안 산책로가 모두 다리가 되고, 합쳐진 다리의 기둥이 전체 폭만큼 길었음 — export/floodplain, export/bridges
import { expect, test } from 'vitest'
import { buildDiagramData } from '../src/diagrams/data'
import { inPoly } from '../src/export/bridges'
import { splitZone } from '../src/export/floodplain'
import { buildSiteModel, modelDataOf, ringArea, type Poly, type XY } from '../src/export/siteModel'
import type { CollectedLayer } from '../src/model/types'
import { fakeSiteProject } from './fixtures/fakeSite'
import { abs, ll } from './fixtures/fakeTerrain'

const rect = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const has = (ps: Poly[], x: number, y: number) => ps.some((p) => inPoly([x, y], p))
const size = (ps: Poly[]) => ps.reduce((s, p) => s + Math.abs(ringArea(p.outer)) - p.holes.reduce((t, h) => t + Math.abs(ringArea(h)), 0), 0)
/** 동서로 흐르는 폭 100m 하천 구역 */
const zone = [rect(-500, -50, 500, 50)]

test('강을 따라 난 길과 가까운 둑 사이는 둔치, 나머지는 물', () => {
  const { water, banks } = splitZone(zone, [{ pts: [[-600, -30], [600, -30]], w: 4 }])
  expect(has(banks, 0, -40)).toBe(true)
  expect(has(banks, 0, -30)).toBe(true)
  expect(has(water, 0, 0)).toBe(true)
  expect(has(water, 0, 40)).toBe(true)
  // 빠지거나 겹치는 땅 없이 구역을 둘로 나눔
  expect(size(water) + size(banks)).toBeCloseTo(100_000, -3)
  // 길(−30) + 폭 절반 2 + 여유 2 = −26까지 약 24m가 둔치
  expect(size(banks) / 1000).toBeGreaterThan(20)
  expect(size(banks) / 1000).toBeLessThan(27)
})

test('건너는 다리는 비스듬해도 둔치를 만들지 않음', () => {
  for (const pts of [[[0, -200], [0, 200]], [[-60, -120], [60, 120]], [[-250, -100], [250, 100]]] as XY[][]) {
    const { water, banks } = splitZone(zone, [{ pts, w: 20 }])
    expect(banks).toEqual([])
    expect(water).toBe(zone)
  }
})

test('양쪽 산책로가 있으면 가운데만 물, 다리가 있어도 물이 끊기지 않음', () => {
  const { water } = splitZone(zone, [
    { pts: [[-600, -30], [600, -30]], w: 4 },
    { pts: [[-600, 35], [600, 35]], w: 4 },
    { pts: [[100, -200], [100, 200]], w: 20 },
  ])
  expect(water.length).toBe(1)
  for (const x of [-400, 0, 100, 400]) expect(has(water, x, 0)).toBe(true)
  expect(has(water, 0, 45)).toBe(false)
  expect(has(water, 0, -45)).toBe(false)
})

test('샛강 어귀를 지나는 산책로는 샛강을 막지 않음', () => {
  // 남쪽에서 폭 40m 샛강이 들어옴
  const y: Poly = { outer: [[-500, -50], [80, -50], [80, -300], [120, -300], [120, -50], [500, -50], [500, 50], [-500, 50]], holes: [] }
  const { water, banks } = splitZone([y], [{ pts: [[-600, -30], [600, -30]], w: 4 }])
  expect(has(water, 100, -150)).toBe(true)
  expect(has(water, 100, -40)).toBe(true)
  expect(has(banks, -100, -40)).toBe(true)
})

test('정밀 지도 없는 모형: 산책로는 다리가 아니고, 다리 기둥이 상판보다 길지 않음', async () => {
  const p = fakeSiteProject()
  const geo = (pts: XY[]) => pts.map(([x, y]) => ll(x, y))
  const add = (id: string, features: { geometry: unknown; properties: Record<string, unknown> }[]) => {
    const old = p.collected[id]
    p.collected[id] = {
      dataset_id: id,
      retrieved_at: '2026-12-01T00:00:00Z',
      features: [...(old?.features ?? []), ...features.map((f) => ({ type: 'Feature' as const, geometry: f.geometry as CollectedLayer['features'][number]['geometry'], properties: f.properties }))],
    }
  }
  // 대지 남쪽을 동서로 흐르는 하천 구역 (둑에서 둑까지 110m) — 남북 도로(폭 12m)가 건너고, 양쪽 산책로와 둑길이 안에 있음
  add('LT_C_UPISUQ156', [{ geometry: { type: 'Polygon', coordinates: [geo([[-300, -230], [300, -230], [300, -120], [-300, -120], [-300, -230]])] }, properties: { dgm_nm: '시험천', scl_nam: '하천' } }])
  add(
    'LT_L_N3A0020000',
    [-225, -205, -145, -125].map((y) => ({ geometry: { type: 'LineString', coordinates: geo([[-300, y], [300, y]]) }, properties: { rvwd: 4, rdln: 1, onsd: 'ITH001' } })),
  )
  // 바닥 15m, 둑 바깥 20m인 10m 칸 땅
  const [x0, y0] = abs(-400, 400)
  const cell = 10
  const n = 80
  const z = new Float32Array(n * n)
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const y = 400 - (r + 0.5) * cell
      z[r * n + c] = y > -230 && y < -120 ? 15 : 20
    }
  const m = await buildSiteModel(modelDataOf(buildDiagramData(p)!), 300, { grid: { x0, y0, cell, nx: n, ny: n, z, source: 'mapterhorn', version: null } })
  const bridges = m.decks.filter((d) => d.kind === 'bridge')
  // 남북 도로 다리 하나 (예전엔 산책로·둑길까지 한 덩어리)
  expect(bridges.length).toBe(1)
  expect(bridges[0].W * 2).toBeLessThan(20)
  expect(bridges[0].piers.length).toBeGreaterThan(0)
  for (const q of bridges.flatMap((b) => b.piers)) expect(q.half * 2).toBeLessThan(13)
  expect(m.banks.length).toBeGreaterThan(0)
})

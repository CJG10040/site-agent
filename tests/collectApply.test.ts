// 수집 뒤 자료 정리 (2026-12-13 남은 화면 멈춤): 무거운 계산을 조각조각 미리 하고(prepareCollection) 마지막 반영을 가볍게 해도
// 예전처럼 한 번에 한 것(applyCollection 안에서 도판 자료를 만듦)과 카드·출처·도판 자료가 같은지.
// 그리고 대지 가까운 차도를 찾을 때 상자로 먼저 거르는 것이 결과를 바꾸지 않는지.
import { describe, expect, test } from 'vitest'
import { buildDiagramData } from '../src/diagrams/data'
import { clearDiagramDataCache } from '../src/diagrams/dataCache'
import { siteBoundary, type Areal } from '../src/lib/geo'
import { applyCollection, lineTouchesBox, nearBox } from '../src/model/applyCollection'
import { prepareCollection } from '../src/model/prepareCollection'
import { createProject } from '../src/model/project'
import type { Project } from '../src/model/types'
import { applyUpdate } from '../src/model/useProject'
import type { CollectOutcome, LayerOutcome } from '../src/sources/collect'
import { ALL_LAYERS } from '../src/sources/vworldLayers'
import { fakeSiteProject } from './fixtures/fakeSite'
import { ll } from './fixtures/fakeTerrain'

const AT = '2026-12-01T00:00:00Z'

/** 가짜 대지의 원자료를 '방금 받은 수집 결과' 모양으로 + 대지 옆·먼 곳 차도(표준노드링크) */
function fakeOutcome(src: Project): CollectOutcome {
  const layers: LayerOutcome[] = Object.entries(src.collected)
    .map(([id, c]) => ({ id, c, layer: ALL_LAYERS.find((l) => l.id === id) }))
    .filter((x) => x.layer)
    .map(({ c, layer }) => ({ layer: layer!, state: 'ok', features: c.features, total: c.features.length, truncated: false, url: '', error: null, retrievedAt: AT, scopeLabel: '반경 300m' }))
  const link = (name: string, pts: [number, number][]) => ({ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) }, properties: { road_name: name, max_spd: '50' } })
  layers.push({
    layer: ALL_LAYERS.find((l) => l.id === 'LT_L_MOCTLINK')!,
    state: 'ok',
    features: [link('대지옆로', [[-300, 25], [300, 25]]), link('비스듬로', [[-60, 80], [40, -10]]), link('먼길로', [[-300, 200], [300, 220]]), link('먼세로', [[250, -300], [260, 300]])],
    total: 4,
    truncated: false,
    url: '',
    error: null,
    retrievedAt: AT,
    scopeLabel: '반경 300m',
  })
  return { radiusM: 300, center: ll(0, 0), address: { road: '시험로 1' }, addressError: null, addressAt: AT, layers, selection: ['zoning', 'buildings', 'roads'], finishedAt: AT }
}

function freshProject(): { p: Project; o: CollectOutcome; boundary: Areal } {
  const src = fakeSiteProject()
  const p = createProject()
  p.id = 'apply-test'
  p.site = structuredClone(src.site)
  return { p, o: fakeOutcome(src), boundary: siteBoundary(p.site)! }
}

// 시간이 들어간 칸은 빼고 비교
const view = (p: Project) => ({
  cards: p.cards.map((c) => [c.id, c.auto_key, c.type, c.text, c.related_source_ids]),
  sources: p.sources.map((s) => ({ ...s, retrieved_at: s.reliability === 'computed' ? '' : s.retrieved_at })),
  collected: Object.keys(p.collected),
})

describe('수집 뒤 자료 정리', () => {
  test('미리 조각조각 계산하고 반영해도 한 번에 한 것과 카드·출처·도판 자료가 같음', async () => {
    clearDiagramDataCache()
    const a = freshProject()
    const once = applyUpdate(a.p, (d) => applyCollection(d, a.o, a.boundary, []))
    const b = freshProject()
    let pauses = 0
    const moveData = await prepareCollection(b.p, b.o, b.boundary, [], async () => {
      pauses++
    })
    expect(moveData).not.toBeNull()
    expect(pauses).toBeGreaterThanOrEqual(2)
    const split = applyUpdate(b.p, (d) => applyCollection(d, b.o, b.boundary, [], { moveData }))
    expect(view(split)).toEqual(view(once))
    // 가로 위요감 카드가 실제로 만들어졌는지 (미리 한 계산을 씀)
    expect(split.cards.some((c) => c.auto_key === 'enclosure')).toBe(true)
    expect(JSON.stringify(buildDiagramData(split))).toBe(JSON.stringify(buildDiagramData(once)))
  })

  test('대지 가까운 차도: 옆길·비스듬한 길은 넣고 먼 길은 뺌', () => {
    const { p, o, boundary } = freshProject()
    applyCollection(p, o, boundary, [])
    const text = p.cards.find((c) => c.auto_key === 'road-adjacent')!.text
    expect(text).toContain('대지옆로')
    expect(text).toContain('비스듬로')
    expect(text).not.toContain('먼길로')
    expect(text).not.toContain('먼세로')
  })

  test('상자 거르기: 20m 안을 지나는 선은 상자에 닿음', () => {
    const site = siteBoundary(fakeSiteProject().site)!
    const box = nearBox(site, 30)!
    const line = (pts: [number, number][]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
    // 대지(가로 ±20m, 세로 ±15m) 가장자리에서 19m 떨어진 선들 — 네 방향 모두
    expect(lineTouchesBox(line([[-100, 34], [100, 34]]), box)).toBe(true)
    expect(lineTouchesBox(line([[-100, -34], [100, -34]]), box)).toBe(true)
    expect(lineTouchesBox(line([[39, -100], [39, 100]]), box)).toBe(true)
    expect(lineTouchesBox(line([[-39, -100], [-39, 100]]), box)).toBe(true)
    // 상자를 가로지르기만 하는 선(꼭짓점은 모두 밖)도 닿음
    expect(lineTouchesBox(line([[-500, 0], [500, 0]]), box)).toBe(true)
    // 먼 선은 안 닿음
    expect(lineTouchesBox(line([[-100, 80], [100, 80]]), box)).toBe(false)
  })
})

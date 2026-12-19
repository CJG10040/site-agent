// 바꾼 건물을 앞 분석이 따라가게 (2026-12-19): 주변 건물을 더하거나 빼면
// ⑤ 주변 건물 카드가 다시 세지고, 환경 계산에 넘기는 건물이 바뀌고, 옛 환경 계산은 '아직 반영 안 됨'으로 잡히고,
// 그 카드에 기대는 학생 카드(⑧)에는 표시만 뜬다. 지어낸 가짜 대지만 씀.
import { describe, expect, test } from 'vitest'
import { buildDiagramData } from '../src/diagrams/data'
import { clearDiagramDataCache } from '../src/diagrams/dataCache'
import { siteBoundary } from '../src/lib/geo'
import { applyCollection } from '../src/model/applyCollection'
import { changedDeps } from '../src/model/cards'
import { ENV_KEY, envNeeds, storeDesignEnv } from '../src/model/designs'
import { buildingEditSig } from '../src/model/edits'
import { createProject, makeCard } from '../src/model/project'
import type { AddEdit, DesignScheme, HideEdit, Project } from '../src/model/types'
import { applyUpdate } from '../src/model/useProject'
import type { CollectOutcome, LayerOutcome } from '../src/sources/collect'
import type { EnvResult } from '../src/sources/env'
import { ALL_LAYERS } from '../src/sources/vworldLayers'
import { fakeSiteProject } from './fixtures/fakeSite'
import { ll } from './fixtures/fakeTerrain'

const AT = '2026-12-01T00:00:00Z'

function collected(): Project {
  const src = fakeSiteProject()
  const layers: LayerOutcome[] = Object.entries(src.collected)
    .map(([id, c]) => ({ id, c, layer: ALL_LAYERS.find((l) => l.id === id) }))
    .filter((x) => x.layer)
    .map(({ c, layer }) => ({ layer: layer!, state: 'ok', features: c.features, total: c.features.length, truncated: false, url: '', error: null, retrievedAt: AT, scopeLabel: '반경 300m' }))
  const o: CollectOutcome = { radiusM: 300, center: ll(0, 0), address: { road: '시험로 1' }, addressError: null, addressAt: AT, layers, selection: ['buildings'], finishedAt: AT }
  const p = createProject()
  p.id = 'edits-follow'
  p.site = structuredClone(src.site)
  return applyUpdate(p, (d) => applyCollection(d, o, siteBoundary(d.site)!, []))
}

const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]
// 건물1(서쪽 2층 단독주택, 가운데 -105,55)을 빼고, 북쪽에 30층 업무 건물을 더함
const HIDE: HideEdit = { id: 'h1', layer: 'building', lon: ll(-105, 55)[0], lat: ll(-105, 55)[1], name: '건물1', desc: '건물 · 건물1', reason: '헐림', createdAt: '2026-12-19T01:00:00Z' }
const ADD: AddEdit = { id: 'a1', ring: rect(-20, 100, 20, 130), floors: 30, use: '14000', name: '새 업무동', reason: '신축', source: 'map', createdAt: '2026-12-19T01:00:00Z' }
const withEdits = (p: Project) => applyUpdate(p, (d) => void (d.edits = { hides: [HIDE], labels: [], adds: [ADD] }))
const text = (p: Project, key: string) => p.cards.find((c) => c.auto_key === key)?.text ?? ''

describe('더하거나 뺀 건물 → ⑤ 주변 건물 카드', () => {
  test('수집만 하면 반경 안 11동, 고친 표시 없음', () => {
    const p = collected()
    expect(text(p, 'bldg-count')).toBe('반경 300m 안에 건물 11동이 있다.')
    expect(text(p, 'bldg-floors')).toContain('가장 높은 건물은 지상 20층')
  })

  test('하나 빼고 하나 더하면 다시 세고 한 줄로 밝힘 — 예전 프로젝트 물건은 그대로', () => {
    const before = collected()
    const beforeCards = JSON.stringify(before.cards)
    const after = withEdits(before)
    expect(text(after, 'bldg-count')).toBe('반경 300m 안에 건물 11동이 있다 (학생이 더한 1동·뺀 1동 반영).')
    expect(text(after, 'bldg-floors')).toContain('가장 높은 건물은 지상 30층')
    expect(text(after, 'bldg-floors')).toMatch(/중앙값 [\d.]+층 · 학생이 더한 1동·뺀 1동 반영\)\.$/)
    // 사용승인 연도: 더한 건물은 연도 모름, 뺀 건물(1985)은 빠짐 → 11동 중 10동
    expect(text(after, 'bldg-age')).toContain('확인되는 10동')
    // 바뀐 글은 예전 글을 history에 남김
    expect(after.cards.find((c) => c.auto_key === 'bldg-count')!.history.at(-1)!.text).toBe('반경 300m 안에 건물 11동이 있다.')
    expect(JSON.stringify(before.cards)).toBe(beforeCards)
  })

  test('되돌리면 처음 글로', () => {
    const back = applyUpdate(withEdits(collected()), (d) => void (d.edits = { hides: [], labels: [], adds: [] }))
    expect(text(back, 'bldg-count')).toBe('반경 300m 안에 건물 11동이 있다.')
    expect(text(back, 'bldg-floors')).toContain('가장 높은 건물은 지상 20층')
  })

  test('학생이 고친 카드는 덮어쓰지 않음', () => {
    const p = applyUpdate(collected(), (d) => {
      const c = d.cards.find((x) => x.auto_key === 'bldg-count')!
      c.text = '내가 센 건물 수'
      c.edited = true
    })
    expect(text(withEdits(p), 'bldg-count')).toBe('내가 센 건물 수')
  })

  test('표기(글자)만 고치면 카드는 그대로', () => {
    const p = collected()
    const q = applyUpdate(p, (d) => void (d.edits = { hides: [], adds: [], labels: [{ id: 'l1', panelId: 'p1', key: '건물1#0', dx: 5, dy: 0, createdAt: AT } as never] }))
    expect(q.cards).toBe(p.cards)
  })
})

describe('더하거나 뺀 건물 → 환경 계산', () => {
  test('환경 계산에 넘기는 건물: 뺀 건물 없음, 더한 건물 30층', () => {
    clearDiagramDataCache()
    const p = withEdits(collected())
    const d = buildDiagramData(p)!
    expect(d.buildings.some((b) => b.name === '건물1')).toBe(false)
    const added = d.buildings.find((b) => b.name === '새 업무동')!
    expect(added.src).toBe('user')
    expect(added.floors).toBe(30)
  })

  const envOf = (editSig: string | undefined, computedAt = '2026-12-19T00:00:00Z') => ({ computedAt, editSig }) as unknown as EnvResult
  const putEnv = (p: Project, e: EnvResult) => applyUpdate(p, (d) => void (d.collected = { ...d.collected, [ENV_KEY]: { dataset_id: ENV_KEY, retrieved_at: e.computedAt, features: [{ type: 'Feature', geometry: null, properties: e as never }] } }))

  test('지금 건물로 한 계산이면 안내 없음, 고치면 현황이 옛것', () => {
    const p = collected()
    expect(envNeeds(p)).toEqual([]) // 환경 계산을 한 번도 안 했으면 ④에서 함
    const fresh = putEnv(p, envOf(buildingEditSig(p)))
    expect(envNeeds(fresh)).toEqual([])
    const edited = withEdits(fresh)
    expect(envNeeds(edited)).toEqual([{ id: null, name: '현황', state: 'stale' }])
    // 되돌리면 다시 최신 (시각이 아니라 서명으로 봄)
    expect(envNeeds(applyUpdate(edited, (d) => void (d.edits = { hides: [], labels: [], adds: [] })))).toEqual([])
  })

  test('예전 결과(서명 없음)는 마지막으로 고친 때와 비교', () => {
    const p = withEdits(collected())
    expect(envNeeds(putEnv(p, envOf(undefined, '2026-12-19T00:30:00Z')))).toEqual([{ id: null, name: '현황', state: 'stale' }])
    expect(envNeeds(putEnv(p, envOf(undefined, '2026-12-19T02:00:00Z')))).toEqual([])
  })

  test('설계안이 있으면 안마다: 계산 안 한 안 → missing, 고친 뒤 → stale', () => {
    const design: DesignScheme = { id: 'dA', name: 'A안', fileName: 'a.3dm', layers: ['설계'], mesh: { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0], indices: [0, 1, 2] }, place: { dx: 0, dy: 0, dz: 0, rot: 0 }, createdAt: AT } as DesignScheme
    let p = collected()
    p = putEnv(p, envOf(buildingEditSig(p)))
    p = applyUpdate(p, (d) => void (d.designs = [design]))
    expect(envNeeds(p)).toEqual([{ id: 'dA', name: 'A안', state: 'missing' }])
    p = applyUpdate(p, (d) => storeDesignEnv(d, envOf(buildingEditSig(d)), 'dA'))
    expect(envNeeds(p)).toEqual([])
    p = withEdits(p)
    expect(envNeeds(p).map((n) => `${n.name}:${n.state}`)).toEqual(['현황:stale', 'A안:stale'])
  })
})

describe('기대는 카드가 바뀌면 학생 카드에 표시만', () => {
  test('⑧ 가설이 기댄 건물 수 카드가 바뀌면 표시, 확인하면 사라짐', () => {
    let p = collected()
    const fact = p.cards.find((c) => c.auto_key === 'bldg-count')!
    p = applyUpdate(p, (d) => {
      const h = makeCard(d, { type: 'HYPOTHESIS', topic: '가설', text: '낮은 동네라 높이를 맞춘다', related_source_ids: [], related_card_ids: [fact.id], origin: 'chatbot', confidence: 'medium', human_validation_required: false, status: 'confirmed', user_note: '', auto_key: null })
      h.updated_at = '2026-12-01T00:00:00Z'
      d.cards.push(h)
    })
    const hyp = () => p.cards.find((c) => c.type === 'HYPOTHESIS')!
    expect(changedDeps(p, hyp())).toEqual([])
    p = withEdits(p)
    expect(changedDeps(p, hyp()).map((c) => c.id)).toEqual([fact.id])
    // 학생 글은 그대로
    expect(hyp().text).toBe('낮은 동네라 높이를 맞춘다')
    // '확인함' = 카드를 손본 때를 지금으로
    p = applyUpdate(p, (d) => void (d.cards.find((c) => c.type === 'HYPOTHESIS')!.updated_at = '2999-01-01T00:00:00Z'))
    expect(changedDeps(p, hyp())).toEqual([])
  })
})

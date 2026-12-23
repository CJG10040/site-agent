// 실측 높이를 프로젝트에 적고 고치는 규칙과, 바뀐 뒤 따라가는 것들 (2026-12-23). 대지·땅·잰 값은 모두 지어낸 것.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { clearDiagramDataCache, diagramDataOf } from '../src/diagrams/dataCache'
import { SECTION_PANELS } from '../src/diagrams/panelsSection'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { planContour } from '../src/export/contour'
import { contourInputOf, contourSettingsOf } from '../src/export/contourJob'
import { buildSiteModel, modelDataOf } from '../src/export/siteModel'
import { siteBoundary } from '../src/lib/geo'
import { wgs84ToUtmk } from '../src/lib/proj'
import { mapFineAsync, siteFineAsync } from '../src/lib/siteFine'
import { heightAt, withSurvey } from '../src/lib/surveyFit'
import type { TerrainGrid } from '../src/lib/terrain'
import { analyzeFrom } from '../src/lib/terrainAnalyze'
import { compositeGrid, fineHalfFor, fineTerrain } from '../src/lib/terrainFine'
import type { FineJob, FitJob } from '../src/lib/terrainFine.worker'
import { fineTerrainAsync } from '../src/lib/terrainFineAsync'
import { deleteProject, getProject, putProject } from '../src/model/db'
import { ENV_KEY, envEditSig, envNeeds } from '../src/model/designs'
import { makeCard } from '../src/model/project'
import { addPoint, baseOf, canBase, emptySurvey, removePoint, ringsOf, rowNear, setBase, setMode, setOut, setValue, snapToEdge, surveyActive, surveyInput, surveyRows, surveySig, zeroOf } from '../src/model/survey'
import { exportProjectFile, importProjectFile } from '../src/model/transfer'
import type { Project, SurveyState } from '../src/model/types'
import { applyUpdate } from '../src/model/useProject'
import type { EnvResult } from '../src/sources/env'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll } from './fixtures/fakeTerrain'

const land = fakeNgii({ contours: [10, 12, 15, 18, 21].map((z, i) => ({ pts: circle(260 - i * 45).map(([x, y]): [number, number] => [x + 40, y + 30]), z })) })
const raw = fineTerrain(land, CENTER, 460)!
const B = siteBoundary(fakeSiteProject().site)!
/** 모서리 줄: 1 남서 · 2 남동 · 3 북동 · 4 북서 */
const row = (s: SurveyState | null | undefined, name: string) => surveyRows(s, B).find((r) => r.name === name)!
/** 계산에 넘어가는 해발 높이 (경도 순서와 상관없이 자리로 찾음) */
const elev = (s: SurveyState) => {
  const inp = surveyInput(s, B, land, raw)
  return new Map((inp?.pts ?? []).map((p) => [`${Math.round(p.x)},${Math.round(p.y)}`, [p.z, p.out] as const]))
}
const same = (a: ReturnType<typeof elev>, b: ReturnType<typeof elev>) => {
  expect([...b.keys()].sort()).toEqual([...a.keys()].sort())
  for (const [k, [z, o]] of a) {
    expect(b.get(k)![0]).toBeCloseTo(z, 1)
    if (o === null) expect(b.get(k)![1]).toBeNull()
    else expect(b.get(k)![1]).toBeCloseTo(o, 1)
  }
}
/** 높이 차로 세 모서리 + 앞 도로 */
function sample(): SurveyState {
  const s = emptySurvey()
  setBase(s, row(s, '1'))
  setValue(s, row(s, '2'), 0.5)
  setOut(s, row(s, '2'), -1.5)
  setValue(s, row(s, '3'), 1.8)
  addPoint(s, ...ll(0, 24)).v = 1.4
  return s
}

describe('적고 고치는 규칙', () => {
  test('모서리 칸은 경계에서 저절로 나오고, 비운 모서리는 저장하지 않음', () => {
    const s = emptySurvey()
    expect(surveyRows(null, B).map((r) => [r.name, r.kind, r.point])).toEqual([1, 2, 3, 4].map((n) => [String(n), 'corner', null]))
    setBase(s, row(s, '1'))
    setValue(s, row(s, '2'), 0.4)
    expect(s.points).toHaveLength(2)
    setValue(s, row(s, '2'), null)
    expect(s.points).toHaveLength(1)
    // 기준점 하나뿐이면 땅이 바뀌는 것이 없음
    expect(surveyActive(s)).toBe(false)
    s.baseElev = 20
    expect(surveyActive(s)).toBe(true)
  })

  test('경계를 바꿔도 잰 점은 좌표로 남음', () => {
    const s = sample()
    const moved = { type: 'Polygon' as const, coordinates: [[ll(-20, -15), ll(26, -15), ll(26, 15), ll(-20, 15), ll(-20, -15)]] }
    const rows = surveyRows(s, moved)
    expect(rows.filter((r) => r.point).length).toBe(4)
    // 남서 모서리는 그대로 모서리, 예전 동쪽 모서리 둘은 새 경계의 변 위 점
    expect(rows.find((r) => r.name === '1')!.point!.id).toBe(s.base)
    expect(rows.filter((r) => r.kind === 'edge')).toHaveLength(2)
    expect(rows.filter((r) => r.kind === 'corner' && !r.point)).toHaveLength(3)
  })

  test('높이 차: 기준점의 지도 높이에 맞추고, 해발을 알면 그 값으로', () => {
    const s = sample()
    const [x, y] = wgs84ToUtmk(...ll(-20, -15))
    const key = `${Math.round(x)},${Math.round(y)}`
    expect(elev(s).get(key)![0]).toBeCloseTo(heightAt(raw, x, y), 2)
    s.baseElev = 25.5
    expect(elev(s).get(key)![0]).toBeCloseTo(25.5, 5)
  })

  test('기준점·방식을 바꿔도 같은 높이', () => {
    const s = sample()
    s.baseElev = 20
    const was = elev(s)
    setBase(s, row(s, '3'))
    expect(baseOf(s)!.id).toBe(row(s, '3').point!.id)
    expect(row(s, '1').point!.v).toBeCloseTo(-1.8)
    same(was, elev(s))
    setMode(s, 'abs', zeroOf(s, raw, [], []))
    expect(row(s, '3').point!.v).toBeCloseTo(21.8)
    expect(row(s, '2').point!.out).toBeCloseTo(18.5)
    same(was, elev(s))
    setMode(s, 'diff', 0)
    same(was, elev(s))
    // 기준점을 지우면 잰 값이 있는 다음 점이 기준점
    removePoint(s, s.base!)
    expect(baseOf(s)).not.toBeNull()
    for (const [k, v] of elev(s)) expect(v[0]).toBeCloseTo(was.get(k)![0], 1)
  })

  test('안 잰 점은 다른 값을 적은 뒤에는 기준점이 될 수 없음 (적어 둔 차이가 뜻을 잃지 않게)', () => {
    const s = sample()
    expect(canBase(s, row(s, '4'))).toBe(false)
    const sig = surveySig(s)
    setBase(s, row(s, '4'))
    expect(surveySig(s)).toBe(sig)
    // 아직 기준점뿐이면 옮길 수 있음
    const t = emptySurvey()
    setBase(t, row(t, '1'))
    setBase(t, row(t, '4'))
    expect(baseOf(t)!.id).toBe(row(t, '4').point!.id)
    expect(row(t, '1').point?.v ?? null).toBeNull()
  })

  test('지도에서 찍기: 경계 1m 안은 경계 위로, 이미 칸이 있는 자리는 그 줄', () => {
    const [lon, lat] = snapToEdge(B, ...ll(3, -14.4))
    const s = emptySurvey()
    addPoint(s, lon, lat)
    expect(row(s, 'ㄱ').kind).toBe('edge')
    addPoint(s, ...snapToEdge(B, ...ll(3, -10)))
    expect(row(s, 'ㄴ').kind).toBe('in')
    addPoint(s, ...ll(3, -22))
    expect(row(s, 'ㄷ').kind).toBe('out')
    expect(rowNear(surveyRows(s, B), ...ll(19.6, 14.7))?.name).toBe('3')
    expect(rowNear(surveyRows(s, B), ...ll(10, 5))).toBeNull()
  })
})

describe('프로젝트', () => {
  const withHeights = (p: Project) => applyUpdate(p, (d) => void (d.survey = sample()))

  test('내보내기 → 가져오기에 들어감', async () => {
    const p = withHeights(fakeSiteProject())
    await putProject(p)
    const out = await exportProjectFile(p)
    await deleteProject(p.id)
    await importProjectFile(new File([out.blob], 'p.siteagent.json', { type: 'application/json' }), () => 'overwrite')
    expect((await getProject(p.id))!.survey).toEqual(p.survey)
  })

  test('⑤ 대지 높낮이 카드: 잰 값으로 바뀌고, 지우면 처음 글로, 학생이 고친 카드는 그대로', () => {
    const p = fakeSiteProject()
    p.collected['terrain:summary'] = {
      dataset_id: 'terrain:summary',
      retrieved_at: '2026-12-01T00:00:00Z',
      features: [{ type: 'Feature', geometry: null as never, properties: { site: { range: 1.4, meanSlope: 3.2, aspect: 225 } } }],
    }
    const first = '대지 안 높낮이 차는 약 1.4m이고, 평균 경사는 약 3.2°(완만한 경사)이다. 대지는 남서쪽으로 낮아지는 비탈에 있다 (50m 평활).'
    p.cards = [makeCard(p, { type: 'FACT', topic: '지형', text: first, related_source_ids: [], related_card_ids: [], origin: 'data', confidence: 'medium', human_validation_required: false, status: 'confirmed', user_note: '', auto_key: 'terrain-site' })]
    const after = withHeights(p)
    expect(after.cards[0].text).toMatch(/^대지에서 직접 잰 3곳의 높낮이 차는 1.8m이다 — 가장 낮은 곳은 남서쪽, 가장 높은 곳은 북동쪽\. 경계에는 최대 2m 단이 있다\. 지도로 본 평균 경사는 약 3.2°/)
    expect(p.cards[0].text).toBe(first)
    const back = applyUpdate(after, (d) => void delete d.survey)
    expect(back.cards[0].text).toBe(first)
    const mine = { ...p, cards: [{ ...p.cards[0], edited: true, text: '내가 고친 글' }] }
    expect(withHeights(mine).cards[0].text).toBe('내가 고친 글')
  })

  test('환경 계산은 잰 높이가 바뀌면 옛것, 되돌리면 다시 최신', () => {
    const p = fakeSiteProject()
    const env = { computedAt: '2026-12-02T00:00:00Z', editSig: envEditSig(p) } as unknown as EnvResult
    p.collected[ENV_KEY] = { dataset_id: ENV_KEY, retrieved_at: env.computedAt, features: [{ type: 'Feature', geometry: null as never, properties: env as unknown as Record<string, unknown> }] }
    expect(envNeeds(p)).toEqual([])
    const after = withHeights(p)
    expect(envNeeds(after).map((n) => n.state)).toEqual(['stale'])
    expect(envNeeds(applyUpdate(after, (d) => void delete d.survey))).toEqual([])
  })

  test('빈 점을 더하는 것만으로는 도판·모형 자료가 바뀌지 않음', () => {
    clearDiagramDataCache()
    const p = withHeights(fakeSiteProject())
    const a = diagramDataOf(p)
    expect(a!.survey).toBeTruthy()
    const empty = applyUpdate(p, (d) => void addPoint(d.survey!, ...ll(5, 40)))
    expect(empty.survey!.points).toHaveLength(5)
    expect(diagramDataOf(empty)).toBe(a)
    expect(diagramDataOf(applyUpdate(empty, (d) => void (d.survey!.points[4].v = 2)))).not.toBe(a)
    expect('survey' in buildDiagramData(fakeSiteProject())!).toBe(false)
  })
})

describe('일꾼을 거친 2m 지형 (화면에서 쓰는 길)', () => {
  class FitWorker {
    onmessage: ((ev: { data: unknown }) => void) | null = null
    onerror = null
    onmessageerror = null
    postMessage(job: FineJob | FitJob) {
      const j = structuredClone(job)
      setTimeout(() => this.onmessage?.({ data: { id: j.id, ok: true, grid: 'fit' in j ? withSurvey(j.fit) : fineTerrain(j.n, j.center, j.half) } }), 0)
    }
    terminate() {}
  }
  beforeAll(() => void vi.stubGlobal('Worker', FitWorker))
  afterAll(() => void vi.unstubAllGlobals())
  const d = () => ({ center: CENTER, R: 300, boundary: B, ngii: land })

  test('잰 높이가 없으면 예전과 같은 격자(같은 물건), 있으면 맞춘 격자 — 지도 높이는 따로 남음', async () => {
    const plain = await siteFineAsync(d())
    expect(await fineTerrainAsync(land, CENTER, fineHalfFor(300))).toBe(plain)
    expect(plain!.survey).toBeUndefined()
    expect(await siteFineAsync({ ...d(), survey: emptySurvey() })).toBe(plain)
    const g = (await siteFineAsync({ ...d(), survey: sample() }))!
    expect(g).not.toBe(plain)
    const inp = surveyInput(sample(), B, land, plain!)!
    // 단이 있는 점은 경계 바로 안쪽에서 안쪽 높이
    const [cx, cy] = wgs84ToUtmk(...CENTER)
    for (const p of inp.pts) {
      const k = p.out === null ? 0 : 0.01 / Math.hypot(cx - p.x, cy - p.y)
      expect(heightAt(g, p.x + (cx - p.x) * k, p.y + (cy - p.y) * k)).toBeCloseTo(p.z, 1)
    }
    expect(Math.max(...g.survey!.left)).toBeLessThan(0.01)
    expect(await mapFineAsync(d())).toBe(plain)
    expect(await siteFineAsync({ ...d(), survey: sample() })).toBeTruthy()
  })
})

describe('단면 도판·콘타 모형', () => {
  const s = sample()
  // 남쪽 경계 두 모서리 모두 단
  setOut(s, row(s, '1'), -2)
  const data = { ...(buildDiagramData(fakeSiteProject()) as DiagramData), ngii: land, survey: s } as DiagramData
  const fine: TerrainGrid = withSurvey({ ...raw, surveyIn: surveyInput(s, B, land, raw)! })

  test('남북 단면에 단이 수직으로, 높이가 이름표로', async () => {
    const t = analyzeFrom(null, fine, CENTER, data.boundary, 300)!
    const svg = (await renderPanel(SECTION_PANELS[0], data, DEFAULT_SETTINGS, '', '2026-12-01', t)).svg
    expect(svg).toMatch(/>단 2m</)
    expect(svg.match(/>단 [\d.]+m</g)).toHaveLength(1)
    expect(svg).toContain('직접 잰 4곳에 맞춤')
    const flat = analyzeFrom(null, raw, CENTER, data.boundary, 300)!
    const old = (await renderPanel(SECTION_PANELS[0], { ...data, survey: undefined }, DEFAULT_SETTINGS, '', '2026-12-01', flat)).svg
    expect(old).not.toMatch(/단 [\d.]+m|직접 잰/)
  })

  test('콘타 모형의 땅도 잰 높이', async () => {
    const m = await buildSiteModel(modelDataOf(data), 150, { grid: compositeGrid(null, fine, CENTER, 170, 2) })
    const inp = contourInputOf(m, contourSettingsOf({ scale: 500 }))
    const step = (2 * inp.half) / (inp.n - 1)
    const at = (x: number, y: number) => inp.z[Math.round((inp.half - y) / step) * inp.n + Math.round((x + inp.half) / step)] + m.origin.elev!
    const base = zeroOf(s, raw, ringsOf(B), [])!
    // 북동 모서리(+1.8)와 남쪽 경계 안·밖
    expect(at(20, 15)).toBeCloseTo(base + 1.8, 1)
    expect(at(0, -15 + step) - at(0, -15 - step)).toBeGreaterThan(1.7)
    expect(planContour(inp)).toBeTruthy()
  })
})

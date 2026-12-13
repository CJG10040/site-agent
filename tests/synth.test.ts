// 종합 다이어그램 2판 남은 것 (2026-12-12): 분석 후보 뽑기 · 손그림 선 · 주장·핵심 발견 · 저장·옮기기.
// 자료는 모두 지어낸 가짜 대지(tests/fixtures) — 국토지리정보원·유스퀘어 자료 아님.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { buildDiagramData, type DiagramData, type NgiiData, type Road } from '../src/diagrams/data'
import { DEFAULT_RULES } from '../src/diagrams/panelRules'
import { runPanelJob, type PanelReply } from '../src/diagrams/panelWork'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { sketchSvg } from '../src/diagrams/sketch'
import { statementOf, SYNTH_DEFAULT, SYNTH_PANEL, synthCtxFrom } from '../src/diagrams/synth'
import { byWidthThenDistance, insertedKeys, synthCandidates, type SynthCandidate } from '../src/diagrams/synthCandidates'
import { buildSynthPrompt, findingsFromAnswer, parseSynthAnswer } from '../src/diagrams/synthPrompt'
import { synthItemsSvg } from '../src/diagrams/synthSymbols'
import { makeFrame } from '../src/diagrams/frame'
import type { TerrainAnalysis } from '../src/lib/terrainSite'
import { deleteProject, getProject, putProject } from '../src/model/db'
import { exportProjectFile, importProjectFile } from '../src/model/transfer'
import type { SynthItem, SynthState } from '../src/model/types'
import { diffHeadline, diffVersions, snapshotOf } from '../src/model/versions'
import type { EnvResult } from '../src/sources/env'
import type { RoseTable, WindResult } from '../src/sources/wind'
import { fakeProject } from './fixtures/fakeProject'
import { fakeSiteProject } from './fixtures/fakeSite'
import { ll } from './fixtures/fakeTerrain'

const DIR = './__snapshots__/boards'
let d: DiagramData

beforeAll(() => {
  // 도판에 '올해' 같은 글이 있어 날짜를 고정
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T00:00:00+09:00'))
  d = buildDiagramData(fakeSiteProject()) as DiagramData
})
afterAll(() => vi.useRealTimers())

// ───────────────────────── 가짜 자료 ─────────────────────────

/** 16방위 바람표: dir 방향이 share 비율 */
function rose(dir: number, share: number, hours = 2000): RoseTable {
  const counts = Array.from({ length: 16 }, () => [0, 0, 0, 0])
  const main = Math.round(hours * share)
  counts[dir] = [main * 0.2, main * 0.5, main * 0.2, main * 0.1]
  const rest = (hours - main) / 15
  counts.forEach((_, i) => {
    if (i !== dir) counts[i] = [rest * 0.5, rest * 0.5, 0, 0]
  })
  return { hours, calm: 0, counts, meanSpeed: 2.5 }
}
const WIND: WindResult = {
  station: { id: '000', name: '시험관측소', lon: 126.9, lat: 35.2 },
  distanceKm: 6.2,
  years: [2021, 2025],
  tables: [rose(14, 0.2), rose(4, 0.15), rose(8, 0.25), rose(14, 0.18), rose(14, 0.31)],
  months: 60,
  note: null,
}
// 대지 중심보다 북동쪽이 12m 높고 남서쪽이 5m 낮은 땅, 대지 안 비탈은 남동(135°)으로
const TERRAIN = {
  radiusM: 300,
  high: { rel: 12.4, lon: ll(150, 150)[0], lat: ll(150, 150)[1] },
  low: { rel: -5.2, lon: ll(-150, -120)[0], lat: ll(-150, -120)[1] },
  site: { range: 3.2, meanSlope: 4.1, aspect: 135, cells: 20 },
} as unknown as TerrainAnalysis
// 하늘 가림선: 남서(200~280°)만 1°, 나머지는 12°
const ENV = { version: 1, sky: { horizon: Array.from({ length: 360 }, (_, a) => (a >= 200 && a < 280 ? 1 : 12)), svf: 0.6 } } as unknown as EnvResult
// 대지 남쪽 25m에 동서로 지나는 옹벽 상단 선
const NGII = { walls: [{ geom: { type: 'LineString', coordinates: [ll(-60, -40), ll(60, -40)] }, kind: '옹벽', top: true, h: 3 }] } as unknown as NgiiData

const bearingTo = ([lon, lat]: [number, number]) => {
  const x = (lon - d.center[0]) * 111320 * Math.cos((d.center[1] * Math.PI) / 180)
  const y = (lat - d.center[1]) * 110574
  return { b: ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360, r: Math.hypot(x, y) }
}
const keysOf = (gs: ReturnType<typeof synthCandidates>) => gs.flatMap((g) => g.items.map((c) => c.key))
const find = (gs: ReturnType<typeof synthCandidates>, prefix: string) => gs.flatMap((g) => g.items).find((c) => c.key.startsWith(prefix))!

// ───────────────────────── 분석 후보 ─────────────────────────

describe('분석 결과 후보', () => {
  test('가짜 대지: 자료가 있는 것만 후보, 없는 것은 어디서 모으면 나오는지', () => {
    const gs = synthCandidates(d, { R: d.R, year: 2026 })
    const keys = keysOf(gs)
    for (const k of ['sun:winter', 'sun:summer', 'station:시험역', 'landmark:0:건물11', 'green:0:시험어린이공원']) expect(keys).toContain(k)
    // 폭 20m·12m 길 차량 흐름, 대지에 닿는 두 길의 입구, 폭 20m 길 소음, 가게가 모인 길가
    expect(keys.filter((k) => k.startsWith('car:')).length).toBe(2)
    expect(keys.filter((k) => k.startsWith('entry:')).length).toBe(2)
    expect(keys.filter((k) => k.startsWith('noise:')).length).toBe(1)
    expect(keys.filter((k) => k.startsWith('front:')).length).toBe(1)
    const missing = gs.flatMap((g) => g.missing).join('\n')
    expect(missing).toContain('기후·바람')
    expect(missing).toContain('환경 계산')
    expect(missing).toContain('수치지도')
  })

  test('후보는 먹색(조건) 기호 + 근거 도판 + 수치 한 줄, 점은 모두 숫자', () => {
    const all = synthCandidates({ ...d, wind: WIND, env: ENV, ngii: NGII }, { R: d.R, terrain: TERRAIN, year: 2026 }).flatMap((g) => g.items)
    expect(all.length).toBeGreaterThanOrEqual(18)
    for (const c of all) {
      expect(c.item.tone, c.key).toBe('neutral')
      expect(c.item.from, c.key).toBe(c.key)
      expect(c.item.evidence?.panels.length, c.key).toBeGreaterThan(0)
      expect(c.item.basis?.length, c.key).toBeGreaterThan(10)
      expect(c.item.pts.length, c.key).toBeGreaterThan(0)
      for (const [lon, lat] of c.item.pts) expect(Number.isFinite(lon) && Number.isFinite(lat), c.key).toBe(true)
    }
    expect(new Set(all.map((c) => c.key)).size).toBe(all.length)
  })

  test('방향이 맞음: 겨울 북서풍은 북서쪽에서 대지로, 비탈은 남동쪽으로, 트인 쪽은 남서, 옹벽은 낮은 쪽에 톱니', () => {
    const gs = synthCandidates({ ...d, wind: WIND, env: ENV, ngii: NGII }, { R: d.R, terrain: TERRAIN, year: 2026 })
    const winter = find(gs, 'wind:4')
    expect(winter.title).toContain('북서풍 31%')
    const [from, to] = winter.item.pts.map(bearingTo)
    expect(Math.abs(from.b - 315)).toBeLessThan(15)
    expect(to.r).toBeLessThan(from.r)
    expect(winter.item.weight).toBe(3) // 20% 넘으면 주
    const summer = find(gs, 'wind:2')
    expect(summer.title).toContain('남풍')

    const slope = find(gs, 'terrain:slope')
    const [up, down] = slope.item.pts.map(bearingTo)
    expect(Math.abs(down.b - 135)).toBeLessThan(1)
    expect(Math.abs(up.b - 315)).toBeLessThan(1)
    expect(find(gs, 'terrain:high').item.label).toContain('+12.4m')
    expect(find(gs, 'terrain:low').item.label).toContain('−5.2m')

    const view = find(gs, 'view:open')
    expect(view.item.spread).toBe(60) // 80° 트임 → 60° 부채꼴
    expect(Math.abs(bearingTo(view.item.pts[1]).b - 240)).toBeLessThan(2)

    const wall = find(gs, 'wall:')
    expect(wall.item.sym).toBe('edge')
    expect(wall.item.flip).toBe(true)
  })

  test('해 궤적: 동지는 남동에서 떠서 남서로, 하지는 북동에서 북서로', () => {
    const gs = synthCandidates(d, { R: d.R, year: 2026 })
    const w = find(gs, 'sun:winter').item.pts
    const s = find(gs, 'sun:summer').item.pts
    expect(bearingTo(w[0]).b).toBeGreaterThan(110)
    expect(bearingTo(w[0]).b).toBeLessThan(130)
    expect(bearingTo(w.at(-1)!).b).toBeGreaterThan(230)
    expect(bearingTo(s[0]).b).toBeLessThan(70)
    expect(bearingTo(s.at(-1)!).b).toBeGreaterThan(290)
  })

  test('같은 자료 → 같은 후보, 넣은 후보는 넣음으로', () => {
    const a = synthCandidates(d, { R: d.R, year: 2026 })
    const b = synthCandidates(d, { R: d.R, year: 2026 })
    expect(a).toEqual(b)
    const c = a[0].items[0]
    const items: SynthItem[] = [{ ...c.item, id: 'x1' }]
    expect(insertedKeys(items).has(c.key)).toBe(true)
  })

  test('반경을 줄이면 먼 것은 빠짐', () => {
    const near = keysOf(synthCandidates(d, { R: 150, year: 2026 }))
    expect(near).not.toContain('landmark:0:건물11') // 208m 밖
    expect(near).not.toContain('green:0:시험어린이공원')
  })
})

// ───────────────────────── 손그림 선 ─────────────────────────

function sampleItems(): SynthItem[] {
  const gs = synthCandidates({ ...d, wind: WIND, env: ENV, ngii: NGII }, { R: d.R, terrain: TERRAIN, year: 2026 })
  const pick = (p: string): SynthCandidate => find(gs, p)
  const items: SynthItem[] = ['wind:4', 'sun:winter', 'car:', 'entry:', 'noise:', 'station:', 'green:', 'front:', 'view:open', 'wall:', 'terrain:slope'].map((p, i) => ({ ...pick(p).item, scale: undefined, id: `s${i}` }))
  items.push(
    { id: 'n1', kind: 'note', sym: 'note', pts: [ll(60, -60), ll(10, -5)], tone: 'reveal', label: '골목 입구를 넓힘' },
    { id: 'b1', kind: 'area', sym: 'bubble', pts: [ll(-15, -10), ll(15, -10), ll(18, 10), ll(-12, 12)], tone: 'reveal', label: '마당' },
    { id: 'k1', kind: 'point', sym: 'star', pts: [ll(0, 0)], tone: 'keep', label: '' },
  )
  return items
}
const texts = (svg: string) => svg.match(/<text[^>]*>[^<]*<\/text>/g) ?? []
const noUi = (svg: string) => svg.replace(/<[a-z]+ data-ui="[^"]*"[^>]*\/>/g, '')

describe('손그림 선', () => {
  test('같은 입력 → 같은 선, 씨앗이 다르면 다른 선, 글자·편집 화면 요소는 그대로', () => {
    const svg =
      '<path d="M10 10L200 40L380 10" fill="none" stroke="#000" stroke-width="3"/><polygon points="0,0 20,5 0,10" fill="#000"/><circle cx="50" cy="50" r="12" fill="#fff" stroke="#000"/><text x="5" y="5">글</text><path data-ui="hit" d="M0 0L9 9" stroke-opacity="0"/>'
    const a = sketchSvg(svg, 's1')
    expect(sketchSvg(svg, 's1')).toBe(a)
    expect(sketchSvg(svg, 's2')).not.toBe(a)
    expect(a).not.toBe(svg)
    expect(a).toContain('<text x="5" y="5">글</text>')
    expect(a).toContain('<path data-ui="hit" d="M0 0L9 9" stroke-opacity="0"/>')
    // 도형 수는 그대로, 모두 path로
    expect((a.match(/<path /g) ?? []).length).toBe(4)
    expect(a).not.toMatch(/<(polygon|circle) /)
    // 채움 없던 열린 선(<line>)은 채움 없이
    expect(sketchSvg('<line x1="0" y1="0" x2="100" y2="0" stroke="#000"/>', 'x')).toContain('fill="none"')
  })

  test('기호에 켜면: 선만 바뀌고 글자는 반듯, 두 번 그려도 같음', () => {
    const f = makeFrame(d.center[0], d.center[1], d.R, 'circle')
    const items = sampleItems()
    const plain = synthItemsSvg(items, f, {}, null, false)
    const sk1 = synthItemsSvg(items, f, {}, null, false, undefined, undefined, { sketch: true })
    const sk2 = synthItemsSvg(items, f, {}, null, false, undefined, undefined, { sketch: true })
    expect(sk1).toBe(sk2)
    expect(sk1).not.toBe(plain)
    expect(texts(sk1)).toEqual(texts(plain))
    // 글상자(n1)는 반듯하게 — 그 기호 그림은 켜도 같음
    const one = (svg: string, id: string) => svg.match(new RegExp(`<g data-id="${id}"[^>]*>.*?</g>(?=<g data-id|$)`))?.[0]
    expect(one(sk1, 'n1')).toBe(one(plain, 'n1'))
    expect(one(sk1, 'b1')).not.toBe(one(plain, 'b1'))
  })

  test('편집 화면(누를 자리 포함)과 내보낸 도판의 기호 선이 같음', () => {
    const f = makeFrame(d.center[0], d.center[1], d.R, 'circle')
    const items = sampleItems()
    const editor = synthItemsSvg(items, f, {}, null, true, undefined, undefined, { sketch: true })
    const exported = synthItemsSvg(items, f, {}, null, false, undefined, undefined, { sketch: true })
    expect(editor).toContain('data-ui="hit"')
    expect(noUi(editor)).toBe(exported)
  })
})

// ───────────────────────── 도판 56: 주장·발견 ─────────────────────────

function synthState(sketch = true): SynthState {
  const items = sampleItems()
  return {
    ...SYNTH_DEFAULT,
    items,
    sketch,
    claim: '넓은 길의 소음과 겨울 북서풍은 등지고, 남쪽의 비탈과 트인 하늘을 마당으로 끌어들인다',
    findings: [
      { id: 'f1', evidence: '도판 35, 도판 27', result: '겨울 북서풍과 폭 20m 길의 소음이 대지 북쪽을 덮는다', response: '북쪽은 닫고 남쪽에 마당을 둘 수 있다', items: ['s0', 's4'] },
      { id: 'f2', evidence: '도판 13', result: '대지가 남동쪽으로 3m 내려간다', response: '낮은 쪽에 반 층 내려간 마당을 고려한다', items: ['s10'] },
      { id: 'f3', evidence: '도판 38', result: '남서쪽 하늘이 멀리 트였다', response: '조망을 남서로 연다', items: ['s8', 'b1'], draft: true },
    ],
    updatedAt: '2026-12-01T00:00:00Z',
  }
}

describe('도판 56 주장·핵심 발견', () => {
  test('보통 도판: 정보 열 범례 위에 주장·발견, 지도에 발견 번호 — 저장본과 같음', async () => {
    const r = await renderPanel(SYNTH_PANEL, d, DEFAULT_SETTINGS, '', '2026-12-01', null, { synth: synthCtxFrom([], synthState()) })
    expect(r.out.empty).toBeUndefined()
    expect(r.svg).toContain('<g id="주장_발견">')
    expect(r.svg).toContain('넓은 길의 소음과')
    expect(r.svg).toContain('data-finding="1"')
    expect(r.svg).toContain('data-finding="3"')
    // 정보 열에서 주장·발견이 범례(머리 '먹색 = 대지의 조건 …')보다 위
    const legendAt = r.svg.indexOf('>먹색 = 대지의 조건')
    expect(legendAt).toBeGreaterThan(0)
    expect(r.svg.indexOf('<g id="주장_발견">')).toBeLessThan(legendAt)
    expect(r.out.legend.map((l) => l.label)).toContain('번호 = 핵심 발견')
    expect(r.out.legend.map((l) => l.label)).toContain('해 궤적')
    await expect(r.svg).toMatchFileSnapshot(`${DIR}/synth-2판.svg`)
  })

  test('세로 판형에도 주장·발견', async () => {
    const r = await renderPanel(SYNTH_PANEL, d, { ...DEFAULT_SETTINGS, sheetLayout: 'bottom' }, '', '2026-12-01', null, { synth: synthCtxFrom([], synthState()) })
    expect(r.svg).toContain('<g id="주장_발견">')
    expect(r.svg).toContain('핵심 발견')
  })

  test('패널 모드: 글은 빼고 지도 위 번호만, 손그림 선은 보통 도판과 같은 모양', async () => {
    const ctx = { synth: synthCtxFrom([], synthState()) }
    const panel = await renderPanel(SYNTH_PANEL, d, DEFAULT_SETTINGS, '', '2026-12-01', null, { ...ctx, panel: DEFAULT_RULES })
    expect(panel.svg).not.toContain('주장_발견')
    expect(panel.svg).not.toContain('넓은 길의 소음과')
    expect(panel.svg).toContain('data-finding="2"')
    // 기호 선의 모양(path d)은 보통 도판과 같음 — 패널 모드는 선 굵기·글자 크기만 바꿈
    const shapes = (svg: string) => (svg.match(/<g id="종합_기호"[^>]*>.*?<\/g><\/g>/)?.[0] ?? svg).match(/ d="[^"]+"/g) ?? []
    const normal = await renderPanel(SYNTH_PANEL, d, DEFAULT_SETTINGS, '', '2026-12-01', null, ctx)
    expect(shapes(panel.svg).length).toBeGreaterThan(20)
    expect(shapes(panel.svg)).toEqual(shapes(normal.svg))
  })

  test('일꾼에서 그린 종합 도판 = 화면에서 그린 것 (손그림·주장 포함)', async () => {
    const extra = { synth: synthCtxFrom([], synthState()) }
    const direct = await renderPanel(SYNTH_PANEL, d, DEFAULT_SETTINGS, '', '2026-12-01', null, extra)
    const { reply } = await runPanelJob(structuredClone({ panelId: 'synth', data: { id: 9, value: d }, settings: DEFAULT_SETTINGS, vworldKey: '', date: '2026-12-01', terrain: null, extra }))
    const r = structuredClone(reply) as PanelReply
    expect(r.type).toBe('done')
    if (r.type === 'done') expect(r.panel.svg).toBe(direct.svg)
  })

  test('주장·발견이 없으면 칸도 없음, 빈 발견 줄은 번호만 건너뜀', () => {
    expect(statementOf({ ...SYNTH_DEFAULT })).toBeUndefined()
    const st = statementOf({ ...SYNTH_DEFAULT, findings: [{ id: 'a', evidence: '', result: '', response: '' }, { id: 'b', evidence: 'F-01', result: '결과', response: '' }] })
    expect(st?.findings.map((f) => f.n)).toEqual([2])
  })
})

// ───────────────────────── 챗봇 왕복 ─────────────────────────

describe('주장·발견 챗봇 왕복', () => {
  test('명령어: 기호 번호(S1…)·근거·원칙이 들어감', () => {
    const p = fakeSiteProject()
    p.synth = synthState()
    const prompt = buildSynthPrompt(p)
    expect(prompt).toContain('- S1 바람')
    expect(prompt).toContain('근거: 도판 wind')
    expect(prompt).toContain('가설 하나를 정답처럼 고르지 마세요')
    expect(prompt).toContain('근거 번호가 없는 발견은 쓰지 마세요')
    expect(prompt).toContain('### [발견] 1')
  })

  test('형식대로 쓴 답', () => {
    const a = parseSynthAnswer(
      ['### [주장]', '주장: 소음은 등지고 골목의 활기는 끌어들인다', '', '### [발견] 1', '근거: F-03, 도판 35', '결과: 북서풍이 강하다', '대응: 북쪽을 닫는다', '기호: S1, S3', '', '### [발견] 2', '근거: O-02', '결과: 저녁에 골목이 붐빈다', '대응: 남쪽 마당을 연다', '기호: S2'].join('\n'),
      3,
    )
    expect(a.claim).toBe('소음은 등지고 골목의 활기는 끌어들인다')
    expect(a.findings).toEqual([
      { evidence: 'F-03, 도판 35', result: '북서풍이 강하다', response: '북쪽을 닫는다', symbols: [0, 2] },
      { evidence: 'O-02', result: '저녁에 골목이 붐빈다', response: '남쪽 마당을 연다', symbols: [1] },
    ])
    expect(a.problems).toEqual([])
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as SynthItem[]
    const fs = findingsFromAnswer(a, items, () => 'id')
    expect(fs[0]).toMatchObject({ items: ['a', 'c'], draft: true })
  })

  test('조금 틀린 답도 읽음 (굵은 글씨·글머리표·머리 없는 발견·주장 줄만)', () => {
    const a = parseSynthAnswer(
      ['**[주장]**', '소음은 등지고 활기는 끌어들인다', '', '- **근거**: F-01', '- **결과**: 바람이 세다', '- **대응**: 막는다', '- 근거: 없음', '- 결과: 길이 좁다', '- 대응: 넓힌다', '- 기호: S9'].join('\n'),
      2,
    )
    expect(a.claim).toBe('소음은 등지고 활기는 끌어들인다')
    expect(a.findings.length).toBe(2)
    expect(a.findings[1].symbols).toEqual([])
    expect(a.problems.join(' ')).toContain('발견 2: 근거 번호가 없습니다')
    expect(a.problems.join(' ')).toContain('S9')
    expect(parseSynthAnswer('잘 모르겠습니다', 0).problems[0]).toContain('형식')
  })
})

// ───────────────────────── 저장·불러오기·옮기기 ─────────────────────────

describe('저장·옮기기 (예전 프로젝트가 깨지지 않음)', () => {
  test('1판 그림(기호 이름·주장·발견·손그림 없음)도 그대로 그려짐', async () => {
    const old: SynthState = {
      items: [
        { id: 'o1', kind: 'arrow', pts: [ll(-100, 0), ll(0, 0)], tone: 'reveal', label: '축', both: true },
        { id: 'o2', kind: 'area', pts: [ll(-10, -10), ll(10, -10), ll(0, 10)], tone: 'keep', label: '' },
        { id: 'o3', kind: 'point', mark: 'bolt', pts: [ll(20, 20)], tone: 'avoid', label: '충돌' },
      ],
      base: 'plain',
      radius: null,
      updatedAt: '2026-11-11T00:00:00Z',
    }
    const r = await renderPanel(SYNTH_PANEL, d, DEFAULT_SETTINGS, '', '2026-12-01', null, { synth: synthCtxFrom([], old) })
    expect(r.out.empty).toBeUndefined()
    expect(r.out.statement).toBeUndefined()
    expect(r.svg).not.toContain('주장_발견')
    expect(r.svg).not.toContain('data-finding')
    expect(r.svg).toContain('data-id="o3"')
  })

  test('주장·발견·손그림·후보 표시가 저장·내보내기·가져오기에서 그대로', async () => {
    const p = fakeProject('[시험] 종합 옮기기')
    p.synth = synthState()
    await putProject(p)
    expect((await getProject(p.id))!.synth).toEqual(p.synth)
    const out = await exportProjectFile(p)
    await deleteProject(p.id)
    await importProjectFile(new File([out.blob], 'p.siteagent.json', { type: 'application/json' }), () => 'overwrite')
    const back = (await getProject(p.id))!
    expect(back.synth).toEqual(p.synth)
    expect(back.synth!.items[0].from).toBe('wind:4')
    expect(back.synth!.items[0].basis).toContain('북서풍')
    expect(back.synth!.findings![2].draft).toBe(true)
    await deleteProject(p.id)
  })

  test('조사 버전 비교: 예전 버전(주장 없음) → 지금(주장·발견 있음)', () => {
    const p = fakeProject('[시험] 버전')
    p.synth = { ...SYNTH_DEFAULT, items: [] }
    const before = snapshotOf(p)
    p.synth = synthState()
    const after = snapshotOf(p)
    const diff = diffVersions(before, after)
    expect(diff.synth.claim?.after).toContain('넓은 길의 소음과')
    expect(diff.synth.findings?.after.length).toBe(3)
    expect(diffHeadline(diff)).toContain('종합 주장 바뀜')
    expect(diffHeadline(diff)).toContain('핵심 발견 0 → 3개')
    // 옛 스냅숏(synth 없음)끼리도 그대로
    const none = diffVersions({ ...before, synth: null }, { ...before, synth: null })
    expect(none.synth.claim).toBeNull()
    expect(none.synth.findings).toBeNull()
  })
})

// ───────────────────────── 자리 (2026-12-13 사용자 지적: 분석 후보 위치가 안 맞음) ─────────────────────────

describe('기호 자리', () => {
  test('편집 화면 그리기 층 = 바탕 그림 크기 (A3 가로 판형 1414 × 1000에서 오른쪽으로 밀리던 것)', async () => {
    const { svgViewSize } = await import('../src/diagrams/synthStage')
    const side = await renderPanel(SYNTH_PANEL, d, DEFAULT_SETTINGS, '', '2026-12-01', null, { synth: { ...synthCtxFrom([], synthState()), baseOnly: true } })
    expect(svgViewSize(side.svg)).toEqual({ W: 1414, H: 1000 })
    const bottom = await renderPanel(SYNTH_PANEL, d, { ...DEFAULT_SETTINGS, sheetLayout: 'bottom' }, '', '2026-12-01', null, { synth: { ...synthCtxFrom([], synthState()), baseOnly: true } })
    expect(svgViewSize(bottom.svg).W).toBe(1000)
  })

  test('분석 후보는 모두 도판 틀(반경) 안', () => {
    for (const R of [d.R, 150]) {
      const all = synthCandidates({ ...d, wind: WIND, env: ENV, ngii: NGII }, { R, terrain: TERRAIN, year: 2026 }).flatMap((g) => g.items)
      for (const c of all) for (const p of c.item.pts) expect(bearingTo(p).r, `${c.key} (반경 ${R}m)`).toBeLessThanOrEqual(R * 1.001)
    }
  })

  test('같은 곳에 몰린 기호의 글은 서로 비켜 놓임 (겹치지 않음)', async () => {
    const { textWidth } = await import('../src/diagrams/compose')
    const f = makeFrame(d.center[0], d.center[1], d.R, 'circle')
    const names = ['광주종합버스터미널 정류장', '광천터미널 정류장', '역전 정류장', '차 소리 (32m 길)']
    const items: SynthItem[] = names.map((label, i) => ({ id: `p${i}`, kind: 'point', sym: 'node', pts: [ll(i * 3, 0)], tone: 'neutral', label }))
    const svg = synthItemsSvg(items, f, {}, null, false)
    const boxes = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"[^>]*text-anchor="start"[^>]*>([^<]+)<\/text>/g)].map(([, x, y, fs, t]) => {
      const s = Number(fs)
      return [Number(x), Number(y) - s * 0.9, Number(x) + textWidth(t, s), Number(y) + s * 0.25]
    })
    expect(boxes.length).toBe(4)
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]]
        const ov = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
        expect(ov, `${names[i]} ↔ ${names[j]}`).toBe(0)
      }
    // 같은 입력 → 같은 자리
    expect(synthItemsSvg(items, f, {}, null, false)).toBe(svg)
  })
})

// ───────────────────────── 큰 스케일 / 작은 스케일 (2026-12-13 사용자 결정: 두 장으로) ─────────────────────────

describe('큰 스케일(56) · 작은 스케일(57)', () => {
  test('예전 그림(스케일 없음)은 모두 큰 스케일 — 도판 57은 빈 도판', async () => {
    const { SYNTH_SITE_PANEL } = await import('../src/diagrams/synth')
    const ctx = { synth: synthCtxFrom([], synthState()) }
    const wide = await renderPanel(SYNTH_PANEL, d, DEFAULT_SETTINGS, '', '2026-12-01', null, ctx)
    const site = await renderPanel(SYNTH_SITE_PANEL, d, DEFAULT_SETTINGS, '', '2026-12-01', null, ctx)
    expect(wide.out.empty).toBeUndefined()
    expect(site.out.empty).toContain('작은 스케일')
  })

  test('작은 스케일 기호는 도판 57에만, 주장·발견 글은 56에만, 발견 번호는 각 도판에', async () => {
    const { SYNTH_SITE_PANEL } = await import('../src/diagrams/synth')
    const st = synthState()
    // 입구(s3)·비탈(s10)을 작은 스케일로
    st.items = st.items.map((i) => (i.id === 's3' || i.id === 's10' ? { ...i, scale: 'site' as const } : i))
    const ctx = { synth: synthCtxFrom([], st) }
    const wide = await renderPanel(SYNTH_PANEL, d, DEFAULT_SETTINGS, '', '2026-12-01', null, ctx)
    const site = await renderPanel(SYNTH_SITE_PANEL, d, DEFAULT_SETTINGS, '', '2026-12-01', null, ctx)
    expect(site.svg).toContain('data-id="s3"')
    expect(site.svg).toContain('data-id="s10"')
    expect(site.svg).not.toContain('data-id="s0"')
    expect(wide.svg).not.toContain('data-id="s3"')
    expect(wide.svg).toContain('<g id="주장_발견">')
    expect(site.svg).not.toContain('주장_발견')
    expect(site.svg).toContain('data-finding="2"') // 발견 2 = 비탈(s10)
    expect(wide.svg).not.toContain('data-finding="2"')
    expect(site.out.caption).toContain('대지 주변')
  })

  test('작은 스케일 반경: 대지 크기에 맞춰 자동(최소 100m, 수집 반경 안), 고르면 그 값', async () => {
    const { autoSiteRadius, synthRadius } = await import('../src/diagrams/synth')
    expect(autoSiteRadius(d)).toBe(100) // 40×30m 대지
    const big = { ...d, boundary: { type: 'Polygon' as const, coordinates: [[ll(-120, -60), ll(120, -60), ll(120, 60), ll(-120, 60), ll(-120, -60)]] } }
    expect(autoSiteRadius(big)).toBe(300) // 가장 먼 꼭짓점 134m × 2 → 300m
    expect(autoSiteRadius({ ...big, R: 250 })).toBe(250)
    expect(synthRadius(d, { radius: null, siteRadius: 200 }, 'site')).toBe(200)
    expect(synthRadius(d, { radius: null, siteRadius: null }, 'wide')).toBe(d.R)
  })

  test('후보는 앱이 스케일별로 나눔: 큰 = 바람·해·넓은 길·역·고층·공원 / 작은 = 입구·소음·옹벽·비탈·트인 쪽·가로', () => {
    const src = { ...d, wind: WIND, env: ENV, ngii: NGII }
    const wide = synthCandidates(src, { R: d.R, scale: 'wide', terrain: TERRAIN, year: 2026 }).flatMap((g) => g.items)
    const site = synthCandidates(src, { R: 150, scale: 'site', terrain: TERRAIN, year: 2026 }).flatMap((g) => g.items)
    const pre = (list: SynthCandidate[]) => [...new Set(list.map((c) => c.key.split(':')[0]))].sort()
    expect(pre(wide)).toEqual(['car', 'green', 'landmark', 'station', 'stop', 'sun', 'wind'])
    expect(pre(site)).toEqual(expect.arrayContaining(['entry', 'noise', 'terrain', 'view', 'wall']))
    for (const c of site) expect(c.item.scale, c.key).toBe('site')
    for (const c of wide) expect(c.item.scale, c.key).toBeUndefined()
    // 자료 없음 안내도 그 스케일 것만
    const wideMissing = synthCandidates(d, { R: d.R, scale: 'wide', year: 2026 }).flatMap((g) => g.missing).join('\n')
    expect(wideMissing).toContain('기후·바람')
    expect(wideMissing).not.toContain('수치지도')
    const siteMissing = synthCandidates(d, { R: 150, scale: 'site', year: 2026 }).flatMap((g) => g.missing).join('\n')
    expect(siteMissing).toContain('수치지도')
    expect(siteMissing).not.toContain('기후·바람')
  })
})

// ───────────────────────── 어느 스케일에든 넣기 (2026-12-13 사용자 요청: 나눈 것은 기본 추천일 뿐) ─────────────────────────

describe('다른 스케일 후보도 지금 탭에', () => {
  test('작은 스케일 탭의 "더 보기": 큰 흐름 후보가 작은 반경에 맞춰 나오고, 틀 밖 역은 가장자리에 방향·거리', async () => {
    const { candidateForScale } = await import('../src/diagrams/synthCandidates')
    const R = 30 // 시험역(36m)이 틀 밖이 되게
    const more = synthCandidates({ ...d, wind: WIND }, { R, scale: 'wide', edgeFar: true, year: 2026 }).flatMap((g) => g.items)
    const keys = more.map((c) => c.key)
    expect(keys).toEqual(expect.arrayContaining(['sun:winter', 'wind:4', 'station:시험역']))
    // 해 궤적·바람도 이 반경 안에 다시 그림
    for (const c of more) for (const p of c.item.pts) expect(bearingTo(p).r, c.key).toBeLessThanOrEqual(R * 1.001)
    const st = more.find((c) => c.key === 'station:시험역')!
    expect(st.item.label).toMatch(/^시험역 → (북동|동) 36m$/)
    expect(Math.abs(bearingTo(st.item.pts[0]).r - R * 0.92)).toBeLessThan(0.5)
    // 지금 탭(작은 스케일)에 넣으면 작은 스케일 기호
    expect(candidateForScale(st, 'site').scale).toBe('site')
    // 기본 목록(edgeFar 없음)에는 틀 밖 역이 없음
    expect(synthCandidates(d, { R, scale: 'wide', year: 2026 }).flatMap((g) => g.items.map((c) => c.key))).not.toContain('station:시험역')
  })

  test('작은 스케일로 추천된 후보를 큰 스케일 탭에 넣으면 큰 스케일 기호, 넣음 표시는 스케일마다', async () => {
    const { candidateForScale } = await import('../src/diagrams/synthCandidates')
    const entry = synthCandidates(d, { R: d.R, scale: 'site', year: 2026 }).flatMap((g) => g.items).find((c) => c.key.startsWith('entry:'))!
    expect(entry.item.scale).toBe('site')
    const wideItem = candidateForScale(entry, 'wide')
    expect(wideItem.scale).toBeUndefined()
    expect('scale' in wideItem).toBe(false)
    const items: SynthItem[] = [{ ...wideItem, id: 'w1' }]
    expect(insertedKeys(items, 'wide').has(entry.key)).toBe(true)
    expect(insertedKeys(items, 'site').has(entry.key)).toBe(false)
  })
})

// 2026-12-13 남은 화면 멈춤: 차량 흐름 후보를 고르는 차례 — 정확한 거리는 필요한 만큼만 재도 '폭 큰 순 → 거리 가까운 순(같으면 원래 차례)' 정렬과 같아야 함
describe('폭·거리 차례 (byWidthThenDistance)', () => {
  test('무작위 길 300개(폭·거리 같은 것 섞음)에서 모두 정렬한 차례와 같고, 먼 길은 거리를 재지 않음', () => {
    let seed = 11
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    for (let run = 0; run < 20; run++) {
      const items = Array.from({ length: 300 }, (_, i) => {
        const ds = Math.floor(rnd() * 40) * 5 // 같은 거리 많이
        return { i, r: { width: [12, 15, 20, 20, 30][Math.floor(rnd() * 5)] } as unknown as Road, ds, lb: ds - rnd() * 20 }
      })
      const want = [...items].sort((a, b) => (b.r.width ?? 0) - (a.r.width ?? 0) || a.ds - b.ds).map((x) => x.i)
      const asked = new Set<number>()
      const got: number[] = []
      for (const x of byWidthThenDistance(items, (x) => (asked.add(x.i), x.ds), (x) => x.lb)) got.push(x.i)
      expect(got).toEqual(want)
      // 앞의 몇 개만 꺼내면 거리도 몇 개만 잼
      asked.clear()
      const it = byWidthThenDistance(items, (x) => (asked.add(x.i), x.ds), (x) => x.lb)
      for (let k = 0; k < 3; k++) it.next()
      expect(asked.size).toBeLessThan(items.length / 2)
    }
  })
})

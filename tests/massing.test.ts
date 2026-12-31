// 58 분석에서 매스까지 (2026-12-31): 법규 한계에서 차례로 덜어 내기만 하고, 끝에는 건폐율·용적률 안에 드는지 · 까닭을 자료대로 적는지.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { ORDERED_PANELS } from '../src/diagrams/panels'
import { drawsOnMain } from '../src/diagrams/panelJob'
import { DEFAULT_RULES } from '../src/diagrams/panelRules'
import { passOf } from '../src/diagrams/panelsMassing'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { computeEnvelope } from '../src/law/envelope'
import { lawCtxAlways } from '../src/law/envelopeData'
import { massSteps, openWidth, type MassInput } from '../src/law/massSteps'
import type { XY } from '../src/lib/network'
import { fakeSiteProject } from './fixtures/fakeSite'

beforeAll(() => void vi.stubGlobal('fetch', async () => new Response('', { status: 404 })))
afterAll(() => void vi.unstubAllGlobals())

const box = (w: number, d: number): XY[][] => [[[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [-w / 2, -d / 2]]]
/** 가로 w × 세로 d 상업지역 대지, 남쪽에 폭 20m 길 */
function input(w: number, d: number, over: Partial<MassInput> = {}, height = 60): MassInput {
  const site = box(w, d)
  const env = computeEnvelope({ site, roads: [{ line: [[-w, -d / 2 - 10], [w, -d / 2 - 10]], width: 20 }], zones: [], opens: [], siteResidentialFallback: false, setbackRoad: 0, setbackSide: 0, maxHeight: height, apartment: false, step: { kind: 'floor', floorH: 4 }, displayCap: height })!
  return { env, site, siteArea: w * d, floorH: 4, bcrPct: 60, farPct: 600, winterAlt: 31, windFrom: 135, noiseEdges: [[[-w / 2, -d / 2], [w / 2, -d / 2]]], pass: [[0, d / 2], [0, -d / 2]], ...over }
}

describe('덜어 내기', () => {
  test.each([[24, 16], [40, 30], [120, 60], [420, 230]])('%d × %dm: 칸은 낮아지기만 하고, 끝은 건폐율·용적률 안', (w, d) => {
    const m = massSteps(input(w, d))!
    for (let i = 1; i < 4; i++) for (let k = 0; k < m.steps[i].h.length; k++) if (m.steps[i].h[k] > m.steps[i - 1].h[k] + 1e-3) throw new Error(`${i + 1}컷 칸 ${k}이 높아짐`)
    const end = m.steps[3]
    expect(m.overBcr).toBe(false)
    expect(end.footprint).toBeLessThanOrEqual(w * d * 0.6 + 1e-6)
    expect(end.gfa).toBeLessThanOrEqual(w * d * 6 + 1e-6)
    expect(end.footprint).toBeGreaterThan(w * d * 0.3)
    // 층마다의 넓이 합 = 덩어리 부피 ÷ 층고
    expect(end.slabs.reduce((s, x) => s + (x.area * (x.top - x.bottom)) / 4, 0)).toBeCloseTo(end.gfa, 0)
  })
  test('남쪽은 낮고 북쪽은 높으며 단은 넷을 넘지 않음', () => {
    const inp = input(60, 60, { windFrom: null, noiseEdges: [], pass: null })
    const m = massSteps(inp)!
    const { nx, ny } = inp.env.grid
    const col = Array.from({ length: ny }, (_, j) => m.steps[1].h[j * nx + (nx >> 1)])
    expect(col[0]).toBe(m.southFloors! * 4)
    expect(col.every((v, j) => !j || v >= col[j - 1])).toBe(true)
    expect(new Set(col).size).toBeLessThanOrEqual(4)
  })
  test('바람길: 바람 방향으로 대지를 꿰뚫어 비움', () => {
    const inp = input(120, 60, { noiseEdges: [], pass: null, windFrom: 180 })
    const m = massSteps(inp)!
    expect(m.did.wind).toBe(true)
    const { nx, ny } = inp.env.grid
    expect(Array.from({ length: ny }, (_, j) => m.steps[1].h[j * nx + (nx >> 1)]).every((v) => v === 0)).toBe(true)
    expect(m.width).toBe(openWidth(7200))
  })
  test('자료가 없으면 그 규칙은 하지 않고, 낮은 건물은 남쪽을 낮추지 않음', () => {
    const m = massSteps(input(40, 30, { windFrom: null, noiseEdges: [], pass: null }, 8))!
    expect(m.did).toEqual({ sun: false, wind: false, noise: false, pass: false })
    expect(m.skipped[0]).toContain('2층까지라')
    expect(m.steps[3].footprint).toBeLessThanOrEqual(40 * 30 * 0.6)
  })
  test.each([[8, 6], [10, 10], [20, 15]])('%d × %dm, 비운 규칙이 없으면 가장자리를 조금씩 물려 상한에 가깝게', (w, d) => {
    const m = massSteps(input(w, d, { windFrom: null, noiseEdges: [], pass: null }))!
    expect(m.fit).toBe('edge')
    expect(m.steps[3].footprint).toBeLessThanOrEqual(w * d * 0.6)
    expect(m.steps[3].footprint).toBeGreaterThan(w * d * 0.35)
  })
  test('한 칸도 물리지 못하는 좁은 대지는 물렸다고 하지 않음', () => {
    const m = massSteps(input(1, 10, { windFrom: null, noiseEdges: [], pass: null }))!
    expect([m.finalWidth, m.overBcr]).toEqual([0, true])
    expect(m.steps[3].footprint).toBe(m.steps[2].footprint)
  })
  test('폭이 좁은 대지에서 비우면 바닥이 안 남는 규칙은 건너뜀', () => {
    const m = massSteps(input(60, 5, { windFrom: 90, pass: null, noiseEdges: [] }))!
    expect(m.did.wind).toBe(false)
    expect(m.skipped.join()).toContain('바람길')
    expect(m.steps[1].footprint).toBeGreaterThan(0)
  })
})

describe('도판', () => {
  const def = ORDERED_PANELS.find((p) => p.id === 'massing')!
  const draw = async (edit: (d: DiagramData) => void = () => {}) => {
    const p = fakeSiteProject()
    const d = buildDiagramData(p) as DiagramData
    edit(d)
    return renderPanel(def, d, DEFAULT_SETTINGS, '', '2026-12-01', null, { law: lawCtxAlways(p) })
  }
  const wind = { station: { name: '시험' }, distanceKm: 3, years: [2024], months: 1, note: null, tables: [0, 1, 2, 3, 4].map(() => ({ hours: 1000, calm: 0, meanSpeed: 2, counts: Array.from({ length: 16 }, (_, i) => [i === 6 ? 250 : 50]) })) } as unknown as DiagramData['wind']

  test('네 컷, 자료에서 읽은 까닭, 없는 자료는 어디서 모으는지', async () => {
    const a = await draw()
    expect(a.out.empty).toBeUndefined()
    expect(a.svg.match(/<g id="컷_\d"/g)).toHaveLength(4)
    expect(a.out.summary.join()).toContain("④에서 '기후·바람'을 모으면")
    expect(a.svg).toContain('시험역 ↔')
    const b = await draw((d) => void (d.wind = wind))
    expect(b.svg).toMatch(/여름 남동풍 25% → 폭 [\d.]+m 바람길/)
    expect(b.out.legend.map((l) => l.label)).toContain('여름 바람길')
    expect(b.svg).not.toMatch(/NaN|undefined|Infinity/)
  })
  test('틀 밖의 길은 그림에 넣지 않고, 걸친 길은 남김', async () => {
    const count = (svg: string) => svg.match(/stroke-linejoin="round"\/>/g)!.length
    const a = await draw()
    const b = await draw((d) => void d.roads.push(...Array.from({ length: 50 }, (_, i) => ({ ...d.roads[0], geom: { type: 'LineString' as const, coordinates: [[d.center[0] + 0.01, d.center[1] + i * 1e-4], [d.center[0] + 0.02, d.center[1] + i * 1e-4]] } }))))
    expect(count(b.svg)).toBe(count(a.svg))
    // 가로지르는 두 길은 양 끝이 틀 밖이어도 보임
    expect(a.svg.match(/<g id="도로">(.*?)<\/g>/)![1].match(/<path/g)!.length).toBeGreaterThanOrEqual(2)
  })
  test('상한을 모르거나 못 지키면 그렇게 적음', async () => {
    const none = await draw((d) => void (d.zoning = []))
    expect(none.svg).toContain('용도지역을 몰라')
    expect(none.svg).not.toContain('안으로 맞춤')
    const green = await draw((d) => {
      d.wind = wind
      d.zoning = d.zoning.map((z) => ({ ...z, name: '자연녹지지역' }))
    })
    const [, bcr] = /4 출발 매스:.*건폐율 (\d+)%/.exec(green.out.summary.join('\n'))!
    expect(green.svg.includes('상한(건폐율 20%·용적률 100%) 안으로 맞춤')).toBe(Number(bcr) <= 20)
    expect(green.svg.includes('을 넘음')).toBe(Number(bcr) > 20)
  })
  test('조례 표를 읽어야 하므로 화면 쪽에서 그림 (일꾼에서는 표 주소가 달라 못 읽음)', () => {
    expect(drawsOnMain('massing', ['massing'], '')).toBe(true)
  })
  test('방위표는 따로 둬 패널 모드에서 끌 수 있고, 큰 글자도 위로 잘리지 않음', async () => {
    const p = fakeSiteProject()
    const go = (north: boolean) => renderPanel(def, buildDiagramData(p) as DiagramData, DEFAULT_SETTINGS, '', '2026-12-01', null, { law: lawCtxAlways(p), panel: { ...DEFAULT_RULES, mapMM: 60, north } })
    expect((await go(false)).svg).not.toContain('방위표_3D')
    const on = (await go(true)).svg
    expect(on).toContain('방위표_3D')
    const south = await renderPanel(def, buildDiagramData(p) as DiagramData, { ...DEFAULT_SETTINGS, cam3d: { az: 180 } }, '', '2026-12-01', null, { law: lawCtxAlways(p), panel: { ...DEFAULT_RULES, mapMM: 60, north: true } })
    const [, ny, nfs] = /id="방위표_3D">.*?<text [^>]*?\by="([\d.]+)" font-size="([\d.]+)"/.exec(south.svg)!
    expect(Number(ny)).toBeGreaterThan(Number(nfs) * 0.8)
    const [, y, fs] = /y="([\d.]+)" font-size="([\d.]+)"[^>]*><tspan[^>]*>1<\/tspan>/.exec(on)!
    expect(Number(y)).toBeGreaterThan(Number(fs))
  })
  test('걷는 길은 대지를 곧게 가로질러 양 끝이 경계에', () => {
    const p = fakeSiteProject()
    const d = buildDiagramData(p) as DiagramData
    const site = box(40, 30)
    const edges = site[0].slice(1).map((b, i) => ({ key: `0:${i}`, a: site[0][i], b, kind: 'side' as const, auto: 'side' as const, roadWidth: null, extra: 0 }))
    const [a, b] = passOf(d, edges, site)!.ends
    expect(Math.min(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]))).toBeLessThan(1e-6)
    for (const [x, y] of [a, b]) expect(Math.min(Math.abs(Math.abs(x) - 20), Math.abs(Math.abs(y) - 15))).toBeLessThan(1e-6)
  })
  test('보는 설계안이 있으면 마지막 컷은 내 설계안', async () => {
    const r = await draw((d) => void (d.scenario = { id: 'a', name: 'A안', maxHeight: 12, footprint: 300, baseZ: 0, mesh: { positions: [-5, -5, 0, 5, -5, 0, 0, 5, 12], indices: [0, 1, 2] } } as unknown as DiagramData['scenario']))
    expect(r.svg).toContain('내 설계안 — A안')
    expect(r.out.summary.join()).toContain('셈으로 만든 출발 매스')
  })
})

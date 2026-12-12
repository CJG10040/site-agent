// ⑥ 도판 일꾼 (2026-12-12 화면 멈춤 줄이기): 도판은 일꾼에서 그리고, 칸 그림(PNG)만 화면이 만든다.
// 일꾼에 넘기고 받는 길(structuredClone — postMessage와 같은 복사, 큰 자료는 처음 한 번만)을 거쳐도
// 화면에서 바로 그린 것과 SVG·글이 글자 하나까지 같은지 본다. 그림판이 없는 시험에서는 PNG 대신 픽셀 요약을 넣어 비교.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { drawsOnMain } from '../src/diagrams/panelJob'
import { ORDERED_PANELS } from '../src/diagrams/panels'
import { runPanelJob, type PanelJob, type PanelReply, type Ref } from '../src/diagrams/panelWork'
import { fillRasters, setTestPngEncoder, type Pixels } from '../src/diagrams/rasterPng'
import { DEFAULT_SETTINGS, renderPanel, type RenderedPanel } from '../src/diagrams/render'
import { fakeSiteProject } from './fixtures/fakeSite'

/** PNG 대신: 크기 + 픽셀 해시 (같은 픽셀이면 같은 글) */
function fakePng(p: Pixels): string {
  let h = 2166136261
  for (let i = 0; i < p.data.length; i++) {
    h ^= p.data[i]
    h = Math.imul(h, 16777619)
  }
  return `data:test/${p.width}x${p.height};${(h >>> 0).toString(36)}`
}

let d: DiagramData
const direct = new Map<string, RenderedPanel>()
const viaWorker = new Map<string, RenderedPanel>()
let sent = 0

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T00:00:00+09:00'))
  setTestPngEncoder(fakePng)
  d = buildDiagramData(fakeSiteProject()) as DiagramData
  for (const def of ORDERED_PANELS) {
    direct.set(def.id, await renderPanel(def, d, DEFAULT_SETTINGS, '', '2026-12-01', null))
    // 큰 자료는 처음 한 번만 값을 붙임 (panelJob.ts PanelWorker와 같게)
    const data: Ref<DiagramData> = sent++ === 0 ? { id: 1, value: d } : { id: 1 }
    const job: PanelJob = { panelId: def.id, data, settings: DEFAULT_SETTINGS, vworldKey: '', date: '2026-12-01', terrain: null, extra: {} }
    const { reply } = await runPanelJob(structuredClone(job))
    const r = structuredClone(reply) as PanelReply
    if (r.type !== 'done') throw new Error(r.message)
    const fill = (s: string) => fillRasters(s, r.rasters)
    viaWorker.set(def.id, { ...r.panel, svg: fill(r.panel.svg), out: { ...r.panel.out, layers: r.panel.out.layers.map((l) => ({ ...l, svg: fill(l.svg) })) } })
  }
})

afterAll(() => {
  setTestPngEncoder(null)
  vi.useRealTimers()
})

describe('도판 일꾼', () => {
  test('일꾼에서 그린 도판 = 화면에서 그린 도판 (모든 도판)', () => {
    for (const def of ORDERED_PANELS) expect(viaWorker.get(def.id), def.id).toEqual(direct.get(def.id))
  })

  test('칸 그림(PNG)이 있는 도판도 같게 나옴', () => {
    const withRaster = ORDERED_PANELS.filter((def) => direct.get(def.id)!.svg.includes('data:test/'))
    expect(withRaster.length).toBeGreaterThanOrEqual(2)
    for (const def of withRaster) expect(viaWorker.get(def.id)!.svg).not.toContain('sa-raster:')
  })

  test('항공사진·건축 가능 영역(과 그것을 바탕으로 쓰는 것)만 화면에서', () => {
    expect(drawsOnMain('aerial', ['aerial'], null)).toBe(true)
    expect(drawsOnMain('envelope', ['envelope'], null)).toBe(true)
    expect(drawsOnMain('overlay1', ['aerial', 'use'], null)).toBe(true)
    expect(drawsOnMain('synth', ['synth'], 'aerial')).toBe(true)
    expect(drawsOnMain('low', ['low'], null)).toBe(false)
    expect(drawsOnMain('synth', ['synth'], 'plain')).toBe(false)
  })
})

// 도판 배치 (2026-12-31 사용자 '도판 다듬기'): 그림·글자가 종이 밖으로 나가거나 정보 열과 겹치지 않는지.
//  - 3D 판이 기본 틀(칸 채움)에서 √2배로 넓어져 10번이 오른쪽 글과 겹쳤음
//  - 분해 다이어그램 왼쪽이 잘리고 층 이름이 그림과 겹쳤음, 긴 범례 제목·생활 시설 왼쪽 이름표가 잘렸음
import { expect, test } from 'vitest'
import { textWidth } from '../src/diagrams/compose'
import { CORE_DEFAULT, parseCore } from '../src/diagrams/coreSet'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { makeFrame } from '../src/diagrams/frame'
import { ORDERED_PANELS } from '../src/diagrams/panels'
import { DEFAULT_RULES } from '../src/diagrams/panelRules'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { frameRing, projector } from '../src/diagrams/view3d'
import type { DiagramSettings, PanelRules } from '../src/model/types'
import { fakeSiteProject } from './fixtures/fakeSite'

const data = () => buildDiagramData(fakeSiteProject()) as DiagramData
const draw = (id: string, d: DiagramData, st: Partial<DiagramSettings> = {}, panel?: Partial<PanelRules>) => renderPanel(ORDERED_PANELS.find((p) => p.id === id)!, d, { ...DEFAULT_SETTINGS, ...st }, '', '2026-12-01', null, panel ? { panel: { ...DEFAULT_RULES, ...panel } } : {})
const AZ = [0, 45, 90, 135, 180, 225, 270, 315]

/** 글자마다 [글, 왼쪽, 오른쪽] (폭은 앱과 같은 어림) */
function texts(svg: string): [string, number, number][] {
  // 아이콘 속 글자(옮긴 묶음 안의 상대 좌표)는 뺌
  return [...svg.replace(/<g transform="[^"]*"[^>]*>(?:(?!<g\b)[\s\S])*?<\/g>/g, '').matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map(([, a, body]) => {
    const t = body.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot);/g, '-')
    const x = Number(/\sx="([-\d.]+)"/.exec(a)?.[1] ?? 0)
    const w = textWidth(t, Number(/font-size="([\d.]+)"/.exec(a)?.[1] ?? 12))
    const anchor = /text-anchor="(\w+)"/.exec(a)?.[1]
    const l = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x
    return [t, l, l + w]
  })
}

test.each(['fill', 'square', 'circle'] as const)('3D 판은 어느 방향에서 봐도 도판 폭 안 — 틀 %s', (shape) => {
  const f = makeFrame(126.9, 35.15, 500, shape)
  for (const az of AZ) {
    const pr = projector({ az, tilt: 45, vex: 1 }, f)
    for (const [x, y] of frameRing(f)) {
      const [px] = pr.P(x, y)
      expect(px).toBeGreaterThanOrEqual(39.9)
      expect(px).toBeLessThanOrEqual(960.1)
    }
  }
})

test.each(['fill', 'square', 'circle'] as const)('분해 다이어그램: 판이 종이 안에 있고 층 이름은 판 오른쪽에 — 틀 %s', async (frame) => {
  const d = data()
  const ring = frameRing(makeFrame(126.9, 35.15, 500, frame))
  for (const az of AZ) {
    const { out } = await draw('exploded', d, { frame, exploded: { az } } as Partial<DiagramSettings>)
    const svg = out.layers[0].svg
    const plates = [...svg.matchAll(/<g transform="matrix\(([^)]*)\)"/g)].map((m) => m[1].split(' ').map(Number))
    expect(plates.length).toBeGreaterThan(2)
    let right = 0
    for (const [a, b, c, e, tx, ty] of plates)
      for (const [x, y] of ring) {
        const px = a * x + c * y + tx
        const py = b * x + e * y + ty
        right = Math.max(right, px)
        expect(px).toBeGreaterThanOrEqual(0)
        expect(py).toBeGreaterThanOrEqual(0)
        expect(py).toBeLessThanOrEqual(1000)
      }
    for (const [t, l, r] of texts(svg)) {
      expect(l, t).toBeGreaterThan(right)
      expect(r, t).toBeLessThanOrEqual(1000)
    }
  }
})

test('범례 제목·이름표가 종이 밖으로 나가지 않음', async () => {
  const d = data()
  for (const id of ['storesCompare', 'poi', 'poiReach', 'exploded'])
    for (const sheetLayout of ['side', 'bottom'] as const) {
      const { svg, out } = await draw(id, d, { sheetLayout })
      expect(out.empty, id).toBeUndefined()
      const W = sheetLayout === 'side' ? 1414 : 1000
      for (const [t, l, r] of texts(svg)) {
        expect(l, `${id} ${t}`).toBeGreaterThanOrEqual(0)
        expect(r, `${id} ${t}`).toBeLessThanOrEqual(W)
      }
    }
})

test('생활 시설: 도판 밖 시설이 어느 쪽에 있어도 이름표는 지도 칸 안', async () => {
  const d = data()
  const p0 = d.pois[0]
  const kinds = ['SW8', 'SC4', 'HP8', 'MT1', 'CT1', 'PO3', 'PK6', 'CS2']
  // 여덟 방향으로 약 5km 떨어진 시설
  const pois = kinds.map((kind, i) => ({ ...p0, kind, label: '이름이 조금 긴 시설', lon: d.center[0] + 0.05 * Math.sin((i * Math.PI) / 4), lat: d.center[1] + 0.05 * Math.cos((i * Math.PI) / 4) }))
  const { out } = await draw('poi', { ...d, pois })
  const labels = texts(out.layers.find((l) => l.id === '걸어서_몇_분')!.svg).filter(([t]) => t.includes('도판 밖'))
  expect(labels).toHaveLength(8)
  for (const [t, l, r] of labels) {
    expect(l, t).toBeGreaterThanOrEqual(40)
    expect(r, t).toBeLessThanOrEqual(960)
  }
})

test('대지 주변 vs 동네 업종: 긴 막대 끝 글자가 정보 열을 넘지 않음', async () => {
  const d = data()
  const s0 = d.stores[0]
  // 동네 1위 업종이 대지 100m 안에는 한 곳도 없음 → 가장 긴 막대에 '대지 주변엔 없음'
  const at = (kind: string, label: string, dLat: number, n: number) => Array.from({ length: n }, () => ({ ...s0, kind, label, lon: d.center[0], lat: d.center[1] + dLat }))
  const far = (d.R * 0.9) / 110574
  const stores = [...at('음식', '한식', far, 60), ...at('소매', '종합 소매', 0, 8)]
  for (const sheetLayout of ['side', 'bottom'] as const) {
    const { out } = await draw('storesCompare', { ...d, stores }, { sheetLayout })
    expect(out.layers[0].svg).toContain('대지 주변엔 없음')
    for (const [t, l, r] of texts(out.layers[0].svg)) {
      expect(l, t).toBeGreaterThanOrEqual(0)
      expect(r, t).toBeLessThanOrEqual(990)
    }
  }
})

test("생활권: 긴 분류 이름('어린이집·유치원')이 첫 열 점과 겹치지 않음", async () => {
  const d = data()
  const p0 = d.pois[0]
  const pois = ['PS3', 'SC4', 'HP8'].map((kind) => ({ ...p0, kind, label: kind === 'PS3' ? '어린이집·유치원' : '학교', lon: d.center[0], lat: d.center[1] }))
  const { out } = await draw('poiReach', { ...d, pois })
  const name = texts(out.layers[0].svg).find(([t]) => t === '어린이집·유치원')!
  expect(name[2]).toBeLessThanOrEqual(295)
})

test('패널 모드의 좁은 직사각·작은 판에서도 이름표와 판이 안에', async () => {
  const d = data()
  const p0 = d.pois[0]
  const pois = [0.05, -0.05].map((dy, i) => ({ ...p0, kind: i ? 'SC4' : 'SW8', label: '지하철역', lon: d.center[0], lat: d.center[1] + dy }))
  const half = (460 * 45) / 100
  const poi = await draw('poi', { ...d, pois }, {}, { rect: true, mapMM: 45, mapH: 100 })
  for (const [t, l, r] of texts(poi.out.layers.find((x) => x.id === '걸어서_몇_분')!.svg)) {
    expect(l, t).toBeGreaterThanOrEqual(500 - half - 1)
    expect(r, t).toBeLessThanOrEqual(500 + half + 1)
  }
  const ex = await draw('exploded', d, { exploded: { layers: ['terrain', 'figure', 'roads', 'use', 'site'] } } as Partial<DiagramSettings>, { mapMM: 30 })
  const m = /<g transform="matrix\(([^)]*)\)"/.exec(ex.out.layers[0].svg)![1].split(' ').map(Number)
  // 북서쪽(225°)에서 본 판의 첫 칸은 양수 — 크기가 음수면 뒤집힘
  expect(m[0]).toBeGreaterThan(0.1)
  for (const [t, , r] of texts(ex.out.layers[0].svg)) expect(r, t).toBeLessThanOrEqual(1000)
})

test('기본 묶음: 처음 13장, 고른 것은 도판 차례로, 읽을 수 없으면 처음 값', () => {
  expect(CORE_DEFAULT).toHaveLength(13)
  expect(parseCore(null)).toEqual(CORE_DEFAULT)
  expect(parseCore('{깨짐')).toEqual(CORE_DEFAULT)
  expect(parseCore('[]')).toEqual(CORE_DEFAULT)
  expect(parseCore('["sun","없는도판","aerial"]')).toEqual(['aerial', 'sun'])
})

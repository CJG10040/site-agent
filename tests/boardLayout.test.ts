// 도판 배치 (2026-12-31 사용자 '도판 다듬기'): 그림·글자가 종이 밖으로 나가거나 정보 열과 겹치지 않는지.
//  - 3D 판이 기본 틀(칸 채움)에서 √2배로 넓어져 10번이 오른쪽 글과 겹쳤음
//  - 분해 다이어그램 왼쪽이 잘리고 층 이름이 그림과 겹쳤음, 긴 범례 제목·생활 시설 왼쪽 이름표가 잘렸음
import { expect, test } from 'vitest'
import { textWidth } from '../src/diagrams/compose'
import { CORE_DEFAULT, parseCore } from '../src/diagrams/coreSet'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { makeFrame } from '../src/diagrams/frame'
import { ORDERED_PANELS } from '../src/diagrams/panels'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { frameRing, projector } from '../src/diagrams/view3d'
import type { DiagramSettings } from '../src/model/types'
import { fakeSiteProject } from './fixtures/fakeSite'

const data = () => buildDiagramData(fakeSiteProject()) as DiagramData
const draw = (id: string, d: DiagramData, st: Partial<DiagramSettings> = {}) => renderPanel(ORDERED_PANELS.find((p) => p.id === id)!, d, { ...DEFAULT_SETTINGS, ...st }, '', '2026-12-01', null)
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

test.each(['fill', 'circle'] as const)('분해 다이어그램: 판이 종이 안에 있고 층 이름은 판 오른쪽에 — 틀 %s', async (frame) => {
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

test('기본 묶음: 처음 13장, 고른 것은 도판 차례로, 읽을 수 없으면 처음 값', () => {
  expect(CORE_DEFAULT).toHaveLength(13)
  expect(parseCore(null)).toEqual(CORE_DEFAULT)
  expect(parseCore('{깨짐')).toEqual(CORE_DEFAULT)
  expect(parseCore('[]')).toEqual(CORE_DEFAULT)
  expect(parseCore('["sun","없는도판","aerial"]')).toEqual(['aerial', 'sun'])
})

// 겹친 공원·녹지를 하나로 (2026-12-23 사용자: "근린공원 레이어가 여러 겹 — 확실한 값 하나만"): 지어낸 네모 공원으로 봄.
import { area, feature } from '@turf/turf'
import { describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { parkDate, singleParks, type ParkSource } from '../src/diagrams/parkOverlap'
import { fakeSiteProject } from './fixtures/fakeSite'
import { ll } from './fixtures/fakeTerrain'

const rect = (x0: number, y0: number, x1: number, y1: number) => ({ type: 'Polygon' as const, coordinates: [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]] })
const park = (name: string, b: [number, number, number, number], props: Record<string, unknown> = {}): ParkSource => ({ name, geom: rect(...b), props })
const names = (l: ParkSource[]) => l.map((p) => p.name)
const m2 = (p: ParkSource) => area(feature(p.geom))

describe('겹친 공원', () => {
  test('두 자료에 같은 공원이 있으면 하나만, 떨어진 공원은 그대로', () => {
    const { kept, dropped } = singleParks([park('시험근린공원', [0, 0, 100, 80]), park('다른어린이공원', [300, 0, 340, 40]), park('근린공원', [0.5, 0.5, 100.4, 80.2], { present_sn: '00000UQ153PS202204270001' })])
    expect(kept.length).toBe(2)
    expect(names(dropped)).toEqual(['시험근린공원'])
  })

  test("종류를 모르는 옛 큰 경계('공원')보다 이름이 분명한 공원, 옛 고시보다 새 고시", () => {
    const old = park('공원', [0, 0, 200, 100], { present_sn: '00000UQ153PS202501010001' })
    const { kept } = singleParks([old, park('근린공원', [0, 0, 120, 100])])
    expect(names(kept)).toEqual(['근린공원'])
    const two = singleParks([park('소공원', [0, 0, 60, 60], { ntfc_sn: '00000NTC199803020001' }), park('어린이공원', [0, 0, 60, 60], { ntfc_sn: '00000NTC202103020001' })])
    expect(names(two.kept)).toEqual(['어린이공원'])
  })

  test('조금만 겹치면 겹친 데만 잘라 내 한 겹으로 (가는 부스러기는 버림)', () => {
    const { kept } = singleParks([park('완충녹지', [0, 0, 100, 20]), park('근린공원', [80, 0, 200, 100])])
    expect(names(kept)).toEqual(['완충녹지', '근린공원'])
    expect(m2(kept[0])).toBeGreaterThan(1550)
    expect(m2(kept[0])).toBeLessThan(1650)
    expect(m2(kept[1])).toBeGreaterThan(11900)
  })

  test('고시 날짜: 고시 번호·현황 번호·연도에서', () => {
    expect(parkDate({ present_sn: '00000UQ151PS202204278457' })).toBe(20220427)
    expect(parkDate({ dyear: '2019' })).toBe(20190000)
    expect(parkDate({})).toBe(0)
  })

  test('도판 자료에도 한 겹으로, 겹친 것을 저마다 빼 둔 설정은 못 찾음이 되지 않음', () => {
    const p = fakeSiteProject()
    const twin = { ...p.collected.LT_C_UQ162!, features: [{ type: 'Feature' as const, geometry: p.collected.LT_C_UQ162!.features[0].geometry, properties: { dgm_nm: '어린이공원', mls_nam: '공원', present_sn: '00000UQ153PS202204270001' } }] }
    const q = { ...p, collected: { ...p.collected, LT_C_UPISUQ153: { ...twin, layerId: 'LT_C_UPISUQ153' } } } as typeof p
    const d = buildDiagramData(q) as DiagramData
    const parks = d.parks.filter((a) => a.extra.kind === 'park')
    expect(parks.map((a) => a.name)).toEqual(['어린이공원'])
    const at = (id: string, name: string) => ({ id, layer: 'park' as const, lon: ll(-200, 200)[0], lat: ll(-200, 200)[1], name })
    const hid = buildDiagramData({ ...q, edits: { ...q.edits, hides: [at('a', '시험어린이공원'), at('b', '어린이공원')] } } as typeof p) as DiagramData
    expect(hid.parks.filter((a) => a.extra.kind === 'park')).toEqual([])
    expect(hid.hidden.missing).toEqual([])
  })
})

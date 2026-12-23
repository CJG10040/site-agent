// ⑩ 모형 설정·자료가 옆 판에 숨어 있어도 바꾼 것을 알 수 있어야 함 (2026-12-22 화면 정리)
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONTOUR } from '../src/export/contourJob'
import { DIM_DEFS } from '../src/export/modelDims'
import { itemsOfLevel } from '../src/export/modelItems'
import { DEFAULT_TREES } from '../src/export/trees'
import { DEFAULT_ROOF_R } from '../src/model/applyRoofs'
import { changedContour, changedDimLabels, changedRender, changedSources } from '../src/model/modelSettingsDiff'

const none = (o: Record<string, string[]>) => Object.values(o).flat()

describe('기본값과 다르게 바꾼 ⑩ 모형 설정', () => {
  it('처음 설정·예전 프로젝트(빈 칸)는 아무것도 표시하지 않음', () => {
    for (const level of ['light', 'normal', 'detail'] as const) expect(none(changedRender({ level, items: itemsOfLevel(level) }))).toEqual([])
    expect(none(changedContour({ ...DEFAULT_CONTOUR }))).toEqual([])
    expect(none(changedSources({}))).toEqual([])
    expect(none(changedSources({ roofRadiusM: DEFAULT_ROOF_R, trees: { ...DEFAULT_TREES }, treeEdits: { add: [], remove: [], rows: [] } }))).toEqual([])
    expect(changedDimLabels(undefined)).toEqual([])
  })

  it('끈 항목과 더 켠 항목을 이름으로', () => {
    const items = [...itemsOfLevel('light').filter((x) => x !== 'buildings'), 'contours']
    expect(changedRender({ level: 'light', items }).items).toEqual(['건물 매스 끔', '등고선 켬'])
  })

  it('면 품질은 단계와 다르게 고른 부분만', () => {
    const base = { level: 'detail' as const, items: itemsOfLevel('detail') }
    expect(changedRender({ ...base, quality: 'max' }).quality).toEqual([])
    expect(changedRender({ ...base, quality: 'max', qualityBy: { road: 'normal' } }).quality).toEqual(['도로·인도·다리 면 보통'])
  })

  it('대지 평평하게 (처음 꺼짐)', () => {
    const base = { level: 'detail' as const, items: itemsOfLevel('detail') }
    expect(changedRender({ ...base, siteFlat: false }).site).toEqual([])
    expect(changedRender({ ...base, siteFlat: true }).site).toEqual(['대지 평평하게'])
  })

  it('재질과 항공사진 — 키가 없거나 재질이 없으면 항공사진은 들어가지 않으므로 세지 않음', () => {
    const base = { level: 'detail' as const, items: itemsOfLevel('detail') }
    expect(changedRender({ ...base, material: 'tex' }).material).toEqual([])
    expect(changedRender({ ...base, material: 'white', aerial: true }, true).material).toEqual(['흰 모형', '항공사진'])
    expect(changedRender({ ...base, aerial: true }, false).material).toEqual([])
    expect(changedRender({ ...base, material: 'none', aerial: true }, true).material).toEqual(['재질 없음'])
  })

  it('어림 치수는 고친 칸만, 기본값과 같은 값은 세지 않음', () => {
    const [a, b] = DIM_DEFS
    expect(changedDimLabels({ [a.key]: a.def + a.step, [b.key]: b.def })).toEqual([a.label])
    // 콘타 탭은 하천·다리 묶음만
    const river = DIM_DEFS.find((d) => d.group === 'river')!
    expect(changedDimLabels({ [a.key]: a.def + a.step, [river.key]: river.def + river.step }, 'river')).toEqual([river.label])
  })

  it('콘타 재료 판·도로, 지붕 반경·나무', () => {
    expect(changedContour({ ...DEFAULT_CONTOUR, sheetW: 900, sheetH: 1800, roads: 'pieces' })).toEqual({ sheet: ['900×1800mm'], roads: ['따로 자른 조각'] })
    // 축척·두께·크기는 늘 보이는 칸
    expect(none(changedContour({ ...DEFAULT_CONTOUR, scale: 200, thickness: 5, sizeMm: 300 }))).toEqual([])
    const s = changedSources({ roofRadiusM: DEFAULT_ROOF_R + 100, trees: { ...DEFAULT_TREES, spacing: 6 }, treeEdits: { add: [{ lon: 0, lat: 0 }], remove: [], rows: [] } })
    expect(s).toEqual({ roof: [`조회 반경 ${DEFAULT_ROOF_R + 100}m`], trees: ['길 가로수', '심은 나무 1'] })
  })
})

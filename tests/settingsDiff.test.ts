// ⑥ 도판 설정이 옆 판에 숨어 있어도 바꾼 것을 알 수 있어야 함 (2026-12-22 화면 정리)
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/diagrams/render'
import { changedSettings } from '../src/diagrams/settingsDiff'
import type { DiagramSettings } from '../src/model/types'

const all = (s: DiagramSettings, has?: Parameters<typeof changedSettings>[1]) => Object.values(changedSettings(s, has)).flat()

describe('기본값과 다르게 바꾼 도판 설정', () => {
  it('처음 설정이면 아무것도 표시하지 않음', () => {
    expect(all({ ...DEFAULT_SETTINGS })).toEqual([])
  })

  it('나중에 생긴 칸이 비어 있는 예전 프로젝트도 바꾼 것으로 세지 않음', () => {
    const old = { ...DEFAULT_SETTINGS }
    delete old.sheetLayout
    delete old.subtitleEn
    delete old.ramp
    expect(all(old)).toEqual([])
  })

  it('바꾼 칸을 그 묶음에 이름으로 알려 줌', () => {
    const c = changedSettings({ ...DEFAULT_SETTINGS, sunDay: 'summer', siteMark: 'fill', highFloors: 15, cam3d: { az: 45 }, panelView: true, ramp: 'cool' })
    expect(c).toEqual({ color: ['단계색'], time: ['날짜'], sheet: ['대지 표시'], basis: ['고층'], view3d: ['방향'], panel: ['켬'] })
  })

  it('색: 되돌려 비어 있는 고침은 세지 않고, 도판별 색은 장수로', () => {
    expect(changedSettings({ ...DEFAULT_SETTINGS, colors: { seq: ['', '', ''] } }).color).toEqual([])
    expect(changedSettings({ ...DEFAULT_SETTINGS, colors: { accent: '#0055ff' }, panelStyles: { use: { palette: 'std' }, far: { palette: 'std' } } }).color).toEqual(['직접 고친 색', '따로 정한 도판 2장'])
  })

  it('자료가 없어 칸이 안 보이는 설정은 세지 않음 (열어도 찾을 수 없으므로)', () => {
    const s = { ...DEFAULT_SETTINGS, windSeason: 2, planFloors: 12, speedSnap: 0 }
    expect(all(s, { wind: false, env: false, speeds: 0 })).toEqual([])
    expect(all(s, { wind: true, env: true, speeds: 3 })).toEqual(['바람장미', '속도 장면', '계획 층수'])
  })

  it('가장 최근 속도 장면을 직접 골라도 기본값과 같은 그림이라 세지 않음', () => {
    expect(all({ ...DEFAULT_SETTINGS, speedSnap: 2 }, { wind: true, env: true, speeds: 3 })).toEqual([])
  })
})

// ⑥ 도판 설정에서 기본값과 다르게 바꾼 것 (2026-12-22 화면 정리): 설정이 옆 판에 숨어 있어도
// [설정] 단추의 숫자와 묶음 머리 글로 무엇을 바꿨는지 알 수 있게 한다. 그림에는 영향 없음.

import type { DiagramSettings, PaletteEdit } from '../model/types'
import { DEFAULT_SETTINGS } from './render'
import { CAM_DEFAULT } from './view3d'

export type SettingsGroup = 'color' | 'time' | 'sheet' | 'basis' | 'view3d' | 'panel'

const edited = (e: PaletteEdit | undefined): boolean => !!e && Object.values(e).some((v) => (Array.isArray(v) ? v.some(Boolean) : !!v))

/** 이 프로젝트에 있는 자료 — 자료가 없어 칸이 안 보이는 설정은 세지 않음 */
export interface HasData {
  wind: boolean
  env: boolean
  /** 도로 속도 장면 수 */
  speeds: number
}

/** 묶음마다 바꾼 칸 이름 (비면 모두 기본값). PNG 크기는 '모두 받기'에 따로 표시 */
export function changedSettings(s: DiagramSettings, has: HasData = { wind: true, env: true, speeds: Infinity }): Record<SettingsGroup, string[]> {
  const D = DEFAULT_SETTINGS
  const pick = (list: [boolean, string][]) => list.filter(([on]) => on).map(([, label]) => label)
  const cam = { ...CAM_DEFAULT, ...(s.cam3d ?? {}) }
  const styled = Object.keys(s.panelStyles ?? {}).length
  const over = Object.keys(s.panelOver ?? {}).length
  return {
    color: pick([
      [!!s.theme, '테마색'],
      [!s.theme && s.palette !== D.palette, '묶음'],
      [(s.ramp ?? 'auto') !== 'auto', '단계색'],
      [edited(s.colors), '직접 고친 색'],
      [styled > 0, `따로 정한 도판 ${styled}장`],
    ]),
    time: pick([
      [s.sunDay !== D.sunDay, '날짜'],
      [s.sunHour !== D.sunHour, '그림자 시각'],
      [has.wind && s.windSeason !== D.windSeason, '바람장미'],
      [s.speedSnap >= 0 && s.speedSnap < has.speeds - 1, '속도 장면'],
    ]),
    sheet: pick([
      [(s.sheetLayout ?? D.sheetLayout) !== D.sheetLayout, '판형'],
      [s.frame !== D.frame, '틀'],
      [s.siteMark !== D.siteMark, '대지 표시'],
      [s.background !== D.background, '바탕'],
      [s.subtitleEn === false, '영문 부제'],
      [s.fieldStyle !== D.fieldStyle, '칠하기'],
      [s.windStyle !== D.windStyle, '바람 실험'],
      [s.terrainShade !== D.terrainShade, '지형 음영'],
    ]),
    basis: pick([
      [s.highFloors !== D.highFloors, '고층'],
      [s.lowFloors !== D.lowFloors, '저층'],
      [has.env && s.planFloors !== D.planFloors, '계획 층수'],
      [s.sectionAngle !== D.sectionAngle, '단면 방향'],
      [s.sectionRange !== D.sectionRange, '단면 범위'],
      [s.sectionVex !== D.sectionVex, '단면 높이'],
    ]),
    view3d: pick([
      [cam.az !== CAM_DEFAULT.az, '방향'],
      [cam.tilt !== CAM_DEFAULT.tilt, '기울기'],
      [cam.vex !== CAM_DEFAULT.vex, '높이'],
    ]),
    panel: pick([
      [!!s.panelView, '켬'],
      [!!s.panelRules, '규칙'],
      [over > 0, `따로 바꾼 도판 ${over}장`],
    ]),
  }
}

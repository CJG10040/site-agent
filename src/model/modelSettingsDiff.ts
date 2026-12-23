// ⑩ 3D 모형 설정에서 기본값과 다르게 바꾼 것 (2026-12-22 화면 정리): 설정이 옆 판에 숨어 있어도
// 단추의 숫자와 묶음 머리 글로 무엇을 바꿨는지 알 수 있게 한다. 모형에는 영향 없음.

import { DEFAULT_CONTOUR, ROAD_MODE_LABEL } from '../export/contourJob'
import { changedDims, DIM_DEFS, dimsOf, type DimGroup } from '../export/modelDims'
import { itemsOfLevel, MODEL_ITEMS } from '../export/modelItems'
import { QUALITY_PARTS, qualityLabel, qualityOf } from '../export/modelQuality'
import { MATERIAL_STYLES } from '../export/renderMaterials'
import { DEFAULT_TREES, treeSettingsOf } from '../export/trees'
import { DEFAULT_ROOF_R } from './applyRoofs'
import type { ContourSettings, Project, RenderModelSettings } from './types'

const pick = (list: [boolean, string][]) => list.filter(([on]) => on).map(([, label]) => label)

/** 렌더링 모델: 내 대지, 디테일 단계에서 따로 켜고 끈 항목, 면 품질 단계와 다르게 고른 부분, 렌더 재질 (항공사진은 키가 있어야 들어가므로 없으면 세지 않음) */
export function changedRender(r: RenderModelSettings, hasKey = true): { site: string[]; items: string[]; quality: string[]; material: string[] } {
  const base = new Set<string>(itemsOfLevel(r.level))
  const on = new Set(r.items)
  const material = r.material ?? 'tex'
  return {
    site: pick([[!!r.siteFlat, '대지 평평하게']]),
    items: MODEL_ITEMS.filter((it) => base.has(it.id) !== on.has(it.id)).map((it) => `${it.label} ${on.has(it.id) ? '켬' : '끔'}`),
    quality: QUALITY_PARTS.filter((p) => qualityOf(r)[p.id] !== (r.quality ?? 'normal')).map((p) => `${p.label} ${qualityLabel(qualityOf(r)[p.id])}`),
    material: pick([
      [material !== 'tex', MATERIAL_STYLES.find((s) => s.id === material)?.label ?? material],
      [!!r.aerial && hasKey && material !== 'none', '항공사진'],
    ]),
  }
}

/** 어림 치수: 고친 칸 이름 (콘타 모형에는 하천·다리 묶음만 들어가므로 그 묶음만 셀 수 있게) */
export function changedDimLabels(dims: Partial<Record<string, number>> | undefined, group?: DimGroup): string[] {
  const ch = changedDims(dimsOf(dims))
  return DIM_DEFS.filter((d) => d.key in ch && (!group || d.group === group)).map((d) => d.label)
}

/** 콘타 모형: 재료 판 크기·도로 처리 (축척·두께·크기는 늘 보이는 칸이라 뺌) */
export function changedContour(s: ContourSettings): { sheet: string[]; roads: string[] } {
  const D = DEFAULT_CONTOUR
  return {
    sheet: pick([[s.sheetW !== D.sheetW || s.sheetH !== D.sheetH, `${s.sheetW}×${s.sheetH}mm`]]),
    roads: pick([[s.roads !== D.roads, ROAD_MODE_LABEL[s.roads]]]),
  }
}

/** 모형에 쓰는 자료: 지붕 조회 반경, 나무 규칙·직접 심은 것 */
export function changedSources(p: Pick<Project, 'roofRadiusM' | 'trees' | 'treeEdits'>): { roof: string[]; trees: string[] } {
  const t = treeSettingsOf(p.trees)
  const D = DEFAULT_TREES
  const e = p.treeEdits
  return {
    roof: pick([[(p.roofRadiusM ?? DEFAULT_ROOF_R) !== DEFAULT_ROOF_R, `조회 반경 ${p.roofRadiusM}m`]]),
    trees: pick([
      [t.street !== D.street || t.minWidth !== D.minWidth || t.spacing !== D.spacing, '길 가로수'],
      [t.park !== D.park || t.parkSpacing !== D.parkSpacing, '공원·녹지'],
      [!!e?.add.length, `심은 나무 ${e?.add.length}`],
      [!!e?.rows.length, `심은 줄 ${e?.rows.length}`],
      [!!e?.remove.length, `지운 자리 ${e?.remove.length}`],
    ]),
  }
}

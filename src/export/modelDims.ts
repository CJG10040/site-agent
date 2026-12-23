// 어림 치수 (2026-11-17 사용자 요청: 기본 모델링에서 어림으로 넣는 모든 치수를 고칠 수 있게, 기본값은 그대로).
// 인터뷰: 층고는 3D 모형에만(도판·환경 계산은 diagrams/data.ts의 층고 그대로), 프로젝트마다 저장 + '내 기본값'(이 브라우저),
// 작업대에 묶음별로 접어 보여 줌, 나무 높이는 수종마다.
// 여기 기본값(def)이 예전 코드의 고정 숫자와 같아야 함 — 기본값 그대로면 예전과 똑같은 모형.

import type { Bld } from '../diagrams/data'
import { FLOOR_RULES, heightOfFloors, type FloorRules, type UseClass } from '../lib/heightRule'
import { localKey, PREVIEW_PR } from '../lib/previewMode'

export type DimGroup = 'bld' | 'road' | 'river' | 'rail' | 'street' | 'tree'

export const DIM_GROUPS: { id: DimGroup; label: string; note?: string }[] = [
  { id: 'bld', label: '건물·지붕', note: '층고는 실측 높이가 없는 건물에만 — 높이 = 용도별 더하는 값(괄호) + 층고 × 층수, 층당 2.5~8m로 자름 (2026-12-03, 실측 2.3만 동에서 맞춘 값). 고친 값은 3D 모형에만 쓰고 도판·환경 계산은 기본값 그대로' },
  { id: 'road', label: '도로·바닥' },
  { id: 'river', label: '하천·다리', note: '하천 깊이 강조: 0% 자료 그대로(물 면 = 가까운 물가 땅 중 가장 낮은 높이) · 100% 처음 값 · 150% 더 깊게. 하천 치수는 콘타 모형의 땅 모양에도 들어감' },
  { id: 'rail', label: '철도', note: '선로는 수치지도 선로 한 줄마다 자갈 둑 + 레일 두 줄(표준궤 1.435m) + 침목(항목에서 켜고 끔, 콘크리트 2.4m). 역 구내에서 5m 안 이웃 선로는 둑을 한 판으로(8m까지 차츰 따로). 승강장 높이는 레일 윗면에서' },
  { id: 'street', label: '가로 시설' },
  { id: 'tree', label: '나무 (수종별 보통 높이)', note: '그루마다 ±12% 다르게' },
]

export interface DimDef {
  key: DimKey
  group: DimGroup
  label: string
  unit: 'm' | '°' | '%'
  def: number
  min: number
  max: number
  step: number
}

const D = (key: DimKey, group: DimGroup, label: string, unit: DimDef['unit'], def: number, min: number, max: number, step: number): DimDef => ({ key, group, label, unit, def, min, max, step })

export type DimKey =
  | 'floorDetached'
  | 'floorApt'
  | 'floorNbhd1'
  | 'floorNbhd2'
  | 'floorOffice'
  | 'floorEdu'
  | 'floorRelig'
  | 'floorOther'
  | 'floorFactory'
  | 'floorUnknown'
  | 'parapetH'
  | 'parapetW'
  | 'pitchGable'
  | 'pitchMetal'
  | 'curbH'
  | 'curbW'
  | 'laneW'
  | 'laneDouble'
  | 'dashOn'
  | 'dashOff'
  | 'zebraBar'
  | 'zebraGap'
  | 'hatchW'
  | 'hatchGap'
  | 'hatchEdge'
  | 'bumpH'
  | 'roadLift'
  | 'riverDepth'
  | 'waterCarve'
  | 'bankStep'
  | 'bankSlope'
  | 'groundSoft'
  | 'clearance'
  | 'thickRoad'
  | 'thickWalk'
  | 'thickRail'
  | 'thickOver'
  | 'railRoad'
  | 'railWalk'
  | 'spanRoad'
  | 'spanWalk'
  | 'spanOver'
  | 'overH'
  | 'overGrade'
  | 'railBedW'
  | 'railBedH'
  | 'platformH'
  | 'platformRoofH'
  | 'railTieGap'
  | 'shelterW'
  | 'shelterD'
  | 'shelterH'
  | 'lampH'
  | 'lampArm'
  | 'poleH'
  | 'poleD'
  | 'sigCarL'
  | 'sigPedH'
  | 'barrierH'
  | 'barrierGap'
  | 'fenceWall'
  | 'fenceGuard'
  | 'fenceIron'
  | 'fencePed'
  | 'fencePanel'
  | 'fenceWood'
  | 'fenceNoise'
  | 'gateH'
  | 'treeGinkgo'
  | 'treeMeta'
  | 'treeZelkova'
  | 'treeCherry'
  | 'treePlatanus'
  | 'treeFringe'
  | 'treeMaple'
  | 'treeOther'
  | 'treeGarden'

export const DIM_DEFS: DimDef[] = [
  // 건물·지붕
  // 층고 (2026-12-03 용도별 식: 높이 = a + 층고 × 층수 — a는 FLOOR_RULES, 라벨 괄호)
  D('floorDetached', 'bld', '단독주택 층고 (+2.4m)', 'm', 2.4, 2.2, 6, 0.1),
  D('floorApt', 'bld', '공동주택 층고 (+1.1m)', 'm', 2.8, 2.2, 6, 0.1),
  D('floorNbhd1', 'bld', '1종 근린생활 층고', 'm', 3.3, 2.2, 8, 0.1),
  D('floorNbhd2', 'bld', '2종 근린생활 층고 (+0.7m)', 'm', 3.1, 2.2, 8, 0.1),
  D('floorOffice', 'bld', '업무 층고 (+1.0m)', 'm', 3.4, 2.2, 8, 0.1),
  D('floorEdu', 'bld', '교육연구 층고 (+1.4m)', 'm', 3.7, 2.2, 8, 0.1),
  D('floorRelig', 'bld', '종교 층고', 'm', 4.2, 2.2, 10, 0.1),
  D('floorOther', 'bld', '그 밖 비주거 층고 (판매·의료·숙박 등)', 'm', 4.0, 2.2, 8, 0.1),
  D('floorFactory', 'bld', '공장·창고 층고', 'm', 5.0, 2.2, 12, 0.1),
  D('floorUnknown', 'bld', '용도 모름 층고 (+1.5m)', 'm', 2.8, 2.2, 8, 0.1),
  D('parapetH', 'bld', '파라펫 높이', 'm', 1.0, 0, 3, 0.05),
  D('parapetW', 'bld', '파라펫 두께', 'm', 0.2, 0.05, 1, 0.05),
  D('pitchGable', 'bld', '박공 지붕 경사', '°', 25, 5, 50, 1),
  D('pitchMetal', 'bld', '낮은 경사 지붕 (금속)', '°', 8, 1, 30, 1),
  // 도로·바닥
  D('curbH', 'road', '인도·교통섬·연석 높이 (차도보다)', 'm', 0.15, 0, 0.5, 0.01),
  D('curbW', 'road', '연석 폭', 'm', 0.2, 0.05, 0.6, 0.01),
  D('laneW', 'road', '차선 폭', 'm', 0.15, 0.05, 0.5, 0.01),
  D('laneDouble', 'road', '겹선(중앙선) 두 줄 중심 간격', 'm', 0.3, 0.1, 1, 0.01),
  D('dashOn', 'road', '점선 칠한 길이', 'm', 3, 0.5, 20, 0.5),
  D('dashOff', 'road', '점선 빈 길이', 'm', 5, 0.5, 20, 0.5),
  D('zebraBar', 'road', '횡단보도 줄 폭', 'm', 0.45, 0.2, 1.5, 0.05),
  D('zebraGap', 'road', '횡단보도 줄 사이', 'm', 0.45, 0.2, 1.5, 0.05),
  D('hatchW', 'road', '안전지대 빗금 폭', 'm', 0.3, 0.1, 1, 0.05),
  D('hatchGap', 'road', '안전지대 빗금 간격', 'm', 1.2, 0.3, 5, 0.1),
  D('hatchEdge', 'road', '안전지대 테두리 폭', 'm', 0.15, 0.05, 0.5, 0.01),
  D('bumpH', 'road', '과속방지턱 높이', 'm', 0.08, 0.02, 0.3, 0.01),
  D('roadLift', 'road', '도로 면 띄움 (지형 위, 겹쳐 깜빡이지 않게)', 'm', 0.08, 0, 0.5, 0.01),
  // 하천·다리 — 하천 깊이 강조 (2026-11-17 막대 → 2026-11-18 사용자 요청으로 여기로): 둑 마루에서 빼는 깊이 어림에 곱함
  D('riverDepth', 'river', '하천 깊이 강조', '%', 100, 0, 150, 10),
  D('waterCarve', 'river', '물 밑 땅 파기 (물 면 아래)', 'm', 0.6, 0, 3, 0.1),
  D('bankStep', 'river', '둔치가 물보다 높은 만큼 (물가)', 'm', 0.4, 0, 3, 0.1),
  D('bankSlope', 'river', '둔치 비탈 (물가 → 둑)', '%', 30, 5, 100, 1),
  // 2026-12-03 사용자 요청: 둔치·공원 땅이 울퉁불퉁(2m 삼각형 면·제방 단 선)해 부드러움을 조절 — 0이면 자료 그대로
  D('groundSoft', 'river', '둔치·공원·녹지 땅 부드럽게 (평균 내는 반경)', 'm', 6, 0, 30, 1),
  D('clearance', 'river', '다리 밑과 물 사이 여유', 'm', 0.3, 0, 5, 0.1),
  D('thickRoad', 'river', '도로교 상판 두께', 'm', 1.2, 0.3, 4, 0.1),
  D('thickWalk', 'river', '보도교 상판 두께', 'm', 0.5, 0.2, 3, 0.1),
  D('thickRail', 'river', '철교 상판 두께', 'm', 1.5, 0.3, 4, 0.1),
  D('thickOver', 'river', '고가차도 상판 두께', 'm', 1.4, 0.3, 4, 0.1),
  D('railRoad', 'river', '도로교·고가 난간 높이', 'm', 1.0, 0, 2, 0.05),
  D('railWalk', 'river', '보도교 난간 높이', 'm', 1.1, 0, 2, 0.05),
  D('spanRoad', 'river', '도로교·철교 교각 간격', 'm', 25, 5, 100, 1),
  D('spanWalk', 'river', '보도교 교각 간격', 'm', 20, 5, 100, 1),
  D('spanOver', 'river', '고가차도 교각 간격', 'm', 30, 5, 100, 1),
  D('overH', 'river', '고가 밑 높이 (자료에 없을 때)', 'm', 5, 2, 20, 0.5),
  D('overGrade', 'river', '고가 오르막 경사', '%', 6, 1, 15, 0.5),
  // 철도 (2026-12-03 사용자 결정: 자갈 둑 약 5m + 레일 두 줄, 승강장 레일 위 약 1.1m, 지붕은 승강장 위 약 4m)
  D('railBedW', 'rail', '자갈 둑 밑 폭', 'm', 5, 2, 10, 0.1),
  D('railBedH', 'rail', '자갈 둑 높이', 'm', 0.5, 0.1, 2, 0.05),
  D('platformH', 'rail', '승강장 높이 (레일 윗면에서)', 'm', 1.1, 0.2, 2, 0.05),
  D('platformRoofH', 'rail', '승강장 지붕 높이 (승강장에서 지붕 밑까지)', 'm', 4, 2.5, 12, 0.1),
  D('railTieGap', 'rail', '침목 간격 (켰을 때)', 'm', 0.6, 0.4, 1.2, 0.05),
  // 가로 시설
  D('shelterW', 'street', '정류장 쉘터 길이', 'm', 3.6, 1, 15, 0.1),
  D('shelterD', 'street', '정류장 쉘터 깊이', 'm', 1.5, 0.5, 5, 0.1),
  D('shelterH', 'street', '정류장 쉘터 높이', 'm', 2.55, 1.5, 5, 0.05),
  D('lampH', 'street', '가로등 높이', 'm', 8, 2, 20, 0.5),
  D('lampArm', 'street', '가로등 팔 길이', 'm', 1.6, 0.4, 5, 0.1),
  D('poleH', 'street', '지주 높이 (아무것도 안 달린 것)', 'm', 3.5, 1, 12, 0.1),
  D('poleD', 'street', '지주 지름', 'm', 0.16, 0.05, 0.6, 0.01),
  D('sigCarL', 'street', '차량 신호등 길이', 'm', 1.3, 0.3, 3, 0.05),
  D('sigPedH', 'street', '보행 신호등 높이', 'm', 0.85, 0.3, 2, 0.05),
  D('barrierH', 'street', '방호시설 높이', 'm', 0.8, 0.3, 2, 0.05),
  D('barrierGap', 'street', '방호시설 기둥 간격', 'm', 2, 0.5, 10, 0.5),
  D('fenceWall', 'street', '담장 높이', 'm', 1.5, 0.3, 5, 0.1),
  D('fenceGuard', 'street', '가드레일 높이', 'm', 0.8, 0.3, 3, 0.1),
  // 2026-12-23 사용자 요청: 담장·철책을 종류별로 (예전엔 담장·가드레일 두 가지)
  D('fenceIron', 'street', '철책 높이', 'm', 1.5, 0.5, 5, 0.1),
  D('fencePed', 'street', '가드펜스(보행 난간) 높이', 'm', 1.1, 0.5, 2, 0.1),
  D('fencePanel', 'street', '판자담 높이', 'm', 1.8, 0.5, 6, 0.1),
  D('fenceWood', 'street', '울타리 높이', 'm', 1.1, 0.3, 3, 0.1),
  D('fenceNoise', 'street', '소음방지벽 높이', 'm', 3, 1, 12, 0.5),
  D('gateH', 'street', '문주 높이', 'm', 2, 0.5, 6, 0.1),
  // 나무
  D('treeGinkgo', 'tree', '은행나무', 'm', 10, 2, 40, 0.5),
  D('treeMeta', 'tree', '메타세쿼이아', 'm', 15, 2, 40, 0.5),
  D('treeZelkova', 'tree', '느티나무', 'm', 10, 2, 40, 0.5),
  D('treeCherry', 'tree', '왕벚나무', 'm', 8, 2, 40, 0.5),
  D('treePlatanus', 'tree', '플라타너스', 'm', 12, 2, 40, 0.5),
  D('treeFringe', 'tree', '이팝나무', 'm', 7, 2, 40, 0.5),
  D('treeMaple', 'tree', '중국단풍', 'm', 7, 2, 40, 0.5),
  D('treeOther', 'tree', '기타 수종', 'm', 7, 2, 40, 0.5),
  D('treeGarden', 'tree', '정원수 (1:1,000 독립수)', 'm', 4.5, 1, 30, 0.5),
]

export type ModelDims = Record<DimKey, number>

export const DEFAULT_DIMS: ModelDims = Object.fromEntries(DIM_DEFS.map((d) => [d.key, d.def])) as ModelDims

const DEF_BY_KEY = new Map(DIM_DEFS.map((d) => [d.key, d]))

/** 저장된 일부 값 + 기본값 (범위 밖·숫자 아님은 기본값) */
export function dimsOf(p?: Partial<Record<string, number>> | null): ModelDims {
  const out = { ...DEFAULT_DIMS }
  if (p)
    for (const [k, v] of Object.entries(p)) {
      const d = DEF_BY_KEY.get(k as DimKey)
      if (d && typeof v === 'number' && Number.isFinite(v)) out[d.key] = Math.max(d.min, Math.min(d.max, v))
    }
  return out
}

/** 기본값과 다른 것만 (프로젝트에 저장할 때) */
export function changedDims(d: ModelDims): Partial<ModelDims> {
  const out: Partial<ModelDims> = {}
  for (const def of DIM_DEFS) if (Math.abs(d[def.key] - def.def) > 1e-9) out[def.key] = d[def.key]
  return out
}

/** 예전에 따로 저장한 하천 깊이(project.riverDepth, 0~1.5)를 어림 치수로 (2026-11-18: 막대를 어림 치수 안으로 옮김) */
export function projectDims(p: { modelDims?: Partial<Record<string, number>>; riverDepth?: number }): Partial<Record<string, number>> | undefined {
  const old = p.riverDepth
  if (old === undefined || !Number.isFinite(old) || Math.abs(old - 1) < 1e-9 || (p.modelDims && 'riverDepth' in p.modelDims)) return p.modelDims
  return { riverDepth: Math.round(old * 100), ...(p.modelDims ?? {}) }
}

/** 수종 → 치수 키 */
export const TREE_DIM: Record<string, DimKey> = {
  은행나무: 'treeGinkgo',
  메타세쿼이아: 'treeMeta',
  느티나무: 'treeZelkova',
  왕벚나무: 'treeCherry',
  플라타너스: 'treePlatanus',
  이팝나무: 'treeFringe',
  중국단풍: 'treeMaple',
  기타: 'treeOther',
  정원수: 'treeGarden',
}

/** 3D 모형 높이 식: 더하는 값 a는 diagrams/data.ts FLOOR_RULES, 층고 b는 어림 치수 */
export function modelFloorRules(d: ModelDims): FloorRules {
  const b: Record<UseClass, number> = {
    detached: d.floorDetached,
    apt: d.floorApt,
    nbhd1: d.floorNbhd1,
    nbhd2: d.floorNbhd2,
    office: d.floorOffice,
    edu: d.floorEdu,
    relig: d.floorRelig,
    factory: d.floorFactory,
    other: d.floorOther,
    unknown: d.floorUnknown,
  }
  return Object.fromEntries((Object.keys(FLOOR_RULES) as UseClass[]).map((k) => [k, { a: FLOOR_RULES[k].a, b: b[k] }])) as FloorRules
}

/** 3D 모형 건물 높이: 실측 높이, 없으면 용도별 식 (0.1m 단위), 둘 다 없으면 null */
export function modelBldHeight(b: Pick<Bld, 'floors' | 'use' | 'heightM'>, d: ModelDims): number | null {
  if (b.heightM && b.heightM > 0) return b.heightM
  if (b.floors && b.floors > 0) return heightOfFloors(b.floors, b.use, modelFloorRules(d))
  return null
}

/** '내 기본값' (이 브라우저, 새 프로젝트가 이 값으로 시작 — 미리보기 빌드는 따로 저장하되, 미리보기에서 정한 적이 없으면 실제 사이트 값을 읽음) */
const USER_KEY = 'site-agent:model-dims'

export function loadUserDims(): Partial<ModelDims> | null {
  try {
    const s = localStorage.getItem(localKey(USER_KEY)) ?? localStorage.getItem(USER_KEY)
    if (!s) return null
    const v = JSON.parse(s) as unknown
    const d = v && typeof v === 'object' ? changedDims(dimsOf(v as Partial<Record<string, number>>)) : null
    return d && Object.keys(d).length ? d : null
  } catch {
    return null
  }
}

export function saveUserDims(d: Partial<ModelDims> | null): boolean {
  try {
    // 미리보기에서 비운 것은 빈 값으로 적음 (지우면 실제 사이트 값을 다시 읽음)
    if (!PREVIEW_PR && (!d || !Object.keys(d).length)) localStorage.removeItem(USER_KEY)
    else localStorage.setItem(localKey(USER_KEY), JSON.stringify(d ?? {}))
    return true
  } catch {
    return false
  }
}

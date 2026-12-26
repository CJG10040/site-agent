// 라이노 .3dm 쓰기 — rhino3dm(MIT, McNeel)을 내보낼 때만 불러온다 (wasm 약 2.7MB, 브라우저가 되면 64비트판 약 2.8MB).
// 레이어: 정보 / 대지 경계 / 건물(대지 안·주변·층수 모름) / 지형(면·등고선·계곡선) / 도로(면·중심선) / 필지 / 공원·녹지 / 하천
// 지면에 놓이는 선·면은 지형 높이를 따라 얹는다(조금 띄움). 지구 위치(Earth Anchor)에 원점의 경위도·해발을 적는다.

import type { RhinoModule } from 'rhino3dm'
import wasmUrl from 'rhino3dm/rhino3dm.wasm?url'
import wasm64Url from 'rhino3dm/wasm64/rhino3dm.wasm?url'
import { deckOpts, groundOpts, lightMesh, rimOf, SINK, THIN, type LightOpts } from './lightMesh'
import { dashesOf, densify, modelNotes, offsetLine, type Poly, type SiteModel, type XY } from './siteModel'
import { gableGeometry, parapetGeometry, ROOF_LABEL } from './roofs'
import { SHAPE_LABEL, SRC_LABEL, treeShapeTris, type TreeShape, type TreeSrc } from './trees'
import { barrierPosts, barrierRail, boxMesh, densifyLine, hatchStripes, lampBoxes, poleBoxes, ribbon, ringMid, ringParts, shelterBoxes, signalBoxes, signPanels, type SignColor } from './streetDetail'
import type { AerialTex } from './aerialTexture'
import { LAYER_MAT, MATERIAL_STYLES, materialSet, RENDER_HELP, TEX_FILE, texPath, texturesOf, type MaterialStyle, type MatId } from './renderMaterials'
import { textureJpeg } from './textures'
import { belowAtFn, deckZ, lineZ, markZ, pieceZ, railZ, underRoadZ } from './bridges'
import { TREE_SPLIT } from './modelQuality'
import { deckTris } from './bridgeMesh'
import { BANK_LIFT, gridTris, onCorner } from './drape'
import { FENCE_LAYER, fenceMesh, fenceSort } from './fenceShape'
import { roadFaces } from './groundCover'
import { railTieTris, railTris, slabTris } from './railMesh'
import { RAIL_KIND_LABEL } from '../lib/rail'
import { HEIGHT_GRADE_LABEL, type HeightGrade } from '../lib/heightRule'
import type { ModelDims } from './modelDims'
import { aerialUv, ownGroundZ } from './samplers'

type Rgb = [number, number, number]

export interface RenderOptions {
  /** 렌더 재질 방식 (없으면 'none' = 예전처럼 레이어 색만) */
  materials?: MaterialStyle
  /** 지형 면에 입힐 항공사진 (aerialTexture.ts) */
  aerial?: AerialTex | null
}

interface LayerDef {
  key: string
  name: string
  color: Rgb
  parent?: string
}

export const LAYERS: LayerDef[] = [
  { key: 'info', name: '정보', color: [40, 40, 40] },
  { key: 'site', name: '대지 경계', color: [220, 38, 38] },
  // 2026-12-23 내 대지 떼어 내기 (siteGround.ts)
  { key: 'siteGround', name: '내 대지 땅 (주변 지형과 떨어진 덩어리)', color: [236, 220, 184] },
  { key: 'design', name: '설계안', color: [212, 42, 30] },
  { key: 'lawEnvelope', name: '법규_가능영역 (참고용 — 켜서 보기)', color: [230, 140, 40] },
  { key: 'bldg', name: '건물', color: [140, 140, 140] },
  { key: 'bldgAround', name: '주변 건물 (실측 높이·층수 × 용도별 층고)', color: [150, 150, 150], parent: 'bldg' },
  { key: 'bldgSite', name: '대지 안 기존 건물', color: [230, 150, 150], parent: 'bldg' },
  { key: 'bldgUnknown', name: '층수 모름 (발자국만)', color: [190, 190, 190], parent: 'bldg' },
  { key: 'bldgMinor', name: '지붕 구조물·가건물 (수치지도, 발자국)', color: [200, 190, 170], parent: 'bldg' },
  { key: 'roofPitched', name: '경사 지붕 (박공 25°·금속 8°, 건축물대장 지붕 구조 또는 규칙)', color: [160, 100, 80], parent: 'bldg' },
  { key: 'parapet', name: '파라펫 (평지붕 테두리, 높이 1m·두께 20cm 어림 — 건물과 같은 색·재질)', color: [150, 150, 150], parent: 'bldg' },
  { key: 'terrain', name: '지형', color: [150, 120, 90] },
  { key: 'mesh', name: '지형 면', color: [215, 205, 185], parent: 'terrain' },
  { key: 'siteWall', name: '대지 둘레 벽 (평평한 대지와 주변 땅의 높이 차)', color: [185, 177, 163], parent: 'terrain' },
  { key: 'contour', name: '등고선', color: [176, 130, 90], parent: 'terrain' },
  { key: 'contourMajor', name: '계곡선 (굵은 등고선)', color: [130, 85, 50], parent: 'terrain' },
  { key: 'mapContour', name: '수치지도 등고선 (원본)', color: [150, 95, 60], parent: 'terrain' },
  { key: 'spot', name: '표고점·기준점 (이름 = 해발)', color: [120, 70, 40], parent: 'terrain' },
  { key: 'wall', name: '옹벽·석축·제방', color: [70, 70, 70], parent: 'terrain' },
  { key: 'cutfill', name: '절토·성토', color: [160, 120, 80], parent: 'terrain' },
  { key: 'garage', name: '지하주차장 출입구 (경사로 자리 표시 — 땅은 매끈하게 둠)', color: [59, 59, 62], parent: 'terrain' },
  { key: 'road', name: '도로', color: [90, 90, 90] },
  { key: 'roadSurf', name: '도로 면', color: [120, 120, 120], parent: 'road' },
  { key: 'walk', name: '인도 (수치지도, 차도보다 15cm 높게 어림)', color: [190, 180, 160], parent: 'road' },
  { key: 'roadCenter', name: '도로중심선', color: [200, 160, 40], parent: 'road' },
  { key: 'parcel', name: '필지', color: [170, 170, 200] },
  { key: 'park', name: '공원·녹지', color: [90, 160, 90] },
  // 15-E 나무: 수종별 모양 3가지를 블록으로 (블록 정의를 바꾸면 모든 나무가 바뀜), 출처마다 레이어
  { key: 'treeGroup', name: '나무 (블록: 나무_원뿔형·나무_넓은형·나무_둥근형, 높이 10m 기준을 h/10배)', color: [96, 150, 80] },
  { key: 'treeMap', name: '1:1,000 수치지도 가로수·정원수', color: [80, 140, 70], parent: 'treeGroup' },
  { key: 'treeStreet', name: '넓은 길 규칙 가로수 (1:1,000 가로수가 없는 길)', color: [110, 160, 80], parent: 'treeGroup' },
  { key: 'treePark', name: '공원·녹지 규칙 (격자)', color: [90, 150, 100], parent: 'treeGroup' },
  { key: 'treeUser', name: '직접 심은 나무 (⑩ 지도)', color: [60, 130, 60], parent: 'treeGroup' },
  { key: 'treeBlock', name: '나무 블록 정의 (수관·줄기)', color: [96, 150, 80], parent: 'treeGroup' },
  { key: 'river', name: '하천 물 (평평하게, 물 밑 땅은 0.6m 파냄)', color: [70, 140, 200] },
  { key: 'riverbank', name: '하천 둔치 (하천경계 — 물 면 아래)', color: [120, 165, 95] },
  // 2026-12-23 하천 둘레 나눠 그리기 (riverGround.ts)
  { key: 'berm', name: '고수부지 잔디 (제방·옹벽 안쪽, 어림)', color: [150, 190, 110] },
  { key: 'levee', name: '제방 비탈 (풀)', color: [105, 150, 85] },
  { key: 'trail', name: '천변 산책로', color: [217, 207, 189] },
  // 2026-11-16 다리·고가: 수치지도 교량(A007)·고가차도(A009), 높이는 양 끝 도로 높이·경사 6% 어림
  { key: 'bridgeGroup', name: '다리·고가 (수치지도 교량·고가차도, 높이 어림)', color: [150, 150, 150] },
  { key: 'bridgeDeck', name: '상판·교각', color: [175, 172, 165], parent: 'bridgeGroup' },
  { key: 'bridgeRail', name: '난간 (높이 1.0~1.1m)', color: [200, 198, 192], parent: 'bridgeGroup' },
  // 2026-12-03 철도: 수치지도 선로(A015)·승강장(A019)·승강장 지붕(A020), 높이는 땅·철교 상판에서 어림
  { key: 'railGroup', name: '철도 (수치지도 선로·승강장, 높이 어림)', color: [120, 110, 100] },
  { key: 'railBed', name: '자갈 둑 (밑 폭 5m·높이 0.5m 어림)', color: [156, 150, 140], parent: 'railGroup' },
  { key: 'railSteel', name: '레일 (표준궤 1.435m)', color: [85, 88, 93], parent: 'railGroup' },
  { key: 'railTie', name: '침목 (콘크리트 2.4m, 0.6m 간격 어림)', color: [180, 175, 166], parent: 'railGroup' },
  { key: 'platform', name: '승강장 (레일 윗면에서 1.1m 어림)', color: [210, 204, 192], parent: 'railGroup' },
  { key: 'platformRoof', name: '승강장 지붕 (승강장 위 4m 어림, 두께 30cm, 기둥은 뺌)', color: [127, 135, 144], parent: 'railGroup' },
  // 15-F 1:1,000 수치지도·정밀도로지도 디테일 (자료가 있을 때만)
  { key: 'detail', name: '디테일 (1:1,000 수치지도·정밀도로지도)', color: [110, 110, 110] },
  { key: 'stop', name: '정류장 쉘터 (어림 3.6×1.5×2.55m, 도로 쪽이 열림)', color: [70, 80, 95], parent: 'detail' },
  { key: 'stopGlass', name: '정류장 유리', color: [170, 205, 225], parent: 'detail' },
  { key: 'lamp', name: '가로등 (높이 어림 8m, 팔은 도로 쪽)', color: [120, 120, 120], parent: 'detail' },
  { key: 'crosswalk', name: '횡단보도 (줄무늬 45cm 칠·45cm 빔)', color: [245, 245, 245], parent: 'detail' },
  { key: 'island', name: '교통섬 (차도보다 15cm 높게 어림)', color: [200, 196, 186], parent: 'detail' },
  { key: 'safetyPaint', name: '안전지대 표시 (노란 테두리·빗금)', color: [240, 190, 40], parent: 'detail' },
  { key: 'schoolZone', name: '어린이보호구역 (적색 포장)', color: [138, 80, 73], parent: 'detail' },
  // 2026-12-23 담장·철책을 종류별로 (fenceShape.ts)
  { key: 'fence', name: '담장 (높이 1.5m 어림)', color: [170, 160, 150], parent: 'detail' },
  { key: 'fencePanel', name: '판자담 (높이 1.8m 어림)', color: [163, 171, 174], parent: 'detail' },
  { key: 'fenceIron', name: '철책·가드펜스 (높이 철책 1.5m·가드펜스 1.1m 어림)', color: [213, 216, 218], parent: 'detail' },
  { key: 'fenceWood', name: '울타리 (높이 1.1m 어림)', color: [148, 113, 79], parent: 'detail' },
  { key: 'guardrail', name: '가드레일 (수치지도, 높이 0.8m 어림)', color: [201, 204, 208], parent: 'detail' },
  { key: 'noiseWall', name: '소음방지벽 (높이 3m 어림)', color: [147, 165, 171], parent: 'detail' },
  { key: 'gatePost', name: '문주 (높이 2m 어림)', color: [167, 159, 147], parent: 'detail' },
  { key: 'laneWhite', name: '차선 (흰색, 폭 15cm 면)', color: [250, 250, 250], parent: 'detail' },
  { key: 'laneYellow', name: '차선 (황색·중앙선, 폭 15cm 면)', color: [240, 190, 40], parent: 'detail' },
  { key: 'laneBlue', name: '차선 (청색·버스, 폭 15cm 면)', color: [60, 110, 220], parent: 'detail' },
  { key: 'mark', name: '노면표시 (화살표 등 실제 모양, 진행 방향은 주행경로링크)', color: [240, 240, 240], parent: 'detail' },
  { key: 'signal', name: '신호등 (정밀도로지도 높이, 차량등 1.3m·보행등 0.35m 상자 어림)', color: [35, 35, 35], parent: 'detail' },
  { key: 'pole', name: '지주 (신호등·표지판 기둥과 팔)', color: [140, 142, 145], parent: 'detail' },
  { key: 'sign', name: '교통안전표지 (주의·규제·지시·보조, 정밀도로지도 판 크기·높이)', color: [242, 194, 48], parent: 'detail' },
  { key: 'barrier', name: '방호시설 (가드레일·중앙분리대 등, 높이 0.8m 어림)', color: [200, 204, 208], parent: 'detail' },
  { key: 'bump', name: '과속방지턱 (높이 8cm 어림)', color: [232, 185, 35], parent: 'detail' },
  { key: 'hdPath', name: '보도 면 (정밀도로지도)', color: [205, 195, 175], parent: 'detail' },
  { key: 'curb', name: '연석 (정밀도로지도, 폭 20cm·높이 15cm 어림)', color: [175, 172, 165], parent: 'detail' },
]

/** 어림 치수(modelDims)가 들어간 레이어 이름 — 기본값이면 위 LAYERS 이름과 같은 글 */
const mStr = (v: number) => String(Math.round(v * 100) / 100)
const cmStr = (v: number) => String(Math.round(v * 100))
const f1Str = (v: number) => (Math.abs(v * 10 - Math.round(v * 10)) < 1e-9 ? v.toFixed(1) : mStr(v))
export const DIM_LAYER_NAME: Record<string, (d: ModelDims) => string> = {
  roofPitched: (d) => `경사 지붕 (박공 ${mStr(d.pitchGable)}°·금속 ${mStr(d.pitchMetal)}°, 건축물대장 지붕 구조 또는 규칙)`,
  parapet: (d) => `파라펫 (평지붕 테두리, 높이 ${mStr(d.parapetH)}m·두께 ${cmStr(d.parapetW)}cm 어림 — 건물과 같은 색·재질)`,
  walk: (d) => `인도 (수치지도, 차도보다 ${cmStr(d.curbH)}cm 높게 어림)`,
  river: (d) => `하천 물 (평평하게, 물 밑 땅은 ${mStr(d.waterCarve)}m 파냄)`,
  bridgeRail: (d) => {
    const lo = Math.min(d.railRoad, d.railWalk)
    const hi = Math.max(d.railRoad, d.railWalk)
    return `난간 (높이 ${lo === hi ? f1Str(lo) : `${f1Str(lo)}~${f1Str(hi)}`}m)`
  },
  railBed: (d) => `자갈 둑 (밑 폭 ${mStr(d.railBedW)}m·높이 ${mStr(d.railBedH)}m 어림)`,
  railTie: (d) => `침목 (콘크리트 2.4m, ${mStr(d.railTieGap)}m 간격 어림)`,
  platform: (d) => `승강장 (레일 윗면에서 ${mStr(d.platformH)}m 어림)`,
  platformRoof: (d) => `승강장 지붕 (승강장 위 ${mStr(d.platformRoofH)}m 어림, 두께 30cm, 기둥은 뺌)`,
  stop: (d) => `정류장 쉘터 (어림 ${mStr(d.shelterW)}×${mStr(d.shelterD)}×${mStr(d.shelterH)}m, 도로 쪽이 열림)`,
  lamp: (d) => `가로등 (높이 어림 ${mStr(d.lampH)}m, 팔은 도로 쪽)`,
  crosswalk: (d) => `횡단보도 (줄무늬 ${cmStr(d.zebraBar)}cm 칠·${cmStr(d.zebraGap)}cm 빔)`,
  island: (d) => `교통섬 (차도보다 ${cmStr(d.curbH)}cm 높게 어림)`,
  fence: (d) => `담장 (높이 ${mStr(d.fenceWall)}m 어림)`,
  fencePanel: (d) => `판자담 (높이 ${mStr(d.fencePanel)}m 어림)`,
  fenceIron: (d) => `철책·가드펜스 (높이 철책 ${mStr(d.fenceIron)}m·가드펜스 ${mStr(d.fencePed)}m 어림)`,
  fenceWood: (d) => `울타리 (높이 ${mStr(d.fenceWood)}m 어림)`,
  guardrail: (d) => `가드레일 (수치지도, 높이 ${mStr(d.fenceGuard)}m 어림)`,
  noiseWall: (d) => `소음방지벽 (높이 ${mStr(d.fenceNoise)}m 어림)`,
  gatePost: (d) => `문주 (높이 ${mStr(d.gateH)}m 어림)`,
  laneWhite: (d) => `차선 (흰색, 폭 ${cmStr(d.laneW)}cm 면)`,
  laneYellow: (d) => `차선 (황색·중앙선, 폭 ${cmStr(d.laneW)}cm 면)`,
  laneBlue: (d) => `차선 (청색·버스, 폭 ${cmStr(d.laneW)}cm 면)`,
  signal: (d) => `신호등 (정밀도로지도 높이, 차량등 ${mStr(d.sigCarL)}m·보행등 0.35m 상자 어림)`,
  barrier: (d) => `방호시설 (가드레일·중앙분리대 등, 높이 ${mStr(d.barrierH)}m 어림)`,
  bump: (d) => `과속방지턱 (높이 ${cmStr(d.bumpH)}cm 어림)`,
  curb: (d) => `연석 (정밀도로지도, 폭 ${cmStr(d.curbW)}cm·높이 ${cmStr(d.curbH)}cm 어림)`,
}

/** wasm 쪽 메모리 풀기 (타입 선언에는 없지만 embind 객체마다 있음) */
export function free(o: unknown) {
  ;(o as { delete?: () => void } | null)?.delete?.()
}

let rhinoP: Promise<RhinoModule> | null = null
let rhinoBits: 32 | 64 = 32

/**
 * 브라우저가 64비트 wasm 메모리(memory64)를 아는지 — 메모리 한 칸만 있는 아주 작은 모듈로 물어봄.
 * 크롬·엣지 133+, 파이어폭스 134+는 됨, 사파리는 아직 안 됨 (2026-12)
 */
export function hasWasm64(): boolean {
  try {
    return typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 5, 3, 1, 4, 0]))
  } catch {
    return false
  }
}

/**
 * 라이노 모듈 불러오기. 32비트판은 메모리를 2GB까지만 써서 큰 모형(1.5km '자세히'·2~3km '보통')은 파일을 쓰다 모자람 (2026-12-18):
 * 브라우저가 되면 같은 패키지의 64비트판(16GB까지)을 쓰고, 안 되거나 못 불러오면 32비트판
 */
export function loadRhino(): Promise<RhinoModule> {
  type Start = (o: object) => Promise<RhinoModule>
  rhinoP ??= (async () => {
    if (hasWasm64())
      try {
        const m = await import('rhino3dm/wasm64/rhino3dm.module.js')
        const r = await (m.default as Start)({ locateFile: () => wasm64Url })
        rhinoBits = 64
        return r
      } catch (e) {
        console.warn('라이노 모듈 64비트판을 못 불러와 32비트판으로', e)
      }
    const m = await import('rhino3dm/rhino3dm.module.js')
    const r = await (m.default as Start)({ locateFile: () => wasmUrl })
    rhinoBits = 32
    return r
  })().catch((e: unknown) => {
    rhinoP = null
    throw e
  })
  return rhinoP
}

/** 지금 불러온 라이노 모듈이 32비트판(메모리 2GB까지)인지 64비트판인지 */
export const rhinoMemoryBits = (): 32 | 64 => rhinoBits

/** 파일이 커서 라이노 모듈 메모리가 모자랄 때 — 화면에 그대로 보이는 말 */
export class RhinoTooBigError extends Error {
  constructor() {
    super(
      "파일이 너무 커서 라이노 모듈 메모리가 모자라 끝까지 쓰지 못했습니다 (쓰다 만 파일은 내려받지 않음) — 범위를 줄이거나 디테일 단계를 낮추거나 재질을 '재질 없음'으로 바꿔 다시 해 보세요" +
        (rhinoBits === 32 ? '. 이 브라우저는 라이노 모듈에 메모리를 2GB까지만 줍니다 — 최신 크롬·엣지·파이어폭스에서는 더 큰 파일도 만들 수 있어요' : ''),
    )
    this.name = 'RhinoTooBigError'
  }
}

/**
 * 끝까지 쓴 .3dm인지: 라이노 파일은 맨 끝에 '파일 끝' 표시(0x7FFF)와 파일 전체 길이를 적는다.
 * 라이노 모듈 메모리가 모자라면 toByteArray가 쓰다 만 앞부분을 알림 없이 돌려줌 (2026-12-18 확인: 가짜 동네 1.5km '자세히'가 128MB에서 잘림 —
 * 잘린 길이는 쓰기 버퍼 크기(2의 거듭제곱 MiB) 근처)
 */
export function is3dmComplete(b: Uint8Array): boolean {
  const n = b.length
  if (n < 32) return false
  const dv = new DataView(b.buffer, b.byteOffset, n)
  // 버전 5 이상: 표시 4바이트 + 길이 8바이트(=8) + 파일 길이 8바이트
  if (dv.getUint32(n - 20, true) === 0x7fff && dv.getUint32(n - 16, true) === 8 && dv.getUint32(n - 12, true) === 0) return dv.getBigUint64(n - 8, true) === BigInt(n)
  // 옛 버전: 표시 4 + 길이 4(=4) + 파일 길이 4
  return dv.getUint32(n - 12, true) === 0x7fff && dv.getUint32(n - 8, true) === 4 && dv.getUint32(n - 4, true) === n
}

/** 문서를 .3dm 바이트로 — 덜 써졌으면 내려받기로 넘기지 않고 알아듣게 멈춤 */
export function write3dm(doc: { toByteArray(): Uint8Array }): Uint8Array {
  const b = doc.toByteArray()
  if (is3dmComplete(b)) return b
  // 메모리를 다 쓴 모듈은 버리고 다음엔 새로 (일꾼은 끝나면 닫히지만 화면 쪽에서 만든 경우를 위해)
  rhinoP = null
  throw new RhinoTooBigError()
}

/**
 * 미터 단위 + 지구 위치(모형 원점 = 대지 중심, 진북 방향) — ⑩ 렌더링 모델과 필지 바닥 파일(starter3dm)이 같은 값.
 * 올린 .3dm은 이 지구 기준점이 대지 중심과 같으면 옮기지 않고 그대로 놓음 (DesignSchemes autoPlace)
 */
export function setSiteOrigin(rhino: RhinoModule, doc: InstanceType<RhinoModule['File3dm']>, origin: SiteModel['origin']): void {
  const st = doc.settings()
  st.modelUnitSystem = rhino.UnitSystem.Meters
  st.modelAbsoluteTolerance = 0.001
  const ea = st.earthAnchorPoint
  ea.earthBasepointLatitude = origin.lat
  ea.earthBasepointLongitude = origin.lon
  ea.earthBasepointElevation = origin.elev ?? 0
  ea.earthBasepointElevationZero = rhino.BasepointZero.MeanSeaLevel
  ea.modelBasePoint = [0, 0, 0]
  const a = (origin.trueNorthDeg * Math.PI) / 180
  ea.modelNorth = [Math.sin(a), Math.cos(a), 0]
  ea.modelEast = [Math.cos(a), -Math.sin(a), 0]
  ea.name = '대지 중심'
  ea.description = `EPSG:5179 X ${origin.x5179.toFixed(2)} Y ${origin.y5179.toFixed(2)}`
  st.earthAnchorPoint = ea
  doc.applicationName = '대지해석 에이전트'
  doc.applicationUrl = 'https://cjg10040.github.io/site-agent/'
}

export interface ExportMeta {
  title: string
  address: string
  collected: string
}

/** 진행 알림: 단계 이름과 0~1 진행 비율 */
export type ExportStep = (label: string, frac?: number) => void

/**
 * 화면이 다시 그려질 틈을 줌 (2026-11-16 사용자 요청: 내려받기 중 멈춘 건지 진행 중인지 모르겠음 —
 * 만드는 동안 쉬지 않고 계산해 진행 글이 한 번도 안 바뀌었음). 탭이 가려져 그리기가 멈춰도 50ms면 넘어감
 */
export function yieldUi(): Promise<void> {
  // 일꾼(Web Worker) 안에서는 그릴 화면이 없음 — 진행 알림은 메시지로 바로 감 (2026-11-17)
  if (typeof document === 'undefined') return Promise.resolve()
  return new Promise((resolve) => {
    let done = false
    const go = () => {
      if (done) return
      done = true
      resolve()
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(go, 0))
    setTimeout(go, 50)
  })
}

export async function siteModelTo3dm(m: SiteModel, meta: ExportMeta, onStep?: ExportStep, ro: RenderOptions = {}): Promise<Uint8Array> {
  let curLabel = ''
  let lastYield = performance.now()
  /** 단계가 바뀔 때: 알리고 화면을 그리게 */
  const step = async (label: string, frac: number) => {
    curLabel = label
    onStep?.(label, frac)
    await yieldUi()
    lastYield = performance.now()
  }
  /** 긴 반복 중간: 0.15초마다 한 번만 알리고 화면을 그리게 */
  const tick = async (frac: number, detail: string) => {
    if (performance.now() - lastYield < 150) return
    onStep?.(`${curLabel} ${detail}`, frac)
    await yieldUi()
    lastYield = performance.now()
  }
  await step('라이노 모듈 불러오는 중', 0.02)
  const rhino = await loadRhino()
  const style = ro.materials ?? 'none'
  const mats = materialSet(style)
  const aerial = mats ? (ro.aerial ?? null) : null
  const doc = new rhino.File3dm()
  try {
    setSiteOrigin(rhino, doc, m.origin)

    // ── 렌더 재질 (2026-11-16): 쓰는 것만 만들어 재질 표에 넣음. PBR + 옛 재질 값 함께
    const matIdx = new Map<MatId, number>()
    const matIndex = (id: MatId): number => {
      const had = matIdx.get(id)
      if (had !== undefined || !mats) return had ?? -1
      const d = mats[id]
      const mat = new rhino.Material()
      mat.name = d.name
      const [r, g, b] = d.base
      mat.diffuseColor = { r, g, b, a: 255 } as unknown as number[]
      if (d.opacity !== undefined) mat.transparency = 1 - d.opacity
      mat.shine = (1 - d.rough) * 255
      mat.reflectivity = d.metal ? 0.5 * d.metal : 0
      mat.toPhysicallyBased()
      const pb = mat.physicallyBased()
      pb.baseColor = { r: r / 255, g: g / 255, b: b / 255, a: 1 }
      pb.roughness = d.rough
      pb.metallic = d.metal ?? 0
      if (d.opacity !== undefined) {
        pb.opacity = d.opacity
        pb.opacityIOR = 1.52
        pb.opacityRoughness = 0
      }
      free(pb)
      const texFile = id === 'aerial' ? aerial?.file : d.tex ? TEX_FILE[d.tex] : undefined
      if (texFile) mat.setBitmapTextureFilename(texPath(texFile))
      if (d.bump) mat.setBumpTextureFilename(texPath(TEX_FILE[d.bump]))
      const i = doc.materials().count
      doc.materials().add(mat)
      free(mat)
      matIdx.set(id, i)
      return i
    }
    /** 레이어의 재질 (지형 면은 항공사진을 입히면 항공사진) */
    const layerMat = (key: string): MatId | undefined => ((key === 'mesh' || (key === 'siteGround' && !m.siteGround?.flat)) && aerial ? 'aerial' : LAYER_MAT[key])

    // 레이어 (부모를 먼저 넣고 id로 잇는다)
    const layerIndex = new Map<string, number>()
    const layerId = new Map<string, string>()
    const hasMap = m.mapYear !== null || m.walls.length > 0 || m.walks.length > 0
    for (const def of LAYERS) {
      if (!hasMap && ['bldgMinor', 'mapContour', 'spot', 'wall', 'cutfill', 'walk'].includes(def.key)) continue
      // 디테일 레이어는 자료가 있을 때만
      const treeHas: Record<string, boolean> = {
        treeGroup: m.trees.length > 0,
        treeBlock: m.trees.length > 0,
        treeMap: m.trees.some((t) => t.src === 'map'),
        treeStreet: m.trees.some((t) => t.src === 'street'),
        treePark: m.trees.some((t) => t.src === 'park'),
        treeUser: m.trees.some((t) => t.src === 'user'),
      }
      if (def.key in treeHas && !treeHas[def.key]) continue
      if (def.key === 'riverbank' && !m.banks.some((a) => !a.kind)) continue
      if ((def.key === 'berm' || def.key === 'levee') && !m.banks.some((a) => a.kind === def.key)) continue
      if (def.key === 'trail' && !m.trails.length) continue
      if (def.key === 'garage' && !m.garages.length) continue
      if (def.key.startsWith('bridge') && !m.decks.length) continue
      const railHas: Record<string, boolean> = {
        railGroup: m.rails.length + m.platforms.length + m.platformRoofs.length > 0,
        railBed: m.rails.length > 0,
        railSteel: m.rails.length > 0,
        railTie: m.railTies && m.rails.length > 0,
        platform: m.platforms.length > 0,
        platformRoof: m.platformRoofs.length > 0,
      }
      if (def.key in railHas && !railHas[def.key]) continue
      const detailHas: Record<string, boolean> = {
        stop: m.stops.length > 0,
        stopGlass: m.stops.length > 0,
        lamp: m.lamps.length > 0,
        crosswalk: m.crosswalks.length > 0,
        island: m.safety.some((s) => s.kind === 'island'),
        safetyPaint: m.safety.some((s) => s.kind === 'painted'),
        schoolZone: m.safety.some((s) => s.kind === 'school'),
        ...Object.fromEntries(Object.values(FENCE_LAYER).map((k) => [k, m.fences.some((w) => !w.old && FENCE_LAYER[fenceSort(w.kind, w.material)] === k)])),
        laneWhite: m.lanes.some((l) => l.color === 'white'),
        laneYellow: m.lanes.some((l) => l.color === 'yellow'),
        laneBlue: m.lanes.some((l) => l.color === 'blue'),
        mark: m.marks.length + m.arrows.length > 0,
        signal: m.signals.length > 0,
        pole: m.poles.length > 0,
        sign: m.signs.length > 0,
        barrier: m.barriers.length > 0,
        bump: m.bumps.length > 0,
        hdPath: m.hdPaths.length > 0,
        curb: m.curbs.length > 0,
      }
      if (def.key === 'detail' && !Object.values(detailHas).some(Boolean)) continue
      if (def.key === 'roofPitched' && !m.buildings.some((b) => b.roof && b.roof.kind !== 'flat')) continue
      if (def.key === 'design' && !m.design) continue
      if (def.key === 'siteGround' && !m.siteGround) continue
      if (def.key === 'siteWall' && !m.siteGround?.wall.length) continue
      if (def.key === 'lawEnvelope' && !m.envelope?.slabs.length) continue
      if (def.key === 'parapet' && !m.buildings.some((b) => b.roof)) continue
      if (def.key in detailHas && !detailHas[def.key]) continue
      const L = new rhino.Layer()
      L.name =
        def.key === 'mesh'
          ? `지형 면 (${m.terrain?.cell ?? 10}m 칸${m.terrainSource === 'map' ? ', 수치지도' : ''})`
          : def.key === 'roadSurf'
            ? m.roadSource === 'centerline'
              ? '도로 면 (도로중심선 폭)'
              : '도로 면 (수치지도 도로경계)'
            : def.key === 'design'
              ? `설계안 ${m.design?.name ?? ''} (올린 매스)`
              : def.key === 'bldgSite'
                ? '대지 안 기존 건물·담장 (분석에서 뺌 — 켜서 참고)'
                : (DIM_LAYER_NAME[def.key]?.(m.dims) ?? def.name)
      L.color = { r: def.color[0], g: def.color[1], b: def.color[2], a: 255 }
      // 대지 안 기존 건물은 꺼 둠 (설계는 빈 대지에서 시작)
      // 법규 가능 영역도 꺼 둠 (2026-11-22 사용자 요청: 늘 보기엔 거슬림 — 켜서 참고)
      if (def.key === 'bldgSite' || def.key === 'lawEnvelope') L.visible = false
      if (def.parent) L.parentLayerId = layerId.get(def.parent) ?? ''
      const lm = mats ? layerMat(def.key) : undefined
      if (lm) L.renderMaterialIndex = matIndex(lm)
      else if (!mats && def.key === 'stopGlass')
        try {
          // 렌더링에서 비치게 (재질: 투명 60%)
          const mat = new rhino.Material()
          mat.name = '정류장 유리'
          mat.transparency = 0.6
          const mi = doc.materials().count
          doc.materials().add(mat)
          free(mat)
          L.renderMaterialIndex = mi
        } catch {
          // 재질을 못 붙여도 레이어 색으로
        }
      const idx = doc.layers().add(L)
      free(L)
      layerIndex.set(def.key, idx)
      layerId.set(def.key, doc.layers().get(idx).id)
    }
    const attrs = (key: string, name = '', user: Record<string, string> = {}, color?: Rgb, mat?: MatId) => {
      const at = new rhino.ObjectAttributes()
      at.layerIndex = layerIndex.get(key) ?? 0
      if (name) at.name = name
      for (const [k, v] of Object.entries(user)) at.setUserString(k, v)
      if (color) {
        // 한 레이어 안에서 색을 나눌 때 (표지판 빨강·노랑·파랑·흰색, 과속방지턱 흰 줄)
        at.colorSource = rhino.ObjectColorSource.ColorFromObject
        at.objectColor = { r: color[0], g: color[1], b: color[2], a: 255 }
      }
      if (mat && mats) {
        // 레이어와 다른 재질 (표지판 색·연석 띠·과속방지턱 흰 줄·나무 수관/줄기)
        at.materialSource = rhino.ObjectMaterialSource.MaterialFromObject
        at.materialIndex = matIndex(mat)
      }
      return at
    }
    /**
     * 메시에 실제 크기 UV를 적음 (재질을 넣을 때만): 무늬 한 장 = tile m.
     * 누운 면은 위에서 내려다본 x·y, 선 면(옆면·벽)은 벽을 따라 잰 길이·높이. 지형 면에 항공사진을 입히면 사진 UV.
     */
    const addUV = (mesh: InstanceType<typeof rhino.Mesh>, key: string, mat?: MatId) => {
      if (!mats) return
      const id = mat ?? layerMat(key)
      if (!id) return
      const vs = mesh.vertices()
      const ns = mesh.normals()
      const tc = mesh.textureCoordinates()
      const n = vs.count
      if (id === 'aerial' && aerial) {
        for (let i = 0; i < n; i++) {
          const p = vs.get(i)
          const [u, v] = aerialUv(aerial.grid, p[0], p[1])
          tc.add(u, v)
        }
        return
      }
      const tile = mats[id].tile ?? 1
      const hasN = ns.count === n
      for (let i = 0; i < n; i++) {
        const p = vs.get(i)
        const nv = hasN ? ns.get(i) : [0, 0, 1]
        if (Math.abs(nv[2]) >= 0.55) tc.add(p[0] / tile, p[1] / tile)
        else {
          const hl = Math.hypot(nv[0], nv[1]) || 1
          tc.add((-p[0] * nv[1] + p[1] * nv[0]) / hl / tile, p[2] / tile)
        }
      }
    }
    const objs = doc.objects()
    const addPolyline = (pts: number[][], key: string, name = '', user: Record<string, string> = {}) => {
      if (pts.length < 2) return
      const c = new rhino.PolylineCurve(pts)
      const at = attrs(key, name, user)
      objs.addCurve(c, at)
      free(c)
      free(at)
    }
    /** 얹는 높이 (구간마다 바꿈: 땅 zAt / 도로 roadAt / 물 waterAt / 상판) */
    let Z: (x: number, y: number) => number = m.zAt
    const draped = (pts: XY[], closed: boolean, lift: number) => {
      const d = densify(pts, 4, closed).map(([x, y]) => [x, y, Z(x, y) + lift])
      if (closed && d.length) d.push([...d[0]])
      return d
    }
    /** 지형에 얹은 면들을 메시 하나로 */
    // 땅이 굽은 데만 나눔 (lightMesh.ts)
    const ground = groundOpts(m)
    const thin = groundOpts(m, THIN)
    const drapedMesh = (polys: Poly[], key: string, name: string, lift: number, o: LightOpts = ground) => {
      if (!polys.length) return
      const mesh = new rhino.Mesh()
      const vs = mesh.vertices()
      const fs = mesh.faces()
      for (const p of polys) {
        const { pts, zs, tris } = lightMesh(p, (x, y) => Z(x, y), o)
        const base = vs.count
        pts.forEach(([x, y], i) => vs.add(x, y, zs[i] + lift))
        for (let i = 0; i < tris.length; i += 3) fs.addTriFace(base + tris[i], base + tris[i + 1], base + tris[i + 2])
      }
      mesh.normals().computeNormals()
      mesh.compact()
      addUV(mesh, key)
      const at = attrs(key, name)
      objs.addMesh(mesh, at)
      free(mesh)
      free(at)
    }

    /** 지형 칸대로 잘라 땅에 꼭 맞게 얹는 면 (drape.ts) — 지형 면을 껐으면 lightMesh로 */
    const fitMesh = (polys: Poly[], key: string, name: string, lift: number) => {
      const t = m.terrain
      if (!t) return drapedMesh(polys, key, name, lift, thin)
      const mb = newMesh()
      for (const p of polys) {
        const { pts, tris } = gridTris(p, t)
        const base = mb.vs.count
        for (const [x, y] of pts) mb.vs.add(x, y, Z(x, y) + lift)
        for (let i = 0; i < tris.length; i += 3) mb.fs.addTriFace(base + tris[i], base + tris[i + 1], base + tris[i + 2])
      }
      addMeshObj(mb, key, name)
    }

    // ── 거리 디테일 메시 도우미 (2026-11-13): 띠·옆면·상자를 메시 하나에 모음
    const R = m.dims.roadLift
    const H = m.dims.curbH
    type MB = { mesh: InstanceType<typeof rhino.Mesh>; vs: ReturnType<InstanceType<typeof rhino.Mesh>['vertices']>; fs: ReturnType<InstanceType<typeof rhino.Mesh>['faces']> }
    const newMesh = (): MB => {
      const mesh = new rhino.Mesh()
      return { mesh, vs: mesh.vertices(), fs: mesh.faces() }
    }
    /** uv = 꼭짓점마다 무늬 자리 (가로·세로 m) — 없으면 면 방향대로 */
    const addMeshObj = (mb: MB, key: string, name: string, user: Record<string, string> = {}, color?: Rgb, mat?: MatId, uv?: number[]) => {
      if (!mb.fs.count) {
        free(mb.mesh)
        return
      }
      mb.mesh.normals().computeNormals()
      mb.mesh.compact()
      if (uv && mats && mb.vs.count * 2 === uv.length) {
        const tile = mats[mat ?? 'stone'].tile ?? 1
        const tc = mb.mesh.textureCoordinates()
        for (let i = 0; i < uv.length; i += 2) tc.add(uv[i] / tile, uv[i + 1] / tile)
      } else addUV(mb.mesh, key, mat)
      const at = attrs(key, name, user, color, mat)
      objs.addMesh(mb.mesh, at)
      free(mb.mesh)
      free(at)
    }
    /** 선을 폭 w 띠로 (지형에 얹어 lift만큼) */
    const addRibbon = (mb: MB, pts: XY[], w: number, lift: number, closed = false) => {
      const d = densifyLine(pts, 2, closed)
      if (d.length < 2) return
      const { left, right } = ribbon(d, w)
      const base = mb.vs.count
      for (let i = 0; i < d.length; i++) {
        mb.vs.add(left[i][0], left[i][1], Z(left[i][0], left[i][1]) + lift)
        mb.vs.add(right[i][0], right[i][1], Z(right[i][0], right[i][1]) + lift)
      }
      for (let i = 0; i + 1 < d.length; i++) mb.fs.addQuadFace(base + 2 * i, base + 2 * i + 1, base + 2 * i + 3, base + 2 * i + 2)
    }
    /** 고리를 따라 세운 옆면 (땅 + lo ~ 땅 + hi): 인도·교통섬·연석 단차 */
    const addSides = (mb: MB, ring: XY[], lo: number, hi: number, closed = true) => {
      const d = densifyLine(ring, 2, closed)
      const base = mb.vs.count
      for (const [x, y] of d) {
        const z = Z(x, y)
        mb.vs.add(x, y, z + lo)
        mb.vs.add(x, y, z + hi)
      }
      for (let i = 0; i + 1 < d.length; i++) mb.fs.addQuadFace(base + 2 * i, base + 2 * i + 2, base + 2 * i + 3, base + 2 * i + 1)
    }
    /** 면을 지형에 얹은 삼각형으로 */
    const addDraped = (mb: MB, polys: Poly[], lift: number, o: LightOpts, sides = false) => {
      for (const p of polys) {
        const face = lightMesh(p, (x, y) => Z(x, y), o)
        const { pts, zs, tris } = face
        const base = mb.vs.count
        pts.forEach(([x, y], i) => mb.vs.add(x, y, zs[i] + lift))
        for (let i = 0; i < tris.length; i += 3) mb.fs.addTriFace(base + tris[i], base + tris[i + 1], base + tris[i + 2])
        if (!sides) continue
        // 옆면은 윗면 테두리와 같은 자리의 점으로 (모서리가 또렷하게 꼭짓점은 따로), 밑은 도로 면에 살짝 묻히게
        const at = new Map<number, number>()
        const id = (i: number) => {
          let v = at.get(i)
          if (v === undefined) {
            v = mb.vs.count
            at.set(i, v)
            mb.vs.add(pts[i][0], pts[i][1], zs[i] + R - SINK)
            mb.vs.add(pts[i][0], pts[i][1], zs[i] + lift)
          }
          return v
        }
        for (const [a, b] of rimOf(face)) {
          const [i, j] = [id(a), id(b)]
          mb.fs.addQuadFace(i, j, j + 1, i + 1)
        }
      }
    }
    /** 올라온 면 (윗면 + 옆면): 인도·교통섬 */
    const addRaised = (polys: Poly[], key: string, name: string, o: LightOpts = ground) => {
      if (!polys.length) return
      const mb = newMesh()
      addDraped(mb, polys, R + H, o, true)
      addMeshObj(mb, key, name)
    }

    // ── 정보
    const notes = modelNotes(m, meta)
    const strings = doc.strings()
    for (const [k, v] of notes) strings.set(k, v)
    {
      const at = attrs('info', '원점')
      objs.addTextDot('원점 (대지 중심)', [0, 0, 0], at)
      free(at)
    }

    /** 삼각형 목록을 넣되 같은 자리 꼭짓점은 하나로 */
    const weldTris = (vs: MB['vs'], fs: MB['fs'], tris: number[], known: (x: number, y: number, z: number) => number = () => -1) => {
      const at = new Map<string, number>()
      const id = (i: number) => {
        const k = `${Math.round(tris[i] * 1e4)},${Math.round(tris[i + 1] * 1e4)},${Math.round(tris[i + 2] * 1e4)}`
        let v = at.get(k)
        if (v === undefined) {
          const old = known(tris[i], tris[i + 1], tris[i + 2])
          at.set(k, (v = old >= 0 ? old : vs.add(tris[i], tris[i + 1], tris[i + 2])))
        }
        return v
      }
      for (let i = 0; i + 8 < tris.length; i += 9) {
        const [a, b, c] = [id(i), id(i + 3), id(i + 6)]
        if (a !== b && b !== c && a !== c) fs.addTriFace(a, b, c)
      }
    }

    // ── 지형 면
    await step('지형 면', 0.06)
    const t = m.terrain
    if (t) {
      const mesh = new rhino.Mesh()
      const vs = mesh.vertices()
      const fs = mesh.faces()
      const id = new Int32Array(t.cols * t.rows).fill(-1)
      for (let r = 0; r < t.rows; r++)
        for (let c = 0; c < t.cols; c++) {
          const z = t.z[r * t.cols + c]
          if (Number.isNaN(z)) continue
          id[r * t.cols + c] = vs.add(t.x0 + c * t.cell, t.y0 - r * t.cell, z)
        }
      for (let r = 0; r + 1 < t.rows; r++)
        for (let c = 0; c + 1 < t.cols; c++) {
          const tl = id[r * t.cols + c]
          const tr = id[r * t.cols + c + 1]
          const bl = id[(r + 1) * t.cols + c]
          const br = id[(r + 1) * t.cols + c + 1]
          // 북서–남동 대각선으로 나눔 (zAt과 같은 방식), 반시계 = 위를 향함. 대지 자리는 빼고 따로 둠
          const cut = t.cut ? t.cut.skip[r * t.cols + c] : 0
          if (tl >= 0 && bl >= 0 && br >= 0 && !(cut & 1)) fs.addTriFace(tl, bl, br)
          if (tl >= 0 && br >= 0 && tr >= 0 && !(cut & 2)) fs.addTriFace(tl, br, tr)
        }
      // 벽 선대로 다시 나눈 칸·대지에서 잘린 칸: 격자 점에 놓인 꼭짓점은 격자 것을 같이 씀 (이음매가 벌어지지 않게)
      if (t.cut)
        weldTris(vs, fs, t.cut.tris, (x, y, z) => {
          const i = onCorner(t, x, y)
          return i >= 0 && Math.abs(t.z[i] - z) < 1e-3 ? id[i] : -1
        })
      mesh.normals().computeNormals()
      mesh.compact()
      addUV(mesh, 'mesh')
      const at = attrs('mesh', aerial ? '지형 면 (항공사진)' : '지형 면')
      objs.addMesh(mesh, at)
      free(mesh)
      free(at)
      // 내 대지 땅: 평평하면 돌출 덩어리(라이노에서 바로 자르고 밀 수 있음), 아니면 지형 그대로 막힌 메시
      const sgd = m.siteGround
      if (sgd?.flat) {
        for (const p of sgd.polys) {
          const outer = new rhino.PolylineCurve([...p.outer, p.outer[0]].map(([x, y]) => [x, y, sgd.bottom]))
          const ex = rhino.Extrusion.create(outer, -sgd.bottom, true)
          free(outer)
          if (!ex) continue
          for (const h of p.holes) {
            const hc = new rhino.PolylineCurve([...h, h[0]].map(([x, y]) => [x, y, sgd.bottom]))
            ex.addInnerProfile(hc)
            free(hc)
          }
          const at2 = attrs('siteGround', '내 대지 땅 (평평)', { '바닥 높이(m)': '0' })
          objs.addExtrusion(ex, at2)
          free(ex)
          free(at2)
        }
        const wm = newMesh()
        weldTris(wm.vs, wm.fs, sgd.wall)
        addMeshObj(wm, 'siteWall', '대지 둘레 벽')
      } else if (sgd) {
        // 윗면과 옆면·밑면의 꼭짓점을 따로 두어 모서리가 또렷하게
        const gm = newMesh()
        weldTris(gm.vs, gm.fs, sgd.top)
        weldTris(gm.vs, gm.fs, sgd.side)
        addMeshObj(gm, 'siteGround', '내 대지 땅')
      }
    }
    for (const c of m.contours)
      addPolyline(
        c.pts.map(([x, y]) => [x, y, c.level]),
        c.major ? 'contourMajor' : 'contour',
        `${c.level >= 0 ? '+' : ''}${c.level}m`,
        { 높이: String(c.level) },
      )

    // ── 건물 (15-D: 경사 지붕은 지붕에 맞춘 벽 메시 + 지붕 면, 평지붕은 돌출 + 파라펫)
    await step('건물', 0.15)
    const addTris = (mb: MB, tris: number[]) => {
      for (let i = 0; i + 8 < tris.length; i += 9) {
        const a = mb.vs.add(tris[i], tris[i + 1], tris[i + 2])
        const b2 = mb.vs.add(tris[i + 3], tris[i + 4], tris[i + 5])
        const c = mb.vs.add(tris[i + 6], tris[i + 7], tris[i + 8])
        mb.fs.addTriFace(a, b2, c)
      }
    }
    // 보는 설계안: 올린 삼각형 그대로 한 메시로
    if (m.design && m.design.indices.length) {
      const dm = newMesh()
      const P = m.design.positions
      const I = m.design.indices
      for (let i = 0; i < P.length; i += 3) dm.vs.add(P[i], P[i + 1], P[i + 2])
      for (let i = 0; i + 2 < I.length; i += 3) dm.fs.addTriFace(I[i], I[i + 1], I[i + 2])
      addMeshObj(dm, 'design', `설계안 ${m.design.name}`, { 안: m.design.name })
    }
    // ⑪ 건축 가능 영역 (2026-11-21 묶음 E6): 단마다 닫힌 메시 하나 (이름 = 높이 범위, 사용자 글 = 넣은 값)
    for (const s of m.envelope?.slabs ?? []) {
      const em = newMesh()
      const P = s.positions
      const I = s.indices
      for (let i = 0; i < P.length; i += 3) em.vs.add(P[i], P[i + 1], P[i + 2])
      for (let i = 0; i + 2 < I.length; i += 3) em.fs.addTriFace(I[i], I[i + 1], I[i + 2])
      const r1 = (v: number) => String(Math.round(v * 10) / 10)
      addMeshObj(em, 'lawEnvelope', `법규_가능영역 ${r1(s.bottom)}~${r1(s.top)}m`, { 아래: r1(s.bottom), 위: r1(s.top), 참고: m.envelope?.note ?? '' })
    }
    const roofMb = newMesh()
    // 대지 안 기존 건물의 경사 지붕·파라펫은 그 건물과 같은 레이어(꺼짐)로 — 2026-11-22 사용자 지적:
    // 건물은 꺼진 레이어인데 파라펫만 켜진 '파라펫' 레이어에 남아 대지 위에 떠 보였음
    const roofSiteMb = newMesh()
    // 파라펫: 건물 매스와 같은 색·재질 (주변 건물 / 대지 안 건물을 따로 모음)
    const parapetMb = newMesh()
    const parapetSiteMb = newMesh()
    let pitched = 0
    let bi = 0
    for (const b of m.buildings) {
      if (++bi % 50 === 0) await tick(0.15 + (0.27 * bi) / m.buildings.length, `${bi.toLocaleString('ko-KR')}/${m.buildings.length.toLocaleString('ko-KR')}동`)
      const key = b.top === null ? 'bldgUnknown' : b.onSite ? 'bldgSite' : 'bldgAround'
      const label = [b.name, b.floors ? `${b.floors}층` : '층수 모름'].filter(Boolean).join(' ')
      const user: Record<string, string> = { 층수: b.floors ? String(b.floors) : '모름' }
      if (b.use) user['용도'] = b.use
      if (b.top !== null) user['높이(m, 어림)'] = (b.top - b.base).toFixed(1)
      if (b.hGrade) user['높이 등급'] = `${b.hGrade} ${HEIGHT_GRADE_LABEL[b.hGrade as HeightGrade] ?? ''} — ${b.hNote ?? ''}`
      if (b.roof) user['지붕'] = `${b.roof.kind === 'flat' ? ROOF_LABEL.flat : b.roof.kind === 'gable' ? `박공 (경사 ${mStr(m.dims.pitchGable)}°)` : `낮은 경사 (금속, ${mStr(m.dims.pitchMetal)}°)`} — ${b.roof.source === 'register' ? `건축물대장 지붕 구조: ${b.roof.label}` : '규칙 (대장에서 찾지 못함)'}`
      for (const p of b.parts) {
        const ring = (r: XY[]) => [...r, r[0]].map(([x, y]) => [x, y, b.base])
        if (b.top === null) {
          addPolyline(ring(p.outer), key, label, user)
          continue
        }
        if (b.roof && b.roof.kind !== 'flat') {
          const g = gableGeometry(p, b.base, b.top, b.roof.kind, b.roof.kind === 'gable' ? m.dims.pitchGable : m.dims.pitchMetal)
          if (g) {
            const wm = newMesh()
            addTris(wm, g.walls)
            addMeshObj(wm, key, label, { ...user, '용마루 높이(m, 어림)': (g.ridge - b.base).toFixed(1) })
            if (b.onSite) addTris(roofSiteMb, g.roof)
            else {
              addTris(roofMb, g.roof)
              pitched++
            }
            continue
          }
        }
        if (b.roof) addTris(b.onSite ? parapetSiteMb : parapetMb, parapetGeometry(p, b.top, m.dims.parapetH, m.dims.parapetW))
        const outer = new rhino.PolylineCurve(ring(p.outer))
        const ex = rhino.Extrusion.create(outer, b.top - b.base, true)
        free(outer)
        if (!ex) {
          addPolyline(ring(p.outer), 'bldgUnknown', label, user)
          continue
        }
        for (const h of p.holes) {
          const hc = new rhino.PolylineCurve(ring(h))
          ex.addInnerProfile(hc)
          free(hc)
        }
        const at = attrs(key, label, user)
        objs.addExtrusion(ex, at)
        free(ex)
        free(at)
      }
    }
    addMeshObj(roofMb, 'roofPitched', `경사 지붕 ${pitched}동`)
    addMeshObj(parapetMb, 'parapet', '파라펫')
    addMeshObj(roofSiteMb, 'bldgSite', '경사 지붕 (대지 안 건물)', {}, [230, 150, 150], 'facadeSite')
    addMeshObj(parapetSiteMb, 'bldgSite', '파라펫 (대지 안 건물)', {}, [230, 150, 150], 'facadeSite')

    // ── 수치지도: 원본 등고선·표고점·옹벽·절성토·지붕 구조물
    for (const c of m.mapContours) addPolyline(c.pts.map(([x, y]) => [x, y, c.z]), 'mapContour', `해발 ${c.level}m`, { 해발: String(c.level), 구분: c.major ? '계곡선' : '주곡선' })
    for (const s of m.spots) {
      const at = s.own ? attrs('spot', `실측 해발 ${s.level.toFixed(2)}m`, { 해발: s.level.toFixed(2), 자료: '직접 잼' }) : attrs('spot', `해발 ${s.level}m`, { 해발: String(s.level) })
      objs.addPoint([s.x, s.y, s.z], at)
      free(at)
    }
    for (const w of m.walls) {
      const label = `${w.kind}${w.h ? ` 높이 ${w.h}m` : ''}${w.top ? '' : ' (하단)'}`
      const user = { 종류: w.kind, '높이(m)': w.h === null ? '모름' : String(w.h), 구분: w.top ? '상단' : '하단' }
      addPolyline(draped(w.pts, false, 0.1), 'wall', label, user)
    }
    // 옹벽·석축 (wallGround.ts — 제방은 벽이 아니라 땅 비탈과 '제방 비탈' 레이어)
    for (const w of m.wallFaces) {
      const wm = newMesh()
      addTris(wm, w.tris)
      // 다리 끝의 교대 (deckEnds.ts)는 상판·교각 레이어에
      if (w.kind === '교대') {
        addMeshObj(wm, m.decks.length ? 'bridgeDeck' : 'wall', '교대 벽면', { 종류: w.kind })
        continue
      }
      const user = { 종류: w.kind, '높이(m)': w.h === null ? '모름' : String(w.h) }
      const label = `${w.kind}${w.h ? ` 높이 ${w.h}m` : ''}`
      addMeshObj(wm, 'wall', w.hole ? label : `${label} 벽면`, user, undefined, w.sort === 'stone' ? 'stone' : undefined, w.uv)
      if (w.hole) {
        const inner = newMesh()
        addTris(inner, w.hole)
        addMeshObj(inner, 'wall', `${label} 안쪽`, user)
        continue
      }
      const cap = newMesh()
      addTris(cap, w.cap)
      addMeshObj(cap, 'wall', `${label} 윗머리`, user)
    }
    for (const c of m.cutfill) addPolyline(draped(c.pts, false, 0.1), 'cutfill', `${c.kind}${c.top ? ' 상단' : ' 하단'}`)
    for (const p of m.minor) addPolyline(draped(p.outer, true, 0.05), 'bldgMinor', '지붕 구조물·가건물')

    // ── 도로·필지·공원·하천·대지
    await step('도로·필지·하천', 0.42)
    // 도로 면은 매끈하게 다듬은 땅 위 (groundShape.ts), 다리·고가 위 조각은 그 상판 높이로
    const face = roadFaces(m)
    drapedMesh(face.roads, 'roadSurf', '도로 면', 0.08)
    // 고가 밑도 도로 (상판 위 도로 면과 따로)
    for (const d of m.decks) {
      if (d.kind !== 'overpass') continue
      Z = underRoadZ(d, m.zAt)
      drapedMesh(face.under(d), 'roadSurf', '고가 밑 도로 면', 0.08)
      Z = m.zAt
      drapedMesh(face.skirt(d), 'roadSurf', '고가 옆 도로 면', 0.08)
    }
    Z = m.zAt
    addRaised(m.walks, 'walk', '인도 (15cm 단차)')
    for (const o of m.roadsOnDeck) {
      Z = (x, y) => deckZ(o.deck, x, y)
      drapedMesh(face.onDeck(o), 'roadSurf', `도로 면 (${o.deck.name || o.deck.sub} 위)`, 0.08, deckOpts(m))
    }
    for (const o of m.walksOnDeck) {
      Z = (x, y) => deckZ(o.deck, x, y)
      addRaised([o.poly], 'walk', `인도 (${o.deck.name || o.deck.sub} 위)`, deckOpts(m))
    }
    Z = m.roadAt
    for (const r of m.roadCenters) addPolyline(draped(r.pts, false, 0.12), 'roadCenter', r.width ? `폭 ${r.width}m` : '폭 모름')
    Z = m.zAt
    for (const p of m.parcels)
      for (const poly of p.polys) addPolyline(draped(poly.outer, true, 0.04), 'parcel', p.jibun, { 지번: p.jibun, 지목: p.jimok })
    for (const a of m.parks) {
      drapedMesh(a.polys, 'park', a.name, 0.05)
      for (const poly of a.polys) addPolyline(draped(poly.outer, true, 0.06), 'park', a.name)
    }
    drapedMesh(m.garages, 'garage', `지하주차장 출입구 ${m.garages.length}곳`, 0.07)
    // 하천: 둔치(땅에 얹음) 위에 물(평평한 물 높이)
    for (const a of m.banks) fitMesh(a.polys, a.kind ?? 'riverbank', a.name, BANK_LIFT[a.kind ?? 'bank'])
    fitMesh(m.trails, 'trail', '천변 산책로', BANK_LIFT.trail)
    Z = (x, y) => m.waterAt(x, y) ?? m.zAt(x, y)
    for (const a of m.rivers) {
      drapedMesh(a.polys, 'river', a.name, 0)
      for (const poly of a.polys) addPolyline(draped(poly.outer, true, 0.02), 'river', a.name)
    }
    Z = m.zAt
    // 다리·고가: 상판·교각 + 난간
    if (m.decks.length) await step('다리·고가', 0.52)
    for (const d of m.decks) {
      const g = deckTris(d, m.zAt, deckOpts(m))
      const label = [d.name, d.sub].filter(Boolean).join(' ')
      const user: Record<string, string> = { 종류: d.sub, '길이(m)': (2 * d.L).toFixed(1), '폭(m)': (2 * d.W).toFixed(1), '상판 높이(m, 어림)': `${d.zTop(d.c[0] - d.u[0] * d.L, d.c[1] - d.u[1] * d.L).toFixed(1)} → ${d.zTop(d.c[0], d.c[1]).toFixed(1)} → ${d.zTop(d.c[0] + d.u[0] * d.L, d.c[1] + d.u[1] * d.L).toFixed(1)}` }
      if (d.name) user['이름'] = d.name
      const mb = newMesh()
      addTris(mb, [...g.slab, ...g.piers])
      addMeshObj(mb, 'bridgeDeck', `${label} 상판${d.piers.length ? `·교각 ${d.piers.length}개` : ''}`, user)
      const rb = newMesh()
      addTris(rb, g.rail)
      addMeshObj(rb, 'bridgeRail', `${label} 난간`, user)
    }
    // 철도 (2026-12-03): 선로마다 자갈 둑·레일, 승강장·지붕마다 판
    if (m.rails.length || m.platforms.length || m.platformRoofs.length) await step('철도', 0.53)
    for (const r of m.rails) {
      const g = railTris(r, m.dims)
      const label = r.name || RAIL_KIND_LABEL[r.kind]
      const user: Record<string, string> = { 노선: r.name, 종류: RAIL_KIND_LABEL[r.kind], '길이(m)': (2 * (r.pts.length - 1)).toFixed(0) }
      const bm = newMesh()
      addTris(bm, g.bed)
      addMeshObj(bm, 'railBed', `${label} 자갈 둑`, user)
      const sm = newMesh()
      addTris(sm, g.steel)
      addMeshObj(sm, 'railSteel', `${label} 레일`, user)
      if (m.railTies) {
        const tm = newMesh()
        addTris(tm, railTieTris(r, m.dims))
        addMeshObj(tm, 'railTie', `${label} 침목`, user)
      }
    }
    for (const p of m.platforms) {
      const pm = newMesh()
      addTris(pm, slabTris(p.poly, p.bottom, p.top))
      addMeshObj(pm, 'platform', `${p.name || '승강장'} 승강장`, { 역: p.name, '윗면 높이(m, 어림)': p.top.toFixed(2) })
    }
    for (const p of m.platformRoofs) {
      const pm = newMesh()
      addTris(pm, slabTris(p.poly, p.bottom, p.top))
      addMeshObj(pm, 'platformRoof', `${p.name || '승강장'} 승강장 지붕`, { 역: p.name, '밑면 높이(m, 어림)': p.bottom.toFixed(2) })
    }
    Z = ownGroundZ(m.samp.ground, m.zAt)
    for (const p of m.site) {
      // 평평한 대지는 높이 0의 닫힌 평면 선 (라이노에서 바로 돌출·띄우기)
      const line = (r: XY[]) => (m.siteGround?.flat ? [...r, r[0]].map(([x, y]) => [x, y, 0]) : draped(r, true, 0.15))
      addPolyline(line(p.outer), 'site', '대지 경계')
      for (const h of p.holes) addPolyline(line(h), 'site', '대지 경계 (구멍)')
    }
    Z = m.zAt

    // ── 1:1,000 수치지도·정밀도로지도 디테일 (15-F)
    if (m.crosswalks.length || m.marks.length || m.hdPaths.length || m.lanes.length || m.trees.length || m.fences.length || m.stops.length || m.lamps.length || m.curbs.length) await step('디테일 (차선·횡단보도·연석 등)', 0.56)
    // 보도·횡단보도·교통섬은 고가 위에 없음 → 고가 자리면 밑 땅에 (2026-12-22)
    const below = belowAtFn(m.samp.decks, m.zAt, m.samp.low)
    Z = below
    addRaised(m.hdPaths, 'hdPath', '보도 면 (15cm 단차)')
    // 횡단보도: 줄무늬 (줄무늬를 못 만든 것은 면 그대로)
    drapedMesh(m.zebra.length ? m.zebra : m.crosswalks, 'crosswalk', '횡단보도 줄무늬', R + 0.03, thin)
    // 도로 위 표시·차선은 다리·고가 위면 상판 높이로, 고가를 가로지르는 밑 길의 것은 땅에
    for (const [polys, name] of [
      [m.marks, '노면표시'],
      [m.arrows, '노면표시 화살표·마름모'],
    ] as [Poly[], string][]) {
      if (!polys.length) continue
      const mb = newMesh()
      for (const p of polys) {
        Z = markZ(m.samp.decks, p, m.roadAt, below, m.zAt)
        addDraped(mb, [p], R + 0.04, thin)
      }
      addMeshObj(mb, 'mark', name)
    }
    Z = below
    // 교통섬·안전지대·어린이보호구역
    addRaised(
      m.safety.filter((s) => s.kind === 'island').map((s) => s.poly),
      'island',
      '교통섬',
    )
    // 교통섬 가장자리 연석 (윗면에 짙은 띠 — 멀리서도 섬이 보이게)
    if (m.safety.some((s) => s.kind === 'island')) {
      const mb = newMesh()
      for (const s of m.safety) if (s.kind === 'island') for (const r of [s.poly.outer, ...s.poly.holes]) addRibbon(mb, r, 0.3, R + H + 0.01, true)
      addMeshObj(mb, 'island', '교통섬 연석', {}, [150, 147, 140], 'curb')
    }
    Z = m.roadAt
    {
      const mb = newMesh()
      // 상판 가장자리에 걸친 것은 조각(빗금 한 줄·테두리 한 토막)마다 상판이나 땅 한쪽에
      for (const p of m.hatch) {
        Z = pieceZ(m.samp.decks, ringMid(p.outer), m.zAt)
        addDraped(mb, [p], R + 0.03, thin)
      }
      for (const s of m.safety)
        if (s.kind === 'painted')
          for (const [a, b] of ringParts(s.poly.outer)) {
            Z = pieceZ(m.samp.decks, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], m.zAt)
            addRibbon(mb, [a, b], m.dims.hatchEdge, R + 0.03)
          }
      Z = m.roadAt
      addMeshObj(mb, 'safetyPaint', '안전지대 표시 (노란 빗금)')
    }
    if (m.yellowMarks.length) {
      const mb = newMesh()
      for (const p of m.yellowMarks) {
        Z = pieceZ(m.samp.decks, ringMid(p.outer), m.zAt)
        addDraped(mb, [p], R + 0.03, thin)
      }
      Z = m.roadAt
      addMeshObj(mb, 'safetyPaint', '정차금지지대 (노란 테두리·빗금)')
    }
    Z = below
    drapedMesh(
      m.safety.filter((s) => s.kind === 'school').map((s) => s.poly),
      'schoolZone',
      '어린이보호구역 적색 포장',
      R,
    )
    Z = m.roadAt
    // 연석: 폭 20cm 띠 (윗면 + 양옆)
    if (m.curbs.length) {
      const mb = newMesh()
      for (const c of m.curbs) {
        Z = lineZ(m.samp.decks, c, m.roadAt, m.roadAt, m.zAt)
        addRibbon(mb, c, m.dims.curbW, R + H)
        const { left, right } = ribbon(densifyLine(c, 2), m.dims.curbW)
        addSides(mb, left, R, R + H, false)
        addSides(mb, [...right].reverse(), R, R + H, false)
      }
      addMeshObj(mb, 'curb', '연석')
    }
    // 차선: 폭 15cm 띠, 색마다 메시 하나 (겹선은 ±15cm, 점선은 3m 칠·5m 빔)
    for (const color of ['white', 'yellow', 'blue'] as const) {
      const ls = m.lanes.filter((l) => l.color === color)
      if (!ls.length) continue
      const mb = newMesh()
      for (const l of ls) {
        Z = lineZ(m.samp.decks, l.pts, m.roadAt, below, m.zAt)
        for (const line of l.double ? [offsetLine(l.pts, m.dims.laneDouble / 2), offsetLine(l.pts, -m.dims.laneDouble / 2)] : [l.pts])
          for (const seg of l.dashed ? dashesOf(line, m.dims.dashOn, m.dims.dashOff) : [line]) addRibbon(mb, seg, m.dims.laneW, R + 0.03)
      }
      Z = m.roadAt
      const key = color === 'yellow' ? 'laneYellow' : color === 'blue' ? 'laneBlue' : 'laneWhite'
      addMeshObj(mb, key, `차선 ${ls.length}줄`)
    }
    // 담장·철책: 종류별 모양 (fenceShape.ts), 한 줄 = 메시 하나. 대지를 비우며 헌 것은 옛 건물과 같은 꺼진 레이어로
    for (const w of m.fences) {
      const { v, q } = fenceMesh(w, m.dims, railZ(m.samp.decks, w, m.zAt))
      if (!q.length) continue
      const mb = newMesh()
      for (let i = 0; i < v.length; i += 3) mb.vs.add(v[i], v[i + 1], v[i + 2])
      for (let i = 0; i < q.length; i += 4)
        if (q[i + 2] === q[i + 3]) mb.fs.addTriFace(q[i], q[i + 1], q[i + 2])
        else mb.fs.addQuadFace(q[i], q[i + 1], q[i + 2], q[i + 3])
      const sort = fenceSort(w.kind, w.material)
      const mat: MatId | undefined = sort === 'block' ? 'concrete' : sort === 'panel' && w.material === '나무' ? 'wood' : undefined
      addMeshObj(mb, w.old ? 'bldgSite' : FENCE_LAYER[sort], w.material ? `${w.kind} (${w.material})` : w.kind, {}, undefined, w.old ? 'fence' : mat)
    }
    // 15-E 나무: 모양 3가지(원뿔형·넓은형·둥근형)를 높이 10m 블록으로 정의하고, 나무마다 그 블록을 (위치, h/10배)로 놓음
    if (m.trees.length) {
      await step('나무', 0.66)
      const blockIds = new Map<TreeShape, string>()
      for (const shape of ['cone', 'broad', 'round'] as TreeShape[]) {
        if (!m.trees.some((t) => t.shape === shape)) continue
        const { crown, trunk } = treeShapeTris(shape, TREE_SPLIT[m.quality?.tree ?? 'normal'])
        const cm = newMesh()
        addTris(cm, crown)
        const tm = newMesh()
        addTris(tm, trunk)
        for (const mb of [cm, tm]) {
          mb.mesh.normals().computeNormals()
          mb.mesh.compact()
        }
        const ca = attrs('treeBlock', '수관', {}, [96, 150, 80], 'treeLeaves')
        const ta = attrs('treeBlock', '줄기', {}, [120, 95, 70], 'treeBark')
        const idx = doc.instanceDefinitions().add(`나무_${SHAPE_LABEL[shape]}`, `${SHAPE_LABEL[shape]} 나무, 높이 10m 기준 (놓을 때 높이/10배) — 이 블록을 고치면 같은 모양 나무가 모두 바뀜`, '', '', [0, 0, 0], [cm.mesh, tm.mesh], [ca, ta])
        free(cm.mesh)
        free(tm.mesh)
        free(ca)
        free(ta)
        const def = doc.instanceDefinitions().findIndex(idx)
        if (def) {
          blockIds.set(shape, def.id)
          free(def)
        }
      }
      const layerOf: Record<TreeSrc, string> = { map: 'treeMap', street: 'treeStreet', park: 'treePark', user: 'treeUser' }
      let ti = 0
      for (const t of m.trees) {
        if (++ti % 200 === 0) await tick(0.66 + (0.18 * ti) / m.trees.length, `${ti.toLocaleString('ko-KR')}/${m.trees.length.toLocaleString('ko-KR')}그루`)
        const id = blockIds.get(t.shape)
        if (!id) continue
        const sc = rhino.Transform.scale([0, 0, 0], t.h / 10)
        const tr = rhino.Transform.translationXYZ(t.x, t.y, m.zAt(t.x, t.y))
        const xf = rhino.Transform.multiply(tr, sc)
        // 타입 선언에는 인자가 없지만 실제로는 (블록 id, 변환) — 2026-11-13 rhino3dm 8.35로 확인
        const ref = new (rhino.InstanceReference as unknown as new (idefId: string, xform: typeof xf) => InstanceType<typeof rhino.InstanceReference>)(id, xf)
        const at = attrs(layerOf[t.src], `${t.species} ${t.h.toFixed(1)}m`, { 수종: t.species, '높이(m, 어림)': t.h.toFixed(1), 모양: SHAPE_LABEL[t.shape], 출처: SRC_LABEL[t.src] })
        objs.addInstanceObject(ref, at)
        free(ref)
        free(at)
        free(sc)
        free(tr)
        free(xf)
      }
    }
    // 정류장 쉘터: 지붕판·뒤 기둥·의자·표지(stop) + 뒷벽·옆벽 유리(stopGlass), 열린 쪽이 도로를 봄 + 이름 점
    if (m.stops.length || m.lamps.length || m.poles.length || m.signals.length || m.signs.length || m.barriers.length || m.bumps.length) await step('정류장·가로등·신호등·표지판', 0.85)
    const addBoxes = (mb: MB, boxes: ReturnType<typeof shelterBoxes>, ground: number) => {
      for (const b of boxes) {
        const { v, f } = boxMesh(b, ground)
        const base = mb.vs.count
        for (const [x, y, z] of v) mb.vs.add(x, y, z)
        for (const q of f) mb.fs.addQuadFace(base + q[0], base + q[1], base + q[2], base + q[3])
      }
    }
    for (const st of m.stops) {
      const z0 = below(st.x, st.y) + R + H
      const boxes = shelterBoxes(st.x, st.y, st.along, st.toRoad, m.dims)
      const label = [st.name, st.use].filter(Boolean).join(' · ') || '정류장'
      const user = { 이름: st.name, 용도: st.use }
      const frame = newMesh()
      addBoxes(
        frame,
        boxes.filter((b) => b.part !== 'glass'),
        z0,
      )
      addMeshObj(frame, 'stop', label, user)
      const glass = newMesh()
      addBoxes(
        glass,
        boxes.filter((b) => b.part === 'glass'),
        z0,
      )
      addMeshObj(glass, 'stopGlass', `${label} 유리`, user)
      const at = attrs('stop', label, user)
      objs.addTextDot(label, [st.x, st.y, z0 + 3.2], at)
      free(at)
    }
    // 가로등: 기둥 + 도로 쪽 팔 + 등 머리 (모두 메시 하나)
    if (m.lamps.length) {
      const mb = newMesh()
      for (const l of m.lamps) addBoxes(mb, lampBoxes(l.x, l.y, l.toRoad, m.dims, l.both), m.roadAt(l.x, l.y) + R + H)
      addMeshObj(mb, 'lamp', `가로등 ${m.lamps.length}개`)
    }

    // ── 정밀도로지도 신호등·지주·표지판·방호시설·과속방지턱 (2026-11-13). 높이는 땅(지형 + 도로 면) 위
    if (m.poles.length) {
      const mb = newMesh()
      for (const p of m.poles) addBoxes(mb, poleBoxes(p, m.dims), m.roadAt(p.x, p.y) + R)
      addMeshObj(mb, 'pole', `지주 ${m.poles.length}개`)
    }
    if (m.signals.length) {
      const mb = newMesh()
      for (const s of m.signals) addBoxes(mb, signalBoxes(s, m.dims), below(s.x, s.y) + R)
      addMeshObj(mb, 'signal', `신호등 ${m.signals.length}개 (차량 ${m.signals.filter((s) => s.vehicle).length} · 보행 ${m.signals.filter((s) => !s.vehicle).length})`)
    }
    if (m.signs.length) {
      const SIGN_RGB: Record<SignColor, Rgb> = { red: [200, 50, 42], yellow: [242, 194, 48], white: [244, 244, 242], blue: [42, 91, 176] }
      const by: Record<SignColor, MB> = { red: newMesh(), yellow: newMesh(), white: newMesh(), blue: newMesh() }
      for (const s of m.signs) {
        const g = m.roadAt(s.x, s.y) + R
        for (const pan of signPanels(s)) {
          const mb = by[pan.color]
          const base = mb.vs.count
          for (const [x, y, z] of pan.ring) mb.vs.add(x, y, g + z)
          // 앞뒤 모두 (부채꼴)
          for (let i = 1; i + 1 < pan.ring.length; i++) {
            mb.fs.addTriFace(base, base + i, base + i + 1)
            mb.fs.addTriFace(base, base + i + 1, base + i)
          }
        }
      }
      const label: Record<SignColor, string> = { red: '표지판 빨강 (주의·규제 테두리)', yellow: '표지판 노랑 (주의)', white: '표지판 흰색 (규제·보조)', blue: '표지판 파랑 (지시)' }
      const SIGN_MAT: Record<SignColor, MatId> = { red: 'signRed', yellow: 'signYellow', white: 'signWhite', blue: 'signBlue' }
      for (const c of ['red', 'yellow', 'white', 'blue'] as SignColor[]) addMeshObj(by[c], 'sign', label[c], {}, SIGN_RGB[c], SIGN_MAT[c])
    }
    if (m.barriers.length) {
      const mb = newMesh()
      const was = Z
      for (const b of m.barriers) {
        Z = railZ(m.samp.decks, b, m.zAt)
        for (const pb of barrierPosts(b.pts, m.dims)) addBoxes(mb, [pb], Z(pb.c[0], pb.c[1]) + R)
        addSides(mb, b.pts, R + barrierRail(m.dims)[0], R + barrierRail(m.dims)[1], false)
      }
      Z = was
      addMeshObj(mb, 'barrier', `방호시설 ${m.barriers.length}줄 (중앙 ${m.barriers.filter((b) => b.central).length})`)
    }
    if (m.bumps.length) {
      const mb = newMesh()
      addDraped(mb, m.bumps, R + m.dims.bumpH, thin, true)
      addMeshObj(mb, 'bump', `과속방지턱 ${m.bumps.length}개`)
      const st = newMesh()
      addDraped(st, m.bumps.flatMap((p) => hatchStripes(p)), R + m.dims.bumpH + 0.005, thin)
      addMeshObj(st, 'bump', '과속방지턱 흰 줄', {}, [245, 245, 245], 'paintWhite')
    }

    // ── 렌더 재질 무늬 이미지를 파일 안에 넣음 (쓴 재질 것만). 라이노가 열 때 '파일이름_embedded_files' 폴더로 풀어 씀
    if (mats) {
      const used = texturesOf(mats, [...matIdx.keys()].filter((id) => id !== 'aerial'))
      if (used.length) await step('재질 무늬 그리는 중', 0.88)
      const files = new Map<string, Uint8Array>()
      for (let ti2 = 0; ti2 < used.length; ti2++) {
        if (ti2) await step(`재질 무늬 그리는 중 ${ti2 + 1}/${used.length}`, 0.88 + (0.05 * ti2) / used.length)
        files.set(TEX_FILE[used[ti2]], await textureJpeg(used[ti2]))
      }
      if (aerial && matIdx.has('aerial')) files.set(aerial.file, aerial.bytes)
      for (const [file, bytes] of files) {
        const ef = rhino.EmbeddedFile.fromByteArray(bytes as unknown as string)
        ef.fileName = texPath(file)
        doc.embeddedFiles().add(ef)
        free(ef)
      }
      const styleLabel = MATERIAL_STYLES.find((s) => s.id === style)?.label ?? style
      strings.set('렌더 재질', `${styleLabel} — 재질 ${matIdx.size}개, 이름은 SA_로 시작 (레이어 재질 + 표지판·연석 띠·나무는 물체 재질). 메시마다 실제 크기 UV`)
      if (files.size) strings.set('무늬 이미지', `${[...files.keys()].join(', ')} — 파일 안에 넣음 (라이노가 열 때 '파일이름_embedded_files' 폴더로 풂)`)
      if (aerial) strings.set('항공사진', `브이월드 위성영상 (줌 ${aerial.z}, ${aerial.width}×${aerial.height}px${aerial.failed ? `, 타일 ${aerial.failed}/${aerial.tiles}장 못 받아 회색` : ''}) — 지형 면에만, 출처 표시: 브이월드(국토교통부)`)
      for (const [k, v] of RENDER_HELP) strings.set(`렌더: ${k}`, v)
    }

    await step('파일 쓰는 중 — 라이노 모듈이 한 번에 써서 퍼센트가 한동안 그대로일 수 있음', 0.93)
    return write3dm(doc)
  } catch (e) {
    if (e instanceof RhinoTooBigError) throw e
    // wasm 메모리를 넘으면 Aborted() — 모듈이 죽으니 다음엔 새로 불러오고, 알아듣게 (2026-11-16: 1,000m 범위 자세히 + 무늬 재질에서 확인)
    if (/Aborted|memory/i.test(String(e))) {
      rhinoP = null
      throw new RhinoTooBigError()
    }
    throw e
  } finally {
    try {
      free(doc)
    } catch {
      // 죽은 모듈의 물체는 풀 수 없음
    }
  }
}

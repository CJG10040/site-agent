// 3D 모형(.3dm)·CAD 밑그림(DXF)에 쓸 대지 모형을 만든다.
// 좌표: 대지 중심 = 원점. EPSG:5179(UTM-K) 미터 좌표에서 원점 좌표를 뺀 값 (x 동쪽, y 북쪽 = 격자 북, 진북과 1° 안쪽 차이).
// 높이: 대지 중심 지면 = 0m, 대지를 평평하게 하면 그 바닥 = 0m (국토지리정보원 등고선으로 만든 10m 지형 격자). 건물 높이는 실측 높이 또는 층수 × 용도별 층고 (data.ts bldHeight).
// 사용자 결정(2026-11-11): 원점은 대지 중심, 파일에 원점의 실제 좌표를 적는다. 지형은 지금의 10m 격자로 먼저 만들고,
// 나중에 더 정밀한 지형(1·5m DEM, 현황측량)을 구하면 terrainAround 자리만 바꿔 끼운다.

import type { DrapeCounts } from './modelSize'
import { bboxClip, difference, featureCollection, intersect, polygon as turfPolygon, union } from '@turf/turf'
import { contours } from 'd3-contour'
import earcut from 'earcut'
import type { Position } from 'geojson'
import { inNgii, type DiagramData } from '../diagrams/data'
import { deckContourCutter, drawsContours } from '../lib/deckContours'
import type { Areal } from '../lib/geo'
import { utmkToWgs84, wgs84To5186, wgs84ToUtmk } from '../lib/proj'
import { deckGaps, deckTrim, insideOf, joinKerbs, kerbFix, kerbsOfHd, missingBands, readWalkLines, restKerbs, walkBand } from './walkBand'
import { buildTrees, MIX_SOURCE, type ModelTree, type TreeSrc, segDist } from './trees'
import { fitSurvey, heightAt, insideRings, onRing, WALL_NEAR, wallBeside, withSurvey, type FitResult } from '../lib/surveyFit'
import { terrainAround, terrainSourceLabel, terrainSourceNote, type TerrainGrid } from '../lib/terrain'
import { densifyLine, hatchStripes, markGlyph, ribbon, roadDirs, zebraStripes } from './streetDetail'
import { centroidOf } from '../diagrams/frame'
import { parcelFinder } from '../lib/parcelFind'
import type { RoofTitle } from '../sources/buildingRegister'
import { gableFloorRule, pitchedFits, roofKindOf, ruleRoof, type ModelRoof } from './roofs'
import { bankRoads, hits } from './bankRoads'
import { cutBanks } from './deckBanks'
import { cliffs, contourWalls, growEnds, missingWalls } from './contourWalls'
import { offDeckTops } from './deckSpots'
import { wallSider } from './wallSide'
import { clearRoads, clearWide, outsideWide } from './fenceGaps'
import { aimLamps, type LampSpot } from './lampAim'
import { levelApproaches, rampWalls } from './approach'
import { belowAtFn, buildDecks, deckAt, inPoly as polyHas, lineZ, markZ, nextTo, railPieces, roadAtFn, type Deck, type DeckSrc, type UnderRoad } from './bridges'
import { crossingPairs, layersOf } from './deckLevels'
import { joinCutPieces } from './deckPieces'
import { bandPoly, bendGround, cellsOnRings, copingTris, faceUv, onBand, patchZ, settleGround, splitRunAt, stitchRuns, terrainZ, wallRuns, type GroundPatch, type WallSort, type WallRun } from './wallGround'
import { alongLine, roadNet, underPaths } from './roadNet'
import { splitZone } from './floodplain'
import { minus } from './groundCover'
import { meetDecks } from './roadSlopes'
import { cutPoly, floorAt, keepCuts, mouths, offUnderpass, SIDE, sideWalls, underpassCuts } from './underpass'
import { inTunnels, openParts, portalFloor, portalMesh, portalsOf, type TunnelSrc } from './tunnels'
import { schoolPaint } from './schoolPaint'
import { offSiteDecks, offSiteFaces, offSiteLines, offSitePoint, offSiteRail, splitAtSite } from './siteClear'
import { cutSite, insetPoly, lineOutside, lowestEdge, type SiteGround } from './siteGround'
import { abutments, deckJoints, hangsOff, insideShare, lidGround, nearDeck, type Joint } from './deckEnds'
import { clearPiers, covers, exitsBelow, nearPath, splitLanes, underGround, underStrips, underSurfaces, underWalks, alongSide, SIDEWALK, walksBeneath } from './underBridge'
import type { RailKind } from '../lib/rail'

/** 레일 높이(m)·궤간(표준궤 1.435m)·승강장 지붕 두께 — 어림 치수에 넣지 않은 고정값 */
export const RAIL_HEAD = 0.17
export const RAIL_GAUGE = 1.435
export const ROOF_THICK = 0.3
import { shapeGround } from './groundShape'
import type { Quality } from './modelQuality'
import { DIM_DEFS, dimsOf, modelBldHeight, TREE_DIM, type ModelDims } from './modelDims'
import { hangLoose, type Loose, type Pole } from './signPoles'
import { groundZ, waterAtFn, type GroundData, type WaterData } from './samplers'
import { localProj, toLonLat } from '../lib/xy'
import { garageRings, structureZones } from '../lib/structures'

export type XY = [number, number]

/** 고리는 닫는 점(처음 = 끝) 없이. 바깥 = 반시계, 구멍 = 시계 */
export interface Poly {
  outer: XY[]
  holes: XY[][]
}

export interface ModelBuilding {
  parts: Poly[]
  /** 바닥 높이: 발자국 아래 가장 낮은 지면 (조금 묻음) */
  base: number
  /** 지붕 높이: 발자국 평균 지면 + 건물 높이(실측 또는 층수 × 용도별 층고). 모르면 null (발자국만) */
  top: number | null
  floors: number | null
  name: string
  use: string
  onSite: boolean
  /** 높이 출처 등급 A~D와 근거 (diagrams/data.ts Bld.hGrade) */
  hGrade?: string
  hNote?: string
  /** 15-D 지붕 모양 (높이를 모르면 null) */
  roof: ModelRoof | null
}

export interface ModelArea {
  polys: Poly[]
  name: string
}

export interface ModelParcel extends ModelArea {
  /** 필지 고유번호 (2026-12-19 필지 바닥 파일 — 고른 필지를 다시 찾을 때) */
  pnu: string
  jibun: string
  jimok: string
  onSite: boolean
}

export interface ModelContour {
  level: number
  major: boolean
  /** 닫힌 선이면 처음 점을 끝에 한 번 더 */
  pts: XY[]
}

export interface ModelTerrain {
  cols: number
  rows: number
  /** 첫 점(북서쪽) 좌표 — 점 간격 cell, 행은 남쪽으로 */
  x0: number
  y0: number
  cell: number
  /** 상대 높이 (대지 중심 지면 = 0), 자료 없음 = NaN */
  z: Float32Array
  /** 석축·옹벽·제방 선대로 다시 나눈 칸 (wallGround.ts) */
  patch?: GroundPatch
  /** 지형 면을 그릴 때 뺄 삼각형(칸마다 1 = 남서쪽, 2 = 북동쪽)과 그 자리에 대신 넣을 삼각형 — 다시 나눈 칸과 떼어 낸 내 대지 */
  cut?: { skip: Uint8Array; tris: number[] }
}

/** 석축·옹벽 하나 (wallGround.ts) — 벽면은 땅에 난 빈자리에 꼭 맞음 */
export interface WallFace {
  kind: string
  sort: WallSort
  h: number | null
  /** 벽면 삼각형 (땅과 이어진 면) */
  tris: number[]
  /** 석축 벽면의 무늬 자리 (꼭짓점마다 가로·세로 m) */
  uv?: number[]
  /** 윗머리(갓돌·콘크리트 턱) 삼각형 */
  cap: number[]
  /** 터널 입구의 어두운 안쪽 (tunnels.ts) — 있으면 땅에 난 빈자리가 아니라 땅 앞에 세운 벽 */
  hole?: number[]
}

export interface SiteModel {
  origin: { lon: number; lat: number; x5179: number; y5179: number; x5186: number; y5186: number; elev: number | null; trueNorthDeg: number }
  /** 내보내는 정사각형의 반쪽 길이 (m) */
  half: number
  terrain: ModelTerrain | null
  /** 내 대지의 땅: 지형 면에서 떼어 낸 덩어리 (지형이나 대지 경계가 없으면 null) — 지형 면은 siteGround.skip을 빼고 rim을 더해 그림 */
  siteGround: SiteGround | null
  terrainSource: TerrainGrid['source'] | null
  /** 공개 지형에서 건물 높이를 걸렀는지 (lib/bareTerrain.ts) */
  terrainBare?: boolean
  terrainVersion: string | null
  contourStep: number
  contours: ModelContour[]
  site: Poly[]
  buildings: ModelBuilding[]
  /** 보는 설계안 (2026-11-21 묶음 C8): 올린 삼각형(원점·높이 0 = 대지 중심 지면) + 발자국(DXF) — 현황이면 null */
  design: { name: string; positions: number[]; indices: number[]; foot: XY[][] } | null
  /** ⑪ 건축 가능 영역 (2026-11-21 묶음 E6): 단마다 삼각형 (모형 좌표, z 0 = 대지 중심 지면) — ⑪에서 정하지 않았으면 없음 */
  envelope?: { slabs: { bottom: number; top: number; positions: number[]; indices: number[] }[]; note: string } | null
  parcels: ModelParcel[]
  /** 도로 면: 수치지도 도로경계 면(올린 도엽 안)을 합친 것 + 그 밖은 도로중심선을 폭만큼 넓혀 합친 것 */
  roads: Poly[]
  /** 적색 포장(어린이보호구역) 자리를 뺀 도로 면 (groundCover.roadFaces) — 적색 포장이 있을 때만 */
  roadsPlain?: Poly[]
  roadSource: 'map' | 'centerline' | 'mixed'
  roadCenters: { pts: XY[]; width: number | null }[]
  parks: ModelArea[]
  /** 물 면 (실폭하천·호수, 브이월드 하천망) — 높이는 waterAt */
  rivers: ModelArea[]
  /**
   * 하천 둔치 (하천경계에서 물을 뺀 곳 — 물 면 아래에 깔고 위에 물). kind (2026-12-23): 없음 = 하천경계 안,
   * berm = 하천경계 밖 고수부지 잔디(제방·옹벽 안쪽), levee = 제방 비탈
   */
  banks: (ModelArea & { kind?: 'berm' | 'levee' })[]
  /** 천변 산책로 (둔치 위 보도 — 연석 없이 땅에 붙은 길) */
  trails: Poly[]
  /** 옹벽·석축 (자료의 상단 선마다) */
  wallFaces: WallFace[]
  /** 다리·고가 상판 (2026-11-16) */
  decks: Deck[]
  /** 상판 위에 놓인 도로 면·인도 (그 상판 높이로 얹음) — roads·walks에서 빼 둔 조각 */
  roadsOnDeck: { poly: Poly; deck: Deck; plain?: Poly[] }[]
  walksOnDeck: { poly: Poly; deck: Deck }[]
  /** 땅 다듬기 결과 (groundShape.ts) */
  shapeInfo: { roadCells: number; waterCells: number; hdCells: number; hdOffset: number | null; pads: number; padsSkipped: number } | null
  /** 아래는 수치지도를 올렸을 때만 (없으면 빈 배열) */
  walks: Poly[]
  /** 무벽건물(지붕만)·가건물 발자국 */
  minor: Poly[]
  walls: { pts: XY[]; kind: string; h: number | null; top: boolean }[]
  cutfill: { pts: XY[]; kind: string; top: boolean }[]
  /** 수치지도 등고선 원본 (z = 대지 중심 지면 기준 상대 높이, level = 해발) */
  mapContours: { pts: XY[]; z: number; level: number; major: boolean }[]
  /** 표고점·기준점 (z = 상대 높이, level = 해발) */
  spots: { x: number; y: number; z: number; level: number; own?: boolean }[]
  /** 잰 높이를 맞춘 결과: 잰 점 수, 바깥 높이를 따로 적은 점 수, 모형 땅과의 가장 큰 차이(m). 없으면 null */
  surveyInfo: { n: number; steps: number; left: number } | null
  mapYear: string | null
  /** 1:1,000 수치지도를 올렸을 때 (15-F) */
  map1000: boolean
  /** 15-E 나무: 1:1,000 수치지도·넓은 길 규칙·공원·녹지 규칙·직접 심음 (수종 → 모양·높이) */
  trees: ModelTree[]
  /** 수종 비율을 가져온 곳 (예: '서구') · 규칙 */
  treeInfo: { mix: string; local: boolean; counts: Record<TreeSrc, number>; capped: number }
  /** along = 도로 방향, toRoad = 도로 쪽 (가까운 도로중심선으로, 모르면 동쪽·북쪽) */
  stops: { x: number; y: number; name: string; use: string; along: XY; toRoad: XY }[]
  lamps: LampSpot[]
  crosswalks: Poly[]
  /** 횡단보도 줄무늬 (45cm 칠·45cm 빔, 도로 방향) */
  zebra: Poly[]
  /** 안전지대 (1:1,000 A005): 교통섬 = 올라온 섬, 칠한 안전지대 = 노란 빗금, 어린이보호구역 = 적색 포장 */
  safety: { poly: Poly; kind: 'island' | 'painted' | 'school' }[]
  /** 칠한 안전지대 빗금 */
  hatch: Poly[]
  /** 정밀도로지도 신호등 (2026-11-13): h = 땅 위 높이, axis = 등 상자의 긴 방향(차량등은 팔 방향) */
  signals: { x: number; y: number; h: number; vehicle: boolean; axis: XY }[]
  /** 교통안전표지 판: cat 1 주의 · 2 규제 · 3 지시 · 4 보조, h = 판 아래 끝 높이, axis = 판의 가로 방향 */
  signs: { x: number; y: number; h: number; ph: number; pw: number; cat: number; axis: XY }[]
  /** 지주 (신호등·표지판이 달린 기둥): top = 기둥 높이, arms = 차량 신호등까지 뻗은 팔, kinds = 무엇이 달렸나 */
  poles: { x: number; y: number; top: number; arms: { to: XY; h: number }[]; kinds: ('signal' | 'sign')[] }[]
  /** 방호시설 (가드레일·중앙분리대 등): central = 중앙분리대, deck = 올라선 상판(samp.decks 번호, 없으면 땅) */
  barriers: { pts: XY[]; central: boolean; deck?: number }[]
  /** 과속방지턱 */
  bumps: Poly[]
  /** 지하주차장 출입구 (2026-12-03): 경사로 자리를 어두운 면으로 표시 — 땅은 매끈하게 두고 (lib/structures) */
  garages: Poly[]
  /** 담장·철책·가드레일 (모양은 fenceShape.ts): deck = 올라선 상판(samp.decks 번호, 없으면 땅), old = 대지를 비우며 헌 것(꺼진 레이어로) */
  fences: { pts: XY[]; kind: string; material?: string; deck?: number; old?: true }[]
  /** 철도 선로 (2026-12-03): 2m 간격 점 + 점마다 바닥 높이 z(철교 위는 상판 윗면, 그 밖은 땅을 앞뒤 약 16m로 고른 높이) — 자갈 둑·레일은 railMesh */
  rails: ModelRail[]
  /** 승강장: 윗면 top = 가까운 선로 바닥 + 자갈 둑 + 레일 + 승강장 높이(어림), 밑 bottom = 땅 */
  platforms: { poly: Poly; top: number; bottom: number; name: string }[]
  /** 승강장 지붕: 얇은 판 (밑면 = 승강장 윗면 + 지붕 높이 어림) */
  platformRoofs: { poly: Poly; top: number; bottom: number; name: string }[]
  /** 침목을 넣는지 (항목 '철도 침목'으로 켜고 끔, 2026-12-03 사용자 요청) */
  railTies: boolean
  /** 정밀도로지도를 올렸을 때 (15-F) */
  lanes: { pts: XY[]; color: 'yellow' | 'white' | 'blue'; dashed: boolean; double: boolean }[]
  marks: Poly[]
  /** 노면표시 실제 모양 (2026-11-13): 화살표·횡단보도예고·오르막경사면 (흰색), 정차금지지대 (노란 테두리·빗금) */
  arrows: Poly[]
  yellowMarks: Poly[]
  hdPaths: Poly[]
  curbs: XY[][]
  /** 지형 면 위의 높이 (메시와 같은 삼각형으로 보간, 자료 없으면 0) — 도로 면은 매끈하게 다듬은 뒤 */
  zAt: (x: number, y: number) => number
  /** 도로 위 높이: 다리·고가 상판 위면 상판 윗면, 아니면 zAt — 차선·노면표시·연석·신호등 등을 얹을 때 */
  roadAt: (x: number, y: number) => number
  /** 물 높이 (평평하게 고른 물 면), 물 근처가 아니면 null */
  waterAt: (x: number, y: number) => number | null
  /** 하천 깊이 강조 (0 = 자료 그대로 ~ 1 = 처음 어림 ~ 1.5) */
  riverDepth: number
  /** 어림 치수 (modelDims.ts) — 라이노 파일·미리보기가 시설 크기·차선 폭 등을 이것으로 그림 */
  dims: ModelDims
  /** 위 높이 함수들의 자료 (일꾼에 넘겨 다시 만들 때 — modelTransfer.ts). decks는 항목을 꺼도 그대로 (roadAt이 씀) */
  samp: { ground: GroundData | null; water: WaterData | null; z0: number; decks: Deck[]; /** 다리 밑의 횡단보도·교통섬 자리 (belowAtFn) */ low?: Poly[] }
  /** 땅에 얹는 면의 삼각형 수 (예상 파일 크기용, 모형 일꾼이 셈 — modelSize.ts). 없으면 그때 셈 */
  drapeCounts?: DrapeCounts
  /** 면 품질 (modelQuality.ts) — 없으면 모두 보통 */
  quality?: Quality
}

export interface ModelRail {
  pts: XY[]
  z: number[]
  /** 점마다 자갈 둑 밑 폭 (철교 위는 상판 폭 안으로 좁힘) */
  bw: number[]
  /** 철교 상판 위 점 (자갈 둑을 땅속으로 묻지 않음) */
  onDeck: boolean[]
  /** 점마다 고르기 전 땅 높이 — 둑 비탈 밑이 땅에서 뜨지 않게 (2026-12-03) */
  zg?: number[]
  /** 역 구내 (2026-12-03 사용자 지적: 선로마다 둑이 겹쳐 울퉁불퉁): 점마다 왼쪽·오른쪽 직각으로 8m 안 이웃 선로까지 거리(0 = 없음)와 그 높이 —
   *  이웃이 있는 쪽은 비탈 대신 두 선로 가운데까지 평평하게 이어 한 판처럼 (5m 넘게 벌어지면 차츰 보통 비탈로) */
  nbL?: number[]
  nbR?: number[]
  nbZL?: number[]
  nbZR?: number[]
  kind: RailKind
  /** 노선 이름 (lib/rail로 맞춤, 여럿이면 ·) */
  name: string
}

// ───────────────────────── 도형 도우미 ─────────────────────────

export function ringArea(r: XY[]): number {
  let s = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return s / 2
}

function cleanRing(r: XY[]): XY[] {
  const out: XY[] = []
  for (const p of r) {
    const q = out[out.length - 1]
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.02) out.push(p)
  }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 0.02) out.pop()
  return out
}

function orient(r: XY[], ccw: boolean): XY[] {
  return ringArea(r) > 0 === ccw ? r : [...r].reverse()
}

function toPoly(rings: XY[][]): Poly | null {
  const rs = rings.map(cleanRing).filter((r) => r.length >= 3 && Math.abs(ringArea(r)) > 0.05)
  if (!rs.length) return null
  return { outer: orient(rs[0], true), holes: rs.slice(1).map((h) => orient(h, false)) }
}

function polysOf(g: Areal, f: (p: Position) => XY): Poly[] {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  return polys.map((p) => toPoly(p.map((r) => r.map(f)))).filter((p): p is Poly => !!p)
}

/** 조각 경계가 조금(tol m) 어긋난 것을 맞춤: 가까운 꼭짓점은 한 점으로, 다른 조각의 변에 가까운 꼭짓점은 그 변에도 넣음 → 합칠 때 틈이 남지 않게 */
function weld(polys: Poly[], tol: number): Poly[] {
  const nodes: XY[] = []
  const snap = (p: XY): XY => {
    for (const q of nodes) if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol) return q
    nodes.push(p)
    return p
  }
  const snapped = polys.map((p) => ({ outer: p.outer.map(snap), holes: p.holes.map((h) => h.map(snap)) }))
  const thread = (r: XY[]): XY[] => {
    const out: XY[] = []
    for (let i = 0; i < r.length; i++) {
      const a = r[i]
      const b = r[(i + 1) % r.length]
      if (a === b) continue
      out.push(a)
      const dx = b[0] - a[0]
      const dy = b[1] - a[1]
      const L2 = dx * dx + dy * dy
      const mid: { t: number; q: XY }[] = []
      for (const q of nodes) {
        if (q === a || q === b) continue
        const t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2
        if (t > 0 && t < 1 && Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]) <= tol) mid.push({ t, q })
      }
      for (const { q } of mid.sort((x, y) => x.t - y.t)) out.push(q)
    }
    return out
  }
  return snapped
    .map((p) => ({ outer: thread(p.outer), holes: p.holes.map(thread).filter((h) => h.length >= 3) }))
    .filter((p) => p.outer.length >= 3)
}

function bboxOf(r: XY[]): [number, number, number, number] {
  let a = Infinity
  let b = Infinity
  let c = -Infinity
  let d = -Infinity
  for (const [x, y] of r) {
    if (x < a) a = x
    if (y < b) b = y
    if (x > c) c = x
    if (y > d) d = y
  }
  return [a, b, c, d]
}

/** 정사각형(±h)으로 자른다. 걸친 도형만 불리언 교차로 (오목한 도형도 바르게) */
function clipPolys(polys: Poly[], h: number): Poly[] {
  const out: Poly[] = []
  const close = (r: XY[]) => [...r, r[0]]
  for (const p of polys) {
    const [a, b, c, d] = bboxOf(p.outer)
    if (c < -h || a > h || d < -h || b > h) continue
    if (a >= -h && c <= h && b >= -h && d <= h) {
      out.push(p)
      continue
    }
    try {
      const res = intersect(
        featureCollection([
          turfPolygon([close(p.outer), ...p.holes.map(close)]),
          turfPolygon([
            [
              [-h, -h],
              [h, -h],
              [h, h],
              [-h, h],
              [-h, -h],
            ],
          ]),
        ]),
      )
      if (!res) continue
      const g = res.geometry
      const ps = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
      for (const q of ps) {
        const poly = toPoly(q.map((r) => r.map(([x, y]) => [x, y] as XY)))
        if (poly) out.push(poly)
      }
    } catch {
      // 자르기에 실패한 도형은 뺀다
    }
  }
  return out
}

/** 선을 정사각형(±h) 안 조각들로 (Liang–Barsky) */
function clipLine(pts: XY[], h: number): XY[][] {
  const out: XY[][] = []
  let cur: XY[] = []
  const flush = () => {
    if (cur.length > 1) out.push(cur)
    cur = []
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i]
    const [x1, y1] = pts[i + 1]
    const dx = x1 - x0
    const dy = y1 - y0
    let t0 = 0
    let t1 = 1
    let ok = true
    for (const [p, q] of [
      [-dx, x0 + h],
      [dx, h - x0],
      [-dy, y0 + h],
      [dy, h - y0],
    ]) {
      if (p === 0) {
        if (q < 0) ok = false
      } else {
        const t = q / p
        if (p < 0) t0 = Math.max(t0, t)
        else t1 = Math.min(t1, t)
      }
    }
    if (!ok || t0 > t1) {
      flush()
      continue
    }
    const a: XY = [x0 + dx * t0, y0 + dy * t0]
    const b: XY = [x0 + dx * t1, y0 + dy * t1]
    const last = cur[cur.length - 1]
    if (!last || Math.hypot(last[0] - a[0], last[1] - a[1]) > 1e-6) {
      flush()
      cur.push(a)
    }
    cur.push(b)
    if (t1 < 1) flush()
  }
  flush()
  return out
}

/** 더글러스–포커 단순화 (닫힌 고리는 처음 = 끝인 채로 넘김) */
function simplify(pts: XY[], tol: number): XY[] {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const [ax, ay] = pts[a]
    const [bx, by] = pts[b]
    const len = Math.hypot(bx - ax, by - ay)
    let worst = -1
    let wi = -1
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i]
      const d = len < 1e-9 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len
      if (d > worst) {
        worst = d
        wi = i
      }
    }
    if (worst > tol && wi > 0) {
      keep[wi] = 1
      stack.push([a, wi], [wi, b])
    }
  }
  return pts.filter((_, i) => keep[i])
}

/** 변이 step보다 길면 사이에 점을 넣는다 */
export function densify(pts: XY[], step: number, closed: boolean): XY[] {
  const out: XY[] = []
  const n = pts.length
  const m = closed ? n : n - 1
  for (let i = 0; i < m; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    out.push(a)
    const k = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)
    for (let j = 1; j <= k; j++) {
      const t = j / (k + 1)
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
  }
  if (!closed && n) out.push(pts[n - 1])
  return out
}

/**
 * 면을 삼각형으로 (지형에 얹기 좋게 maxEdge보다 긴 삼각형은 네 개로 나눔). 삼각형은 모두 반시계(위를 향함).
 * 반환: 점 목록과 삼각형 꼭짓점 번호
 */
export function triangulate(p: Poly, maxEdge: number): { pts: XY[]; tris: number[] } {
  // 경계를 미리 촘촘히 하면 earcut이 거의 납작한 삼각형을 만들어 끝없이 쪼개진다 → 그대로 넣고,
  // 긴 변은 양쪽 삼각형이 같은 가운데 점으로 나누므로 이음매가 맞는다
  const rings = [p.outer, ...p.holes]
  const flat: number[] = []
  const holes: number[] = []
  const pts: XY[] = []
  rings.forEach((r, i) => {
    if (i) holes.push(pts.length)
    for (const q of r) {
      pts.push(q)
      flat.push(q[0], q[1])
    }
  })
  const idx = earcut(flat, holes, 2)
  const tris: number[] = []
  const mid = new Map<string, number>()
  const midpoint = (a: number, b: number) => {
    const k = a < b ? `${a}_${b}` : `${b}_${a}`
    let m = mid.get(k)
    if (m === undefined) {
      m = pts.length
      pts.push([(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2])
      mid.set(k, m)
    }
    return m
  }
  const edge = (a: number, b: number) => Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1])
  // 가장 긴 변만 반으로 (가늘고 긴 삼각형도 길이 방향으로만 늘어남)
  const area2 = (a: number, b: number, c: number) => (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[c][0] - pts[a][0]) * (pts[b][1] - pts[a][1])
  const push = (a: number, b: number, c: number, depth: number) => {
    if (Math.abs(area2(a, b, c)) < 1e-4) return
    const ab = edge(a, b)
    const bc = edge(b, c)
    const ca = edge(c, a)
    const longest = Math.max(ab, bc, ca)
    if (depth < 18 && longest > maxEdge) {
      if (longest === ab) {
        const m = midpoint(a, b)
        push(a, m, c, depth + 1)
        push(m, b, c, depth + 1)
      } else if (longest === bc) {
        const m = midpoint(b, c)
        push(a, b, m, depth + 1)
        push(a, m, c, depth + 1)
      } else {
        const m = midpoint(c, a)
        push(a, b, m, depth + 1)
        push(m, b, c, depth + 1)
      }
      return
    }
    const s = (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[c][0] - pts[a][0]) * (pts[b][1] - pts[a][1])
    if (Math.abs(s) < 1e-9) return
    if (s > 0) tris.push(a, b, c)
    else tris.push(a, c, b)
  }
  for (let i = 0; i < idx.length; i += 3) push(idx[i], idx[i + 1], idx[i + 2], 0)
  return { pts, tris }
}

// ───────────────────────── 지형 ─────────────────────────

/** a→b가 가장 가까운 변을 곧게(40° 안) 가로지르는지 */
function acrossEdge(polys: Poly[], a: XY, b: XY): boolean {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const m: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  let [best, cos] = [Infinity, 0]
  for (const { outer: o } of polys)
    o.forEach((p, i) => {
      const q = o[(i + 1) % o.length]
      const e = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (e < 0.5) return
      const d = segDist(m[0], m[1], p, q)
      if (d < best) [best, cos] = [d, Math.abs((b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0])) / (L * e)]
    })
  return cos > 0.75
}

/** 다리 끝에서 이어지는 땅을 상판 높이에 맞춰 25m에 걸쳐 원래 땅으로 (sg를 바로 고침, 해발 높이) — 위 호출부 설명 */
const JOIN_D = 25
function bridgeJoins(
  sg: TerrainGrid,
  decks: Deck[],
  /** 이을 다리 */
  of: Deck[],
  X0: number,
  Y0: number,
  z0: number,
  /** 파기 전 땅 (이음점을 고를 때) */
  was: (x: number, y: number) => number,
  onRoad: (x: number, y: number) => boolean,
  waterAt: (x: number, y: number) => number | null,
  /** 높이를 아는 하천 둔치 — 다리보다 낮은 둔치는 다리 끝으로 끌어 올리지 않음 */
  berm: (x: number, y: number) => boolean = () => false,
  sure?: (x: number, y: number) => boolean,
): Map<Deck, Joint[]> {
  const all = new Map<Deck, Joint[]>()
  for (const dk of of) {
    if (dk.kind !== 'bridge') continue
    // 이음점: 상판 둘레 2m마다, 바깥 0.6m가 도로이고 상판 윗면과 3m 안 차이
    const joints = deckJoints(dk, decks, was, onRoad, sure)
    all.set(dk, joints)
    if (!joints.length) continue
    const xs = joints.map((j) => j.x)
    const ys = joints.map((j) => j.y)
    const c0 = Math.max(0, Math.floor((Math.min(...xs) - JOIN_D + X0 - sg.x0) / sg.cell))
    const c1 = Math.min(sg.nx - 1, Math.ceil((Math.max(...xs) + JOIN_D + X0 - sg.x0) / sg.cell))
    const r0 = Math.max(0, Math.floor((sg.y0 - (Math.max(...ys) + JOIN_D + Y0)) / sg.cell))
    const r1 = Math.min(sg.ny - 1, Math.ceil((sg.y0 - (Math.min(...ys) - JOIN_D + Y0)) / sg.cell))
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const x = sg.x0 + (c + 0.5) * sg.cell - X0
        const y = sg.y0 - (r + 0.5) * sg.cell - Y0
        const k = r * sg.nx + c
        if (!Number.isFinite(sg.z[k])) continue
        let best = Infinity
        let zt = 0
        for (const j of joints) {
          // 다리 축 방향으로는 25m, 옆으로는 세 배 빨리 잦아듦 — 다리 모퉁이 옆길까지 둥근 혹이 솟았음 (2026-12-27 상무교 북쪽)
          const [dx, dy] = [x - j.x, y - j.y]
          const d = (dx * dk.u[0] + dy * dk.u[1]) ** 2 + (3 * (dx * dk.v[0] + dy * dk.v[1])) ** 2
          if (d < best) {
            best = d
            zt = j.z
          }
        }
        const d = Math.sqrt(best)
        // (상판 밑은 파낸 그대로 — 상판 가장자리의 단차는 교대가 받음, deckEnds.ts)
        if (deckAt(decks, x, y)) continue
        if (d > JOIN_D || waterAt(x, y) !== null) continue
        const zn = sg.z[k] - z0
        if (Math.abs(zn - zt) > 2.5 || (zt - zn > 1 && berm(x, y) && !onRoad(x, y))) continue
        const s = d / JOIN_D
        const w = s * s * (3 - 2 * s)
        sg.z[k] = z0 + zt + (zn - zt) * w
      }
  }
  return all
}

/** 고가 접속 경사로 속의 흙: 경사로 윗면보다 0.5m 낮게, 가장자리에서 한 칸 반 안쪽 땅만 높임 — 겉은 막힌 경사로 상판이 그림 (sg를 바로 고침) */
function approachRamps(sg: TerrainGrid, decks: Deck[], X0: number, Y0: number): void {
  for (const dk of decks)
    for (const ap of dk.approaches ?? []) {
      const L = ap.L
      const hw = ap.width / 2 - 1.5 * sg.cell
      if (hw <= 0) continue
      const [tx, ty] = ap.tip
      const [ux, uy] = ap.dir
      const px = -uy
      const py = ux
      // 띠를 덮는 칸 범위
      const xs = [tx + px * hw, tx - px * hw, tx + ux * L + px * hw, tx + ux * L - px * hw]
      const ys = [ty + py * hw, ty - py * hw, ty + uy * L + py * hw, ty + uy * L - py * hw]
      const c0 = Math.max(0, Math.floor((Math.min(...xs) + X0 - sg.x0) / sg.cell) - 1)
      const c1 = Math.min(sg.nx - 1, Math.ceil((Math.max(...xs) + X0 - sg.x0) / sg.cell) + 1)
      const r0 = Math.max(0, Math.floor((sg.y0 - (Math.max(...ys) + Y0)) / sg.cell) - 1)
      const r1 = Math.min(sg.ny - 1, Math.ceil((sg.y0 - (Math.min(...ys) + Y0)) / sg.cell) + 1)
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const x = sg.x0 + (c + 0.5) * sg.cell - X0
          const y = sg.y0 - (r + 0.5) * sg.cell - Y0
          const along = (x - tx) * ux + (y - ty) * uy
          const cross = (x - tx) * px + (y - ty) * py
          if (along < 1.5 * sg.cell || along > L || Math.abs(cross) > hw) continue
          const k = r * sg.nx + c
          if (!Number.isFinite(sg.z[k])) continue
          sg.z[k] += Math.max(0, ap.h * (1 - along / L) - 0.5)
        }
    }
}

/**
 * 상판 안쪽과 상판에 바로 맞닿은 땅 칸은 상판보다 낮게 (2026-12-23 광운교 끝: 바로 밖 칸이 상판보다 20cm 높으면 그 칸과 이어진 땅 면이 상판 끝을 뚫고 나와 도로가 끊겨 보였음).
 * 1m 넘게 높은 땅은 상판 옆 옹벽 위라 그대로.
 */
function underDecks(sg: TerrainGrid, decks: Deck[], X0: number, Y0: number, z0: number): void {
  const m = 1.5 * sg.cell
  for (const dk of decks) {
    const [bx0, by0, bx1, by1] = dk.bbox
    for (let r = Math.max(0, Math.floor((sg.y0 - (by1 + m + Y0)) / sg.cell)); r <= Math.min(sg.ny - 1, Math.ceil((sg.y0 - (by0 - m + Y0)) / sg.cell)); r++)
      for (let c = Math.max(0, Math.floor((bx0 - m + X0 - sg.x0) / sg.cell)); c <= Math.min(sg.nx - 1, Math.ceil((bx1 + m + X0 - sg.x0) / sg.cell)); c++) {
        const k = r * sg.nx + c
        if (!Number.isFinite(sg.z[k])) continue
        const x = sg.x0 + (c + 0.5) * sg.cell - X0
        const y = sg.y0 - (r + 0.5) * sg.cell - Y0
        let at: XY | null = [x, y]
        if (!dk.polys.some((q) => polyHas([x, y], q))) {
          let best = m
          at = null
          for (const q of dk.polys)
            for (let i = 0; i < q.outer.length; i++) {
              const [ax, ay] = q.outer[i]
              const [bx, by] = q.outer[(i + 1) % q.outer.length]
              const L2 = (bx - ax) ** 2 + (by - ay) ** 2
              const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2)) : 0
              const p: XY = [ax + t * (bx - ax), ay + t * (by - ay)]
              const d = Math.hypot(x - p[0], y - p[1])
              if (d < best) [best, at] = [d, p]
            }
        }
        if (!at) continue
        // 도로 면(땅 + 8cm)이 상판 윗면과 나란하게
        const lid = dk.zTop(at[0], at[1]) + z0 - 0.1
        if (sg.z[k] > lid && sg.z[k] < lid + 1) sg.z[k] = lid
      }
  }
}

function terrainSubset(g: TerrainGrid, X0: number, Y0: number, z0: number, half: number): ModelTerrain | null {
  const c0 = Math.max(0, Math.ceil((X0 - half - g.x0) / g.cell - 0.5))
  const c1 = Math.min(g.nx - 1, Math.floor((X0 + half - g.x0) / g.cell - 0.5))
  const r0 = Math.max(0, Math.ceil((g.y0 - (Y0 + half)) / g.cell - 0.5))
  const r1 = Math.min(g.ny - 1, Math.floor((g.y0 - (Y0 - half)) / g.cell - 0.5))
  const cols = c1 - c0 + 1
  const rows = r1 - r0 + 1
  if (cols < 2 || rows < 2) return null
  const z = new Float32Array(cols * rows)
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) z[r * cols + c] = g.z[(r0 + r) * g.nx + c0 + c] - z0
  return { cols, rows, x0: g.x0 + (c0 + 0.5) * g.cell - X0, y0: g.y0 - (r0 + 0.5) * g.cell - Y0, cell: g.cell, z }
}

/** 삼각형들을 제 앞(위)쪽으로 d m 옮김 */
function ahead(t: number[], d: number): number[] {
  const out: number[] = []
  for (let i = 0; i < t.length; i += 9) {
    const [ux, uy, uz] = [t[i + 3] - t[i], t[i + 4] - t[i + 1], t[i + 5] - t[i + 2]]
    const [vx, vy, vz] = [t[i + 6] - t[i], t[i + 7] - t[i + 1], t[i + 8] - t[i + 2]]
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const L = Math.hypot(n[0], n[1], n[2]) || 1
    for (let k = 0; k < 9; k++) out.push(t[i + k] + (n[k % 3] / L) * d)
  }
  return out
}

/** 조건에 맞는 데가 min(m) 넘게 이어지는 토막만 빼고 남김 (가로질러 지나가는 것은 그대로) */
function dropRuns(pts: XY[], hit: (x: number, y: number) => boolean, min: number): XY[][] {
  const runs = keepLine(pts, 0.5, hit).filter((r) => r.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - r[i - 1][0], p[1] - r[i - 1][1]) : 0), 0) >= min)
  if (!runs.length) return [pts]
  const at = roadDirs(runs)
  return keepLine(pts, 0.5, (x, y) => !at.near(x, y, 0.05))
}

/** 선을 every m마다 끊어 보며 남길 자리만 */
function keepLine(pts: XY[], every: number, keep: (x: number, y: number) => boolean): XY[][] {
  const p = densifyLine(pts, every)
  if (p.every((q) => keep(q[0], q[1]))) return [pts]
  const out: XY[][] = []
  let cur: XY[] = []
  for (const q of p) {
    if (keep(q[0], q[1])) cur.push(q)
    else {
      if (cur.length > 1) out.push(cur)
      cur = []
    }
  }
  if (cur.length > 1) out.push(cur)
  return out
}

/** 기복에 맞는 등고선 간격 (선 40개 안쪽) */
export function contourStepFor(relief: number): number {
  for (const s of [1, 2, 5, 10, 20, 25, 50]) if (relief / s <= 40) return s
  return 100
}

function contourLinesOf(t: ModelTerrain, want?: number): { step: number; lines: ModelContour[] } {
  let lo = Infinity
  let hi = -Infinity
  for (const v of t.z) {
    if (Number.isNaN(v)) continue
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  if (!Number.isFinite(lo) || hi - lo < 1) return { step: 1, lines: [] }
  const step = want ?? contourStepFor(hi - lo)
  const values = Array.from(t.z, (v) => (Number.isNaN(v) ? lo - step : v))
  const levels: number[] = []
  for (let l = Math.ceil(lo / step) * step; l <= hi; l += step) levels.push(Math.round(l * 1000) / 1000)
  // d3-contour: 값 i는 칸 [i, i+1]의 가운데(i + 0.5), 격자 테두리(0·n)를 따라 닫힘 → 테두리 점에서 끊는다
  const onEdge = ([gx, gy]: number[]) => gx <= 0 || gy <= 0 || gx >= t.cols || gy >= t.rows
  const toXY = ([gx, gy]: number[]): XY => [t.x0 + (gx - 0.5) * t.cell, t.y0 - (gy - 0.5) * t.cell]
  const lines: ModelContour[] = []
  for (const mp of contours().size([t.cols, t.rows]).thresholds(levels)(values)) {
    const major = Math.round(mp.value / step) % 5 === 0
    for (const poly of mp.coordinates)
      for (const ring of poly) {
        const open = ring.slice(0, -1)
        const k = open.findIndex(onEdge)
        if (k < 0) {
          lines.push({ level: mp.value, major, pts: simplify(ring.map(toXY), 0.05) })
          continue
        }
        // 테두리 점에서 시작하도록 돌려 놓고 테두리마다 끊는다
        const rot = [...open.slice(k), ...open.slice(0, k), open[k]]
        let cur: XY[] = []
        for (const p of rot) {
          if (onEdge(p)) {
            if (cur.length > 1) lines.push({ level: mp.value, major, pts: simplify(cur, 0.05) })
            cur = []
          } else cur.push(toXY(p))
        }
        if (cur.length > 1) lines.push({ level: mp.value, major, pts: simplify(cur, 0.05) })
      }
  }
  return { step, lines }
}

// ───────────────────────── 도로 면 ─────────────────────────

/** 도로중심선을 폭의 반만큼 넓힌 거리장(칸 1~2m)을 만들고 경계선(0)을 따서 합친 도로 면을 얻는다 */
function roadSurfaces(lines: { pts: XY[]; width: number | null }[], half: number): Poly[] {
  const res = half <= 700 ? 1 : 2
  const n = Math.ceil((2 * half) / res)
  const F = new Float32Array(n * n).fill(-3)
  for (const { pts, width } of lines) {
    const r = (width ?? 4) / 2
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i]
      const [bx, by] = pts[i + 1]
      const dx = bx - ax
      const dy = by - ay
      const L2 = dx * dx + dy * dy
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - 2 + half) / res))
      const i1 = Math.min(n - 1, Math.floor((Math.max(ax, bx) + r + 2 + half) / res))
      const j0 = Math.max(0, Math.floor((half - Math.max(ay, by) - r - 2) / res))
      const j1 = Math.min(n - 1, Math.floor((half - Math.min(ay, by) + r + 2) / res))
      for (let j = j0; j <= j1; j++) {
        const py = half - (j + 0.5) * res
        for (let ii = i0; ii <= i1; ii++) {
          const px = -half + (ii + 0.5) * res
          let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const v = r - Math.hypot(px - ax - t * dx, py - ay - t * dy)
          const k = j * n + ii
          if (v > F[k]) F[k] = v > 3 ? 3 : v
        }
      }
    }
  }
  const out: Poly[] = []
  const toXY = ([gx, gy]: number[]): XY => [-half + gx * res, half - gy * res]
  for (const mp of contours().size([n, n]).thresholds([0])(F as unknown as number[]))
    for (const poly of mp.coordinates) {
      const p = toPoly(poly.map((ring) => simplify(ring.map(toXY), 0.15)))
      if (p && ringArea(p.outer) > 4) out.push(p)
    }
  return out
}

// ───────────────────────── 모형 만들기 ─────────────────────────

/**
 * 모형 계산에 쓰는 자료 칸 (2026-12-12 화면 멈춤 줄이기: 모형은 일꾼에서 만들어, 넘기는 자료는 이 칸들만).
 * 모형 계산에서 칸을 더 쓰려면 여기에 더함 — buildSiteModel·buildTrees가 이 타입만 받아서 빠진 칸은 타입 검사가 잡음.
 */
export const MODEL_DATA_KEYS = ['center', 'R', 'boundary', 'buildings', 'parcels', 'roads', 'links', 'parks', 'stops', 'ngii', 'hd', 'roofs', 'treePlan', 'siteExisting', 'scenario'] as const
export type ModelData = Pick<DiagramData, (typeof MODEL_DATA_KEYS)[number]>

/** 도판 자료에서 모형 계산에 쓰는 칸만 */
export function modelDataOf(d: DiagramData): ModelData {
  const out: Partial<Record<keyof ModelData, unknown>> = {}
  for (const k of MODEL_DATA_KEYS) out[k] = d[k]
  return out as ModelData
}

/** 번호로 고른 점들의 이어진 토막 */
function keepRuns(pts: XY[], ok: (i: number) => boolean): XY[][] {
  const out: XY[][] = []
  let cur: XY[] = []
  pts.forEach((p, i) => {
    if (ok(i)) cur.push(p)
    if (!ok(i) || i === pts.length - 1) {
      if (cur.length > 1) out.push(cur)
      cur = []
    }
  })
  return out
}

/**
 * @param opts.siteFlat 대지를 평평하게 — 주변 땅과 맞닿은 경계에서 가장 낮은 높이로 (그 바닥이 높이 0)
 * @param opts.siteLow 평평하게 할 해발 높이 (처음 어림이 벽·다리까지 들어간 땅의 경계와 어긋날 때, 스스로 다시 부르며 넘김)
 * @param opts.grid 지형 격자를 직접 줄 때 (나중에 더 정밀한 DEM·현황측량을 올려 쓰는 자리). 주지 않으면 10m 지형 타일을 읽는다.
 */
export async function buildSiteModel(
  d: ModelData,
  half: number,
  opts: { grid?: TerrainGrid | null; dims?: Partial<Record<string, number>> | null; siteFlat?: boolean; siteLow?: number; envelope?: { slabs: { bottom: number; top: number; positions: number[]; indices: number[] }[]; note: string } | null } = {},
): Promise<SiteModel> {
  // 어림 치수 (modelDims.ts) — 고친 값 + 기본값
  const dm = dimsOf(opts.dims)
  const [lon, lat] = d.center
  const [X0, Y0] = wgs84ToUtmk(lon, lat)
  const [x5186, y5186] = wgs84To5186(lon, lat)
  const f = ([lo, la]: Position): XY => {
    const [x, y] = wgs84ToUtmk(lo, la)
    return [x - X0, y - Y0]
  }
  // 진북 방향 (모형 좌표에서 +y에서 시계 방향으로 몇 도)
  const [nx, ny] = f([lon, lat + 0.01])
  const trueNorthDeg = (Math.atan2(nx, ny) * 180) / Math.PI


  /** 지도 그대로의 지형 (잰 높이는 surveyIn에 실려 옴 — 땅을 다듬은 뒤에 맞춤) */
  const grid = opts.grid !== undefined ? opts.grid : await terrainAround(lon, lat, d.R).catch(() => null)
  const surveyIn = grid?.surveyIn ?? null
  let z0 = 0
  let elev: number | null = null
  if (grid) {
    const mid = surveyIn ? heightAt(withSurvey(grid, 'tri'), X0, Y0, 'tri') : NaN
    const raw = Number.isFinite(mid) ? mid : groundZ({ g: grid, X0, Y0, z0: 0 })(0, 0)
    if (raw !== 0) {
      z0 = raw
      elev = raw
    }
  }
  const inSquare = ([x, y]: XY) => Math.abs(x) <= half && Math.abs(y) <= half
  const sitePolys = clipPolys(polysOf(d.boundary, f), half)

  // ── 터널 (tunnels.ts): 터널 속 도로는 산 위로 그려져 있음 → 도로 면·중심선에서 빼고 입구를 세움. 수치지도가 없으면 표준노드링크의 터널 링크를 차로 폭으로
  const tunnels: TunnelSrc[] = (d.ngii?.tunnels ?? []).map((t) => ({ polys: clipPolys(polysOf(t.geom, f), half + 60), name: t.name, height: t.height })).filter((t) => t.polys.length)
  if (!d.ngii?.centers.length)
    for (const l of d.links) {
      if (l.roadType !== '004') continue
      for (const pts of (l.geom.type === 'LineString' ? [l.geom.coordinates] : l.geom.coordinates).map((c) => c.map(f)).flatMap((q) => clipLine(q, half + 60))) {
        const dl = densifyLine(pts, 3)
        if (dl.length < 2) continue
        const { left, right } = ribbon(dl, Math.max(8, (l.lanes ?? 2) * 3.25 + 3))
        const p = toPoly([[...left, ...[...right].reverse()]])
        if (p) tunnels.push({ polys: [p], name: l.name, height: null })
      }
    }
  const inTunnel = inTunnels(tunnels)
  /** 산 위에서 터널을 가로질러 넘는 길 (터널 속 도로와 겹쳐 지워지는 자리를 다시 폄) */
  const overTunnel: { pts: XY[]; w: number }[] = []
  const openLine = (line: number[][], xy: (p: number[]) => XY, w?: number | null) => {
    if (!tunnels.length) return [line]
    const { open, over } = openParts(line, xy, tunnels)
    if (w && w > 2) for (const pts of over) overTunnel.push({ pts, w })
    return open
  }

  const centers = d.roads.flatMap((r) => {
    const parts = r.geom.type === 'LineString' ? [r.geom.coordinates] : r.geom.coordinates
    return parts.flatMap((c) => openLine(c.map(f), (p) => p as XY, d.ngii?.centers.length ? null : r.width)).map((pts) => ({ pts: pts as XY[], width: r.width }))
  })
  const roadCenters = centers.flatMap((c) => clipLine(c.pts, half).map((pts) => ({ pts, width: c.width })))

  // ── 수치지도: 도엽 안 도로는 측량한 도로경계 면을 합쳐 쓰고, 도엽 밖만 도로중심선으로
  /** 터널로 들어가는 자리 (수치지도 중심선, 없으면 온라인 도로) */
  const portals = tunnels.length
    ? portalsOf(
        tunnels,
        d.ngii?.centers.length
          ? d.ngii.centers.flatMap((c) => (c.geom.type === 'LineString' ? [c.geom.coordinates] : c.geom.coordinates)).map((l) => l.map(f))
          : d.links.flatMap((l) => (l.geom.type === 'LineString' ? [l.geom.coordinates] : l.geom.coordinates)).map((l) => l.map(f)),
        half,
      )
    : []
  const n0 =
    d.ngii && tunnels.length
      ? {
          ...d.ngii,
          centers: d.ngii.centers.flatMap((c) => {
            const parts = (c.geom.type === 'LineString' ? [c.geom.coordinates] : c.geom.coordinates).flatMap((l) => openLine(l, (p) => f(p), c.width))
            return parts.length ? [{ ...c, geom: { type: 'MultiLineString' as const, coordinates: parts } }] : []
          }),
        }
      : d.ngii
  // 옹벽 선은 빠졌지만 등고선이 다리 끝과 둑 양옆에 겹쳐 지나가는 곳: 옹벽을 만들어 넣음 (contourWalls.ts)
  const linesXY = (g: { type: string; coordinates: unknown }): XY[][] => (g.type === 'LineString' ? [g.coordinates as Position[]] : (g.coordinates as Position[][])).map((l) => l.map(f))
  const near0 = (l: XY[]) => l.some(([x, y]) => Math.abs(x) < half + 60 && Math.abs(y) < half + 60)
  const levels = n0 ? n0.contours.flatMap((c) => linesXY(c.geom).filter(near0).map((pts) => ({ pts, z: c.z }))) : []
  const drawnWalls = n0 ? n0.walls.flatMap((w) => linesXY(w.geom).map((pts) => ({ pts, kind: w.kind, top: w.top }))) : []
  const drawn = n0
    ? contourWalls(
        clipPolys(n0.bridges.filter((b) => b.deck === 'bridge').flatMap((b) => polysOf(b.geom, f)), half),
        levels,
        drawnWalls,
        [...n0.spots, ...(n0.spotsDropped ?? [])].map((s) => {
          const [x, y] = f([s.lon, s.lat])
          return { x, y, z: s.z }
        }),
      )
    : { walls: [], tops: [] }
  /** 등고선 여러 줄이 겹쳐 땅이 수직으로 떨어지는 선 */
  const drops = cliffs(levels)
  // 길과 길 사이에서 끊긴 옹벽을 이어 줌
  if (n0 && drops.length) {
    const spans = clipPolys(n0.bridges.filter((b) => b.deck !== 'underpass').flatMap((b) => polysOf(b.geom, f)), half + 60)
    const onSpan = insideOf(spans)
    // (지하차도 둘레의 겹친 등고선은 파인 경사로의 벽 — underpass.ts가 따로 만듦)
    const pit = clipPolys(n0.bridges.filter((b) => b.deck === 'underpass').flatMap((b) => polysOf(b.geom, f)), half + 60)
    const inPit = insideOf(pit)
    const around = (at: (x: number, y: number) => boolean, x: number, y: number, r: number) => at(x, y) || [0, 1, 2, 3, 4, 5, 6, 7].some((k) => at(x + r * Math.cos((k * Math.PI) / 4), y + r * Math.sin((k * Math.PI) / 4)))
    const byDeck = (x: number, y: number) => around(onSpan, x, y, 2) || (pit.length > 0 && [5, 10, 16, 24].some((r) => around(inPit, x, y, r)))
    drawn.walls.push(...missingWalls(drops, [...drawnWalls, ...drawn.walls], insideOf(n0.roads.flatMap((g) => polysOf(g, f))), byDeck, outsideWide(n0.centers.flatMap((c) => linesXY(c.geom).map((pts) => ({ pts, w: c.width ?? 6 }))))))
  }
  const bankTops = drawn.tops.map(({ bank: [x, y], z }) => ({ x, y, z }))
  const n = n0 && drawn.walls.length ? { ...n0, walls: [...n0.walls, ...drawn.walls.map((w) => ({ geom: { type: 'LineString' as const, coordinates: w.pts.map(([x, y]) => utmkToWgs84(x + X0, y + Y0)) }, kind: w.kind, h: null, top: true }))] } : n0
  const lonlatOf = ([x, y]: XY): [number, number] => {
    // 원점 주변 1차식 (범위 몇 km 안에서 충분)
    const kx = 111320 * Math.cos((lat * Math.PI) / 180)
    const t = (trueNorthDeg * Math.PI) / 180
    const ex = x * Math.cos(t) - y * Math.sin(t)
    const ny2 = x * Math.sin(t) + y * Math.cos(t)
    return [lon + ex / kx, lat + ny2 / 110574]
  }
  const covered = (p: XY) => {
    const [lo, la] = lonlatOf(p)
    return inNgii(n, lo, la)
  }
  let roads: Poly[]
  let roadSource: SiteModel['roadSource'] = 'centerline'
  if (n && n.roads.length) {
    const pieces = clipPolys(
      n.roads.flatMap((g) => polysOf(g, f)),
      half,
    )
    const close = (r: XY[]) => [...r, r[0]]
    let merged: Poly[] = pieces
    try {
      const u = pieces.length > 1 ? union(featureCollection(pieces.map((p) => turfPolygon([close(p.outer), ...p.holes.map(close)])))) : null
      if (u) {
        const g = u.geometry
        merged = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((q) => toPoly(q.map((r) => r.map(([x, y]) => [x, y] as XY)))).filter((p): p is Poly => !!p)
      }
    } catch {
      // 합치기에 실패하면 조각 그대로
    }
    const corners: XY[] = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ]
    const full = corners.every(covered)
    const outside = full ? [] : centers.filter((c) => c.pts.length && !covered(c.pts[Math.floor(c.pts.length / 2)]))
    roads = [...merged, ...(outside.length ? roadSurfaces(outside, half) : [])]
    roadSource = outside.length ? 'mixed' : 'map'
  } else roads = roadSurfaces(centers, half)
  if (tunnels.length) {
    const was = insideOf(roads)
    roads = minus(roads, tunnels.flatMap((t) => t.polys))
    for (const { pts, w } of overTunnel) {
      if (!was(pts[0][0], pts[0][1]) || !was(pts[pts.length - 1][0], pts[pts.length - 1][1])) continue
      const { left, right } = ribbon(pts, w)
      const p = toPoly([[...left, ...[...right].reverse()]])
      if (p) roads.push(p)
    }
  }


  // ── 하천 (2026-11-16): 같은 하천을 자료 여럿이 겹쳐 그리던 것을 물(실폭하천·호수) / 둔치(하천경계에서 물을 뺀 곳)로 나눔.
  //    수치지도가 있으면 그 도엽 안 브이월드 하천(하천망·도시계획 하천)은 뺌. 예전에 올려 종류를 모르는 수치지도 하천은 다른 하천 면을 품은 큰 면을 둔치로.
  const parks: ModelArea[] = []
  const rivers: ModelArea[] = []
  const banks: SiteModel['banks'] = []
  const ngWater = n ? n.water.map((w) => ({ polys: clipPolys(polysOf(w.geom, f), half), kind: w.kind })).filter((w) => w.polys.length) : []
  const repOf = (p: Poly): XY => {
    const o = p.outer
    return [o.reduce((a, q) => a + q[0], 0) / o.length, o.reduce((a, q) => a + q[1], 0) / o.length]
  }
  const areaOf = (ps: Poly[]) => ps.reduce((a, p) => a + Math.abs(ringArea(p.outer)), 0)
  const innerPt = (p: Poly): XY => {
    const c = repOf(p)
    if (polyHas(c, p)) return c
    // 오목한 면: 가운데 가로줄에서 안쪽 점
    const ys = p.outer.map((q) => q[1])
    const y = (Math.min(...ys) + Math.max(...ys)) / 2
    const xs: number[] = []
    for (let i = 0, j = p.outer.length - 1; i < p.outer.length; j = i++) {
      const [ax, ay] = p.outer[j]
      const [bx, by] = p.outer[i]
      if (ay > y !== by > y) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay))
    }
    xs.sort((a, b) => a - b)
    return xs.length >= 2 ? [(xs[0] + xs[1]) / 2, y] : c
  }
  const ringClose = (r: XY[]) => [...r, r[0]]
  const turfOf = (p: Poly) => turfPolygon([ringClose(p.outer), ...p.holes.map(ringClose)])
  const polysFrom = (g: { type: string; coordinates: unknown } | null | undefined): Poly[] =>
    !g
      ? []
      : (g.type === 'Polygon' ? [g.coordinates as Position[][]] : g.type === 'MultiPolygon' ? (g.coordinates as Position[][][]) : [])
          .map((q) => toPoly(q.map((r) => r.map(([x, y]) => [x, y] as XY))))
          .filter((p): p is Poly => !!p)
  const boxHit = (a: [number, number, number, number], b: [number, number, number, number]) => !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3])
  /** 이 면들이 다른 면들에 덮인 비율 (0~1) */
  const coverBy = (ps: Poly[], others: Poly[]): number => {
    const total = areaOf(ps)
    if (!total || !others.length) return 0
    let inter = 0
    for (const p of ps) {
      const bp = bboxOf(p.outer)
      const hits = others.filter((o) => boxHit(bp, bboxOf(o.outer)))
      if (!hits.length) continue
      try {
        const u = hits.length > 1 ? union(featureCollection(hits.map(turfOf))) : turfOf(hits[0])
        if (!u) continue
        inter += areaOf(polysFrom(intersect(featureCollection([turfOf(p), u as ReturnType<typeof turfOf>]))?.geometry))
      } catch {
        // 겹침 계산에 실패하면 이 조각은 안 덮인 것으로
      }
    }
    return inter / total
  }
  // 예전에 올려 종류를 모르는 수치지도 하천 (2026-11-16 고침 — '다른 면의 안쪽 점을 품으면 둔치'는 물·둔치가 뒤바뀌는 곳이 있었음):
  // 다른 하천 면들에 80% 넘게 덮이면 물(하천경계 안의 물 면), 덜 덮였지만 겹치면 둔치(하천경계), 아무와도 안 겹치면 물
  const unknownWater = ngWater.filter((w) => !w.kind)
  for (const w of ngWater) {
    let kind = w.kind
    if (!kind) {
      const others = unknownWater.filter((o) => o !== w).flatMap((o) => o.polys)
      const c = coverBy(w.polys, others)
      kind = c >= 0.8 ? 'water' : c > 0.02 ? 'bank' : 'water'
    }
    ;(kind === 'bank' ? banks : rivers).push({ polys: w.polys, name: kind === 'bank' ? '하천 둔치 (수치지도 하천경계)' : kind === 'lake' ? '호수·저수지 (수치지도)' : '하천 물 (수치지도 실폭하천)' })
  }
  const vwRivers: { polys: Poly[]; /** 모형 범위로 자르기 전 */ wide: Poly[]; name: string; src: string }[] = []
  // 올린 수치지도 도엽 (경위도 사각형 → 모형 좌표 네모)
  const sheetQuads: Poly[] = (n?.sheets ?? []).flatMap((sh) => {
    const [w0, s0, e0, n0] = sh.bounds
    const q = toPoly([[f([w0, s0]), f([e0, s0]), f([e0, n0]), f([w0, n0])]])
    return q ? [q] : []
  })
  let sheetUnion: ReturnType<typeof turfOf> | null = null
  try {
    const u = sheetQuads.length > 1 ? union(featureCollection(sheetQuads.map(turfOf))) : null
    if (u) sheetUnion = u as ReturnType<typeof turfOf>
  } catch {
    sheetUnion = null
  }
  for (const a of d.parks) {
    const polys = clipPolys(polysOf(a.geom, f), half)
    if (!polys.length) continue
    if (a.extra.kind !== 'river') {
      parks.push({ polys, name: a.name })
      continue
    }
    // 수치지도 하천이 있으면 도엽 범위를 잘라내고 밖만 (2026-11-16 고침: 길쭉한 하천 면은 가운데 점이 도엽 밖이라 통째로 남아 물이 둔치까지 덮었음)
    let keep = polys
    if (ngWater.length && sheetQuads.length)
      keep = polys.flatMap((p) => {
        try {
          const left = difference(featureCollection([turfOf(p), sheetUnion ?? turfOf(sheetQuads[0])]))
          return polysFrom(left?.geometry).filter((q) => Math.abs(ringArea(q.outer)) > 50)
        } catch {
          return polys.every((q) => covered(innerPt(q))) ? [] : [p]
        }
      })
    if (keep.length) vwRivers.push({ polys: keep, wide: keep === polys ? polysOf(a.geom, f) : keep, name: a.name, src: a.extra.src ?? 'wkmstrm' })
  }
  const vwWater = vwRivers.filter((r) => r.src !== 'upis')
  for (const r of vwRivers) {
    if (r.src !== 'upis') rivers.push({ polys: r.polys, name: r.name })
    // 도시계획 하천(구역)은 하천망 물을 품으면 둔치, 아니면 물
    else if (vwWater.some((w) => w.polys.some((q) => r.polys.some((p) => polyHas(innerPt(q), p))))) banks.push({ polys: r.polys, name: `${r.name} 둔치 (도시계획 하천)` })
    // 하천 구역은 둑에서 둑까지 → 강을 따라 난 길과 둑 사이는 둔치로 (2026-12-23, floodplain.ts)
    else if (!vwWater.length) {
      const parts = splitZone(
        clipPolys(r.wide, half + 400),
        centers.map((c) => ({ pts: c.pts, w: c.width && c.width > 2 ? c.width : 6 })),
      )
      const [water, dry] = parts.banks.length ? [clipPolys(parts.water, half), clipPolys(parts.banks, half)] : [r.polys, []]
      if (water.length) rivers.push({ polys: water, name: r.name })
      if (dry.length) banks.push({ polys: dry, name: `${r.name} 둔치` })
    }
  }

  // 물 면·둔치는 각각 하나로 합침 — 도엽 경계·축척이 다른 자료가 겹쳐 같은 높이에 두 번 그려지면 얼룩짐 (2026-11-16)
  const mergeAreas = (list: ModelArea[], name: string) => {
    if (list.length < 2) return
    try {
      const u = union(featureCollection(list.flatMap((a) => a.polys).map(turfOf)))
      const polys = polysFrom(u?.geometry)
      if (polys.length) list.splice(0, list.length, { polys, name })
    } catch {
      // 합치기에 실패하면 그대로
    }
  }
  mergeAreas(rivers, rivers.every((r) => r.name.includes('수치지도')) ? '하천 물 (수치지도 실폭하천·호수)' : '하천 물')
  mergeAreas(banks, '하천 둔치')

  // ── 다리·고가 (2026-11-16): 교량 상판 밑은 땅을 고르지 않음
  //    ① 수치지도 교량(A007)·입체교차부(A009) — 다시 올려야 있음
  //    ② 브이월드 표준노드링크 도로유형 003 교량·001 고가차도 (도로망을 수집했으면, 올리지 않아도) — 링크를 차로 수만큼 넓힌 띠와 도로 면의 겹침
  //    ③ 도로중심선이 물을 건너는 구간을 둔치까지 도로 폭 띠로 → ④ 그래도 없는 곳은 도로 면이 물 면을 건너는 곳
  const roadBoxes0 = roads.map((p) => ({ p, b: bboxOf(p.outer) }))
  /** 도로 면 중 이 상자 안 조각과 poly의 겹침 */
  const roadsIn = (poly: Poly, margin = 2): Poly[] => {
    const [a, b, c, e] = bboxOf(poly.outer)
    const out: Poly[] = []
    for (const { p, b: rb } of roadBoxes0) {
      if (rb[2] < a - margin || rb[0] > c + margin || rb[3] < b - margin || rb[1] > e + margin) continue
      try {
        const local = bboxClip(turfOf(p), [a - margin, b - margin, c + margin, e + margin])
        const part = intersect(featureCollection([local as ReturnType<typeof turfOf>, turfOf(poly)]))
        out.push(...polysFrom(part?.geometry))
      } catch {
        // 자르기에 실패하면 이 도로 면은 건너뜀
      }
    }
    return out.filter((q) => Math.abs(ringArea(q.outer)) > 10)
  }
  // (옹벽 사이로 내려오는 둑길까지 다리로 그린 것은 둑길을 떼어 땅 위 길로 — deckBanks.ts)
  const trimmed = n
    ? cutBanks(
        joinCutPieces(
          n.bridges
            .map((b) => ({ polys: clipPolys(polysOf(b.geom, f), half), name: b.name, kind: b.kind, deck: b.deck, length: b.length, height: b.height }))
            .filter((b) => b.polys.length),
        ),
        n.walls.flatMap((w) => (w.geom.type === 'LineString' ? [w.geom.coordinates] : w.geom.coordinates).map((l) => ({ pts: l.map((q) => f(q)), kind: w.kind, top: w.top }))),
        [
          ...[...n.spots, ...(n.spotsDropped ?? [])].map((s) => {
            const [x, y] = f([s.lon, s.lat])
            return { x, y, z: s.z }
          }),
          ...bankTops,
        ],
        groundZ(grid ? { g: grid, X0, Y0, z0: 0 } : null),
      )
    : { src: [], banks: [] }
  // 다리 면이 진짜 교대(길을 가로지르는 수직 선)까지 닿지 않으면 그 사이를 상판으로 메움
  const pavedNow = drops.length ? insideOf(roads) : () => false
  const rawZ0 = groundZ(grid ? { g: grid, X0, Y0, z0: 0 } : null)
  const deckSrc: DeckSrc[] = trimmed.src.map((s) => {
    // (철교 끝의 도로는 밑길)
    if (s.deck !== 'bridge' || /철/.test(s.kind) || !drops.length) return s
    const more = s.polys.flatMap((p) => growEnds(p, drops, pavedNow, insideOf(trimmed.src.filter((q) => q !== s && q.deck !== 'underpass').flatMap((q) => q.polys)), rawZ0))
    if (!more.length) return s
    try {
      const u = union(featureCollection([...s.polys, ...more].map(turfOf)))
      const polys = polysFrom(u?.geometry).map((p) => ({ outer: p.outer, holes: p.holes.filter((r) => Math.abs(ringArea(r)) > 4) }))
      return polys.length ? { ...s, polys } : s
    } catch {
      return s
    }
  })
  /** 고가끼리 엇갈리는지 볼 중심선 (표준노드링크 고가) */
  const deckLines: XY[][] = []
  const coveredByDeck = (p: XY) => deckSrc.some((s) => s.polys.some((q) => polyHas(p, q)))
  /**
   * 수치지도가 길을 그린 자리인지: 여기서는 온라인 도로망(표준노드링크·브이월드 도로)으로 다리를 어림하지 않음.
   * (2026-12-26 유촌교: 온라인 도로망의 선이 실제 다리에서 10m쯤 비껴 있어, 폭 15m 다리가 옆에 하나 더 생기고 강둑을 따라 판이 깔렸음)
   */
  const mapKnows = (p: XY) => !!n?.centers.length && covered(p)
  // ② 표준노드링크
  for (const [type, kind, deck] of [
    ['003', '도로교', 'bridge'],
    ['001', '고가차도', 'overpass'],
  ] as const) {
    const strips: Poly[] = []
    const stripName: { p: Poly; name: string }[] = []
    const stripLines: XY[][] = []
    for (const l of d.links) {
      if (l.roadType !== type) continue
      const halfW = Math.max(5, (l.lanes ?? 2) * 3.25 + 1)
      for (const pts of (l.geom.type === 'LineString' ? [l.geom.coordinates] : l.geom.coordinates).map((c) => c.map(f)).flatMap((q) => clipLine(q, half))) {
        const dl = densifyLine(pts, 3)
        if (dl.length < 2) continue
        const mid = dl[Math.floor(dl.length / 2)]
        if (coveredByDeck(mid) || mapKnows(mid)) continue
        const { left, right } = ribbon(dl, halfW * 2)
        const p = toPoly([[...left, ...[...right].reverse()]])
        if (p) {
          strips.push(p)
          stripName.push({ p, name: l.name })
          stripLines.push(dl)
        }
      }
    }
    if (!strips.length) continue
    // 고가끼리 위아래로 엇갈리는 띠는 따로 합침 (합쳐 버리면 층을 나눌 수 없음 — bridges의 deckLevels)
    const pairs = deck === 'overpass' ? crossingPairs(strips, stripLines) : []
    const level = pairs.length ? layersOf(strips.map((p) => Math.abs(ringArea(p.outer))), pairs) : strips.map(() => 0)
    const crossed = new Set(pairs.flat().map((i) => strips[i]))
    if (pairs.length) deckLines.push(...stripLines)
    const merged = Array.from({ length: Math.max(...level) + 1 }, (_, l) => strips.filter((_, i) => level[i] === l)).flatMap((ps) => {
      try {
        const u = ps.length > 1 ? union(featureCollection(ps.map(turfOf))) : null
        if (u) return polysFrom(u.geometry)
      } catch {
        // 합치기에 실패하면 띠 그대로
      }
      return ps
    })
    for (const m of merged) {
      const onRoad = roadsIn(m)
      const polys = clipPolys(onRoad.length ? onRoad : [m], half)
      if (!polys.length) continue
      // 짧은 '고가차도' 링크(연결로 일부 등)는 땅 높이 도로로 둠 — 고가는 대개 100m를 넘음
      if (deck === 'overpass' && !stripName.some((s) => crossed.has(s.p) && polyHas(innerPt(s.p), m))) {
        const [x0b, y0b, x1b, y1b] = bboxOf(m.outer)
        if (Math.hypot(x1b - x0b, y1b - y0b) < 80) continue
      }
      // 이 조각에 든 링크의 도로 이름만
      const names = [...new Set(stripName.filter((s) => s.name && polyHas(innerPt(s.p), m)).map((s) => s.name))]
      deckSrc.push({ polys, name: `${names.join('·') || kind} (표준노드링크)`, kind, deck, length: null, height: null })
    }
  }
  // ③ 도로중심선(수치지도·브이월드 도로·표준노드링크)이 물을 건너는 구간 — 둔치(하천경계) 안까지 이어, 도로 폭 띠로
  //    (2026-11-16 고침: 도로 면만 보면 다리 위는 도로경계 면이 없어 물 가운데 조각만 떠 있었음)
  {
    const wPolys = rivers.flatMap((r) => r.polys).map((p) => ({ p, b: bboxOf(p.outer) }))
    const bPolys = banks.flatMap((b) => b.polys).map((p) => ({ p, b: bboxOf(p.outer) }))
    const inSet = (q: XY, set: { p: Poly; b: [number, number, number, number] }[]) =>
      set.some(({ p, b }) => q[0] >= b[0] && q[0] <= b[2] && q[1] >= b[1] && q[1] <= b[3] && polyHas(q, p))
    const lineXY = (g: { type: string; coordinates: unknown }) =>
      (g.type === 'LineString' ? [g.coordinates as Position[]] : g.type === 'MultiLineString' ? (g.coordinates as Position[][]) : []).map((c) => c.map(f))
    const cls: { pts: XY[]; w: number; online?: boolean }[] = [
      ...(n ? n.centers.flatMap((c) => lineXY(c.geom).map((pts) => ({ pts, w: c.width && c.width > 3 ? c.width : c.lanes ? c.lanes * 3.25 + 2 : 12 }))) : []),
      ...centers.map((c) => ({ pts: c.pts, w: c.width && c.width > 3 ? c.width : 12, online: true })),
      ...d.links.flatMap((l) => lineXY(l.geom).map((pts) => ({ pts, w: Math.max(10, (l.lanes ?? 2) * 3.25 * 2 + 2), online: true }))),
    ]
    const allW = wPolys.length ? wPolys.map((x) => x.b).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] as [number, number, number, number]) : null
    const ribbons: Poly[] = []
    if (allW)
      for (const cl of cls) {
        for (const part of clipLine(cl.pts, half + 20)) {
          const bb = bboxOf(part)
          if (!boxHit(bb, allW)) continue
          const q = densifyLine(part, 2)
          if (q.length < 2) continue
          const wet = q.map((pt) => inSet(pt, wPolys))
          let i = 0
          while (i < q.length) {
            if (!wet[i]) {
              i++
              continue
            }
            let j = i
            while (j + 1 < q.length && wet[j + 1]) j++
            // 물 구간 [i, j] → 둔치 안이면 60m까지 늘리고 3m 더
            let a = i
            let b = j
            for (let k = 0; k < 30 && a > 0 && (inSet(q[a - 1], bPolys) || inSet(q[a - 1], wPolys)); k++) a--
            for (let k = 0; k < 30 && b + 1 < q.length && (inSet(q[b + 1], bPolys) || inSet(q[b + 1], wPolys)); k++) b++
            a = Math.max(0, a - 2)
            b = Math.min(q.length - 1, b + 2)
            if (j - i >= 1) {
              const seg = q.slice(a, b + 1)
              const mid = seg[Math.floor(seg.length / 2)]
              if (!coveredByDeck(mid) && !(cl.online && mapKnows(mid))) {
                const { left, right } = ribbon(seg, cl.w)
                const rp = toPoly([[...left, ...[...right].reverse()]])
                if (rp) ribbons.push(rp)
              }
            }
            i = j + 1
          }
        }
      }
    if (ribbons.length) {
      let merged = ribbons
      try {
        const u = ribbons.length > 1 ? union(featureCollection(ribbons.map(turfOf))) : null
        if (u) merged = polysFrom(u.geometry)
      } catch {
        // 합치기에 실패하면 띠 그대로
      }
      for (const m of merged) {
        const polys = clipPolys([m], half)
        if (polys.length) deckSrc.push({ polys, name: '', kind: '도로교(자동: 도로가 물을 건넘)', deck: 'bridge', length: null, height: null })
      }
    }
  }
  // ④ 그래도 없는 곳: 도로 면이 물 면을 건너는 곳
  for (const w of rivers)
    for (const wp of w.polys)
      for (const cross of roadsIn(wp, 0)) {
        if (Math.abs(ringArea(cross.outer)) < 30) continue
        const c0 = innerPt(cross)
        if (coveredByDeck(c0)) continue
        const [a, b, c, e] = bboxOf(cross.outer)
        const bank = banks.flatMap((bk) => bk.polys).find((bp) => polyHas(c0, bp))
        const m = bank ? 10 : 6
        const box: Poly = {
          outer: [
            [a - m, b - m],
            [c + m, b - m],
            [c + m, e + m],
            [a - m, e + m],
          ],
          holes: [],
        }
        let foot = roadsIn(box, 0)
        if (bank) {
          // 둔치(하천경계) 안 조각만 — 물을 건너는 조각과 이어진 것
          const inBank: Poly[] = []
          for (const q of foot)
            try {
              inBank.push(...polysFrom(intersect(featureCollection([turfOf(q), turfOf(bank)]))?.geometry))
            } catch {
              inBank.push(q)
            }
          foot = inBank
        }
        const hit = foot.filter((q) => polyHas(c0, q))
        const polys = clipPolys(hit.length ? hit : [cross], half)
        if (!polys.length) continue
        deckSrc.push({ polys, name: '', kind: '도로교(자동: 도로가 물을 건넘)', deck: 'bridge', length: null, height: null })
      }

  // 통째로 대지 안에 있는 다리·고가·지하차도는 옛 시설이라 비움 (걸쳐 지나가는 것은 둠)
  if (sitePolys.length) deckSrc.splice(0, deckSrc.length, ...offSiteDecks(deckSrc, sitePolys))

  // ── 다리 밑을 지나는 길 (2026-12-23, underBridge.ts): 다리 위 길과 마디 없이 엇갈리는 중심선 → 그 길의 도로 면은 땅에 둠
  const bridgeSrc = deckSrc.filter((s) => s.deck === 'bridge')
  const underSet = new Set<Poly>()
  const underExtra: Poly[] = []
  const underFaces = new Map<UnderRoad, Poly[]>()
  const fromMap = !!n?.centers.length
  /** 차도 중심선과 폭 (수치지도가 있으면 그것, 없으면 온라인 도로망) */
  const own: { pts: XY[]; w: number }[] = fromMap
    ? n!.centers.flatMap((c) => (c.geom.type === 'LineString' ? [c.geom.coordinates as Position[]] : (c.geom.coordinates as Position[][])).map((l) => ({ pts: l.map(f), w: c.width && c.width > 2 ? c.width : c.lanes ? c.lanes * 3.25 + 1 : 6 })))
    : centers.map((c) => ({ pts: c.pts, w: c.width && c.width > 2 ? c.width : 6 }))
  /** 표고점 (둘레 땅과 어긋난다고 뺀 점도 — 다리 위에서는 상판 높이) */
  const spotXY = [...[...(n?.spots ?? []), ...(n?.spotsDropped ?? [])].map((s): [number, number, number] => [...f([s.lon, s.lat]), s.z]), ...drawn.tops.map(({ deck: [x, y], z }): [number, number, number] => [x, y, z])]
  if (bridgeSrc.length) {
    const net = roadNet(own.map((c) => c.pts))
    const widths = new Map(own.map((c) => [c.pts, c.w]))
    const wBox = rivers.flatMap((r) => r.polys).map((p) => ({ p, b: bboxOf(p.outer) }))
    const wet = (x: number, y: number) => wBox.some(({ p, b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && polyHas([x, y], p))
    const rawGround = groundZ(grid ? { g: grid, X0, Y0, z0 } : null)
    const found = underPaths(
      bridgeSrc.map((s) => s.polys),
      net,
      (i) => widths.get(net.lines[i]) ?? 6,
      rawGround,
      wet,
      !fromMap,
      // (모형 가장자리에서 잘린 변은 원래 옆 변인지 알 수 없어 도로에 닿은 것으로 침)
      (
        (at) => (x: number, y: number) =>
          Math.max(Math.abs(x), Math.abs(y)) > half - 0.5 || at(x, y)
      )(insideOf(roads)),
    )
    for (const u of found.under) {
      const s = bridgeSrc[u.deck]
      s.under = [...(s.under ?? []), { pts: u.pts, w: u.w }]
    }
    found.joins.forEach((j, i) => {
      // (모형 가장자리에서 잘린 자리는 끝이 아님)
      if (j) bridgeSrc[i].joins = j.filter((q) => Math.max(Math.abs(q.x), Math.abs(q.y)) < half - 4)
    })
    const lows = bridgeSrc.map((s) => (s.under ? underSurfaces(roads, s.polys, s.under, s.joins) : []))
    // 다른 (훨씬 넓게 걸친) 다리 상판을 반 넘게 덮는 면은 그 다리 위 길 (나란한 좁은 철교에 살짝 걸친 고속도로 면이 밑길로 잡혀 상판 위 도로가 사라졌음 — 풍암교)
    const spanBoxes = bridgeSrc.map((s) => ({ polys: s.polys, bbox: bboxOf(s.polys.flatMap((p) => p.outer)), area: areaOf(s.polys) }))
    const top = new Set(
      [...new Set(lows.flat())].filter((p) => {
        const b = bboxOf(p.outer)
        const low = Math.max(...spanBoxes.map((q, i) => (lows[i].includes(p) ? covers(p, q) * q.area : 0)))
        return spanBoxes.some((q, i) => !lows[i].includes(p) && q.area > low * 3 && b[0] < q.bbox[2] && b[2] > q.bbox[0] && b[1] < q.bbox[3] && b[3] > q.bbox[1] && covers(p, q) > 0.5)
      }),
    )
    const pavedOut = insideOf(roads)
    for (const [i, s] of bridgeSrc.entries()) {
      if (!s.under) continue
      const mine = lows[i].filter((p) => !top.has(p))
      for (const p of mine) underSet.add(p)
      for (const u of s.under) underFaces.set(u, mine)
      underExtra.push(...underStrips(s.polys, s.under, mine, pavedOut))
    }
  }

  // 하천 깊이 강조 (어림 치수 %, 기본 100%)
  const riverDepth = Math.max(0, Math.min(1.5, dm.riverDepth / 100))
  // ── 땅 다듬기 (groundShape.ts): 물 밑을 파고 물 높이를 고르게, 도로 면을 매끈하게 (정밀도로지도 노면 높이가 있으면 기준점으로)
  // 지하주차장 출입구·지하차도 둘레의 정밀도로지도 노면 높이는 뺌 (2026-12-03 — 경사로를 따라 내려가는 노면이 도로 면을 끌어내렸음)
  const zones = structureZones(n, f)
  const hdPts = offDeckTops((d.hd?.ground ?? [])
    .map((g) => {
      const [x, y] = f([g.lon, g.lat])
      return { x, y, z: g.z }
    })
    .filter((q) => !zones.nearRamp(q.x, q.y)), bridgeSrc)
  const linesOfGeom = (g: { type: string; coordinates: unknown }) =>
    (g.type === 'LineString' ? [g.coordinates as Position[]] : (g.coordinates as Position[][])).map((c) => c.map(f))
  /** 상판 옆 변을 따라 그린 등고선 빼기 (deckContours.ts) */
  const offDeck = deckContourCutter((n?.bridges ?? []).flatMap((b) => (b.geom.type === 'Polygon' ? [b.geom.coordinates] : b.geom.coordinates).map((r) => r.map((q) => q.map(f))).filter((r) => drawsContours(b.deck, r))))
  // 보도 선: 폭이 적힌 것은 차도 쪽 연석선 — 도로 면·다리에서 바깥 변이 폭만큼 떨어진 쪽이 인도 (walkBand.ts)
  const bridgeAt = insideOf(deckSrc.filter((s) => s.deck === 'bridge').flatMap((s) => s.polys))
  const pavedAt = insideOf([...roads, ...deckSrc.filter((s) => s.deck === 'bridge').flatMap((s) => s.polys)])
  const readLines = (ws: { geom: { type: string; coordinates: unknown }; width: number | null }[]) => readWalkLines(ws.flatMap((w) => linesOfGeom(w.geom).map((pts) => ({ pts, width: w.width }))), pavedAt)
  const walkRead = readLines(n ? n.walkLines : [])
  // 길 위를 건너는 다리의 앞뒤 둑: 다리 밑·옹벽 아래 높이가 위쪽 길로 번진 칸을 먼저 되올림 (approach.ts)
  const terrainIn = grid && (bridgeSrc.some((s) => s.under && s.joins?.length) || n?.walls.length) ? { ...grid, z: grid.z.slice() } : grid
  // 옹벽으로 나뉜 위아래 도로 (bankRoads.ts): 표고점과 길을 가로지르는 등고선으로 저마다 높이를 다시 풂
  // (밑길을 가로지르는 옹벽 선은 다리 옆면의 윗벽 — 길 폭만큼은 트임. 2026-12-27 남원IC교: 밑길 어귀가 5m 벽으로 막혔음)
  const lowRuns = bridgeSrc.flatMap((s) => (s.under ?? []).filter((u) => !u.walk))
  const gate = clearRoads(lowRuns, (x, y) => lowRuns.some((u) => nearPath(u.pts, x, y).d < u.w / 2 + 0.6))
  // 넓은 길(20m 넘는 본선)을 가로지르는 제방 선은 길 밑에 묻힌 강둑 — 그대로 두면 본선 위에 풀 띠와 턱이 생김 (다리 밑을 지나는 토막은 진짜 강둑이라 둠)
  const spanIn = insideOf(deckSrc.filter((b) => b.deck !== 'underpass').flatMap((b) => b.polys))
  const overLevee = n?.walls.some((w) => /제방/.test(w.kind)) && fromMap ? outsideWide(own.filter((l) => l.w >= 20).flatMap((l) => keepLine(l.pts, 2, (x, y) => !spanIn(x, y)).map((pts) => ({ pts, w: l.w })))) : null
  /** 제방 선에서 길 밑에 묻힌 토막을 뺌 (벽·비탈을 세울 때만 — 하천 둘레의 단을 풀 때는 이어진 선이 필요함) */
  const dry = (kind: string, l: XY[]): XY[][] => (overLevee && /제방/.test(kind) ? overLevee(l) : [l])
  const wallsOf = n ? n.walls.flatMap((w) => linesOfGeom(w.geom).flatMap((l) => (lowRuns.length ? gate(l) : [l])).flatMap((l) => dry(w.kind, l)).map((pts) => ({ pts, kind: w.kind, h: w.h, top: w.top }))) : []
  const banked =
    terrainIn && terrainIn !== grid && n && fromMap
      ? bankRoads(terrainIn, {
          X0,
          Y0,
          half,
          roads,
          walls: wallsOf,
          contours: n.contours.flatMap((c) => linesOfGeom(c.geom).flatMap(offDeck).map((pts) => ({ pts, z: c.z }))),
          spots: [
            ...n.spots.map((s) => {
              const [x, y] = f([s.lon, s.lat])
              return { x, y, z: s.z }
            }),
            ...bankTops,
          ],
          dropped: (n.spotsDropped ?? []).map((s) => {
            const [x, y] = f([s.lon, s.lat])
            return { x, y, z: s.z }
          }),
          decks: deckSrc.filter((b) => b.deck !== 'underpass').map((b) => ({ polys: b.polys, under: b.under, joins: b.joins })),
          hd: hdPts,
          lanes: own,
          water: rivers.flatMap((r) => r.polys),
          skip: zones.nearRamp,
        })
      : null
  /** 위아래 도로를 나누는 옹벽의 선분 */
  const splits = banked ? [...banked.walls.keys()].flatMap((i) => wallsOf[i].pts.slice(1).map((b, k): [XY, XY] => [wallsOf[i].pts[k], b])) : []
  if (terrainIn && terrainIn !== grid) levelApproaches(terrainIn, bridgeSrc, X0, Y0, insideOf(roads.filter((p) => !underSet.has(p))))
  // 옹벽 위아래로 높이를 푼 칸 가운데 넓은 본선(20m 넘는 길)만 — 좁은 둑길까지 지키면 둘레 길과 만나는 데서 턱이 짐
  const trunk = new Set<number>()
  if (banked?.solved.size && grid && terrainIn) {
    const zs = terrainIn.z
    for (const l of own) {
      if (l.w < 20) continue
      for (const { p } of alongLine(l.pts, grid.cell / 2)) {
        const R = Math.ceil(l.w / 2 / grid.cell)
        const [c, r] = [Math.floor((p[0] + X0 - grid.x0) / grid.cell), Math.floor((grid.y0 - p[1] - Y0) / grid.cell)]
        const cells: number[] = []
        for (let y = r - R; y <= r + R; y++) for (let x = c - R; x <= c + R; x++) if ((x - c) ** 2 + (y - r) ** 2 <= R * R && banked.solved.has(y * grid.nx + x)) cells.push(y * grid.nx + x)
        if (!cells.length) continue
        // 길 폭 안이라도 옹벽 너머 옆길은 층이 다름 → 중심선이 놓인 층만 (중심선이 상판 위면 폭 안의 위층)
        const own0 = r * grid.nx + c
        const here = banked.solved.has(own0) ? zs[own0] : Math.max(...cells.map((k) => zs[k]))
        for (const k of cells) if (Math.abs(zs[k] - here) < 1.5) trunk.add(k)
      }
    }
  }
  const shaped = terrainIn
    ? shapeGround(terrainIn, {
        X0,
        Y0,
        half,
        roads,
        noRoad: deckSrc.filter((b) => b.deck === 'bridge').flatMap((b) => b.polys),
        water: rivers.flatMap((r) => r.polys),
        banks: banks.flatMap((b) => b.polys),
        ponds: ngWater.filter((w) => w.kind === 'lake').flatMap((w) => w.polys),
        hd: hdPts,
        depthScale: riverDepth,
        waterCarve: dm.waterCarve,
        bankStep: dm.bankStep,
        bankSlope: dm.bankSlope,
        soften: [...banks.flatMap((b) => b.polys), ...parks.flatMap((p) => p.polys)],
        softR: dm.groundSoft,
        walks: walkRead.centre,
        lanes: fromMap ? own : undefined,
        over: deckSrc.filter((b) => b.deck === 'overpass').flatMap((b) => b.polys),
        ends: banked?.ends,
        split: splits,
        solved: trunk,
        ramps: n ? rampWalls(deckSrc.filter((b) => b.deck === 'overpass').flatMap((b) => b.polys), n.walls.flatMap((w) => linesOfGeom(w.geom).map((pts) => ({ pts, h: w.h, top: w.top })))) : undefined,
        tunnels: tunnels.length ? { polys: tunnels.flatMap((t) => t.polys), portals } : undefined,
        // 하천 둘레를 단으로 (2026-12-23 사용자 요청: 무작정 부드럽게 잇지 말고 제방 처리)
        river: n
          ? {
              walls: n.walls.flatMap((w) => linesOfGeom(w.geom).map((pts) => ({ pts, top: w.top, h: w.h, kind: w.kind }))),
              fills: n.cutfill.flatMap((w) => linesOfGeom(w.geom).map((pts) => ({ pts, top: w.top }))),
              spots: [...n.spots, ...(n.alt5000?.spots ?? [])].map((s) => {
                const [x, y] = f([s.lon, s.lat])
                return { x, y, z: s.z }
              }),
              contours: n.contours.flatMap((c) => linesOfGeom(c.geom).flatMap(offDeck).map((pts) => ({ pts, z: c.z }))),
              decks: deckSrc.filter((b) => b.deck !== 'underpass').flatMap((b) => b.polys),
              spans: deckSrc.filter((b) => b.deck === 'bridge').flatMap((b) => b.polys),
            }
          : undefined,
        // 건물 자리 평평하게 (2026-12-10 사용자 결정, 모형 사본만) — 아래 건물 목록과 같은 건물
        pads: [...d.buildings, ...d.siteExisting]
          .filter((b) => !b.underground && b.src !== 'design')
          .map((b) => polysOf(b.geom, f))
          .filter((parts) => {
            if (!parts.length) return false
            const o = parts[0].outer
            return inSquare([o.reduce((s, p) => s + p[0], 0) / o.length, o.reduce((s, p) => s + p[1], 0) / o.length])
          }),
      })
    : null
  const sg = shaped?.grid ?? null
  // 잰 높이 (2026-12-23 실측 높이): 우선순위가 가장 높아 다듬은 땅 위에 맞춤. 다리·고가가 고친 땅을 보도록 지금 한 번,
  // 다리 밑·접속 경사로로 땅이 바뀐 뒤에 한 번 더 (그때도 '맞추기 전 땅 + 바뀐 만큼'에 한 번만 얹음)
  const shapedZ = sg && surveyIn ? sg.z.slice() : null
  const firstFit = sg && surveyIn ? fitSurvey(sg, surveyIn, 'tri') : null
  if (sg && firstFit) sg.z.set(firstFit.z)
  const SX = (q: { x: number; y: number }): XY => [q.x - X0, q.y - Y0]
  /** 대지 안이나 경계 위의 잰 점 */
  const ownPts = firstFit && surveyIn ? surveyIn.pts.filter((q) => onRing(surveyIn.rings, q.x, q.y) || insideRings(surveyIn.rings, q.x, q.y)) : []
  // 대지 평평하게 (2026-12-23 사용자 요청): 주변 땅과 맞닿은 경계에서 가장 낮은 곳이 높이 0 — 라이노 작업 평면 위에 바로 그리고, 높이 0에서 그린 설계안이 바닥에 앉음.
  // 처음엔 대지 안쪽까지 봐서, 한가운데가 꺼진 대지는 둘레 땅보다 모두 낮게 파였음 (같은 날 사용자)
  /** 경계에서 직접 잰 점 */
  const edgePts = surveyIn ? ownPts.filter((q) => onRing(surveyIn.rings, q.x, q.y)) : []
  const siteLow = (() => {
    if (!opts.siteFlat || !sg) return null
    if (opts.siteLow !== undefined) return opts.siteLow
    // 경계에서 잰 높이가 있으면 그 가운데 가장 낮은 값 (안쪽에서만 쟀으면 거기에 맞춘 땅의 경계)
    if (edgePts.length) return Math.min(...edgePts.map((q) => q.z))
    const level = groundZ({ g: firstFit?.step ? { ...sg, z: firstFit.step.inner } : sg, X0, Y0, z0: 0 })
    // 해발 0은 지형 자료가 없는 자리 (groundZ)
    return lowestEdge(sitePolys, (x, y) => level(x, y) || NaN)
  })()
  const flat = siteLow !== null && sitePolys.length > 0
  if (flat) {
    z0 = siteLow
    elev = siteLow
  }
  // 높이 함수는 자료 + 계산식 (samplers.ts) — 라이노 파일을 일꾼(Web Worker)에서 쓸 때 자료만 넘김
  // (평평한 바닥은 주변 땅·다리·벽을 다 만든 뒤에 넣음 — 둘레가 그 바닥에 끌려 바뀌지 않게)
  const ground: GroundData | null = sg ? { g: sg, X0, Y0, z0 } : null
  let zAt = groundZ(ground)
  const waterAt = waterAtFn(shaped?.water ?? null, z0)
  // 상판 높이: 정밀도로지도 노면 높이(지형과의 기준 차이를 뺀 것) → 둘레에서 이어지는 도로 높이 → 양 끝 땅
  // (다리 밑길의 면은 상판에 이어지는 도로가 아님)
  const onUnder = (x: number, y: number) => bridgeSrc.some((s) => s.under?.some((u) => nearPath(u.pts, x, y).d < u.w / 2 + 1))
  const onRoad = insideOf(roads.filter((p) => !underSet.has(p)))
  const hdOff = shaped?.stats.hdOffset
  // 고가 접속 경사로 알아보기용 옹벽 (모형 좌표)
  // (이미 땅 높이로 푼 둑길의 옹벽은 뺌 — 높이를 두 번 더하지 않게, bankRoads.ts)
  const deckWalls = wallsOf.filter((_, i) => !banked?.walls.has(i))
  // 다리·고가 자리에 찍힌 표고점
  const topAt = insideOf(deckSrc.filter((b) => b.deck !== 'underpass').flatMap((b) => b.polys))
  const deckTops = spotXY.filter(([x, y]) => topAt(x, y)).map(([x, y, z]) => ({ x, y, z: z - z0 }))
  const close = (r: XY[]) => [...r, r[0]]
  const toTurf = (p: Poly) => turfPolygon([close(p.outer), ...p.holes.map(close)])
  const fromGeom = (g: { type: string; coordinates: unknown }): Poly[] =>
    (g.type === 'Polygon' ? [g.coordinates as Position[][]] : (g.coordinates as Position[][][])).map((q) => toPoly(q.map((r) => r.map(([x, y]) => [x, y] as XY)))).filter((p): p is Poly => !!p)
  /** 겹침 계산은 변이 거의 겹치면(1e-8m 차이) 실패할 때가 있음 → 좌표를 1mm, 1cm로 반올림해 다시 (2026-12-23: 실패하면 다리 위 도로가 땅에 남았음) */
  const sturdy = <T>(job: (t: (p: Poly) => ReturnType<typeof toTurf>) => T): T => {
    const at = (g: number) => (p: Poly) => {
      const r = (ring: XY[]) => ring.map(([x, y]): XY => [Math.round(x / g) * g, Math.round(y / g) * g])
      return toTurf({ outer: r(p.outer), holes: p.holes.map(r) })
    }
    try {
      return job(toTurf)
    } catch {
      try {
        return job(at(0.001))
      } catch {
        return job(at(0.01))
      }
    }
  }
  // 고가 조각 합치기: 자료가 한 고가를 여러 조각으로 나눠 그려 조각 이음매마다 벽이 섰음 (2026-12-22 동운고가)
  const mergePolys = (polys: Poly[]): Poly[] => {
    if (polys.length < 2) return polys
    try {
      const g = sturdy((t) => union(featureCollection(weld(polys, 0.3).map(t))))
      return g ? fromGeom(g.geometry).map((q) => ({ outer: q.outer, holes: q.holes.filter((r) => Math.abs(ringArea(r)) > 4) })) : polys
    } catch {
      return polys
    }
  }
  /** 벽면 자리 합치기: 좁은 띠라 점을 붙이지 않고 그대로 */
  const joinBands = (rs: XY[][]): Poly[] => {
    const polys = rs.map((outer): Poly => ({ outer, holes: [] }))
    if (polys.length < 2) return polys
    try {
      const g = sturdy((t) => union(featureCollection(polys.map(t))))
      return g ? fromGeom(g.geometry) : polys
    } catch {
      return polys
    }
  }
  const walkNet = roadNet(walkRead.centre.map((w) => w.pts))
  const laneLines = n ? n.centers.flatMap((c) => linesOfGeom(c.geom).map((l) => ({ l, w: c.width }))) : []
  const decks = buildDecks(deckSrc, zAt, {
    onRoad,
    merge: mergePolys,
    weld: (polys) => weld(polys, 0.3),
    lines: [...laneLines.map((q) => q.l), ...deckLines],
    widths: new Map(laneLines.flatMap((q) => (q.w ? [[q.l, q.w] as const] : []))),
    walls: deckWalls,
    spots: deckTops,
    bankEnd: banked?.ends.length ? (x, y) => banked.ends.some(([a, b]) => segDist(x, y, a, b) < 4) : undefined,
    hd: hdOff === null || hdOff === undefined ? [] : hdPts.filter((q) => !onUnder(q.x, q.y)).map((q) => ({ x: q.x, y: q.y, z: q.z - hdOff - z0 })),
    hdDeck:
      hdOff === null || hdOff === undefined
        ? []
        : (d.hd?.deck ?? []).map((g) => {
            const [x, y] = f([g.lon, g.lat])
            return { x, y, z: g.z - hdOff - z0 }
          }),
    waterAt,
    known: shaped?.stepped,
    walks: walkNet.lines,
    half,
    dims: dm,
  })
  /** 다리 밑을 파기 전 땅 높이 */
  const rawG = sg?.z.slice() ?? null
  const rawZ = sg && rawG ? groundZ({ g: { ...sg, z: rawG }, X0, Y0, z0 }) : zAt
  // 다리 밑을 지나는 보도 (상판이 만들어진 뒤, 상판 높이와 견주어 고름)
  const walkW = new Map(walkRead.centre.map((w) => [w.pts.map(String).join(), w.w] as const))
  const besideZ = nextTo(decks, rawZ)
  /**
   * 면이 다리 밖으로 나간 자리의 높이. 나란히 붙은 옆 다리로 나간 것은 값 없음 — 옆 다리가 경사로라 몇 m 낮아도 그 면이 이 다리 밑으로 지나가는 것은 아님
   * (2026-12-27 무진교: 경사로 다리가 제 높이로 내려가자 다리 위 인도가 모두 밑길 인도로 읽혀 사라졌음)
   */
  const exitZ = (dk: Deck) => {
    const sides = decks.filter((o) => o !== dk && o.kind === 'bridge' && Math.abs(o.u[0] * dk.u[0] + o.u[1] * dk.u[1]) > 0.95)
    return sides.length ? (x: number, y: number) => (deckAt(sides, x, y) ? NaN : besideZ(x, y)) : besideZ
  }
  for (const dk of decks) {
    if (dk.kind !== 'bridge') continue
    const w = underWalks(dk, walkNet, (i) => walkW.get(walkNet.lines[i].map(String).join()) ?? 2, besideZ, decks)
    if (w.length) dk.under = [...(dk.under ?? []), ...w]
  }
  // 다리 밑 땅은 상판 밑에서 1m 아래까지 파냄 — 2026-11-16: 동림교처럼 물 면 자료가 없거나 하천 바닥이 등고선으로 메워진 곳은
  // 다리 밑 땅이 상판보다 높아(최대 7m) 상판이 땅에 묻혔음. 고가 밑은 그대로(밑에 도로)
  if (sg)
    for (const dk of decks) {
      if (dk.kind !== 'bridge') continue
      const [bx0, by0, bx1, by1] = dk.bbox
      const c0 = Math.max(0, Math.floor((bx0 + X0 - sg.x0) / sg.cell))
      const c1 = Math.min(sg.nx - 1, Math.ceil((bx1 + X0 - sg.x0) / sg.cell))
      const r0 = Math.max(0, Math.floor((sg.y0 - (by1 + Y0)) / sg.cell))
      const r1 = Math.min(sg.ny - 1, Math.ceil((sg.y0 - (by0 + Y0)) / sg.cell))
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const x = sg.x0 + (c + 0.5) * sg.cell - X0
          const y = sg.y0 - (r + 0.5) * sg.cell - Y0
          if (!dk.polys.some((q) => polyHas([x, y], q))) continue
          const k = r * sg.nx + c
          const cap = dk.zTop(x, y) - dk.thick - 1 + z0
          if (Number.isFinite(sg.z[k]) && sg.z[k] > cap) sg.z[k] = cap
        }
    }
  // 나란한 두 다리 사이 좁은 틈(양쪽 3m 안이 모두 다리)도 같이 파냄 — 원래 땅이 틈으로 솟아 나왔음 (2026-12-23 유촌2교·유촌3교)
  if (sg) {
    const spans = decks.filter((dk) => dk.kind === 'bridge')
    const lid = (x: number, y: number) => {
      const d = deckAt(spans, x, y)
      return d ? d.zTop(x, y) - d.thick - 1 + z0 : null
    }
    if (spans.length > 1)
      for (const dk of spans) {
        const [bx0, by0, bx1, by1] = dk.bbox
        for (let r = Math.max(0, Math.floor((sg.y0 - (by1 + 3 + Y0)) / sg.cell)); r <= Math.min(sg.ny - 1, Math.ceil((sg.y0 - (by0 - 3 + Y0)) / sg.cell)); r++)
          for (let c = Math.max(0, Math.floor((bx0 - 3 + X0 - sg.x0) / sg.cell)); c <= Math.min(sg.nx - 1, Math.ceil((bx1 + 3 + X0 - sg.x0) / sg.cell)); c++) {
            const x = sg.x0 + (c + 0.5) * sg.cell - X0
            const y = sg.y0 - (r + 0.5) * sg.cell - Y0
            const k = r * sg.nx + c
            if (!Number.isFinite(sg.z[k]) || lid(x, y) !== null) continue
            for (const [a, b] of [[3, 0], [0, 3], [2.1, 2.1], [2.1, -2.1]]) {
              const p = lid(x + a, y + b) ?? lid(x + a / 2, y + b / 2)
              const q = lid(x - a, y - b) ?? lid(x - a / 2, y - b / 2)
              if (p !== null && q !== null) sg.z[k] = Math.min(sg.z[k], Math.max(p, q))
            }
          }
      }
  }
  // 다리 끝 이음 (2026-12-03): 다리 끝 바로 밖 도로가 1m 가까이 꺼져 있었음(유운교 −1.29 → −2.12 → −1.25m 등 —
  // 하천 쪽으로 내려가는 원래 땅이 도로 밑에 남음) → 상판 둘레 중 도로로 이어지는 곳(상판과 3m 안 차이)을 이음점으로,
  // 그 앞 25m 안의 땅을 상판 높이에서 원래 땅 높이로 서서히(부드러운 곡선) 넘어가게. 원래 땅과 2.5m 넘게 다른 칸(밑을 지나는 둔치 길 등)은 그대로
  // 밑길 옆에 따로 그려진 차로도 다리 밑으로 (다리 끝 이음보다 먼저 알아 둠)
  const spans0 = decks.filter((dk) => dk.kind === 'bridge')
  const onWalk = insideOf((n?.walks ?? []).flatMap((g) => polysOf(g, f)))
  for (const dk of spans0) for (const u of dk.under ?? []) if (!u.walk && u.pts.length > 2) u.side = splitLanes(u.pts, u.w / 2, (x, y) => deckAt(spans0, x, y)?.zTop(x, y) ?? null, rawZ, onRoad, onWalk)
  // 밑길은 다리 끝 이음에 끌려 올라가지 않게 마지막에 고름
  /** 다리 위 길에 이어지는 것이 확실한 자리: 옹벽 사이 둑길의 끝, 옆 다리에 바로 붙은 넓은 본선 */
  // (상판 가장자리의 칸은 상판과 본선에 걸쳐 있음 → 바로 옆 칸까지)
  const onTrunk = (x: number, y: number) =>
    !!grid && trunk.size > 0 && [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => trunk.has((Math.floor((grid.y0 - y - Y0) / grid.cell) + b) * grid.nx + Math.floor((x + X0 - grid.x0) / grid.cell) + a))
  const sureAt = (x: number, y: number) => !!banked?.ends.some(([a, b]) => segDist(x, y, a, b) < 1.5) || onTrunk(x, y)
  const joinUp = (of: Deck[]) => (sg ? bridgeJoins(sg, decks, of, X0, Y0, z0, rawZ, onRoad, waterAt, shaped?.stepped, sureAt) : new Map<Deck, Joint[]>())
  const joints = joinUp(decks)
  /** 지금 땅에서 파낼 지하차도 (다리 밑길로 이미 판 것은 뺌) */
  const spanAt = insideOf(decks.filter((dk) => dk.kind === 'bridge').flatMap((dk) => dk.polys))
  const pitSrc = (n?.bridges ?? []).filter((b) => b.deck === 'underpass').map((b) => ({ polys: polysOf(b.geom, f), name: b.name }))
  const findPits = () =>
    sg && n && pitSrc.length
      ? underpassCuts({
          src: pitSrc,
          lines: [
            ...n.centers.flatMap((c) => linesOfGeom(c.geom).map((pts) => ({ pts, w: c.width && c.width > 2 ? c.width : 6 }))),
            ...(n.rails ?? []).flatMap((r) => linesOfGeom(r.geom).map((pts) => ({ pts, w: 4 }))),
          ],
          walls: n.walls.flatMap((w) => linesOfGeom(w.geom)),
          contours: n.contours.flatMap((c) => linesOfGeom(c.geom).map((pts) => ({ pts, z: c.z }))),
          spots: n.spots.map((q) => ({ x: f([q.lon, q.lat])[0], y: f([q.lon, q.lat])[1], z: q.z - z0 })),
          zAt,
        }).filter((c) => c.secs.filter((q) => spanAt(q.c[0], q.c[1])).length < 4)
      : []
  // (다리 끝의 교대 선 너머도 — 다리 앞 둑 모서리가 밑길 쪽으로 깎였음, 산월 R-A2교)
  const noDig = [...splits, ...(banked?.ends ?? []).map(([a, b]): [XY, XY] => [a, b])]
  const apart = (a: XY, b: XY) => noDig.some(([p, q]) => Math.max(p[0], q[0]) >= Math.min(a[0], b[0]) && Math.min(p[0], q[0]) <= Math.max(a[0], b[0]) && Math.max(p[1], q[1]) >= Math.min(a[1], b[1]) && Math.min(p[1], q[1]) <= Math.max(a[1], b[1]) && hits(a, b, p, q))
  // 이음점에서 2.5m 넘게 꺼지거나 솟은 도로 (2026-12-26): 상판 높이에서 길을 따라 다닐 수 있는 기울기로 (roadSlopes.ts)
  if (sg && fromMap && decks.length) {
    const upTo = decks.map((dk) => ({ dk, b: bboxOf(dk.polys.flatMap((p) => p.outer)) }))
    const on = (x: number, y: number) => upTo.filter(({ dk, b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && dk.polys.some((p) => polyHas([x, y], p))).map((q) => q.dk)
    const wet = insideOf(rivers.flatMap((r) => r.polys))
    const built = insideOf(d.buildings.filter((b) => !b.underground).flatMap((b) => polysOf(b.geom, f)))
    const faces = roads.filter((p) => !underSet.has(p))
    const alongUnder = (dk: Deck, x: number, y: number) => (dk.under ?? []).some((u) => !u.walk && u.pts.some((q, i) => i > 0 && segDist(x, y, u.pts[i - 1], q) < 1.5))
    // 도로 면이 안 그려진 다리 끝(산길로 이어지는 데 등)도 길 폭만큼은 잇기
    const ends = decks.flatMap((dk) => (dk.kind === 'bridge' ? (dk.joins ?? []) : []).map((j) => ({ x: j.x, y: j.y, r: Math.max(6, Math.min(12, j.r * 1.3)) })))
    // 이 선이 상판 위로 지나가는지: 상판을 벗어나는 자리(4m 밖) 가운데 한 곳이라도 땅과 상판 높이가 비슷해야 함 (고가 밑을 지나는 길은 양쪽 다 한참 아래)
    // 중심선은 마디마다 토막 나 있음 → 토막만 보면 상판 밑에서 끊긴 2~7m 토막을 위로 가는 길로 읽어 상판 옆 땅이 4~6m 솟았음
    // (2026-12-27 여수 봉강교·화순 지석천1교) → 곧게 이어지는 길 전체를 보고 정함
    const topLanes = offUnderpass(own, pitSrc, findPits())
    const laneNet = roadNet(topLanes.map((l) => l.pts))
    const laneAt = new Map(laneNet.lines.map((l, i) => [l, i]))
    const landed = new Map<string, boolean>()
    const lands = (dk: Deck, line: number) => {
      const key = `${decks.indexOf(dk)},${line}`
      const had = landed.get(key)
      if (had !== undefined) return had
      const piece = laneAt.get(topLanes[line].pts)
      const q = densifyLine(piece === undefined ? topLanes[line].pts : laneNet.chain(piece, 40).pts, 2)
      const inside = q.map(([x, y]) => dk.polys.some((p) => polyHas([x, y], p)))
      // 상판 자리 안에서 밑길에 붙어 끝나는 선은 밑길에서 갈라진 길
      if ([0, q.length - 1].some((i) => inside[i] && alongUnder(dk, q[i][0], q[i][1]))) {
        landed.set(key, false)
        return false
      }
      // 높이를 표고점으로 아는 상판 밑을 가로질러, 양쪽 다 한참 낮은 땅으로 나가는 길은 밑길 (2026-12-27 산정IC교: 밑 도로가 상판까지 솟았음)
      if (dk.measured) {
        const over = q.filter((_, i) => inside[i])
        const [a, b] = [over[0], over[over.length - 1]]
        const L = over.length > 1 ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0
        const outs = q.flatMap((p, i) => (!inside[i] && (inside[i - 1] || inside[i + 1]) ? [(dk.zTop(...q[inside[i - 1] ? i - 1 : i + 1]) ?? 0) - rawZ(p[0], p[1])] : []))
        if (L > 2 && Math.abs(((b[0] - a[0]) * dk.u[0] + (b[1] - a[1]) * dk.u[1]) / L) < 0.7 && outs.length && Math.min(...outs) > 4) {
          landed.set(key, false)
          return false
        }
      }
      let ok = false
      let exits = 0
      // 고가는 그 위 길이면 상판 변과 나란히 감 — 비스듬히 가로지르는 밑길은 낮은 고가 끝에서 높이가 비슷해도 위로 올리지 않음 (해룡교 밑 국도가 7m 솟았음)
      if (dk.kind === 'overpass') {
        const rings = dk.polys.flatMap((p) => [p.outer, ...p.holes])
        let [n, sum] = [0, 0]
        for (let i = 1; i < q.length; i++) {
          const L = Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1])
          if (!inside[i] || !inside[i - 1] || !L) continue
          let [best, cos] = [Infinity, 0]
          for (const r of rings)
            for (let k = 0; k < r.length; k++) {
              const [a, b] = [r[k], r[(k + 1) % r.length]]
              const e = Math.hypot(b[0] - a[0], b[1] - a[1])
              const d = e ? segDist(q[i][0], q[i][1], a, b) : Infinity
              if (d < best) [best, cos] = [d, Math.abs((q[i][0] - q[i - 1][0]) * (b[0] - a[0]) + (q[i][1] - q[i - 1][1]) * (b[1] - a[1])) / (L * e)]
            }
          n++
          sum += cos
        }
        if (n > 2 && sum / n < 0.85) {
          landed.set(key, false)
          return false
        }
      }
      for (let i = 0; i + 1 < q.length && !ok; i++) {
        if (inside[i] === inside[i + 1]) continue
        const s = inside[i] ? 1 : -1
        const o = Math.max(0, Math.min(q.length - 1, (inside[i] ? i + 1 : i) + s))
        const z = dk.zTop(...q[inside[i] ? i : i + 1])
        exits++
        // (다리 위 길이 드나드는 자리로 나가면 앞길이 많이 낮아도 다리로 오르는 길 — 상판 높이는 표고점으로 앎)
        // 다만 상판 끝 변을 가로질러 나갈 때만 — 끝 가까이에서 옆구리로 비스듬히 빠지는 길은 밑에서 도는 차로
        const near = (j: { x: number; y: number; r: number }) => Math.hypot(j.x - q[o][0], j.y - q[o][1]) < j.r + 4
        const go: XY = [q[i + 1][0] - q[i][0], q[i + 1][1] - q[i][1]]
        const along = Math.abs(go[0] * dk.u[0] + go[1] * dk.u[1]) / (Math.hypot(...go) || 1) > 0.8
        const enters = (dk.joins?.some(near) && (along || acrossEdge(dk.polys, q[i], q[i + 1]))) || !!dk.raised?.some(near)
        if (z !== null && Math.abs(z - rawZ(q[o][0], q[o][1])) < (enters ? 14 : dk.kind !== 'bridge' ? 3 : dk.measured ? 3.5 : 7)) ok = true
      }
      landed.set(key, ok || !exits)
      return ok || !exits
    }
    const was = sg.z.slice()
    const marked = new Map<string, [number, number, number][]>()
    for (const q of n?.spots ?? []) {
      const [x, y] = f([q.lon, q.lat])
      for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
        const k = `${Math.floor(x / 10) + a},${Math.floor(y / 10) + b}`
        marked.get(k)?.push([x, y, q.z]) ?? marked.set(k, [[x, y, q.z]])
      }
    }
    meetDecks(
      { W: sg.nx, H: sg.ny, cell: sg.cell, z: sg.z, x: (c) => (c + 0.5) * sg.cell + sg.x0 - X0, y: (r) => sg.y0 - Y0 - (r + 0.5) * sg.cell, col: (x) => (x + X0 - sg.x0) / sg.cell - 0.5, row: (y) => (sg.y0 - Y0 - y) / sg.cell - 0.5 },
      topLanes,
      (x, y, line) => {
        const here = on(x, y)
        if (!here.length) return null
        const top = here.filter((dk) => !alongUnder(dk, x, y) && lands(dk, line))
        const z = top.length ? Math.min(...top.map((dk) => dk.zTop(x, y) ?? Infinity)) : Infinity
        return Number.isFinite(z) ? z + z0 : 'under'
      },
      (x, y) => (onRoad(x, y) || ends.some((j) => (x - j.x) ** 2 + (y - j.y) ** 2 < j.r ** 2)) && !on(x, y).length,
      (x, y) => wet(x, y) || built(x, y) || on(x, y).length > 0 || inTunnel(x, y),
      faces.flatMap((p) => [p.outer, ...p.holes]),
      splits.length ? (a, b) => splits.some(([p, q]) => Math.max(p[0], q[0]) >= Math.min(a[0], b[0]) && Math.min(p[0], q[0]) <= Math.max(a[0], b[0]) && Math.max(p[1], q[1]) >= Math.min(a[1], b[1]) && Math.min(p[1], q[1]) <= Math.max(a[1], b[1]) && hits(a, b, p, q)) : undefined,
      (x, y, v) => !!marked.get(`${Math.floor(x / 10)},${Math.floor(y / 10)}`)?.some(([a, b, h]) => Math.hypot(a - x, b - y) < 6 && Math.abs(h - v) < 0.8),
    )
    // 밑길을 고를 때 볼 '파기 전 땅'도 이은 높이로
    if (rawG) sg.z.forEach((v, k) => (rawG[k] += v !== was[k] ? v - rawG[k] : 0))
    // 표고점으로 올린 상판은 앞길을 가까이까지 올린 뒤 남은 턱을 한 번 더 이음
    for (const [dk, j] of joinUp(decks.filter((q) => q.measured))) joints.set(dk, j)
  }
  const dugG = sg?.z.slice() ?? null
  const beforeDig = sg && trunk.size ? sg.z.slice() : null
  if (sg) underGround(sg, decks, X0, Y0, z0, rawZ, waterAt, onRoad, (u) => underFaces.get(u) ?? [], shaped?.stepped, apart, (n?.spots ?? []).map((s) => {
    const [x, y] = f([s.lon, s.lat])
    return { x, y, z: s.z - z0 }
  }))
  // 둑 위 본선으로 푼 칸은 밑길을 파도 그대로 (지도의 다리 면이 실제보다 짧으면 두 다리 사이 본선이 4m 파였음 — 2026-12-27 무진교 서쪽)
  if (sg && beforeDig)
    for (const k of trunk) {
      if (sg.z[k] > beforeDig[k] - 0.2) continue
      const [x, y] = [sg.x0 + ((k % sg.nx) + 0.5) * sg.cell - X0, sg.y0 - (Math.floor(k / sg.nx) + 0.5) * sg.cell - Y0]
      if (deckAt(spans0, x, y)) continue
      if (spans0.some((dk) => nearDeck(dk, x, y, 12) && Math.abs(dk.zTop(x, y) + z0 - beforeDig[k]) < 1.2)) sg.z[k] = beforeDig[k]
    }
  for (const dk of decks) if (dk.kind === 'bridge') clearPiers(dk, zAt)
  // 고가 접속 경사로 (2026-12-03): 옹벽 사이 흙 경사로를 가지 끝 높이에서 경사로 내려오게 땅을 높임
  if (sg) approachRamps(sg, decks, X0, Y0)
  if (sg) underDecks(sg, decks, X0, Y0, z0)
  /** 상판 밑을 파지 않았다면의 땅 — 상판 바로 밖을 잴 때 (파낸 바닥이 한 칸 걸쳐 섞이지 않게, deckEnds.ts) */
  const lidUp = sg && rawG && dugG && decks.some((dk) => dk.kind === 'bridge') ? lidGround(sg, rawG, dugG, decks, joints, X0, Y0, z0).map((v, k) => v - sg.z[k]) : null
  /** 잰 높이를 얹기 전 땅 (잰 높이 때문에 바뀐 자리를 가릴 때) */
  let beforeZ: Float32Array | null = null
  let fit: FitResult | null = null
  if (sg && surveyIn && shapedZ && firstFit) {
    beforeZ = sg.z.map((v, k) => shapedZ[k] + (v - firstFit.z[k]))
    fit = fitSurvey({ ...sg, z: beforeZ }, surveyIn, 'tri')
    if (fit) sg.z.set(fit.z)
  }
  const layers = fit?.step ?? null
  if (ground && layers) {
    ground.step = { inner: layers.inner, outer: layers.outer, polys: sitePolys }
    zAt = groundZ(ground)
  }
  // ── 지하차도 (underpass.ts): 트인 구간은 땅을 파고 옹벽을 세움. 위 도로가 다리로 그려진 것은 다리 밑길이 이미 팠으므로 뺌
  const pits = keepCuts(
    findPits(),
    ([x, y]) => Math.max(Math.abs(x), Math.abs(y)) < half - 0.3 && !sitePolys.some((p) => polyHas([x, y], p)),
  )
  const pitRuns = pits.flatMap((c) => sideWalls(c, zAt))
  const pitMouths = pits.flatMap((c) => mouths(c, zAt).map((q) => ({ ...q, name: c.name })))
  const pitAt = floorAt(pits)
  const pitEdge = pits.flatMap((c) => c.secs.flatMap((q) => [q.l, q.r]))
  const byPit = (x: number, y: number) => pits.length > 0 && (pitAt(x, y) !== null || pitEdge.some((q) => Math.abs(q[0] - x) < 2.5 && Math.abs(q[1] - y) < 2.5))
  if (sg && pits.length)
    sg.z.forEach((_, k) => {
      const v = pitAt(sg.x0 + ((k % sg.nx) + 0.5) * sg.cell - X0, sg.y0 - (Math.floor(k / sg.nx) + 0.5) * sg.cell - Y0)
      if (v !== null) sg.z[k] = v + z0
    })
  const terrain = sg ? terrainSubset(sg, X0, Y0, z0, half) : null
  /** 벽 선에서 꺾기 전 땅 (대지를 평평하게 하기 전) */
  const wasAt = zAt
  /** 상판 밑을 파지 않았다면의 땅 (교대) */
  const lidAt = sg && ground && lidUp && !layers ? groundZ({ ...ground, g: { ...sg, z: sg.z.map((v, k) => v + lidUp[k]) } }) : zAt
  const sideOf = (z: Float32Array) => ({ t: terrainSubset({ ...sg!, z }, X0, Y0, z0, half)!, at: groundZ({ g: { ...sg!, z }, X0, Y0, z0 }) })
  const [stepIn, stepOut] = terrain && layers ? [sideOf(layers.inner), sideOf(layers.outer)] : [null, null]
  // 석축·옹벽·제방 (wallGround.ts): 땅 면을 벽의 윗선·아랫선에서 꺾음 — 뒤이어 얹는 도로·인도·잔디는 꺾인 땅을 따름
  // (위아래 도로를 나누는 옹벽은 지도에 적힌 높이 대신 양쪽 도로의 차이만큼 — bankRoads.ts)
  const mapWalls = wallsOf.flatMap((w, i) => clipLine(w.pts, half).map((pts) => ({ ...w, pts, h: Math.max(w.h ?? 0, banked?.walls.get(i) ?? 0) || w.h })))
  // 잰 높이로 경계에 단을 세운 자리에는 지도의 옹벽을 또 세우지 않음
  const stepAt = layers?.at.map(([x, y]): XY => [x - X0, y - Y0]) ?? []
  const offPit = pits.length ? mapWalls.flatMap((w) => keepLine(w.pts, 1, (x, y) => !byPit(x, y)).map((pts) => ({ ...w, pts }))) : mapWalls
  const walls = stepAt.length ? offPit.flatMap((w) => keepLine(w.pts, 1, (x, y) => !stepAt.some((q) => Math.hypot(q[0] - x, q[1] - y) < WALL_NEAR + 0.5)).map((pts) => ({ ...w, pts }))) : offPit
  // 벽 윗면이 덮는 자리에서도 잰 높이 그대로 (평평하게 한 대지의 점은 뺌)
  const pinned = fit && surveyIn ? surveyIn.pts.filter((q) => q.out === null && !(flat && ownPts.includes(q))).map((q) => ({ x: q.x - X0, y: q.y - Y0, z: q.z - z0 })) : []
  /** 지도의 표고점 (모형 좌표). off = 고치기 전 땅과 어긋난 높이 — 크게 어긋나는 점은 상판·지붕 위 등이라 뺌 */
  const mapSpots = (n?.spots ?? []).flatMap((s) => {
    const [x, y] = f([s.lon, s.lat])
    const q = { x, y, z: s.z - z0, off: Math.abs(wasAt(x, y) - (s.z - z0)) }
    return Math.abs(x) <= half && Math.abs(y) <= half && q.off < 0.7 ? [q] : []
  })
  const wetBoxes = rivers.flatMap((r) => r.polys).map((p) => ({ p, b: bboxOf(p.outer) }))
  const wetOn = (x: number, y: number) => wetBoxes.some(({ p, b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && polyHas([x, y], p))
  // 벽 아래 차도에서 벽면을 멈춤 — 머리 위로 지나가는 다리·고가의 도로는 아님
  const overBoxes = deckSrc.filter((b) => b.deck !== 'underpass').flatMap((b) => b.polys).map((p) => ({ p, b: bboxOf(p.outer) }))
  const underDeck = (x: number, y: number) => overBoxes.some(({ p, b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && polyHas([x, y], p))
  // (둑길 옹벽이 교대 자리를 막은 곳의 아래쪽은 상판 밑의 파낸 바닥 — 상판 높이로 재면 교대 앞에 흙더미가 남음, 유촌교 네거리)
  // 상판 가장자리를 따라가는 벽(1.2m 안)은 파기 전 땅으로 재야 윗선이 도로 높이에 맞음 (멀리 있는 벽은 파낸 뒤 땅 그대로)
  const spanEdge = decks.filter((dk) => dk.kind === 'bridge')
  const capped = spanEdge.filter((dk) => trimmed.banks.some((b) => b.outer.some(([x, y]) => nearDeck(dk, x, y, 0.5))))
  const wallAt = lidAt === zAt ? wasAt : (x: number, y: number) => (spanEdge.some((dk) => nearDeck(dk, x, y, 1.2)) && !deckAt(capped, x, y) ? lidAt(x, y) : wasAt(x, y))
  const runs = terrain ? wallRuns(walls, wallAt, terrain.cell, (x, y) => onRoad(x, y) && !underDeck(x, y), pinned, mapSpots, { on: wetOn, at: waterAt }) : []
  // 다리 끝의 교대: 상판 가장자리에서 땅을 꺾어 밖은 도로 높이, 안은 파낸 바닥 (지도의 벽이 이미 선 자리는 그 벽으로)
  if (terrain && lidUp) {
    const mine = runs.flatMap((w) => [w.top, w.foot]).flatMap((l) => l.slice(1).map((b, i) => [l[i], b] as const))
    const byWall = (x: number, y: number) =>
      mine.some(([a, b]) => {
        const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
        const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / (sx * sx + sy * sy || 1)))
        return Math.abs(a[0] + sx * t - x) < 0.6 && Math.abs(a[1] + sy * t - y) < 0.6
      })
    runs.push(...abutments(decks, joints, lidAt, zAt, terrain.cell, onRoad, byWall, onTrunk))
    // 넓은 본선에 붙은 옹벽의 윗선은 그 본선 높이 (모서리에서 벽 아래 칸과 섞여 1m 낮게 읽혀 본선 가장자리가 꺼졌음 — 2026-12-27 무진교 동쪽 끝)
    if (sg && grid && trunk.size)
      for (const w of runs) {
        if (w.sort === 'levee') continue
        w.top.forEach((q, i) => {
          const zs = [3, 5, 7].flatMap((e) => {
            const k = Math.floor((grid.y0 - (q[1] + w.up[i][1] * e) - Y0) / grid.cell) * grid.nx + Math.floor((q[0] + w.up[i][0] * e + X0 - grid.x0) / grid.cell)
            return trunk.has(k) ? [sg.z[k] - z0] : []
          })
          if (!zs.length) return
          const to = zs.sort((m, n) => m - n)[zs.length >> 1] - 0.03
          if (w.hi[i] < to && to - w.hi[i] < 1.5) w.hi[i] = to
        })
      }
    stitchRuns(runs, terrain.cell, (a, b) => own.some((l) => l.pts.some((q, i) => i > 0 && Math.abs(q[0] - a[0]) + Math.abs(q[1] - a[1]) < 400 && hits(a, b, l.pts[i - 1], q))))
  }
  if (terrain) runs.push(...pitRuns)
  /** 잰 높이로 단이 선 대지 경계가 지나는 칸은 그대로 */
  const stepCells = terrain && layers ? cellsOnRings(terrain, sitePolys.flatMap((p) => [p.outer, ...p.holes])) : null
  const unbent = sg?.z.slice() ?? null
  if (terrain && sg && ground && runs.length) {
    const avoid = stepCells ? (k: number) => stepCells.has(k) : undefined
    const at = settleGround(terrain, runs, avoid)
    // 지도의 표고점: 고치기 전 땅이 맞히던 점은 벽 둘레에서도 그 높이 그대로 (벽면 위에 찍힌 점과 크게 어긋나는 점은 뺌)
    const first = bendGround(terrain, runs, at, pinned, avoid)
    const bentZ = first && patchZ(first)
    const held = mapSpots.filter(({ x, y, z, off }) => {
      const now = Math.abs((bentZ?.(x, y) ?? terrainZ(terrain, x, y)) - z)
      return off < 0.3 && now > 0.02 && now < 0.6 && !runs.some((w) => onBand(w, x, y))
    })
    const patch = held.length ? bendGround(terrain, runs, at, [...held, ...pinned], avoid) : first
    // 고친 칸은 원래 격자에도 (높이 함수가 보는 것)
    const [c0, r0] = [Math.round((terrain.x0 + X0 - sg.x0) / sg.cell - 0.5), Math.round((sg.y0 - terrain.y0 - Y0) / sg.cell - 0.5)]
    for (const k of at) {
      const i = (r0 + Math.floor(k / terrain.cols)) * sg.nx + c0 + (k % terrain.cols)
      const v = terrain.z[k] + z0
      for (const z of [sg.z, layers?.inner, layers?.outer]) if (z) z[i] = v
      for (const s of [stepIn, stepOut]) if (s) s.t.z[k] = terrain.z[k]
    }
    if (patch) {
      terrain.patch = patch
      ground.patch = patch
    }
    zAt = groundZ(ground)
  }
  /** 대지를 평평하게 하기 전, 벽 선에서 꺾은 땅 */
  const bentAt = zAt
  if (flat && ground && terrain) {
    // 처음 어림은 다리·석축·옹벽이 땅을 고치기 전 경계라, 그 뒤 땅과 어긋나면 맞는 높이로 다시 (높이 0이 바뀌면 모든 높이가 따라 바뀜)
    const at = stepIn?.at ?? bentAt
    const off = opts.siteLow === undefined && !edgePts.length ? lowestEdge(sitePolys, (x, y) => (Number.isNaN(terrainZ(terrain, x, y)) ? NaN : at(x, y))) : null
    if (off !== null && Math.abs(off) > 0.01) return buildSiteModel(d, half, { ...opts, grid, siteLow: z0 + off })
    ground.flat = sitePolys
    zAt = groundZ(ground)
  }
  const siteGround = terrain ? cutSite(terrain, sitePolys, bentAt, flat, stepIn && stepOut ? { inner: stepIn.t.z, outer: stepOut.t.z, zIn: stepIn.at, zOut: stepOut.at } : null, terrain.patch) : null
  // 벽면은 벽마다 따로, 제방 비탈은 땅 면에 그대로 (그 위에 잔디를 얹음)
  const faceOf = runs.map((): number[] => [])
  if (terrain) {
    const cutTris: number[] = [...(siteGround?.rim ?? [])]
    const skip = siteGround?.skip.slice() ?? new Uint8Array(terrain.cols * terrain.rows)
    const give = (n: number, t: ArrayLike<number>) => {
      const to = n < 0 || runs[n].sort === 'levee' ? cutTris : faceOf[n]
      for (let i = 0; i < t.length; i++) to.push(t[i])
    }
    siteGround?.rimFace?.forEach((t, n) => give(n, t))
    // 대지 안의 벽면: 대지 덩어리의 면과 겹치므로 1.5cm 앞으로
    siteGround?.ownFace?.forEach((t, n) => {
      if (runs[n].sort !== 'levee') give(n, ahead(t, 0.015))
    })
    const p = terrain.patch
    p?.keys.forEach((k, i) => {
      if (siteGround?.skip[k] === 3) return
      skip[k] = 3
      for (let j = p.at[i]; j < p.at[i + 1]; j++) give(p.run[j], p.xyz.subarray(j * 9, j * 9 + 9))
    })
    if (p || siteGround) terrain.cut = { skip, tris: cutTris }
  }
  const inFlat = (x: number, y: number) => flat && sitePolys.some((p) => polyHas([x, y], p))
  /** 평평하게 한 대지에서는 등고선·표고점을 뺌 */
  const offSite = <T extends { pts: XY[] }>(ls: T[]): T[] => (flat ? ls.flatMap((l) => lineOutside(l.pts, sitePolys).map((pts) => ({ ...l, pts }))) : ls)
  /** 평평하게 한 대지 경계에 걸친 면은 경계에서 잘라 안팎이 저마다 제 높이에 놓이게 */
  const splitSite = (polys: Poly[]): Poly[] => {
    if (!flat && !layers) return polys
    const boxes = sitePolys.map((p) => bboxOf(p.outer))
    const hits = (p: Poly) => {
      const b = bboxOf(p.outer)
      return boxes.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])
    }
    return polys.flatMap((p) => {
      if (!hits(p)) return [p]
      try {
        return sturdy((t) => {
          const out: Poly[] = []
          let rest: Poly[] = [p]
          for (const s of sitePolys)
            rest = rest.flatMap((q) => {
              const a = intersect(featureCollection([t(q), t(insetPoly(s, 0.02))]))
              if (!a) return [q]
              out.push(...fromGeom(a.geometry))
              const b = difference(featureCollection([t(q), t(s)]))
              return b ? fromGeom(b.geometry) : []
            })
          return [...out, ...rest]
        })
      } catch {
        return [p]
      }
    })
  }
  const areasSplit = <T extends { polys: Poly[] }>(as: T[]): T[] => (flat || layers ? as.map((a) => ({ ...a, polys: splitSite(a.polys) })) : as)
  /** 벽이 지나는 칸에서는 등고선을 끊음 (지도도 옹벽·석축에서 끊어 그림) */
  const offWalls = (ls: ModelContour[]): ModelContour[] => {
    const p = terrain?.patch
    if (!p) return ls
    const cells = new Set(p.keys)
    const free = (x: number, y: number) => !cells.has(Math.floor((p.y0 - y) / p.cell) * p.cols + Math.floor((x - p.x0) / p.cell))
    return ls.flatMap((l) => keepLine(l.pts, p.cell / 4, free).map((pts) => ({ ...l, pts: simplify(pts, 0.05) })))
  }
  const { step, lines: allLines } = terrain ? contourLinesOf(terrain) : { step: 1, lines: [] }
  // 단이 있는 대지: 안쪽 면·바깥쪽 면의 등고선을 따로 그려 경계에서 끊음
  const cutLines = (ls: ModelContour[], inside: boolean) => ls.flatMap((l) => lineOutside(l.pts, sitePolys, inside).map((pts) => ({ ...l, pts })))
  const lines = offWalls(stepIn && stepOut && !flat ? [...cutLines(contourLinesOf(stepOut.t, step).lines, false), ...cutLines(contourLinesOf(stepIn.t, step).lines, true)] : offSite(allLines))
  /** 잰 높이 때문에 땅이 바뀐 자리 (10cm 넘게) — 지도의 등고선·표고점이 땅에서 뜨거나 묻히므로 뺌 */
  const moved = (x: number, y: number) => {
    if (!sg || !beforeZ || !unbent) return false
    const [c, r] = [Math.floor((x + X0 - sg.x0) / sg.cell), Math.floor((sg.y0 - y - Y0) / sg.cell)]
    return c >= 0 && r >= 0 && c < sg.nx && r < sg.ny && Math.abs(unbent[r * sg.nx + c] - beforeZ[r * sg.nx + c]) > 0.1
  }
  const roadAt = roadAtFn(decks, zAt)
  if (shaped) {
    const { berm, levee } = shaped.riverside
    // 제방 비탈: 땅을 꺾은 윗선~아랫선 자리 (하천 둘레만) + 절토·성토 비탈
    const slopes = joinBands(runs.filter((w) => w.sort === 'levee' && w.top.some(([x, y]) => shaped.stepped(x, y))).flatMap(bandPoly))
    const [b, l] = [clipPolys(berm, half), clipPolys([...slopes, ...minus(mergePolys(levee), slopes)], half)]
    if (b.length) banks.unshift({ polys: b, name: '고수부지 잔디 (제방·옹벽 안쪽, 어림)', kind: 'berm' })
    if (l.length) banks.push({ polys: l, name: '제방 비탈 (수치지도 제방 상단~하단)', kind: 'levee' })
  }

  // ── 15-D 지붕: 건물이 놓인 필지의 건축물대장 지붕 구조 → 모양, 없으면 규칙
  const roofsBy = d.roofs ?? {}
  const findPnu = Object.keys(roofsBy).length ? parcelFinder(d.parcels) : null
  const roofFor = (b: ModelData['buildings'][number]): ModelRoof => {
    if (findPnu) {
      const c = centroidOf(b.geom)
      const pnu = c ? findPnu(c[0], c[1]) : null
      const titles = pnu ? roofsBy[pnu] : undefined
      if (titles?.length) {
        // 한 필지에 여러 동이면 주건축물 중 층수·건축면적이 가까운 동
        const pool = titles.some((t) => t.main) ? titles.filter((t) => t.main) : titles
        const score = (t: RoofTitle) => Math.abs((t.floors ?? 0) - (b.floors ?? 0)) * 10 + (t.archArea ? Math.abs(Math.log(t.archArea / Math.max(1, b.area))) : 1)
        const t = pool.reduce((s, q) => (score(q) < score(s) ? q : s))
        const reg = roofKindOf(t.roof, t.strct)
        if (reg) {
          // 2층 이상은 박공 대신 평지붕 + 파라펫 (2026-12-04 사용자 결정)
          const fl = b.floors ?? t.floors
          const kind = gableFloorRule(reg, fl)
          return { kind, source: 'register', label: `${t.roof || t.strct}${kind !== reg ? ` → ${fl}층이라 평지붕` : ''}` }
        }
      }
    }
    return { kind: ruleRoof(b.use, b.floors, b.area), source: 'rule', label: '' }
  }

  /** 경사 지붕을 못 얹는 바닥(넓거나 오목하거나 안마당)이면 평지붕으로 기록 */
  const fitRoof = (r: ModelRoof, parts: Poly[]): ModelRoof => (r.kind !== 'flat' && !parts.every((p) => pitchedFits(p, r.kind as 'gable' | 'metal')) ? { ...r, kind: 'flat' } : r)

  const buildings: ModelBuilding[] = []
  // 대지 안 기존 건물도 넣되 .3dm에서는 꺼진 레이어로 (분석에서는 뺌 — 2026-11-21 사용자 결정)
  for (const b of [...d.buildings, ...d.siteExisting]) {
    if (b.underground) continue
    // 설계안 덩어리(2.5D)는 주변 건물로 넣지 않음 — 설계안은 원래 삼각형으로 따로 (2026-11-21 묶음 C)
    if (b.src === 'design') continue
    const parts = polysOf(b.geom, f)
    if (!parts.length) continue
    const o = parts[0].outer
    const cx = o.reduce((s, p) => s + p[0], 0) / o.length
    const cy = o.reduce((s, p) => s + p[1], 0) / o.length
    if (!inSquare([cx, cy])) continue
    // 대지에 걸친 이웃 건물은 평평하게 하기 전 땅에 (같이 내려앉지 않게)
    const under = b.onSite ? zAt : wasAt
    const zs = [...parts.flatMap((p) => p.outer.map(([x, y]) => under(x, y))), under(cx, cy)]
    const base = Math.min(...zs) - 0.2
    const mean = zs.reduce((s, z) => s + z, 0) / zs.length
    const bh = modelBldHeight(b, dm)
    const top = bh !== null ? mean + bh : null
    buildings.push({
      parts,
      base,
      top,
      floors: b.floors,
      name: b.name,
      use: b.use,
      onSite: b.onSite,
      ...(b.hGrade ? { hGrade: b.hGrade, hNote: b.hNote ?? '' } : {}),
      roof: top === null ? null : fitRoof(roofFor(b), parts),
    })
  }

  const parcels: ModelParcel[] = []
  for (const p of d.parcels) {
    const polys = clipPolys(polysOf(p.geom, f), half)
    if (polys.length) parcels.push({ polys, name: p.jibun, pnu: p.pnu, jibun: p.jibun, jimok: p.jimok, onSite: p.onSite })
  }

  // 보도: 면(1:5,000) + 1:1,000 연석선에서 바깥으로 폭만큼 낸 띠를 합침
  const walkStrips: Poly[] = []
  /** 다리 밑을 지나는 보도 띠 (위쪽 보도와 합치지 않음) */
  const lowStrips: Poly[] = []
  /** 둔치 위 산책로 띠 */
  const trailStrips: Poly[] = []
  const green = banks.flatMap((b) => b.polys).map((p) => ({ p, b: bboxOf(p.outer) }))
  const onGreen = (x: number, y: number) => green.some(({ p, b }) => x > b[0] && x < b[2] && y > b[1] && y < b[3] && polyHas([x, y], p))
  const lowPaths = decks.flatMap((dk) => (dk.under ?? []).filter((u) => u.walk))
  /** 다리 밑 차도 옆 (산책로가 아니라 그 차도의 인도 — 2026-12-27 유덕교: 다리 밑 인도가 차도 면 아래에 깔려 안 보였음) */
  const lowRoadPaths = decks.flatMap((dk) => (dk.under ?? []).filter((u) => !u.walk))
  const byLowRoad = (x: number, y: number) => lowRoadPaths.some((u) => nearPath(u.pts, x, y).d < u.w / 2 + 10)
  if (n)
    for (const [i, { pts: mid, w: width }] of walkRead.centre.entries()) {
      // centre의 앞쪽은 연석선과 같은 차례
      const kerb = walkRead.kerbs[i]
      for (const l of clipLine(mid, half + 5)) {
        const d = densifyLine(l, 3)
        if (d.length < 2) continue
        const strip = (q: XY[]) => {
          const { left, right } = ribbon(q, width)
          return toPoly([[...left, ...[...right].reverse()]])
        }
        // 둔치에 있고 옆이 차도가 아닌 구간은 산책로로 (15m 안에서 바뀌는 것은 무시)
        const side = d.map(([x, y], i) => {
          const [a, b] = [d[Math.max(0, i - 1)], d[Math.min(d.length - 1, i + 1)]]
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
          const [nx, ny] = [(-(b[1] - a[1]) / L) * (width / 2 + 1.5), ((b[0] - a[0]) / L) * (width / 2 + 1.5)]
          if (bridgeSrc.some((s) => s.polys.some((r) => polyHas([x, y], r)))) return !byLowRoad(x, y) && lowPaths.some((u) => nearPath(u.pts, x, y).d < 1)
          return onGreen(x, y) && !onRoad(x + nx, y + ny) && !onRoad(x - nx, y - ny)
        })
        const trail = side.map((_, i) => {
          const near = side.slice(Math.max(0, i - 3), i + 4)
          return near.filter(Boolean).length * 2 > near.length
        })
        if (trail.some(Boolean)) {
          for (let i = 0; i < d.length; ) {
            let j = i
            while (j + 1 < d.length && trail[j + 1] === trail[i]) j++
            const q = d.slice(i, Math.min(d.length, j + 2))
            const r = q.length > 1 ? strip(q) : null
            if (r) (trail[i] ? trailStrips : walkStrips).push(r)
            i = j + 1
          }
          continue
        }
        const p = kerb ? null : strip(d)
        if (!p && !kerb) continue
        if (lowPaths.some((u) => d.filter((q) => nearPath(u.pts, q[0], q[1]).d < 1).length > 2 && d.some((q) => bridgeSrc.some((s) => s.polys.some((r) => polyHas(q, r))) && nearPath(u.pts, q[0], q[1]).d < 1))) lowStrips.push(...[p ?? strip(d)].filter((q): q is Poly => !!q))
        else if (kerb)
          for (const q of clipLine(kerb.pts, half + 5)) {
            const band = walkBand({ pts: q, w: width }, pavedAt, bridgeAt)
            if (band) walkStrips.push(band)
          }
        else if (p) walkStrips.push(p)
      }
    }
  const joinStrips = (strips: Poly[]): Poly[] => {
    if (strips.length < 2) return strips
    try {
      // 변이 거의 겹쳐 실패하면 1mm, 1cm로 반올림해 다시 (sturdy)
      return sturdy((t) => {
        const u = union(featureCollection(strips.map(t)))
        return u ? fromGeom(u.geometry) : strips
      })
    } catch {
      // 한꺼번에 못 합치면 하나씩, 그래도 안 되는 것은 겹친 자리만 도려내 이어 붙임 (같은 높이로 겹치면 얼룩짐)
      let all: Poly[] = []
      for (const s of strips) {
        const b = bboxOf(s.outer)
        const [near, far] = [true, false].map((v) =>
          all.filter((p) => {
            const a = bboxOf(p.outer)
            return (a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]) === v
          }),
        )
        try {
          all = [
            ...far,
            ...sturdy((t) => {
              const u = near.length ? union(featureCollection([...near, s].map(t))) : null
              return u ? fromGeom(u.geometry) : [...near, s]
            }),
          ]
        } catch {
          all = [...far, ...near, ...minus([s], near)]
        }
      }
      return all
    }
  }
  const walkMerged = joinStrips(walkStrips)
  // 차도 쪽 변을 연석 자리에 맞추고(정밀도로지도 → 없으면 1:1,000 연석선), 다리에서는 난간까지 (walkBand.ts)
  const flies = decks.filter((dk) => dk.kind === 'overpass').flatMap((dk) => dk.polys)
  const onOver = insideOf(flies)
  const hdLines = (gs: { type: string; coordinates: unknown }[]) => gs.flatMap((g) => linesOfGeom(g).flatMap((q) => clipLine(q, half + 5)))
  const hdKerbs = d.hd
    ? kerbsOfHd(
        d.hd.lanes.flatMap((l) => hdLines([l.geom]).map((pts) => ({ pts, kind: l.kind }))),
        hdLines([...d.hd.barriers.filter((b) => !b.central).map((b) => b.geom), ...d.hd.borders]),
      )
    : []
  // 1:5,000 보도를 쓸 때도 1:1,000 연석선을 봄: 두 지도가 0.7~2.5m 어긋난 곳은 1:1,000이 86~100% 맞음(정밀도로지도로 셈), 더 벌어지면 도로가 바뀐 곳
  const oldKerbs = readLines(n?.kerbLines ?? []).kerbs.flatMap((k) => clipLine(k.pts, half + 5).map((pts) => ({ ...k, pts })))
  const kerbs = [...hdKerbs, ...joinKerbs(restKerbs(hdKerbs, oldKerbs))].flatMap((k) => (flies.length ? keepLine(k.pts, 3, (x, y) => !onOver(x, y)).map((pts) => ({ ...k, pts })) : [k]))
  /** 덧댈 조각을 닿는 인도에만 합침 */
  const weave = (ps: Poly[], add: Poly[]): Poly[] => {
    if (!add.length) return ps
    const boxes = add.map((p) => bboxOf(p.outer))
    const near = ps.map((p) => {
      const b = bboxOf(p.outer)
      return boxes.some((a) => a[0] < b[2] + 0.1 && a[2] > b[0] - 0.1 && a[1] < b[3] + 0.1 && a[3] > b[1] - 0.1)
    })
    return [...ps.filter((_, i) => !near[i]), ...joinStrips([...ps.filter((_, i) => near[i]), ...add])]
  }
  // 다리 밑을 지나는 인도는 다리 위 인도·연석과 따로 (합치면 상판 위로 올라옴)
  const spansBridge = decks.filter((dk) => dk.kind === 'bridge')
  const under = (p: Poly) => spansBridge.some((dk) => exitsBelow(p, dk, exitZ(dk), 1.5))
  const fitKerb = (ps: Poly[], low = false): Poly[] => {
    if (!ps.length) return ps
    const { cut, fill } = kerbFix(ps, low ? kerbs.flatMap((k) => keepLine(k.pts, 3, (x, y) => !bridgeAt(x, y)).map((pts) => ({ ...k, pts }))) : kerbs, 2.5, bridgeAt)
    const at = weave(minus(ps, cut), fill)
    if (low) return at
    return weave(at, deckGaps(at, decks.filter((dk) => dk.kind === 'bridge').flatMap((dk) => dk.railSegs)))
  }
  const walkPolys = (n?.walks ?? [])
    .flatMap((g) => polysOf(g, f))
    .filter((p) => {
      const b = bboxOf(p.outer)
      return b[0] < half + 10 && b[2] > -half - 10 && b[1] < half + 10 && b[3] > -half - 10
    })
  // 1:5,000에 빠진 인도(좁은 인도, 다리 한쪽)는 1:1,000에서
  const extra = [...walkMerged, ...missingBands(walkPolys.filter((p) => !under(p)), oldKerbs, pavedAt, bridgeAt)]
  const level = (low: boolean) => {
    const of = (ps: Poly[]) => ps.filter((p) => under(p) === low)
    return fitKerb(weave(of(walkPolys), of(extra)), low)
  }
  const walks = n ? clipPolys([...level(false), ...level(true)], half) : []
  // 다리 밑 보도도 둔치를 아는 곳이면 산책로의 한 토막
  const isTrail = (p: Poly) => !!shaped && p.outer.filter(([x, y]) => shaped.stepped(x, y)).length * 2 > p.outer.length
  const trails = clipPolys(joinStrips([...trailStrips, ...lowStrips.filter(isTrail)]), half)
  const walksLow = clipPolys(lowStrips.filter((p) => !isTrail(p)), half)
  const minor = n
    ? n.minor.flatMap((g) => polysOf(g, f)).filter((p) => {
        const o = p.outer
        const c: XY = [o.reduce((s, q) => s + q[0], 0) / o.length, o.reduce((s, q) => s + q[1], 0) / o.length]
        // 대지 안 가건물·지붕 구조물은 옛 건물처럼 비움
        return inSquare(c) && !sitePolys.some((s) => polyHas(c, s))
      })
    : []
  const cutfill = n ? n.cutfill.flatMap((w) => linesOfGeom(w.geom).flatMap((l) => clipLine(l, half)).map((pts) => ({ pts, kind: w.kind, top: w.top }))) : []
  const mapContours = n
    ? n.contours.flatMap((c) => linesOfGeom(c.geom).flatMap((l) => clipLine(l, half)).flatMap((l) => (fit ? keepLine(l, 2, (x, y) => !moved(x, y)) : [l])).map((pts) => ({ pts, z: c.z - z0, level: c.z, major: c.major })))
    : []
  // ── 빈 대지 (siteClear.ts). 대지 위로 지나가는 다리·고가 위의 것(차선·난간·가로등)은 둠
  /** 길가에 서 있는 것의 자리, 대지 안이면 null. on = 그것이 올라설 수 있는 상판 (신호등·정류장은 고가 위에 없음) */
  const beside = (xy: XY, on = decks) => (deckAt(on, xy[0], xy[1]) ? xy : offSitePoint(sitePolys, xy))
  const lowDecks = decks.filter((dk) => dk.kind === 'bridge')
  // ── 1:1,000 수치지도·정밀도로지도 디테일 (15-F)
  const ptIn = (lo: number, la: number, on = decks) => {
    const xy = f([lo, la])
    return inSquare(xy) ? beside(xy, on) : null
  }
  // ── 15-E 나무
  const treeRes = buildTrees(d, f, ([x, y]) => utmkToWgs84(x + X0, y + Y0), half, Object.fromEntries(Object.entries(TREE_DIM).map(([sp, k]) => [sp, dm[k]])))
  // 다리·고가 상판 위와 물 위 나무는 뺌 (직접 심은 나무는 그대로) — 2026-11-16: 다리 위에 가로수 규칙 나무가 줄지어 섰음
  const waterBoxes = rivers.flatMap((r) => r.polys).map((p) => ({ p, b: bboxOf(p.outer) }))
  const onWater = (x: number, y: number) => waterBoxes.some(({ p, b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && polyHas([x, y], p))
  const trees = treeRes.trees.flatMap((t) => {
    if (t.src === 'user') return [t]
    const at = beside([t.x, t.y])
    if (!at || deckAt(decks, t.x, t.y) || onWater(t.x, t.y) || byPit(at[0], at[1])) return []
    return at[0] === t.x && at[1] === t.y ? [t] : [{ ...t, x: at[0], y: at[1] }]
  })
  const treeCounts = { ...treeRes.counts }
  for (const k of Object.keys(treeCounts) as TreeSrc[]) treeCounts[k] = trees.filter((t) => t.src === k).length
  // 도로 방향: 도로중심선(브이월드 + 1:1,000 수치지도) — 횡단보도 줄 방향, 쉘터·가로등이 보는 쪽
  const dirLines = [...centers.map((c) => c.pts), ...(n ? n.centers.flatMap((c) => linesOfGeom(c.geom)) : [])].flatMap((l) => clipLine(l, half + 50))
  const dirs = roadDirs(dirLines)
  const towards = (x: number, y: number, maxD: number) => {
    const r = dirs.near(x, y, maxD)
    if (!r) return null
    const dx = r.foot[0] - x
    const dy = r.foot[1] - y
    const L = Math.hypot(dx, dy)
    // 중심선 바로 위면 방향의 법선 쪽으로
    const toRoad: XY = L > 0.3 ? [dx / L, dy / L] : [-r.dir[1], r.dir[0]]
    return { along: r.dir, toRoad }
  }
  const stops = n
    ? n.stops.flatMap((t) => {
        const xy = ptIn(t.lon, t.lat, lowDecks)
        if (!xy) return []
        const w = towards(xy[0], xy[1], 40)
        return [{ x: xy[0], y: xy[1], name: t.name, use: t.use, along: w?.along ?? ([1, 0] as XY), toRoad: w?.toRoad ?? ([0, 1] as XY) }]
      })
    : []
  const lampAt = (n?.lamps ?? []).flatMap((t) => {
    const xy = ptIn(t.lon, t.lat)
    return xy && pitAt(xy[0], xy[1]) === null ? [xy] : []
  })
  const lamps = aimLamps(lampAt, own, walls.filter((w) => !/제방/.test(w.kind)).map((w) => w.pts), roadAt)
  const cw1000 = n ? clipPolys(n.crosswalks.flatMap((g) => polysOf(g, f)), half) : []
  // 정밀도로지도 횡단보도: 1:1,000 횡단보도와 겹치면 뺌 (같은 것을 두 번 그리지 않게)
  const inPoly = ([x, y]: XY, r: XY[]) => {
    let inside = false
    for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside
    return inside
  }
  const cwHd = d.hd
    ? clipPolys(d.hd.crosswalks.flatMap((g) => polysOf(g, f)), half).filter((p) => {
        const o = p.outer
        const c: XY = [o.reduce((s, q) => s + q[0], 0) / o.length, o.reduce((s, q) => s + q[1], 0) / o.length]
        return !cw1000.some((q) => inPoly(c, q.outer))
      })
    : []
  const crosswalks = minus([...cw1000, ...cwHd], pits.map((c) => cutPoly(c)))
  const zebra = crosswalks.flatMap((cw) => {
    const o = cw.outer
    const c: XY = [o.reduce((s, p) => s + p[0], 0) / o.length, o.reduce((s, p) => s + p[1], 0) / o.length]
    return zebraStripes(cw, dirs.near(c[0], c[1], 30)?.dir ?? null, dm)
  })
  const safeZones = n
    ? n.safety.flatMap((s) => {
        const kind: 'island' | 'painted' | 'school' = /교통섬/.test(s.kind) ? 'island' : /어린이/.test(s.kind) ? 'school' : 'painted'
        return clipPolys(polysOf(s.geom, f), half).map((poly) => ({ poly, kind }))
      })
    : []
  // 적색 포장: 구역 도로 전체가 아니라 횡단보도 앞과 구역 입구만 (schoolPaint.ts). 옆 도엽과 겹쳐 두 번 그려진 구역은 하나로
  const hdOf = (kind: string) => (d.hd?.lanes ?? []).filter((l) => l.kind === kind).flatMap((l) => hdLines([l.geom]))
  const reds = joinStrips(
    minus(
      schoolPaint({
        zones: joinStrips(safeZones.filter((s) => s.kind === 'school').map((s) => s.poly)),
        crosswalks,
        roads: (n?.centers.length ? n.centers : d.roads).flatMap((c) =>
          linesOfGeom(c.geom).flatMap((l) => clipLine(l, half + 50)).map((pts) => ({ pts, width: c.width, lanes: c.lanes, oneway: c.oneway })),
        ),
        stopLines: hdOf('530'),
        middles: hdOf('501'),
        walks,
        paved: pavedAt,
        over: onOver,
        half,
      }),
      crosswalks,
    ),
  )
  const safety: SiteModel['safety'] = [...safeZones.filter((s) => s.kind !== 'school'), ...reds.map((poly) => ({ poly, kind: 'school' as const }))]
  const hatch = minus(safety.filter((s) => s.kind === 'painted').flatMap((s) => hatchStripes(s.poly, dm)), pits.map((c) => cutPoly(c)))

  // ── 정밀도로지도 신호등·표지판·지주·방호시설·과속방지턱 (2026-11-13)
  const hdd = d.hd
  const across = (x: number, y: number): XY => {
    const r = dirs.near(x, y, 40)
    return r ? [-r.dir[1], r.dir[0]] : [1, 0]
  }
  const unitXY = (v: XY): XY => {
    const L = Math.hypot(v[0], v[1]) || 1
    return [v[0] / L, v[1] / L]
  }
  const postXY = new Map<string, XY>()
  if (hdd) for (const p of hdd.posts) postXY.set(p.pid, f([p.lon, p.lat]))
  /** 달린 지주 위치: 지주 자료 → 없으면 저장해 둔 떨어진 거리 */
  const postOf = (postid: string, xy: XY, px: number | null, py: number | null): XY | null =>
    (postid && postXY.get(postid)) || (px !== null && py !== null ? [xy[0] + px, xy[1] + py] : null)
  const poleMap = new Map<string, Pole>()
  /** 지주를 모르는 것 — 다 모은 뒤 가로대에 매닮 (signPoles) */
  const loose: Loose[] = []
  const pole = (key: string, at: XY) => {
    let p = poleMap.get(key)
    if (!p) {
      p = { x: at[0], y: at[1], top: dm.poleH, arms: [], kinds: new Set() }
      poleMap.set(key, p)
    }
    return p
  }
  /** 대지에서 비운 신호등의 지주 */
  const gone = new Set<string>()
  const signals: SiteModel['signals'] = []
  const signs: SiteModel['signs'] = []
  if (hdd) {
    for (const l of hdd.lights) {
      const xy = f([l.lon, l.lat])
      if (!inSquare(xy)) continue
      const hh = l.h !== null && l.h > 1 && l.h < 15 ? l.h : l.vehicle ? 5.8 : 3
      const ps = postOf(l.postid, xy, l.px, l.py)
      if (!beside(ps ?? xy, lowDecks)) {
        gone.add(l.postid)
        continue
      }
      const arm = ps ? Math.hypot(xy[0] - ps[0], xy[1] - ps[1]) : 0
      const axis = ps && arm > 1 ? unitXY([xy[0] - ps[0], xy[1] - ps[1]]) : across(xy[0], xy[1])
      signals.push({ x: xy[0], y: xy[1], h: hh, vehicle: l.vehicle, axis })
      if (!ps) {
        loose.push({ at: xy, low: hh, top: hh + 0.5, bar: hh + 0.25, axis, kind: 'signal' })
        continue
      }
      const pl = pole(l.postid || `light@${xy[0].toFixed(1)},${xy[1].toFixed(1)}`, ps)
      pl.kinds.add('signal')
      pl.top = Math.max(pl.top, hh + 0.5)
      if (arm > 1) pl.arms.push({ to: xy, h: hh + 0.25 })
    }
    for (const s of hdd.signs) {
      const xy = f([s.lon, s.lat])
      if (!inSquare(xy)) continue
      const ph = s.ph !== null && s.ph > 0.2 && s.ph < 3 ? s.ph : s.cat === 4 ? 0.5 : 0.9
      const pw = s.pw !== null && s.pw > 0.2 && s.pw < 6 ? s.pw : 0.9
      const hh = s.h !== null && s.h > 0.5 && s.h < 15 ? s.h : 2.8
      const axis: XY = s.az !== null ? [Math.sin((s.az * Math.PI) / 180), Math.cos((s.az * Math.PI) / 180)] : across(xy[0], xy[1])
      const ps = postOf(s.postid, xy, s.px, s.py)
      if (!beside(ps ?? xy)) continue
      signs.push({ x: xy[0], y: xy[1], h: hh, ph, pw, cat: s.cat, axis })
      if (!ps) {
        loose.push({ at: xy, low: hh, top: hh + ph, bar: hh + ph - 0.1, axis, kind: 'sign' })
        continue
      }
      const pl = pole(s.postid || `sign@${xy[0].toFixed(1)},${xy[1].toFixed(1)}`, ps)
      pl.kinds.add('sign')
      pl.top = Math.max(pl.top, hh + ph)
      if (Math.hypot(xy[0] - ps[0], xy[1] - ps[1]) > 1) pl.arms.push({ to: xy, h: hh + ph - 0.1 })
    }
    // 아무것도 안 달린 지주도 (어림 치수 poleH, 기본 3.5m)
    for (const [pid, xy] of postXY) if (!poleMap.has(pid) && !gone.has(pid) && inSquare(xy) && beside(xy)) pole(pid, xy)
    hangLoose(poleMap, loose, dm.poleH, (x, y) => onRoad(x, y) && !walks.some((q) => polyHas([x, y], q)))
  }
  /** 경계 바로 안쪽에 걸친 신호등·표지판·지주를 경계 밖으로 (머리만 대지 위로 나온 것은 그대로) */
  const shift = <T extends { x: number; y: number }>(q: T, on = decks): T => {
    const [x, y] = beside([q.x, q.y], on) ?? [q.x, q.y]
    return x === q.x && y === q.y ? q : { ...q, x, y }
  }
  const poles = [...poleMap.values()]
    .filter((p) => inSquare([p.x, p.y]))
    .map((p) => ({ ...shift(p), arms: p.arms.map((a) => ({ ...a, to: beside(a.to) ?? a.to })), kinds: [...p.kinds] }))
  /** 위아래 도로를 나누는 옹벽에 붙은 선은 한쪽으로 (벽을 타고 오르내리지 않게) */
  // (교대까지 늘인 옹벽도 — 늘인 만큼은 지도 선에 없음)
  const oneSide = wallSider([...splits, ...runs.filter((w) => w.tied && w.kind !== '교대').flatMap((w) => w.top.slice(1).map((b, i): [XY, XY] => [w.top[i], b]))], zAt)
  /** 찻길을 가로막는 토막을 비움 (fenceGaps.ts) */
  // (다리 자리에서는 밑길만 — 밑길 옆 가드레일이 머리 위 길을 가로지른다고 비우지 않게)
  const openRoad = clearRoads(
    [...(decks.length ? own.flatMap((l) => keepLine(l.pts, 2, (x, y) => !deckAt(decks, x, y)).map((pts) => ({ pts }))) : own), ...lowRuns],
    insideOf(roads),
  )
  const barriers = hdd ? hdd.barriers.flatMap((b) => linesOfGeom(b.geom).flatMap((q) => clipLine(q, half)).flatMap((l) => railPieces(decks, l)).flatMap((q) => (q.deck === undefined ? offSiteRail(q.pts, sitePolys).map((pts) => ({ ...q, pts })) : [q])).flatMap((q) => (q.deck === undefined ? openRoad(q.pts).map((pts) => ({ ...q, pts: oneSide(pts) })) : [q])).map((q) => ({ ...q, central: b.central }))) : []
  const bumps = hdd ? clipPolys(hdd.bumps.flatMap((g) => polysOf(g, f)), half) : []
  const garages = n ? clipPolys(n.garages.flatMap((g) => garageRings(g.geom, f).map((outer) => ({ outer, holes: [] }))), half).filter((p) => !sitePolys.some((s) => polyHas([p.outer.reduce((t, q) => t + q[0], 0) / p.outer.length, p.outer.reduce((t, q) => t + q[1], 0) / p.outer.length], s))) : []
  // 담장·철책: 정밀도로지도 방호시설과 같은 것(0.7m 안)은 한 번만, 내 대지에 딸린 것은 헌 것으로 (siteClear.ts)
  const barrierAt = roadDirs(barriers.map((b) => b.pts))
  const street = (x: number, y: number) => onRoad(x, y) || walks.some((p) => polyHas([x, y], p))
  // 다리 난간과 4m 넘게 나란한(1m 안) 담장은 그 난간 — 상판에 이미 있으므로 또 세우지 않음 (방음벽은 높아서 둠)
  const deckRails = roadDirs(decks.flatMap((dk) => dk.railSegs))
  const byRail = (x: number, y: number) => !!deckRails.near(x, y, 1)
  const offWide = clearWide(own)
  const fences: SiteModel['fences'] = !n
    ? []
    : n.fences.flatMap((w) => {
        const guard = /가드|레일/.test(w.kind) && barriers.length > 0
        return linesOfGeom(w.geom)
          .flatMap((l) => clipLine(l, half))
          .flatMap((l) => (/가드|레일|소음|방음|분리/.test(w.kind) ? [l] : offWide(l)))
          .flatMap((l) => (guard ? keepLine(l, 1, (x, y) => !barrierAt.near(x, y, 0.7)) : [l]))
          .flatMap((l) => (decks.length && !/소음|방음/.test(w.kind) ? dropRuns(l, byRail, 4) : [l]))
          .flatMap((l) => railPieces(decks, l, /소음|방음/.test(w.kind)))
          .flatMap(({ pts, deck }) =>
            (deck === undefined && sitePolys.length
              ? splitAtSite(pts, sitePolys, street).flatMap((q) => (q.old ? [q] : offSiteRail(q.pts, sitePolys).map((l) => ({ pts: l, old: false }))))
              : [{ pts, old: false }]
            ).flatMap((q) => (deck === undefined ? openRoad(q.pts).map((l) => ({ ...q, pts: l })) : [q])).map((q) => ({
              pts: deck === undefined ? oneSide(q.pts) : q.pts,
              kind: w.kind,
              ...(w.material ? { material: w.material } : {}),
              ...(deck === undefined ? {} : { deck }),
              ...(q.old ? { old: true as const } : {}),
            })),
          )
      })
  const { rails, platforms, platformRoofs } = railModel()
  /** 철도 (2026-12-03 사용자 결정: 자갈 둑 + 레일 두 줄, 승강장 + 지붕) */
  function railModel(): Pick<SiteModel, 'rails' | 'platforms' | 'platformRoofs'> {
    if (!n || (!n.rails?.length && !n.platforms?.length)) return { rails: [], platforms: [], platformRoofs: [] }
    // 철교(A007 종류 '철교') 위는 상판 윗면 — 고가차도 밑을 지나는 선로가 고가 위로 오르지 않게 철교만
    const railDecks = decks.filter((dk) => /철/.test(dk.sub))
    const deckOf = (x: number, y: number): Deck | null => {
      for (const dk of railDecks) {
        const [a, b, c, e] = dk.bbox
        if (x < a || x > c || y < b || y > e) continue
        if (dk.polys.some((q) => polyHas([x, y], q))) return dk
      }
      return null
    }
    // 레일 두 줄로 그린 선로는 한 줄로 (2026-12-04 사용자 지적: 선로 하나가 둘로 — 1:1,000·일부 1:5,000 도엽은 A015를 레일마다 1.5m 간격 두 줄로 그림)
    const lines0 = n.rails.flatMap((r) =>
      linesOfGeom(r.geom)
        .flatMap((l) => clipLine(l, half))
        .flatMap((l) => offSiteLines([l], sitePolys))
        .map((pts) => ({ pts: densify(pts, 2, false), kind: r.kind, name: r.lines.join('·') }))
        .filter((r) => r.pts.length >= 2),
    )
    // 레일 두 줄은 한 줄로, 끝끼리 이어지는 토막은 한 줄로 (토막 이음매에 구멍이 나지 않게)
    const rails: ModelRail[] = joinRailPieces(mergeRailPairs(lines0))
        .map(({ pts: d, kind, name }) => {
          const dks = d.map(([x, y]) => deckOf(x, y))
          const dz = dks.map((dk, i) => (dk ? dk.zTop(d[i][0], d[i][1]) : null))
          // 철교 위 자갈 둑은 상판 폭(난간 안쪽 30cm씩)보다 넓지 않게 — 한 선로 철교는 약 4m라 5m 둑이 난간 밖으로 나왔음
          const bw = dks.map((dk) => (dk ? Math.max(RAIL_GAUGE + 0.6, Math.min(dm.railBedW, 2 * dk.W - 0.6)) : dm.railBedW))
          const raw = d.map(([x, y], i) => dz[i] ?? zAt(x, y))
          // 땅 위 구간은 앞뒤 8점(약 16m) 평균 — 등고선 사이 땅의 울퉁불퉁함을 고름 (선로 기울기는 완만)
          const z = raw.map((v, i) => {
            if (dz[i] !== null) return v
            let sum = 0
            let k = 0
            for (let j = Math.max(0, i - 8); j <= Math.min(raw.length - 1, i + 8); j++) {
              sum += raw[j]
              k++
            }
            return sum / k
          })
          return { pts: d, z, zg: raw.map((v, i) => (dz[i] !== null ? v : zAt(d[i][0], d[i][1]))), bw, onDeck: dks.map((dk) => !!dk), kind, name } as ModelRail
        })
    railNeighbors(rails)
    const lift = dm.railBedH + RAIL_HEAD
    /** 가까운 선로(25m 안)의 바닥 높이 */
    const railZ = (x: number, y: number): number | null => {
      let best = 25 * 25
      let z: number | null = null
      for (const r of rails)
        for (let i = 0; i < r.pts.length; i++) {
          const dd = (r.pts[i][0] - x) ** 2 + (r.pts[i][1] - y) ** 2
          if (dd < best) {
            best = dd
            z = r.z[i]
          }
        }
      return z
    }
    const mid = (p: Poly): XY => [p.outer.reduce((s, q) => s + q[0], 0) / p.outer.length, p.outer.reduce((s, q) => s + q[1], 0) / p.outer.length]
    const platforms = n.platforms
      .filter((p) => !p.roof)
      .flatMap((p) => offSiteFaces(clipPolys(polysOf(p.geom, f), half), sitePolys).map((poly) => ({ poly, name: p.name })))
      .map(({ poly, name }) => {
        const [cx, cy] = mid(poly)
        const top = (railZ(cx, cy) ?? zAt(cx, cy)) + lift + dm.platformH
        const ground = Math.min(...poly.outer.map(([x, y]) => zAt(x, y))) - 0.2
        return { poly, name, top, bottom: Math.min(ground, top - 0.3) }
      })
    const platformRoofs = n.platforms
      .filter((p) => p.roof)
      .flatMap((p) => offSiteFaces(clipPolys(polysOf(p.geom, f), half), sitePolys).map((poly) => ({ poly, name: p.name })))
      .map(({ poly, name }) => {
        const c = mid(poly)
        // 밑 승강장: 지붕 가운데를 품은 것, 없으면 30m 안 가장 가까운 것
        let host = platforms.find((q) => polyHas(c, q.poly)) ?? null
        if (!host) {
          let best = 30
          for (const q of platforms) {
            const m2 = mid(q.poly)
            const dd = Math.hypot(m2[0] - c[0], m2[1] - c[1])
            if (dd < best) {
              best = dd
              host = q
            }
          }
        }
        const base = host?.top ?? (railZ(c[0], c[1]) ?? zAt(c[0], c[1])) + lift + dm.platformH
        const bottom = base + dm.platformRoofH
        return { poly, name, bottom, top: bottom + ROOF_THICK }
      })
    return { rails, platforms, platformRoofs }
  }
  const h = d.hd
  const lanes = h ? h.lanes.flatMap((l) => linesOfGeom(l.geom).flatMap((q) => clipLine(q, half)).map((pts) => ({ pts: oneSide(pts), color: l.color, dashed: l.dashed, double: l.double }))) : []
  const arrows: Poly[] = []
  const yellowMarks: Poly[] = []
  const plainMarks: Poly[] = []
  if (h)
    for (const g of h.glyphs)
      for (const p of clipPolys(polysOf(g.geom, f), half)) {
        const gl = markGlyph(p, g.kind, g.az)
        if (!gl) plainMarks.push(p)
        else {
          arrows.push(...gl.white)
          yellowMarks.push(...gl.yellow)
        }
      }
  const marks = h ? [...clipPolys(h.marks.flatMap((g) => polysOf(g, f)), half), ...plainMarks] : []
  let hdPaths = h ? clipPolys(h.paths.flatMap((g) => polysOf(g, f)), half) : []
  const curbs = h ? h.borders.flatMap((g) => linesOfGeom(g).flatMap((q) => clipLine(q, half))).map(oneSide) : []

  // ── 상판 위 도로 면·인도를 따로 (상판 높이로 얹음 — 한 면에 섞으면 삼각형이 상판에서 땅으로 비스듬히 걸침)
  // 도로 면마다 겹치는 상판을 한 번에 빼고(차), 상판마다 겹친 조각을 따로 (2026-11-16: 상판마다 되풀이해 빼면 1,500m 범위에서 117초 걸렸음)
  const splitOnDecks = (polys: Poly[], over = decks): { ground: Poly[]; on: { poly: Poly; deck: Deck }[] } => {
    if (!over.length) return { ground: polys, on: [] }
    const deckPolys = over.flatMap((dk) => dk.polys.map((p) => ({ p, dk, b: bboxOf(p.outer) })))
    const ground: Poly[] = []
    const on: { poly: Poly; deck: Deck }[] = []
    for (const poly of polys) {
      const [a, b, c, e] = bboxOf(poly.outer)
      const hits = deckPolys.filter(({ b: [a2, b2, c2, e2] }) => !(c2 < a || a2 > c || e2 < b || b2 > e))
      if (!hits.length) {
        ground.push(poly)
        continue
      }
      try {
        const cut = sturdy((t) => {
          const tp = t(poly)
          const cutter = hits.length === 1 ? t(hits[0].p) : union(featureCollection(hits.map((h) => t(h.p))))
          if (!cutter) return null
          const left = difference(featureCollection([tp, cutter]))
          const parts = hits.flatMap((h) => {
            // 큰 도로 면은 상판 둘레 사각형만 먼저 잘라 겹침 계산 (빠르게)
            const local = bboxClip(tp, [h.b[0] - 2, h.b[1] - 2, h.b[2] + 2, h.b[3] + 2])
            const part = intersect(featureCollection([local as ReturnType<typeof toTurf>, t(h.p)]))
            return part ? fromGeom(part.geometry).filter((q) => Math.abs(ringArea(q.outer)) > 0.5).map((q) => ({ poly: q, deck: h.dk })) : []
          })
          return { left: left ? fromGeom(left.geometry) : [], parts }
        })
        if (!cut) {
          ground.push(poly)
          continue
        }
        ground.push(...cut.left)
        on.push(...cut.parts)
      } catch {
        ground.push(poly)
      }
    }
    return { ground, on }
  }
  // 다리 밑길의 면은 땅에 그대로 (중심선으로 못 가린 것도, 다리 밖 땅이 상판보다 2.5m 넘게 낮으면 밑길)
  const bridges = decks.filter((dk) => dk.kind === 'bridge')
  const below = (p: Poly, drop: number) => bridges.some((dk) => exitsBelow(p, dk, exitZ(dk), drop))
  // 자료가 다리 위·아래 길을 한 면으로 그린 것(무진교)은 상판을 반 넘게 덮으므로 상판 위 도로로 둠
  const lowRoads = roads.filter((p) => {
    if (underSet.has(p)) return true
    const low = bridges.filter((dk) => exitsBelow(p, dk, exitZ(dk), 2.5) && covers(p, dk) < 0.5)
    if (!low.length) return false
    const most = Math.max(...low.map((dk) => covers(p, dk) * areaOf(dk.polys)))
    return !bridges.some((dk) => !low.includes(dk) && areaOf(dk.polys) > most * 3 && covers(p, dk) > 0.5)
  })
  const lowSet = new Set(lowRoads)
  const rs = splitOnDecks(roads.filter((p) => !lowSet.has(p)))
  const ls = splitOnDecks([...lowRoads, ...underExtra], decks.filter((dk) => dk.kind === 'overpass'))
  let roadsGround = [...rs.ground, ...ls.ground]
  const roadsOnDeck = [...rs.on, ...ls.on]
  // 도로교인데 다리 위 도로 면이 안 그려진 도엽(순천 남순천IC교): 상판 윗면을 도로로
  for (const dk of bridges) {
    if (!/도로교/.test(dk.sub)) continue
    const mine = roadsOnDeck.filter((o) => o.deck === dk)
    if (areaOf(mine.map((o) => o.poly)) > areaOf(dk.polys) * 0.5) continue
    roadsOnDeck.push(...minus(dk.polys, mine.map((o) => o.poly)).map((poly) => ({ poly, deck: dk })))
  }
  // 고가차도 위에는 인도가 없음 — 고가 자리의 인도는 밑 길의 것이라 땅에 그대로 (2026-12-22, 예전엔 고가 위에 얹혔음)
  const lowWalkSet = new Set(walks.filter((p) => below(p, 1.5)))
  const ws = splitOnDecks(
    walks.filter((p) => !lowWalkSet.has(p)),
    bridges,
  )
  // 다리 위 인도와 밑길 인도가 지도에서 한 면으로 이어진 것: 다리마다 잘라, 옆 변을 따라가는 조각은 다리 위에 (무진교 — 통째로 밑으로 내려가 다리에 인도가 없었음)
  const lowWalks = [...lowWalkSet].flatMap((p) => {
    const up = splitOnDecks([p], bridges).on.flatMap((o) => {
      if (walksBeneath(o.poly, o.deck)) return []
      // (밑길 인도가 다리 위 인도에 붙어 있으면 가장자리 폭만)
      const edge = (q: Poly, w: number) => (o.deck.W > w ? minus([q], o.deck.polys.map((r) => insetPoly(r, w))) : [q]).filter((r) => alongSide(r, o.deck))
      return edge(o.poly, SIDEWALK)
        .flatMap((q) => {
          // 그 인도의 폭 (넓이 ÷ 길이) — 붙은 토막까지 잘라 냄
          const t = q.outer.map(([x, y]) => x * o.deck.u[0] + y * o.deck.u[1])
          return edge(q, Math.min(SIDEWALK, (areaOf([q]) / (Math.max(...t) - Math.min(...t))) * 1.15 + 0.3))
        })
        .map((poly) => ({ poly, deck: o.deck }))
    })
    if (!up.length) return [p]
    ws.on.push(...up)
    return minus([p], up.map((o) => o.poly))
  })
  // 밑길을 따라가며 상판을 가로지르는 조각은 밑길의 인도 → 땅에
  const sunk = ws.on.filter((o) => walksBeneath(o.poly, o.deck))
  ws.on = ws.on.filter((o) => !sunk.includes(o))
  // 상판 밖으로 몇 cm 삐져나온 인도가 다리 밑 비탈로 떨어지지 않게
  const trim = deckTrim(ws.ground, ws.on.length ? bridges.flatMap((dk) => dk.railSegs) : [])
  // (변이 거의 겹친 채 따로 두면 면 빼기가 몇 분씩 걸림 → 바닥 인도와 한 면으로)
  const round = (p: Poly): Poly => ({ outer: p.outer.map(([x, y]): XY => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]), holes: p.holes })
  const flatWalks = [...minus(ws.ground, trim.outer), ...lowWalks, ...walksLow]
  let walksGround = sunk.length ? weave(flatWalks, sunk.map((o) => round(o.poly))) : flatWalks
  const walksOnDeck = ws.on.flatMap((o) => minus([o.poly], trim.inner).map((poly) => ({ poly, deck: o.deck })))
  // 다리 밑의 횡단보도·교통섬·보도 면은 통째로 땅에 (belowAtFn이 봄 — 면 가장자리까지 들게 15cm 넓힘)
  const islands = safety.filter((q) => q.kind === 'island').map((q) => q.poly)
  const lowFaces = [...crosswalks, ...islands].filter((p) => below(p, 1.5)).map((p) => insetPoly(p, -0.15))
  // 정밀도로지도 보도 면: 인도·교통섬과 겹치는 자리는 뺌 (한 자리에 면 하나 — 교통섬이 얼룩졌음). 상판에 걸친 것은 상판 가장자리에서 나눠
  // 위는 다리 위 인도로, 밖은 땅에 두되 상판 밖으로 조금 삐져나온 것은 버림 (상판에서 밑길까지 천처럼 늘어졌음, 2026-12-23 제2광천교)
  const onSpan = (p: Poly) => bridges.reduce((s, dk) => s + insideShare(p, dk.polys), 0)
  const pathsLow = hdPaths.filter((p) => below(p, 1.5) && onSpan(p) < 0.5)
  const hs = splitOnDecks(
    hdPaths.filter((p) => !pathsLow.includes(p)),
    bridges,
  )
  walksOnDeck.push(
    ...hs.on.flatMap((o) =>
      minus([o.poly], [...walksOnDeck.filter((w) => w.deck === o.deck).map((w) => w.poly), ...islands, ...trim.inner]).map((poly) => ({ poly, deck: o.deck })),
    ),
  )
  const pathCuts = [...walksGround, ...islands]
  const pathsUnder = minus(pathsLow, pathCuts).filter((p) => insideShare(p, bridges.flatMap((dk) => dk.polys)) > 0.5 || !hangsOff(p, bridges, zAt))
  lowFaces.push(...pathsUnder.map((p) => insetPoly(p, -0.15)))
  hdPaths = [...minus(hs.ground, pathCuts).filter((p) => !hangsOff(p, bridges, zAt)), ...pathsUnder]

  // 석축·옹벽 벽면과 제방 비탈 위로 삐져나온 도로·인도 가장자리는 잘라 냄 (벽을 타고 흘러내리지 않게)
  const inPaved = (() => {
    const all = [...roadsGround, ...walksGround].map((p) => ({ p, b: bboxOf(p.outer) }))
    return (x: number, y: number) => all.some(({ p, b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && polyHas([x, y], p))
  })()
  const overs = runs.flatMap((w) => bandPoly(w).filter((r) => [0, 1, 2, 3].some((k) => inPaved((r[k][0] * 3 + r[(k + 2) % 4][0]) / 4, (r[k][1] * 3 + r[(k + 2) % 4][1]) / 4))))
  if (overs.length) {
    const cutters = joinBands(overs)
    roadsGround = minus(roadsGround, cutters)
    walksGround = minus(walksGround, cutters)
  }
  // 지하차도 바닥은 그 안의 도로 하나로 (벽 두께만큼 안쪽), 위 도로·인도는 옹벽 바깥까지
  if (pits.length) {
    const all = pits.map((c) => cutPoly(c))
    roadsGround = [...minus(roadsGround, all), ...pits.map((c) => cutPoly(c, SIDE + 0.03))]
    walksGround = minus(walksGround, all)
    // 옹벽 위 낮은 콘크리트 난간
    for (const w of pitRuns) for (const pts of keepRuns(w.top.map((p, i): XY => [p[0] + w.up[i][0] * 0.2, p[1] + w.up[i][1] * 0.2]), (i) => w.hi[i] - w.lo[i] > 0.6)) fences.push({ pts, kind: '난간 (지하차도)', material: '콘크리트' })
  }
  const siteRings = flat ? sitePolys.flatMap((p) => [p.outer, ...p.holes]) : []
  /** 지도의 옹벽 선이 다리와 길이 만나는 이음매를 가로지르는 자리 (한쪽은 상판, 한쪽은 같은 높이의 길) — 윗머리가 길 위 턱으로 보임 (2026-12-27 무진교 동쪽 끝) */
  const spansNow = decks.filter((dk) => dk.kind === 'bridge')
  const onSeam = (x: number, y: number, w: WallRun): boolean => {
    let [best, up]: [number, XY | null] = [2, null]
    for (let i = 1; i < w.top.length; i++) {
      const d = segDist(x, y, w.top[i - 1], w.top[i])
      if (d < best) [best, up] = [d, w.up[i]]
    }
    if (!up) return false
    const [ux, uy] = up as XY
    if (![1, 2, 3].some((d) => inPaved(x + ux * d, y + uy * d))) return false
    return [0.5, 1.5, 3].some((d) => {
      const dk = deckAt(spansNow, x - ux * d, y - uy * d)
      return !!dk && Math.abs(dk.zTop(x, y) - zAt(x + ux * 1.5, y + uy * 1.5)) < 1.2
    })
  }
  const wallBodies: WallFace[] = runs
    .map((w, i) => ({
      kind: w.kind,
      sort: w.sort,
      h: w.h,
      tris: faceOf[i],
      ...(w.sort === 'stone' ? { uv: faceUv(w, faceOf[i]) } : {}),
      // (교대 위에는 상판이 얹히므로 윗머리 없음)
      cap: w.kind === '교대' ? [] : copingTris(splitRunAt(w, siteRings), (x, y) => !inFlat(x, y) && !onSeam(x, y, w) && !stepCells?.has(Math.floor((terrain!.y0 - y) / terrain!.cell) * terrain!.cols + Math.floor((x - terrain!.x0) / terrain!.cell)), inPaved),
    }))
    .filter((w) => w.tris.length)
  // 지하차도 어귀
  for (const { hole, beam, name } of pitMouths) wallBodies.push({ kind: `지하차도 입구${name ? ` (${name})` : ''}`, sort: 'concrete', h: null, tris: beam, cap: [], hole })
  // 터널 입구
  for (const p of portals) {
    const z = portalFloor(p, zAt)
    if (!Number.isFinite(z) || inFlat(p.x, p.y)) continue
    const { body, hole } = portalMesh(p, z)
    wallBodies.push({ kind: `터널 입구${p.name ? ` (${p.name})` : ''}`, sort: 'concrete', h: null, tris: body, cap: [], hole })
  }

  // 고가가 내 대지 위로 지나가면 그 밑의 도로 면도 비움
  for (const dk of decks) {
    if (dk.kind !== 'overpass' || !dk.polys.some((p) => insideShare(p, sitePolys) > 0)) continue
    dk.foot = offSiteFaces(dk.polys, sitePolys)
    dk.skirt = offSiteFaces(dk.skirt ?? [], sitePolys)
  }
  // 적색 포장 밑의 도로는 도려냄 — 두 면이 겹치면 회색 조각이 비침 (groundCover.roadFaces)
  if (reds.length)
    for (const dk of decks) if (dk.kind === 'overpass') dk.plain = { polys: minus(dk.foot ?? dk.polys, reds, true), skirt: minus(dk.skirt ?? [], reds, true) }
  // 땅을 덮는 면은 한 자리에 하나만 (groundCover.ts)
  const paved = [...roadsGround, ...walksGround]
  // 석축·옹벽 벽면에는 잔디·둔치·산책로를 얹지 않음
  const bare = joinBands(runs.filter((w) => w.sort !== 'levee').flatMap(bandPoly))
  const trailsGround = minus(trails, [...paved, ...bare])
  // 다리가 도로로 이어지는 변의 안쪽 3m: 땅이 상판에 거의 닿아 잔디가 상판 위로 비쳤음
  const landings = decks
    .filter((dk) => dk.kind === 'bridge')
    .flatMap((dk) => dk.polys)
    .flatMap(({ outer }) =>
      outer.flatMap((a, i) => {
        const b = outer[(i + 1) % outer.length]
        const L = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (L < 0.5) return []
        // 반시계 고리의 안쪽 = 왼쪽
        const v: XY = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]
        const k = Math.ceil(L / 4)
        const at = (t: number, d: number): XY => [a[0] + ((b[0] - a[0]) * t) / k + v[0] * d, a[1] + ((b[1] - a[1]) * t) / k + v[1] * d]
        return Array.from({ length: k }, (_, t) => t).flatMap((t) => (onRoad(...at(t + 0.5, -1)) ? [{ outer: [at(t, 0), at(t + 1, 0), at(t + 1, 3), at(t, 3)], holes: [] }] : []))
      }),
    )
  const covered0 = [...paved, ...bare, ...trailsGround, ...landings]
  for (const kind of ['levee', undefined, 'berm'] as const) {
    const mine = banks.filter((b) => b.kind === kind)
    for (const b of mine) b.polys = minus(b.polys, covered0)
    covered0.push(...mine.flatMap((b) => b.polys))
  }
  covered0.push(...rivers.flatMap((r) => r.polys))
  for (const p of parks) p.polys = minus(p.polys, covered0)

  const spots = n
    ? n.spots
        .map((s) => {
          const [x, y] = f([s.lon, s.lat])
          return { x, y, z: s.z - z0, level: s.z }
        })
        .filter((s) => inSquare([s.x, s.y]) && !moved(s.x, s.y))
    : []
  /** 잰 점 (평평하게 한 대지에서는 대지 밖 높이만) */
  const measured: SiteModel['spots'] = !fit || !surveyIn
    ? []
    : surveyIn.pts.flatMap((q) => {
        const [x, y] = SX(q)
        const at = (z: number) => ({ x, y, z: z - z0, level: z, own: true })
        return inSquare([x, y]) ? [...(flat && ownPts.includes(q) ? [] : [at(q.z)]), ...(q.out !== null ? [at(q.out)] : [])] : []
      })
  /** 잰 값과 모형 땅의 차이 */
  const surveyInfo: SiteModel['surveyInfo'] = !fit || !surveyIn
    ? null
    : {
        n: surveyIn.pts.length,
        steps: surveyIn.pts.filter((q) => q.out !== null).length,
        left: Math.max(
          ...surveyIn.pts.map((q, i) => {
            const [x, y] = SX(q)
            if (!inSquare([x, y]) || (flat && ownPts.includes(q))) return 0
            // 단이 선 경계의 점은 안·밖 두 면에서 잰 차이, 나머지는 다 만든 땅에서 바로
            const stepped = !!layers && onRing(surveyIn.rings, q.x, q.y) && (q.out !== null || wallBeside(surveyIn.walls, q.x, q.y))
            return stepped ? fit.left[i] : Math.abs(zAt(x, y) + z0 - q.z)
          }),
        ),
      }

  const design = d.scenario
    ? {
        name: d.scenario.name,
        positions: d.scenario.mesh.positions,
        indices: d.scenario.mesh.indices,
        foot: d.buildings.filter((b) => b.src === 'design').flatMap((b) => polysOf(b.geom, f).map((p) => p.outer)),
      }
    : null

  // 건축 가능 영역: 계산은 대지 중심 원점 평면(경위도 비례) m → 경위도 → 모형 좌표(EPSG:5179 − 대지 중심)
  const lp = localProj(lon, lat)
  const envelope = opts.envelope
    ? {
        note: opts.envelope.note,
        slabs: opts.envelope.slabs.map((s) => {
          const P = s.positions
          const out = new Array<number>(P.length)
          for (let i = 0; i < P.length; i += 3) {
            const [x, y] = f(toLonLat(lp, [P[i], P[i + 1]]))
            out[i] = x
            out[i + 1] = y
            out[i + 2] = P[i + 2]
          }
          return { bottom: s.bottom, top: s.top, positions: out, indices: s.indices }
        }),
      }
    : null

  // ── 빈 대지 (siteClear.ts): 땅에 깔린 것을 대지 경계에서 자름. 대지 위로 지나가는 다리·고가가 있으면 상판 위에 그려지는 것은 두고
  // 그 밑 땅의 것은 비움 — 어디에 그려지는지는 그릴 때와 같은 함수로 가름 (2026-12-24 무진교: 다리 밑 대지에 옛 차선이 남았음)
  type ZFn = (x: number, y: number) => number
  const passing = sitePolys.length ? decks.filter(({ bbox: b }) => sitePolys.map((p) => bboxOf(p.outer)).some((q) => q[0] <= b[2] && q[2] >= b[0] && q[1] <= b[3] && q[3] >= b[1])) : []
  const lowZ = belowAtFn(decks, zAt, lowFaces)
  const bareSite = (on: Deck[]) => minus(sitePolys, on.flatMap((dk) => dk.polys), true)
  const [siteBelow, siteOpen] = passing.length ? [bareSite(passing.filter((dk) => dk.kind === 'bridge')), bareSite(passing)] : [sitePolys, sitePolys]
  /** 그려지는 높이가 땅이면 대지 전부, 다리에만 얹히면 다리 밖, 도로 높이면 상판 밖을 비움 */
  const clearRoad = <T,>(items: T[], z: (q: T) => ZFn, cut: (q: T[], site: Poly[]) => T[]): T[] => {
    if (!passing.length) return cut(items, sitePolys)
    const at = items.map(z)
    return [
      ...cut(items.filter((_, i) => at[i] === zAt), sitePolys),
      ...cut(items.filter((_, i) => at[i] === lowZ), siteBelow),
      ...cut(items.filter((_, i) => at[i] !== zAt && at[i] !== lowZ), siteOpen),
    ]
  }
  const pieces = (q: Poly[], site: Poly[]) => offSiteFaces(q, site, true)
  const midOf = (p: Poly): XY => [p.outer.reduce((s, q) => s + q[0], 0) / p.outer.length, p.outer.reduce((s, q) => s + q[1], 0) / p.outer.length]
  const onLow = (p: Poly) => (lowFaces.some((q) => polyHas(midOf(p), q)) ? zAt : lowZ)
  const onPiece = (p: Poly) => (deckAt(decks, ...midOf(p)) ? roadAt : zAt)
  const onMark = (p: Poly) => markZ(decks, p, roadAt, lowZ, zAt)
  const onLine = (pts: XY[]) => lineZ(decks, pts, roadAt, lowZ, zAt)

  return {
    origin: { lon, lat, x5179: X0, y5179: Y0, x5186, y5186, elev, trueNorthDeg },
    half,
    design,
    envelope,
    terrain,
    siteGround,
    terrainSource: grid?.source ?? null,
    ...(grid?.bare ? { terrainBare: true } : {}),
    terrainVersion: grid?.version ?? null,
    contourStep: step,
    contours: lines,
    site: polysOf(d.boundary, f),
    buildings,
    parcels,
    // 빈 대지: 길·인도·공원·노면 표시는 대지 경계에서 잘라 안쪽을 비움 (siteClear.ts)
    roads: offSiteFaces(roadsGround, sitePolys),
    ...(reds.length ? { roadsPlain: offSiteFaces(minus(roadsGround, reds, true), sitePolys, true) } : {}),
    roadSource,
    roadCenters: clearRoad(roadCenters, (l) => onLine(l.pts), offSiteLines),
    parks: parks.map((p) => ({ ...p, polys: offSiteFaces(p.polys, sitePolys) })).filter((p) => p.polys.length),
    rivers,
    banks: areasSplit(banks.map((b) => ({ ...b, polys: offSiteFaces(b.polys, sitePolys) })).filter((b) => b.polys.length)),
    trails: offSiteFaces(trailsGround, sitePolys),
    wallFaces: wallBodies,
    decks,
    roadsOnDeck: reds.length ? roadsOnDeck.map((o) => (o.deck.kind === 'bridge' ? { ...o, plain: minus([o.poly], reds, true) } : o)) : roadsOnDeck,
    walksOnDeck,
    shapeInfo: shaped?.stats ?? null,
    walks: offSiteFaces(walksGround, sitePolys),
    minor: splitSite(minor),
    // 평평하게 하면 대지 안 벽면은 없어지므로 그 지도 선도
    walls: offSite(walls),
    cutfill: offSite(cutfill),
    mapContours: offSite(mapContours),
    spots: [...(flat ? spots.filter((s) => !sitePolys.some((p) => polyHas([s.x, s.y], p))) : spots), ...measured],
    surveyInfo,
    mapYear: n?.year ?? null,
    map1000: !!n?.sheets.some((sh) => sh.scale === 1000),
    trees,
    treeInfo: { mix: treeRes.mix.name, local: treeRes.mix.local, counts: treeCounts, capped: treeRes.capped },
    stops,
    lamps,
    crosswalks: clearRoad(crosswalks, onLow, (q, site) => offSiteFaces(q, site)),
    zebra: clearRoad(zebra, onLow, pieces),
    safety: clearRoad(
      safety,
      (s) => (s.kind === 'painted' ? onPiece : onLow)(s.poly),
      (q, site) => q.flatMap((s) => pieces([s.poly], site).map((poly) => ({ ...s, poly }))),
    ),
    hatch: clearRoad(hatch, onPiece, pieces),
    signals: signals.map((q) => shift(q, lowDecks)),
    signs: signs.map((q) => shift(q)),
    poles,
    barriers,
    bumps: pieces(bumps, siteOpen),
    garages,
    fences,
    rails,
    platforms,
    platformRoofs,
    railTies: true,
    lanes: clearRoad(lanes, (l) => onLine(l.pts), offSiteLines),
    marks: clearRoad(marks, onMark, pieces),
    arrows: clearRoad(arrows, onMark, pieces),
    yellowMarks: clearRoad(yellowMarks, onPiece, pieces),
    hdPaths: offSiteFaces(hdPaths, sitePolys),
    curbs: clearRoad(curbs, (l) => lineZ(decks, l, roadAt, roadAt, zAt), offSiteLines),
    zAt,
    roadAt,
    waterAt,
    samp: { ground, water: shaped?.water ?? null, z0, decks, ...(lowFaces.length ? { low: lowFaces } : {}) },
    riverDepth,
    dims: dm,
  }
}

/** 원점·자료 설명 (3dm 문서 문자열·DXF 정보 글자에 함께 씀) */
export function modelNotes(m: SiteModel, meta: { title: string; address: string; collected: string }): [string, string][] {
  const f = (n: number, d = 2) => n.toFixed(d)
  return [
    ['프로젝트', meta.title],
    ['대지', meta.address],
    ['원점', '대지 중심 (x 동쪽, y 북쪽 = EPSG:5179 격자 북, 단위 m)'],
    ['원점 EPSG:5179 (UTM-K)', `X ${f(m.origin.x5179)} / Y ${f(m.origin.y5179)}`],
    ['원점 EPSG:5186 (중부원점)', `X ${f(m.origin.x5186)} / Y ${f(m.origin.y5186)}`],
    ['원점 경위도 (WGS84)', `${f(m.origin.lon, 7)}, ${f(m.origin.lat, 7)}`],
    ['진북', `모형 +y에서 ${m.origin.trueNorthDeg >= 0 ? '시계' : '반시계'} 방향으로 ${f(Math.abs(m.origin.trueNorthDeg), 2)}°`],
    ['높이 0', m.siteGround?.flat && m.origin.elev !== null ? `평평하게 고른 대지 바닥 = 주변 땅과 맞닿은 경계에서 가장 낮은 곳 (해발 약 ${f(m.origin.elev, 1)}m, 지형 격자 추정)` : m.origin.elev !== null ? `대지 중심 지면 (해발 약 ${f(m.origin.elev, 1)}m, 지형 격자 추정)` : '대지 중심 지면 (지형 자료 없음)'],
    [
      '지형',
      m.terrainSource === 'map'
        ? `국토지리정보원 ${m.map1000 ? '1:1,000·1:5,000' : '1:5,000'} 수치지도${m.mapYear ? `(${m.mapYear}년)` : ''} 등고선·표고점 삼각망 2m + 옹벽·석축 높이 단차(대지 주변), 그 밖은 10m 격자. 이 파일의 지형 면은 ${m.terrain?.cell ?? '-'}m 칸. 등고선 사이 1m 안팎은 정확하지 않음`
        : m.terrainSource === 'ngii'
          ? `국토지리정보원 연속수치지형도 등고선·표고점 → 10m 격자${m.terrainVersion ? ` (${m.terrainVersion})` : ''}. 1m 안팎 높낮이는 정확하지 않음`
          : m.terrainSource === 'terrarium' || m.terrainSource === 'mapterhorn'
            ? `${terrainSourceLabel(m.terrainSource, null, m.terrainBare)} — ${terrainSourceNote(m.terrainSource, m.terrainBare)}`
            : '없음 (평면)',
    ],
    ...(m.surveyInfo
      ? ([
          [
            '실측 높이',
            `직접 잰 ${m.surveyInfo.n}곳에 땅을 맞춤 (모형 땅과의 차이 ${m.surveyInfo.left < 0.01 ? '1cm 미만' : `최대 ${f(m.surveyInfo.left, 2)}m`})${m.surveyInfo.steps ? ` · 바깥 높이를 따로 잰 ${m.surveyInfo.steps}곳은 대지 경계에서 수직 단차` : ''}. 이웃한 두 모서리 사이는 직선, 안 잰 곳은 지도 그대로(잰 곳에서 20m에 걸쳐 이음)`,
          ],
        ] as [string, string][])
      : []),
    ['등고선', `${m.contourStep}m 간격, 굵은 선(계곡선) ${m.contourStep * 5}m 간격 — 10m 격자에서 다시 그린 선`],
    [
      '건물',
      `${m.mapYear !== null || m.minor.length ? '국토지리정보원 수치지도(올린 도엽 안, 층수 포함) + ' : ''}브이월드 GIS건물통합정보 + 도로명주소 건물. 높이 = 실측 높이가 있으면 그 값, 없으면 용도별 식 a + 층고 × 층수(단독 2.4+2.4n · 공동주택 1.1+2.8n · 근생·업무 약 3.1~3.4n · 공장·창고 5n 등, 층당 2.5~8m, 어림 치수에서 고친 층고는 그 값 — 발자국 평균 지면 기준), 층수 모르는 건물은 발자국만, 지하만 있는 시설은 뺌${m.minor.length ? ', 무벽건물·가건물은 따로' : ''}`,
    ],
    [
      '도로',
      m.roadSource === 'map'
        ? '국토지리정보원 수치지도 도로경계 면(인도 포함)을 합친 면, 인도는 따로'
        : m.roadSource === 'mixed'
          ? '올린 수치지도 도엽 안은 도로경계 면, 그 밖은 도로중심선을 폭만큼 넓혀 합친 면'
          : '국토지리정보원 도로중심선을 도로 폭(rvwd)만큼 넓혀 합친 면 (폭 없는 길은 4m로 봄)',
    ],
    ['필지·공원·하천', '연속지적도, 도시계획(공원·녹지·광장), 하천망 — 참고용이며 법적 효력 없음'],
    [
      '도로 높이',
      m.shapeInfo?.roadCells
        ? `도로 면 안 높이를 약 18m 범위로 평균해 매끈하게 고르고 도로 밖 4m는 원래 땅으로 이음${m.shapeInfo.hdCells ? ` — 정밀도로지도 노면 실측 높이 ${m.shapeInfo.hdCells}칸을 기준점으로(지형과 높이 기준 차이 ${f(m.shapeInfo.hdOffset ?? 0, 2)}m를 뺌)` : ''}`
        : '지형 그대로',
    ],
    ...(m.shapeInfo?.pads || m.shapeInfo?.padsSkipped
      ? ([
          [
            '건물 자리',
            `수치지도 등고선은 건물에서 끊겨 건물 밑 땅이 비탈로 메워져 있어, 발자국 둘레 땅의 가운뎃값으로 평평하게 고름(${m.shapeInfo.pads}동, 밖 3m는 원래 땅으로 이음)${m.shapeInfo.padsSkipped ? ` — 둘레 땅 높이 차가 1.5m 넘는 ${m.shapeInfo.padsSkipped}동은 반지하·단진 건물로 보고 비탈 그대로` : ''}. 도판·분석 지형은 그대로`,
          ],
        ] as [string, string][])
      : []),
    [
      '하천',
      `물 면 ${m.rivers.length}곳 — 수치지도에 하천 바닥 높이가 없어 물 높이는 어림: ${m.riverDepth > 0 ? `물가 땅과 '둑 마루 평균 - 깊이(물 폭 10m ${f(2.1 * m.riverDepth, 1)}m ~ 50m 이상 ${f(4.5 * m.riverDepth, 1)}m, 깊이 강조 ${Math.round(m.riverDepth * 100)}%)' 중 낮은 쪽` : '가까운 물가 땅 중 가장 낮은 높이 그대로(깊이 강조 0%)'}, 물 밑 땅은 0.6m 파냄${m.banks.length ? `, 둔치 ${m.banks.length}곳(하천경계 — 물가에서 둑 쪽으로 30% 비탈)` : ''}, 다리 밑 땅은 상판 밑 1m 아래까지. 수치지도가 있으면 그 도엽 안 브이월드 하천은 뺌`,
    ],
    ...(m.banks.some((a) => a.kind)
      ? ([
          [
            '하천 둘레',
            '둔치·제방·제방 도로를 단으로 세움: 등고선은 5m 간격이라 옹벽·석축·제방 선에 적힌 높이와 표고점으로 단마다 높이를 풀고, 단 안은 평평하게 고름. 고수부지 잔디는 하천에서 제방·옹벽까지(어림), 천변 산책로는 둔치 위 보도 중심선을 폭만큼 넓힌 띠',
          ],
        ] as [string, string][])
      : []),
    ...(m.decks.length
      ? ([
          [
            '다리·고가',
            `${m.decks.filter((d) => !d.part).length}곳 (수치지도 ${m.decks.filter((d) => !d.part && !/표준노드링크/.test(d.name) && !/자동/.test(d.sub)).length} · 표준노드링크 ${m.decks.filter((d) => !d.part && /표준노드링크/.test(d.name)).length} · 도로가 물을 건너는 곳 자동 ${m.decks.filter((d) => !d.part && /자동/.test(d.sub)).length}) — 교량은 양 끝 도로 높이를 곧게 이은 상판, 고가차도는 양 끝에서 경사 ${String(Math.round(m.dims.overGrade * 100) / 100)}%로 올라 ${String(Math.round(m.dims.overH * 100) / 100)}m 밑 높이 + 상판. 상판 두께·난간·교각 간격은 어림(실측 아님)${m.decks.some((d) => d.over) ? `. 고가끼리 위아래로 엇갈리는 곳 ${m.decks.reduce((t, d) => t + (d.over ?? 0), 0)}곳 — 지도에 서로 가로질러 겹쳐 그려진 길은 층이 다른 것으로 보고, 땅에 먼저 닿는 길을 아래에, 다른 길을 그 위로 ${String(Math.round(m.dims.overH * 100) / 100)}m 띄움(어느 쪽이 위인지는 자료에 없어 어림)` : ''}`,
          ],
        ] as [string, string][])
      : []),
    ...(m.map1000 || m.lanes.length
      ? ([
          [
            '디테일',
            `${m.map1000 ? `1:1,000 수치지도: 정류장 ${m.stops.length}·가로등 ${m.lamps.length}·횡단보도 ${m.crosswalks.length}(줄무늬 ${Math.round(m.dims.zebraBar * 100)}cm 칠·${Math.round(m.dims.zebraGap * 100)}cm 빔, 도로 방향)·교통섬·안전지대 ${m.safety.length}·담장 등 ${m.fences.length} (쉘터 ${String(Math.round(m.dims.shelterW * 100) / 100)}×${String(Math.round(m.dims.shelterD * 100) / 100)}×${String(Math.round(m.dims.shelterH * 100) / 100)}m·가로등 ${String(Math.round(m.dims.lampH * 100) / 100)}m·담장 높이·인도·교통섬 높이 ${Math.round(m.dims.curbH * 100)}cm는 어림)` : ''}${m.map1000 && m.lanes.length ? ' / ' : ''}${m.lanes.length ? `정밀도로지도: 차선 ${m.lanes.length}·노면표시 ${m.marks.length}·보도 면 ${m.hdPaths.length}·연석 ${m.curbs.length} (차선 색·겹선·점선은 유형 코드로 해석, 점선은 ${String(Math.round(m.dims.dashOn * 100) / 100)}m 칠·${String(Math.round(m.dims.dashOff * 100) / 100)}m 빔 어림)` : ''}`,
          ],
        ] as [string, string][])
      : []),
    ...(m.trees.length
      ? ([
          [
            '나무',
            `${m.trees.length.toLocaleString('ko-KR')}그루 — 1:1,000 수치지도 ${m.treeInfo.counts.map} · 넓은 길 규칙 ${m.treeInfo.counts.street} · 공원·녹지 규칙 ${m.treeInfo.counts.park} · 직접 심음 ${m.treeInfo.counts.user}. 수종은 ${m.treeInfo.local ? `광주 ${m.treeInfo.mix}` : '광주 전체'} 가로수 수종 비율(${MIX_SOURCE})로 길마다 하나 골라 어림, 모양은 블록 나무_원뿔형(은행나무·메타세쿼이아)·나무_넓은형(느티나무·왕벚나무·플라타너스)·나무_둥근형(이팝나무·중국단풍·기타·정원수), 높이는 수종의 보통 높이 ±12% 어림${m.treeInfo.capped ? ` (너무 많아 ${m.treeInfo.capped}그루 뺌)` : ''}`,
          ],
        ] as [string, string][])
      : []),
    ['범위', `원점 중심 가로·세로 ${Math.round(m.half * 2).toLocaleString('ko-KR')}m`],
    ['수집일', meta.collected],
    // 어림 치수를 고쳤으면 무엇을 고쳤는지 (기본값 그대로면 이 줄 없음)
    ...(() => {
      const ch = DIM_DEFS.filter((d) => Math.abs(m.dims[d.key] - d.def) > 1e-9)
      return ch.length ? ([['어림 치수 (고친 것)', ch.map((d) => `${d.label} ${d.def}→${m.dims[d.key]}${d.unit}`).join(' · ')]] as [string, string][]) : []
    })(),
  ]
}

// ───────────────────────── 차선 (3dm·미리보기 공통) ─────────────────────────

/** 선을 옆으로 d만큼 (겹선 차선) — 꼭짓점마다 앞뒤 방향의 평균 법선 */
export function offsetLine(pts: XY[], d: number): XY[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(pts.length - 1, i + 1)]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [p[0] - ((b[1] - a[1]) / L) * d, p[1] + ((b[0] - a[0]) / L) * d] as XY
  })
}

/** 점선 차선: 칠한 길이 on, 빈 길이 off (도로교통 규격 어림 3m·5m) */
export function dashesOf(pts: XY[], on = 3, off = 5): XY[][] {
  const out: XY[][] = []
  let cur: XY[] = []
  let pos = 0
  const period = on + off
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i]
    const [x1, y1] = pts[i + 1]
    const L = Math.hypot(x1 - x0, y1 - y0)
    let t = 0
    while (t < L) {
      const phase = pos % period
      const drawing = phase < on
      const step = Math.min(L - t, drawing ? on - phase : period - phase)
      const a: XY = [x0 + ((x1 - x0) * t) / L, y0 + ((y1 - y0) * t) / L]
      const b: XY = [x0 + ((x1 - x0) * (t + step)) / L, y0 + ((y1 - y0) * (t + step)) / L]
      if (drawing) {
        if (!cur.length) cur.push(a)
        cur.push(b)
      } else if (cur.length) {
        out.push(cur)
        cur = []
      }
      t += step
      pos += step
    }
  }
  if (cur.length > 1) out.push(cur)
  return out
}

/** 나란한 이웃 선로와 자갈 둑을 한 판으로 잇는 가장 먼 거리 (선로 중심 사이, m) — 역 구내 선로 간격은 보통 4~6m.
 *  RAIL_NB_FULL까지는 가운데까지 평평, 그 너머 RAIL_NB_MAX까지는 차츰 보통 비탈로 (끊긴 계단이 안 생기게) */
export const RAIL_NB_FULL = 5
export const RAIL_NB_MAX = 8

/**
 * 역 구내 (2026-12-03 사용자 지적: 선로마다 자갈 둑을 따로 만들어 겹치고 사이가 골짜기처럼 패임):
 * 점마다 진행 방향의 왼쪽·오른쪽 직각으로 8m까지 선을 그어, 처음 닿는 다른 선로까지의 거리·그 선로 높이를 적음 → 둑을 두 선로 가운데까지 이음.
 * 2026-12-04 사용자 지적(구멍·계단·톱니): 예전엔 '앞뒤 1.2m 안에 마주 보는 점'만 찾아 갈라지는 곳·비스듬한 선로·점 사이에서 이웃을 놓쳤음 —
 * 이제 다른 선로의 선분과 만나는 곳을 구하므로 거리가 끊기지 않고 이어짐(갈라지는 곳은 30cm부터 차츰 벌어짐).
 * 철교 위 점, 높이 차 0.8m 넘는 선로(고가 밑·위)는 이웃 아님.
 */
function railNeighbors(rails: ModelRail[]) {
  const CELL = 8
  type Seg = { r: number; i: number }
  const grid = new Map<string, Seg[]>()
  const key = (x: number, y: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`
  rails.forEach((r, ri) => {
    for (let i = 0; i + 1 < r.pts.length; i++) {
      if (r.onDeck[i] && r.onDeck[i + 1]) continue
      // 선분의 두 끝과 가운데가 걸치는 칸마다 (선분 길이 약 2m < 칸 8m)
      const ks = new Set([key(...r.pts[i]), key(...r.pts[i + 1]), key((r.pts[i][0] + r.pts[i + 1][0]) / 2, (r.pts[i][1] + r.pts[i + 1][1]) / 2)])
      for (const k of ks) {
        const a = grid.get(k)
        if (a) a.push({ r: ri, i })
        else grid.set(k, [{ r: ri, i }])
      }
    }
  })
  const tan = (r: ModelRail, i: number): XY => {
    const a = r.pts[Math.max(0, i - 1)]
    const b = r.pts[Math.min(r.pts.length - 1, i + 1)]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
  }
  rails.forEach((r, ri) => {
    const n = r.pts.length
    const nbL = new Array<number>(n).fill(0)
    const nbR = new Array<number>(n).fill(0)
    const nbZL = new Array<number>(n).fill(0)
    const nbZR = new Array<number>(n).fill(0)
    for (let i = 0; i < n; i++) {
      if (r.onDeck[i]) continue
      const [x, y] = r.pts[i]
      const t = tan(r, i)
      // 왼쪽 법선 (진행 방향 왼쪽)
      const nx = -t[1]
      const ny = t[0]
      const cx = Math.floor(x / CELL)
      const cy = Math.floor(y / CELL)
      const seen = new Set<string>()
      for (let gx = cx - 1; gx <= cx + 1; gx++)
        for (let gy = cy - 1; gy <= cy + 1; gy++)
          for (const s of grid.get(`${gx},${gy}`) ?? []) {
            if (s.r === ri) continue
            const sk = `${s.r}_${s.i}`
            if (seen.has(sk)) continue
            seen.add(sk)
            const o = rails[s.r]
            const [ax, ay] = o.pts[s.i]
            const [bx, by] = o.pts[s.i + 1]
            const ex = bx - ax
            const ey = by - ay
            // (x,y) + t·n = a + u·e 풀기
            const den = nx * ey - ny * ex
            if (Math.abs(den) < 1e-9) continue
            const wx = ax - x
            const wy = ay - y
            const across = (wx * ey - wy * ex) / den
            const u = (wx * ny - wy * nx) / den
            if (u < -1e-6 || u > 1 + 1e-6) continue
            const d = Math.abs(across)
            // 30cm 안은 갈라지는 점 바로 그 자리 — 어느 쪽인지 알 수 없어 뺌 (몇 m 가면 벌어져 잡힘)
            if (d > RAIL_NB_MAX || d < 0.3) continue
            const oz = o.z[s.i] + (o.z[s.i + 1] - o.z[s.i]) * Math.max(0, Math.min(1, u))
            if (Math.abs(oz - r.z[i]) > 0.8) continue
            if (o.onDeck[u < 0.5 ? s.i : s.i + 1]) continue
            if (across > 0) {
              if (!nbL[i] || d < nbL[i]) {
                nbL[i] = d
                nbZL[i] = oz
              }
            } else if (!nbR[i] || d < nbR[i]) {
              nbR[i] = d
              nbZR[i] = oz
            }
          }
    }
    r.nbL = nbL
    r.nbR = nbR
    r.nbZL = nbZL
    r.nbZR = nbZR
  })
}

/**
 * 레일 두 줄 → 선로 한 줄 (2026-12-04 사용자 지적: 선로 하나가 둘로 인식됨).
 * 수치지도 A015 '선로'는 도엽마다 그리는 법이 다름 — 1:1,000과 일부 1:5,000(35616047 등)은 레일마다 한 줄(두 줄 간격 약 1.5m),
 * 광주역 1:5,000(35616037)은 선로마다 한 줄(가운데). 그래서 선마다 보고: 길이의 60% 넘게 1.3~1.75m 옆에 나란한 다른 선이 있으면
 * 레일 한 줄로 보고 그 사이 가운데로 옮김. (2026-12-04 사용자 지적: 역 구내 선로가 톱니처럼 — 예전 1.1~1.9m·절반 기준은 선로마다 한 줄인 도엽에서
 * 분기로 갈라지는 짧은 선로를 레일로 잘못 보고 옆으로 옮겼음. 레일 사이는 늘 약 1.5m로 일정하고, 갈라지는 선로는 그 폭을 몇 m만 지나감) 짝도 같은 가운데 선을 만들므로 긴 것부터 두고, 이미 둔 가운데 선과 50cm 안에 겹치는 점은 뺌
 * (4m 넘게 남는 토막만 둠). 짝이 없는 선(선로 가운데로 그린 도엽)은 그대로.
 */
export function mergeRailPairs<T extends { pts: XY[] }>(lines: T[]): T[] {
  const CELL = 4
  const PAIR_MIN = 1.3
  const PAIR_MAX = 1.75
  const grid = new Map<string, { l: number; i: number }[]>()
  const key = (x: number, y: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`
  lines.forEach((ln, l) =>
    ln.pts.forEach(([x, y], i) => {
      const k = key(x, y)
      const a = grid.get(k)
      if (a) a.push({ l, i })
      else grid.set(k, [{ l, i }])
    }),
  )
  const tan = (pts: XY[], i: number): XY => {
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(pts.length - 1, i + 1)]
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]
  }
  /** 점에서 다른 선(나란한 것)의 가장 가까운 점 — 선분에 내린 발. 그 거리가 레일 간격(1.3~1.75m)일 때만 */
  const partner = (l: number, i: number): { d: number; foot: XY } | null => {
    const [x, y] = lines[l].pts[i]
    const t = tan(lines[l].pts, i)
    const cx = Math.floor(x / CELL)
    const cy = Math.floor(y / CELL)
    let best: { d: number; foot: XY } | null = null
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gy = cy - 1; gy <= cy + 1; gy++)
        for (const c of grid.get(`${gx},${gy}`) ?? []) {
          if (c.l === l) continue
          const o = lines[c.l].pts
          for (const j of [c.i - 1, c.i]) {
            if (j < 0 || j + 1 >= o.length) continue
            const [ax, ay] = o[j]
            const [bx, by] = o[j + 1]
            const dx = bx - ax
            const dy = by - ay
            const L2 = dx * dx + dy * dy
            if (!L2) continue
            if (Math.abs((dx * t[0] + dy * t[1]) / Math.sqrt(L2)) < 0.9) continue
            const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2))
            const fx = ax + u * dx
            const fy = ay + u * dy
            const d = Math.hypot(x - fx, y - fy)
            if (d <= PAIR_MAX && (!best || d < best.d)) best = { d, foot: [fx, fy] }
          }
        }
    // 가장 가까운 나란한 선이 1.3m보다 가까우면(갈라지는 곳에서 엇갈리는 선로 토막) 짝 아님
    return best && best.d >= PAIR_MIN ? best : null
  }
  // 선마다 레일인지 보고 가운데 선을 만듦
  const centered: { src: T; pts: XY[]; paired: boolean; len: number }[] = lines.map((ln, l) => {
    const hits = ln.pts.map((_, i) => partner(l, i))
    const n = hits.filter(Boolean).length
    const len = ln.pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - ln.pts[i - 1][0], p[1] - ln.pts[i - 1][1]) : 0), 0)
    if (n < ln.pts.length * 0.6) return { src: ln, pts: ln.pts, paired: false, len }
    // 짝이 없는 점(끝·이음매)은 가장 가까운 짝 있는 점의 옮김을 그대로
    const shift: (XY | null)[] = hits.map((h, i) => (h ? [(h.foot[0] - ln.pts[i][0]) / 2, (h.foot[1] - ln.pts[i][1]) / 2] : null))
    let last: XY | null = null
    for (let i = 0; i < shift.length; i++) {
      if (shift[i]) last = shift[i]
      else if (last) shift[i] = last
    }
    // 앞쪽 짝 없는 점은 첫 짝 있는 점의 옮김
    const first = shift.findIndex(Boolean)
    for (let i = 0; i < first; i++) shift[i] = shift[first]
    return { src: ln, pts: ln.pts.map((p, i) => [p[0] + (shift[i]?.[0] ?? 0), p[1] + (shift[i]?.[1] ?? 0)] as XY), paired: true, len }
  })
  // 짝끼리 같은 가운데 선 — 긴 것부터 두고 겹치는 점은 뺌
  const out: T[] = []
  const kept = new Map<string, XY[]>()
  const near = ([x, y]: XY) => {
    const cx = Math.floor(x / CELL)
    const cy = Math.floor(y / CELL)
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gy = cy - 1; gy <= cy + 1; gy++) for (const q of kept.get(`${gx},${gy}`) ?? []) if (Math.hypot(q[0] - x, q[1] - y) < 1.2) return true
    return false
  }
  const keep = (pts: XY[]) =>
    pts.forEach((p) => {
      const k = key(p[0], p[1])
      const a = kept.get(k)
      if (a) a.push(p)
      else kept.set(k, [p])
    })
  for (const c of centered.filter((c) => !c.paired)) out.push(c.src)
  for (const c of centered.filter((c) => c.paired).sort((a, b) => b.len - a.len)) {
    let run: XY[] = []
    const flush = () => {
      if (run.length >= 3) {
        out.push({ ...c.src, pts: run })
        keep(run)
      }
      run = []
    }
    // 겹침 검사는 이 선을 넣기 전에 둔 것들과만
    const free = c.pts.map((p) => !near(p))
    c.pts.forEach((p, i) => {
      if (free[i]) run.push(p)
      else flush()
    })
    flush()
  }
  return out
}

/**
 * 끝과 끝이 맞닿아 이어지는 선로 토막을 한 줄로 (2026-12-04 사용자 지적: 역 구내 자갈 둑에 삼각 구멍 —
 * 수치지도는 선로를 분기·도엽 경계마다 끊어 그려, 토막마다 끝을 땅까지 막고 끝의 방향도 달라 이음매가 벌어졌음).
 * 끝점이 1m 안이고 거의 곧게(방향 차 25° 안) 이어지면 붙임 — 가장 곧은 것부터, 한 끝은 한 번만.
 * 갈라지는 곳에서 비스듬히 붙는 선로는 그대로 따로 (그 끝은 큰 선로의 둑 속에 묻힘).
 */
export function joinRailPieces<T extends { pts: XY[] }>(lines: T[]): T[] {
  const GAP = 1
  const DOT = 0.9
  const L = lines.filter((l) => l.pts.length >= 2)
  // 끝 번호 e = 선 * 2 + (0 처음 · 1 끝)
  const endPt = (e: number): XY => {
    const p = L[e >> 1].pts
    return e & 1 ? p[p.length - 1] : p[0]
  }
  /** 끝에서 바깥으로 향하는 방향 */
  const outDir = (e: number): XY => {
    const p = L[e >> 1].pts
    const [a, b] = e & 1 ? [p[p.length - 2], p[p.length - 1]] : [p[1], p[0]]
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]
  }
  const cands: { a: number; b: number; s: number }[] = []
  for (let a = 0; a < L.length * 2; a++)
    for (let b = a + 1; b < L.length * 2; b++) {
      if (a >> 1 === b >> 1) continue
      const pa = endPt(a)
      const pb = endPt(b)
      const gap = Math.hypot(pa[0] - pb[0], pa[1] - pb[1])
      if (gap > GAP) continue
      const da = outDir(a)
      const db = outDir(b)
      // 이어지면 두 바깥 방향이 서로 마주 봄 (내적 -1)
      const dot = -(da[0] * db[0] + da[1] * db[1])
      if (dot < DOT) continue
      cands.push({ a, b, s: dot - gap * 0.05 })
    }
  cands.sort((x, y) => y.s - x.s)
  const link = new Map<number, number>()
  for (const { a, b } of cands) {
    if (link.has(a) || link.has(b)) continue
    link.set(a, b)
    link.set(b, a)
  }
  const out: T[] = []
  const done = new Set<number>()
  for (let l = 0; l < L.length; l++) {
    if (done.has(l)) continue
    // 사슬의 머리 찾기 (l의 처음 끝에서 뒤로)
    let e = l * 2
    const guard = new Set([l])
    for (;;) {
      const f = link.get(e)
      if (f === undefined || guard.has(f >> 1)) break
      guard.add(f >> 1)
      e = f ^ 1
    }
    // 머리 끝 e에서 들어가 앞으로
    const pts: XY[] = []
    const first = e >> 1
    let cur = e
    for (;;) {
      const m = cur >> 1
      done.add(m)
      const seq = cur & 1 ? [...L[m].pts].reverse() : L[m].pts
      for (const p of seq) {
        const q = pts[pts.length - 1]
        if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.3) pts.push(p)
      }
      const nx = link.get(cur ^ 1)
      if (nx === undefined || done.has(nx >> 1)) break
      cur = nx
    }
    if (pts.length >= 2) out.push({ ...L[first], pts })
  }
  return out
}

// 도판에 쓸 자료를 프로젝트의 수집 결과에서 한 번에 꺼낸다.

import type { RoofTitle } from '../sources/buildingRegister'
import { RESEARCH_KEY, RESEARCH_SCALES } from '../model/researchScales'
import { area, booleanPointInPolygon, feature, point } from '@turf/turf'
import type { Geometry, LineString, MultiLineString } from 'geojson'
import { centerOf, isAreal, isLinear, siteBoundary, type Areal } from '../lib/geo'
import { jimokOf } from '../model/codes'
import { observationsOf } from '../model/observations'
import { surveyActive } from '../model/survey'
import type { HideEdit, HideLayer, Project, SurveyState, TreeEdits, TreeSettings } from '../model/types'
import type { EnvResult } from '../sources/env'
import type { SpeedSnapshot } from '../sources/its'
import type { NetworkResult } from '../sources/network'
import { laneStyle } from '../sources/hdMap'
import type { NgiiKey } from '../sources/ngiiMap'
import { heightOfFloors, WRONG_REG_RATIO, type HeightGrade } from '../lib/heightRule'
export { FLOOR_RULES, HEIGHT_GRADE_LABEL, heightOfFloors, useClassOf, WRONG_REG_RATIO, type FloorRules, type HeightGrade, type UseClass } from '../lib/heightRule'
import { railKind, railLines, railLinesFill, type RailKind } from '../lib/rail'
import { oldKerbs, other5000Terrain, pickSig, pickState, pickText, selectNgii, supplementBridges, supplementPlatforms, supplementSpots, type Picks } from '../model/sourcePick'
import { checkContours, checkSpots } from '../model/spotCheck'
import { isPlaceholderStop } from '../sources/transit'
import type { WindResult } from '../sources/wind'
import { footprintsOf } from '../lib/bareTerrain'
import { coverIndexFor, dedupeBuildings, DUP_COVER, TWIN_FLOORS } from '../lib/dupBuildings'
import { isUnderground } from '../lib/underground'
import { centroidOf } from './frame'
import { singleParks, type ParkSource } from './parkOverlap'
import { wgs84ToUtmk, utmkToWgs84 } from '../lib/proj'
import { raisedPieces } from '../lib/structures'
import { activeDesign, designMassing, envKeyOf, placedMesh } from '../model/designs'

export interface Bld {
  geom: Areal
  floors: number | null
  use: string
  year: number | null
  /** 바닥 면적(㎡, 도형 계산) */
  area: number
  name: string
  /** 'bldg' GIS건물통합정보, 'addr' 도로명주소 건물로 보강, 'ngii' 국토지리정보원 수치지도(올린 도엽 안), 'design' 내 설계안(2.5D 덩어리), 'user' 학생이 더한 건물 */
  src: 'bldg' | 'addr' | 'ngii' | 'design' | 'user'
  /** 층수를 도로명주소 건물에서 채웠는지 */
  floorsFromAddr: boolean
  /** 지하만 있는 시설 (지하상가·지하철역 등: 지상층 없음 + 지하층 있음 + 건축면적 0) */
  underground?: boolean
  onSite: boolean
  /** GIS건물통합정보의 높이(m) — 값이 있고 층수와 어긋나지 않을 때만 */
  heightM?: number | null
  /** 높이 출처 등급 (2026-12-03): A 실측 높이 · B 두 자료 층수가 같음 · C 층수 자료 하나 · D 층수 모름 */
  hGrade?: HeightGrade
  /** 등급 근거 (예: '수치지도·건물통합정보 층수 같음', '엉뚱한 대장 — 건축면적이 발자국의 31%라 층수 버림') */
  hNote?: string
}


// ───────────────────────── 건물 높이 ─────────────────────────
// 사용자 결정(2026-11-12): '실측 높이 우선 + 용도별 층고'. 단면·일조·하늘·가시권·바람·위요감·3D가 모두 이 값을 쓴다.
// 2026-12-03 사용자 결정(고라니에서 배움): 층수 → 높이를 용도별 식 a + b × 층수로 (고라니가 실측 높이 2.3만 동에서 맞춘 값),
// 층당 2.5~8m로 자름. 식이 없는 용도(판매·의료·숙박 등)는 예전 층고 그대로(비주거 4m·공장·창고 5m).

/** 층수를 모를 때 (1층으로 봄) */
export const UNKNOWN_H = 3

export const HEIGHT_RULE =
  '높이는 자료의 실측 높이가 있으면 그 값, 없으면 용도별 식 a + b × 층수(단독 2.4+2.4n · 공동주택 1.1+2.8n · 1종 근생 3.3n · 2종 근생 0.7+3.1n · 업무 1.0+3.4n · 교육 1.4+3.7n · 종교 4.2n · 공장·창고 5n · 그 밖 4n · 용도 모름 1.5+2.8n)'
export const HEIGHT_SHORT = '실측 높이 또는 용도별 식(a + b×층수)'

/** 실측 높이가 층수와 어울리는지 (층당 2.2~8m) */
export function plausibleHeight(h: number | null, floors: number | null): number | null {
  if (!h || !(h > 0)) return null
  if (floors && floors > 0) {
    const per = h / floors
    if (per < 2.2 || per > 8) return null
  } else if (h > 300) return null
  return h
}

/** 건물 높이(m). 층수도 높이도 모르면 null */
export function bldHeight(b: Pick<Bld, 'floors' | 'use' | 'heightM'>): number | null {
  if (b.heightM && b.heightM > 0) return b.heightM
  if (b.floors && b.floors > 0) return heightOfFloors(b.floors, b.use)
  return null
}


export interface Parcel {
  geom: Areal
  pnu: string
  jibun: string
  jimok: string
  area: number
  onSite: boolean
  hg: string
  road: string
  /** 토지이용상황 (토지특성 — 공시지가 조사 때 본 실제 이용, 예: 단독·아파트·상업용·전·임야·주거나지) */
  use: string
}

export interface Road {
  geom: LineString | MultiLineString
  width: number | null
  lanes: number | null
  oneway: boolean
}

/** 표준노드링크 (실시간 속도와 같은 링크 ID) */
export interface Link {
  geom: LineString | MultiLineString
  id: string
  name: string
  maxSpd: number | null
  /** 도로유형 (표준노드링크 구축기준): 000 일반도로 · 001 고가차도 · 002 지하차도 · 003 교량 · 004 터널 */
  roadType: string
  /** 차로 수 (한 방향 링크) */
  lanes: number | null
}

export interface Area<T = Record<string, never>> {
  geom: Areal
  name: string
  layer: string
  extra: T
}

export interface Pt {
  lon: number
  lat: number
  name: string
  kind: string
  label?: string
  /** 더 자세한 분류 (상가 소분류 등) */
  detail?: string
  /** 주소 (카카오·상가 자료, 2026-11-21부터 수집한 것만) — 도판 근거 목록용 */
  addr?: string
  /** 원래 자료의 장소 페이지 (카카오맵) */
  url?: string
  /** 목록에 덧붙일 짧은 설명 (정류소 번호·건물·층 등) */
  note?: string
}

type Lines = LineString | MultiLineString

/** 국토지리정보원 1:5,000 수치지도 2.0 (④에서 올린 도엽) */
export interface NgiiData {
  sheets: { code: string; year: string | null; bounds: [number, number, number, number]; scale: number }[]
  year: string | null
  /** 건물을 수치지도로 바꾼 수 (지붕 구조물·가건물 제외) */
  buildings: number
  /** 무벽건물(지붕만)·가건물 — 건물 통계·계산에서는 빼고 3D·DXF에만 */
  minor: Areal[]
  /** 도로경계 면 (인도 포함 도로 전체) */
  roads: Areal[]
  walks: Areal[]
  /** 1:1,000 보도 선 + 폭(m). 폭이 적힌 선 = 차도 쪽 연석선, 인도는 거기서 바깥으로 폭만큼 (export/walkBand.ts) */
  walkLines: { geom: Lines; width: number | null }[]
  /** 1:5,000 보도를 쓸 때: 그 사이 바뀌지 않은 곳의 1:1,000 연석선 (보도 면의 차도 쪽 변을 맞추는 데만) */
  kerbLines?: { geom: Lines; width: number | null }[]
  contours: { geom: Lines; z: number; major: boolean }[]
  spots: { lon: number; lat: number; z: number; benchmark?: string }[]
  /** 주변 자료와 맞지 않게 튀어 뺀 표고점 (model/spotCheck, 2026-12-03) — near = 주변 증거 끝 높이 */
  spotsDropped?: { lon: number; lat: number; z: number; near: number }[]
  /** 높이 칸이 비어 0m로 적히는 등 주변과 맞지 않는 높이라 뺀 등고선 (model/spotCheck, 2026-12-09) — near = 주변 증거 끝 높이, len = 길이 m */
  contoursDropped?: { lon: number; lat: number; z: number; near: number; len: number }[]
  /** 옹벽·석축·제방: '상단' 선은 그린 방향의 오른쪽이 낮은 쪽 */
  walls: { geom: Lines; kind: string; top: boolean; h: number | null }[]
  cutfill: { geom: Lines; kind: string; top: boolean }[]
  /** 지형을 1:1,000으로 골랐을 때 반씩 섞는 1:5,000 등고선·표고점 (2026-12-10, lib/terrainFine — 1:5,000을 함께 올렸을 때만) */
  alt5000?: { contours: { geom: Lines; z: number }[]; spots: { lon: number; lat: number; z: number }[] } | null
  /** 아래는 1:1,000 수치지도에만 (15-F) */
  centers: { geom: Lines; width: number | null; lanes: number | null; name: string; oneway?: boolean }[]
  crosswalks: Areal[]
  /** 안전지대 (A005): kind = 교통섬 / 평면(도색) / 어린이보호구역 */
  safety: { geom: Areal; kind: string }[]
  stops: { lon: number; lat: number; name: string; use: string }[]
  trees: { lon: number; lat: number; kind: string; species: string; h: number | null }[]
  fences: { geom: Lines; kind: string; material?: string }[]
  lamps: { lon: number; lat: number; kind: string }[]
  /** 하천 (2026-11-16): water = 실폭하천(물 흐르는 면), bank = 하천경계(제방 사이, 둔치 포함), lake = 호수·저수지, '' = 예전에 올려 모름 */
  water: { geom: Areal; kind: 'water' | 'bank' | 'lake' | '' }[]
  /** 교량(A007)·입체교차부(A009) — deck: bridge 교량 / overpass 고가차도 / underpass 지하차도 */
  bridges: { geom: Areal; name: string; kind: string; length: number | null; width: number | null; height: number | null; deck: 'bridge' | 'overpass' | 'underpass'; river: string }[]
  /** 터널 (A011, 2026-12-26) — 이 면 안의 도로는 산 밑 */
  tunnels: { geom: Areal; name: string; height: number | null }[]
  /** 지하주차장 출입구 (2026-12-03, 기타경계 G003) — 대개 경사로 둘레 U자 선 (lib/structures) */
  garages: { geom: Lines | Areal }[]
  /** 정밀도로지도 노면 높이(실측, 5m 칸 — 고가 위 층 뺀 땅 노면) — 지형을 도로에서 실측에 맞춤 (2026-12-10, lib/terrainFine). 정밀도로지도를 올렸을 때만 */
  hdGround?: { lon: number; lat: number; z: number }[]
  /** 철도 선로 (A015, 선로 한 줄마다 — 지하 구간 없음): lines = 노선 이름(lib/rail로 맞춤), kind = 종류 */
  rails: { geom: Lines; lines: string[]; kind: RailKind }[]
  /** 철도중심선 (A017, 노선마다 한 줄 — 복선이면 두 선로 가운데) — 도판의 철도 기호 */
  railCenters: { geom: Lines; lines: string[]; kind: RailKind }[]
  /** 철도 땅 (A016 철도경계) */
  railAreas: Areal[]
  /** 승강장(roof false)·승강장 지붕(roof true) — name = 역 이름 */
  platforms: { geom: Areal; name: string; roof: boolean }[]
  /** ④ 항목별로 고른 자료 (model/sourcePick) — 도엽이 겹칠 때 어느 축척을 썼는지 */
  pick: Picks
  /** 고른 자료·바뀐 곳 자동의 서명 (지형 캐시 열쇠) */
  pickSig: string
  /** 지형(등고선·표고점)에 쓴 수치지도의 해 */
  terrainYear: string | null
  /** 건물 출처 글 (예: '1:5,000(2025년)') — 도엽이 겹치지 않으면 null */
  bldgText: string | null
}

/** 정밀도로지도 (15-F): 차선·노면표시·도로 경계·보도 */
export interface HdData {
  lanes: { geom: Lines; color: 'yellow' | 'white' | 'blue'; dashed: boolean; double: boolean; kind: string }[]
  marks: Areal[]
  /** 노면표시 중 횡단보도 (C-ITS 종류 532x·533, 2026 형식 유형 200 — 크기로 확인) → 3D에서 줄무늬로 */
  crosswalks: Areal[]
  /** 모양을 그려 넣는 노면표시 (화살표·횡단보도예고·오르막경사면·정차금지지대): kind, az = 진행 방향(도, 모르면 null) */
  glyphs: { geom: Areal; kind: string; az: number | null }[]
  borders: Lines[]
  paths: Areal[]
  /** 아래는 2026-11-13 더함: 높이 h = 지주 밑(없으면 노면)에서 잰 m, 모르면 null */
  lights: { lon: number; lat: number; h: number | null; vehicle: boolean; postid: string; px: number | null; py: number | null }[]
  /** 표지판: cat 1 주의 · 2 규제 · 3 지시 · 4 보조, ph·pw = 판 높이·폭, az = 판이 놓인 방향(북에서 시계, 도) */
  signs: { lon: number; lat: number; h: number | null; ph: number | null; pw: number | null; az: number | null; cat: number; postid: string; px: number | null; py: number | null }[]
  posts: { lon: number; lat: number; pid: string }[]
  barriers: { geom: Lines; central: boolean }[]
  bumps: Areal[]
  /** 노면 실측 높이 (2026-11-16, 5m 칸 중앙값, 해발이 아닐 수 있어 지형과 견줘 맞춤) — 3D 도로 면 기준점 */
  ground: { lon: number; lat: number; z: number }[]
  /** 고가·다리 위 노면 실측 높이 (2026-12-03, 한 칸에 위·아래 차선이 겹칠 때 위 층) — 상판 높이 */
  deck: { lon: number; lat: number; z: number }[]
}

/** 정밀도로지도 노면표시가 횡단보도인지: C-ITS 형식 종류 532x(5321 등), 2026 형식 유형 200 (2026-11-13, 도형 크기 약 9×4m로 확인) */
export function hdCrosswalk(p: Record<string, unknown>): boolean {
  const kind = String(p.kind ?? '')
  const type = String(p.type ?? '')
  return /^53[23]/.test(kind) || (!kind && type === '200')
}

/** 모양을 아는 노면표시 (종류 코드) */
function hdGlyph(p: Record<string, unknown>): boolean {
  return /^(537[1-4]|538[12]|539[12]|543[12]|544|529|524)$/.test(String(p.kind ?? ''))
}

/** 다각형의 긴 축 (가장 작은 둘레 사각형의 긴 변 방향) — 꼭짓점이 많은 화살표 면은 가장 긴 변이 가로일 때가 있어서 */
function longAxis(pts: number[][]): [number, number] {
  let best = Infinity
  let out: [number, number] = [1, 0]
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length
    const L = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1])
    if (L < 0.01) continue
    const e: [number, number] = [(pts[j][0] - pts[i][0]) / L, (pts[j][1] - pts[i][1]) / L]
    let a0 = Infinity
    let a1 = -Infinity
    let b0 = Infinity
    let b1 = -Infinity
    for (const q of pts) {
      const s = q[0] * e[0] + q[1] * e[1]
      const t = -q[0] * e[1] + q[1] * e[0]
      a0 = Math.min(a0, s)
      a1 = Math.max(a1, s)
      b0 = Math.min(b0, t)
      b1 = Math.max(b1, t)
    }
    const area = (a1 - a0) * (b1 - b0)
    if (area < best - 1e-9) {
      best = area
      out = a1 - a0 >= b1 - b0 ? e : [-e[1], e[0]]
    }
  }
  return out
}

/**
 * 진행 방향(az)이 없는 화살표에 '우측통행: 중앙선(종류 501)이 진행 방향의 왼쪽' 규칙으로 방향을 채운다 (hdMap.ts 읽기와 같은 규칙).
 * 2026-11-13 사용자 화면: 화살표 방향을 읽기 전에 올린 파일은 az가 없어 도형 꼭짓점 순서로 그려져 같은 차로 묶음 안에서 양쪽으로 섞였음.
 * 화살표 긴 축과 나란한(|cos| ≥ 0.85) 가장 가까운 중앙선(40m 안). 같은 파일로 지금 읽기의 az와 비교해 확인.
 */
function fillArrowAz(hd: HdData): void {
  const need = hd.glyphs.filter((g) => g.az === null)
  if (!need.length) return
  const first = need[0].geom
  const lat0 = (first.type === 'Polygon' ? first.coordinates[0]?.[0]?.[1] : first.coordinates[0]?.[0]?.[0]?.[1]) ?? 35
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110574
  const B = 50
  const cells = new Map<string, [number, number, number, number][]>()
  for (const l of hd.lanes) {
    if (l.kind !== '501') continue
    for (const line of l.geom.type === 'LineString' ? [l.geom.coordinates] : l.geom.coordinates)
      for (let i = 0; i + 1 < line.length; i++) {
        const seg: [number, number, number, number] = [line[i][0] * kx, line[i][1] * ky, line[i + 1][0] * kx, line[i + 1][1] * ky]
        const ci = Math.floor((seg[0] + seg[2]) / 2 / B)
        const cj = Math.floor((seg[1] + seg[3]) / 2 / B)
        const k = `${ci},${cj}`
        const a = cells.get(k)
        if (a) a.push(seg)
        else cells.set(k, [seg])
      }
  }
  if (!cells.size) return
  for (const g of need) {
    const ring = (g.geom.type === 'Polygon' ? g.geom.coordinates[0] : g.geom.coordinates[0]?.[0]) ?? []
    const pts = ring.map(([lo, la]) => [lo * kx, la * ky])
    if (pts.length < 3) continue
    const x = pts.reduce((a, q) => a + q[0], 0) / pts.length
    const y = pts.reduce((a, q) => a + q[1], 0) / pts.length
    const [ax, ay] = longAxis(pts)
    let best = 40
    let az: number | null = null
    const ci = Math.floor(x / B)
    const cj = Math.floor(y / B)
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (const [x1, y1, x2, y2] of cells.get(`${ci + di},${cj + dj}`) ?? []) {
          const dx = x2 - x1
          const dy = y2 - y1
          const L = Math.hypot(dx, dy)
          if (L < 0.01 || Math.abs((dx * ax + dy * ay) / L) < 0.85) continue
          const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (L * L)))
          const fx = x1 + t * dx
          const fy = y1 + t * dy
          const d = Math.hypot(x - fx, y - fy)
          if (d < best && d > 0.3) {
            best = d
            const s = dx * (fy - y) - dy * (fx - x) > 0 ? 1 : -1
            az = (Math.atan2(dx * s, dy * s) * 180) / Math.PI
          }
        }
    if (az !== null) g.az = Math.round(az * 10) / 10
  }
  // 중앙선이 멀어 못 정한 것: 15m 안 나란한 화살표(방향을 아는 것) 중 가장 가까운 것을 따름 (교차로 근처·오르막 표시)
  const info = hd.glyphs.map((g) => {
    const ring = (g.geom.type === 'Polygon' ? g.geom.coordinates[0] : g.geom.coordinates[0]?.[0]) ?? []
    const pts = ring.map(([lo, la]) => [lo * kx, la * ky])
    const n = Math.max(1, pts.length)
    const [ax, ay] = longAxis(pts)
    return { g, x: pts.reduce((s, q) => s + q[0], 0) / n, y: pts.reduce((s, q) => s + q[1], 0) / n, ax, ay }
  })
  const known = info.filter((o) => o.g.az !== null)
  for (const o of info) {
    if (o.g.az !== null) continue
    let best = 15
    let az: number | null = null
    for (const k of known) {
      const d = Math.hypot(k.x - o.x, k.y - o.y)
      if (d >= best) continue
      const r = ((k.g.az as number) * Math.PI) / 180
      if (Math.abs(Math.sin(r) * o.ax + Math.cos(r) * o.ay) < 0.85) continue
      best = d
      az = k.g.az
    }
    if (az !== null) o.g.az = az
  }
}

/** 정밀도로지도 차선이 r(m) 안에 있는 점인지 (차선을 5m마다 나눠 칸에 넣어 둠) */
function nearLanes(hd: HdData, r: number): (lon: number, lat: number) => boolean {
  const first = hd.lanes[0]?.geom
  const lat0 = first ? (first.type === 'LineString' ? first.coordinates[0]?.[1] : first.coordinates[0]?.[0]?.[1]) ?? 35 : 35
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110574
  const cells = new Map<string, [number, number][]>()
  const put = (x: number, y: number) => {
    const k = `${Math.floor(x / r)},${Math.floor(y / r)}`
    const a = cells.get(k)
    if (a) a.push([x, y])
    else cells.set(k, [[x, y]])
  }
  for (const l of hd.lanes)
    for (const line of l.geom.type === 'LineString' ? [l.geom.coordinates] : l.geom.coordinates)
      for (let i = 0; i < line.length; i++) {
        const x = line[i][0] * kx
        const y = line[i][1] * ky
        put(x, y)
        if (i + 1 < line.length) {
          const bx = line[i + 1][0] * kx
          const by = line[i + 1][1] * ky
          const k = Math.floor(Math.hypot(bx - x, by - y) / 5)
          for (let j = 1; j <= k; j++) put(x + ((bx - x) * j) / (k + 1), y + ((by - y) * j) / (k + 1))
        }
      }
  return (lon, lat) => {
    const x = lon * kx
    const y = lat * ky
    const ci = Math.floor(x / r)
    const cj = Math.floor(y / r)
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) for (const [px, py] of cells.get(`${ci + di},${cj + dj}`) ?? []) if (Math.hypot(px - x, py - y) <= r) return true
    return false
  }
}

/** 대지의 시군구 코드 (필지 PNU 앞 5자리, 없으면 주소의 광주 자치구 이름으로) */
function districtOf(project: Project): string | null {
  const pnu = project.site.parcels.find((p) => /^\d{10}/.test(p.pnu ?? ''))?.pnu
  if (pnu) return pnu.slice(0, 5)
  const addr = `${project.site.address?.road ?? ''} ${project.site.address?.parcel ?? ''}`
  if (!/광주/.test(addr)) return null
  const m = addr.match(/(광산구|동구|서구|남구|북구)/)
  return m ? ({ 동구: '29110', 서구: '29140', 남구: '29155', 북구: '29170', 광산구: '29200' } as Record<string, string>)[m[1]] : null
}

/** 올린 수치지도 도엽 안의 점인지 */
export function inNgii(n: NgiiData | null, lon: number, lat: number): boolean {
  return !!n && n.sheets.some(({ bounds: b }) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3])
}

/** 도판 출처 글: 건물 */
export function bldSourceText(d: { ngii: NgiiData | null }): string {
  return d.ngii
    ? d.ngii.pick.bldg === 'vworld'
      ? '브이월드 GIS건물통합정보 (④에서 수치지도 건물 대신 고름)'
      : `국토지리정보원 ${d.ngii.bldgText ? `${d.ngii.bldgText} ` : `${d.ngii.sheets.some((s) => s.scale === 1000) ? (d.ngii.sheets.some((s) => s.scale !== 1000) ? '1:1,000·1:5,000' : '1:1,000') : '1:5,000'} `}수치지도${d.ngii.bldgText || !d.ngii.year ? '' : `(${d.ngii.year}년)`} 건물(올린 도엽 안) + 브이월드 GIS건물통합정보(사용승인연도·용도, 도엽 밖)`
    : '국토교통부 GIS건물통합정보(브이월드)'
}

// 수치지도 용도 → 건물 용도 코드 (브이월드에서 짝을 못 찾을 때만)
const NGII_USE: [RegExp, string][] = [
  [/문화및집회/, '05000'],
  [/종교/, '06000'],
  [/판매/, '07000'],
  [/운수/, '08000'],
  [/의료/, '09000'],
  [/교육연구/, '10000'],
  [/노유자/, '11000'],
  [/수련/, '12000'],
  [/운동/, '13000'],
  [/업무/, '14000'],
  [/숙박/, '15000'],
  [/위락/, '16000'],
  [/공장/, '17000'],
  [/창고/, '18000'],
  [/위험물/, '19000'],
  [/자동차/, '20000'],
  [/동물|식물/, '21000'],
  [/분뇨|쓰레기|자원순환/, '22000'],
  [/교정|군사/, '23000'],
  [/방송|통신/, '24000'],
  [/발전/, '25000'],
  [/묘지/, '26000'],
  [/관광휴게/, '27000'],
  [/장례/, '28000'],
  [/근린생활/, '03000'],
]

function ngiiUse(kind: string, use: string): string {
  if (/주택/.test(use)) return /아파트|연립|다세대/.test(kind) ? '02000' : '01000'
  return NGII_USE.find(([re]) => re.test(use))?.[1] ?? ''
}

export interface DiagramData {
  /** 직접 잰 높이 (있을 때만) — lib/siteFine.ts가 지형에 맞춤 */
  survey?: SurveyState
  center: [number, number]
  R: number
  boundary: Areal
  collectedAt: string | null
  buildings: Bld[]
  /** 공개 지형에서 건물 높이를 거를 때 쓰는 건물 도형 (수집한 그대로, lib/bareTerrain.ts) */
  footprints: Areal[]
  /** 건물 자료에서 보강한 건물 수 */
  addedFromAddr: number
  parcels: Parcel[]
  /** 토지이용상황 기준 연도 (가장 최근) */
  landUseYear: string | null
  roads: Road[]
  zoning: Area[]
  districts: Area[]
  facilities: Area<{ type: string }>[]
  /** src (하천): wkmstrm = 브이월드 하천망(물 면), upis = 도시계획 하천(구역) */
  parks: Area<{ kind: 'park' | 'river'; src?: 'wkmstrm' | 'upis' }>[]
  stations: Pt[]
  stops: Pt[]
  /** 지하철역(카카오)·버스정류소(TAGO)를 수집했는지 — 수집하지 않았는데 '없음'이라 쓰지 않게 (2026-12-03 철도만 있는 교통 도판) */
  transitGot: { stations: boolean; stops: boolean }
  statsAreas: Area<{ density: number | null; year: number | null }>[]
  stores: Pt[]
  pois: Pt[]
  observations: Pt[]
  links: Link[]
  /** 실시간 도로 속도 장면들 (받은 순서) */
  speedSnaps: SpeedSnapshot[]
  /** 길의 연결 계산 결과 */
  network: NetworkResult | null
  /** 바람장미 집계 */
  wind: WindResult | null
  /** 환경 계산 결과 (일조·개방감·가시권·수목·바람·열쾌적) */
  env: EnvResult | null
  /** 올린 수치지도 (없으면 null) */
  ngii: NgiiData | null
  /** 올린 정밀도로지도 (없으면 null) */
  hd: HdData | null
  /** 15-D 건축물대장 지붕 구조: 조회한 필지(PNU)마다 표제부 (대장이 없으면 빈 배열) */
  roofs: Record<string, RoofTitle[]>
  /** 15-E 나무: ⑩에서 정한 규칙·학생이 찍은 것, 대지 시군구 코드(수종 비율용, 예 '29140' 광주 서구) */
  treePlan: { settings?: TreeSettings; edits?: TreeEdits; district: string | null }
  /** 대지 필지의 토지이용계획 (지역·지구 이름, 포함/저촉/접합) — 법규 개요 도판 (14-C) */
  landUse: { name: string; kind: string }[]
  /** 토지대장 면적 합계(㎡) — 대지 필지 전체, 직접 그린 경계면 경계 안 면적과 다름 */
  officialArea: number | null
  /** 어떤 자료가 수집되었는지 */
  has: Record<string, boolean>
  /** 학생이 뺀 자료: 이번에 찾아 뺀 수와 못 찾은 기록 */
  hidden: { applied: number; missing: HideEdit[] }
  /** 정성 조사 (2026-11-18): 학생이 출처를 확인한 챗봇 웹 조사 카드 — 스케일(거시 → 미시) 순서 */
  research: { scale: string; place: string; items: { id: string; theme: string; title: string; text: string; when: string; source: string }[] }[]
  /** 대지 안 기존 건물 (2026-11-21 사용자 결정): 모든 분석에서 빼고, 현황 도판(14~17)에만 점선으로 */
  siteExisting: Bld[]
  /** 보는 안 (2026-11-21 묶음 C): 설계안이면 이름·덩어리 요약, 현황(빈 대지)이면 null */
  scenario: {
    id: string
    name: string
    maxHeight: number
    footprint: number
    blocks: number
    /** 실제 매스 삼각형 (대지 좌표 m, 위치 맞춤 적용) — 3D 도판·3D 모형용 */
    mesh: { positions: number[]; indices: number[] }
    /** 매스 바닥 높이 (파일 z) */
    baseZ: number
  } | null
}

export { isUnderground }

/** 표준노드링크 링크 ID 속성 (브이월드 소문자) */
export function linkIdOf(p: Record<string, unknown>): string {
  return String(p.link_id ?? p.linkid ?? p.LINK_ID ?? '').trim()
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim())
const num = (v: unknown): number | null => {
  const n = Number(str(v))
  return str(v) !== '' && Number.isFinite(n) ? n : null
}

/** 겹침 판정을 빠르게 하려고 건물 도형을 격자 칸에 나눠 담는다 */
class GridIndex<T extends { geom: Areal }> {
  private cells = new Map<string, T[]>()
  private size: number
  constructor(size: number) {
    this.size = size
  }
  private key(i: number, j: number) {
    return `${i}:${j}`
  }
  add(item: T, bbox: [number, number, number, number]) {
    for (let i = Math.floor(bbox[0] / this.size); i <= Math.floor(bbox[2] / this.size); i++)
      for (let j = Math.floor(bbox[1] / this.size); j <= Math.floor(bbox[3] / this.size); j++) {
        const k = this.key(i, j)
        const list = this.cells.get(k)
        if (list) list.push(item)
        else this.cells.set(k, [item])
      }
  }
  at(x: number, y: number): T[] {
    return this.cells.get(this.key(Math.floor(x / this.size), Math.floor(y / this.size))) ?? []
  }
}

function bboxOf(g: Areal): [number, number, number, number] {
  let a = Infinity
  let b = Infinity
  let c = -Infinity
  let d = -Infinity
  const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map((p) => p[0])
  for (const r of rings)
    for (const [x, y] of r) {
      if (x < a) a = x
      if (y < b) b = y
      if (x > c) c = x
      if (y > d) d = y
    }
  return [a, b, c, d]
}

function safeArea(g: Areal): number {
  try {
    return area(feature(g))
  } catch {
    return 0
  }
}

/** 도형의 바깥 테두리 범위 (같은 도형이면 한 번만 셈) */
const boxMemo = new WeakMap<Areal, [number, number, number, number] | null>()
function boxOf(g: Areal): [number, number, number, number] | null {
  let b = boxMemo.get(g)
  if (b === undefined) {
    try {
      b = bboxOf(g)
    } catch {
      b = null
    }
    boxMemo.set(g, b)
  }
  return b
}

function inside(lon: number, lat: number, g: Areal): boolean {
  // 범위 밖이면 바로 '아니오' (2026-12-13 — 건물 2만 동마다 turf로 대지 안인지 재느라 0.06초 걸렸음, 결과 같음)
  const b = boxOf(g)
  if (b && (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3])) return false
  try {
    return booleanPointInPolygon(point([lon, lat]), feature(g))
  } catch {
    return false
  }
}

export function buildDiagramData(project: Project): DiagramData | null {
  const boundary = siteBoundary(project.site)
  if (!boundary) return null
  const center = centerOf(boundary)
  const R = project.collectedRadiusM ?? project.site.radiusM
  const col = project.collected
  const feats = (id: string) => col[id]?.features ?? []
  const has: Record<string, boolean> = {}
  for (const k of Object.keys(col)) has[k] = (col[k]?.features.length ?? 0) > 0

  // ── 건물: GIS건물통합정보 + 도로명주소 건물 보강
  const buildings: Bld[] = []
  const index = new GridIndex<Bld>(0.0006)
  // 같은 건물이 두 번 든 것은 하나로 (2027-01-02, lib/dupBuildings.ts)
  const single1 = dedupeBuildings(feats('LT_C_BLDGINFO'))
  const gis = single1.keep
  /** 같은 건물이라 뺀 도형 — 학생이 예전에 이것을 빼 두었으면 남긴 건물까지 빠지지 않게 */
  const goneBld: { geom: Areal; name: string }[] = single1.gone.flatMap((f) => (isAreal(f.geometry) ? [{ geom: f.geometry, name: str(f.properties?.bld_nm) }] : []))
  const cover = coverIndexFor(gis)
  const byGis: Bld[] = []
  for (const [i, f] of gis.entries()) {
    if (!isAreal(f.geometry)) continue
    const p = f.properties
    const foot = safeArea(f.geometry)
    // 엉뚱한 대장 (2026-12-03): 대장 건축면적이 발자국의 절반도 안 되면 다른(작은) 건물의 대장이 붙은 것 — 층수·높이를 믿지 않음
    const arch = num(p.archarea)
    const wrongReg = !p[TWIN_FLOORS] && arch !== null && arch > 0 && foot > 30 && arch < foot * WRONG_REG_RATIO
    const floors = wrongReg ? null : num(p.grnd_flr)
    const yr = Number(str(p.useapr_day).slice(0, 4))
    const c = centroidOf(f.geometry)
    const hM = wrongReg ? null : plausibleHeight(num(p.height), floors && floors > 0 ? floors : null)
    const b: Bld = {
      geom: f.geometry,
      floors: floors && floors > 0 ? floors : null,
      heightM: hM,
      hGrade: hM ? 'A' : floors && floors > 0 ? 'C' : 'D',
      hNote: wrongReg
        ? `엉뚱한 대장 — 건축면적 ${Math.round(arch!)}㎡가 발자국 ${Math.round(foot)}㎡의 ${Math.round((arch! / foot) * 100)}%라 층수 버림`
        : hM
          ? '실측 높이 (건물통합정보)'
          : floors && floors > 0
            ? '건물통합정보 층수'
            : '층수 모름',
      underground: isUnderground(floors, str(p.bld_nm), num(p.ugrnd_flr), num(p.archarea)),
      use: str(p.usability),
      year: Number.isInteger(yr) && yr >= 1900 && yr <= new Date().getFullYear() ? yr : null,
      area: foot,
      name: str(p.bld_nm),
      src: 'bldg',
      floorsFromAddr: false,
      onSite: c ? inside(c[0], c[1], boundary) : false,
    }
    buildings.push(b)
    index.add(b, bboxOf(f.geometry))
    byGis[i] = b
    const s = cover.shape(f.geometry, i, '', b.underground)
    if (s) cover.add(s)
  }
  /** 같은 건물: 층수가 비어 있으면 도로명주소 건물의 지상층수로 채운다 */
  const fillFloors = (host: Bld, floors: number | null) => {
    if (host.floors === null && floors && floors > 0) {
      host.floors = floors
      host.floorsFromAddr = true
      host.hGrade = 'C'
      host.hNote = `도로명주소 건물 층수${host.hNote?.startsWith('엉뚱한') ? ` (${host.hNote})` : ''}`
    } else if (host.hGrade === 'C' && floors === host.floors) {
      host.hGrade = 'B'
      host.hNote = '건물통합정보·도로명주소 건물 층수 같음'
    }
  }
  let addedFromAddr = 0
  for (const f of feats('LT_C_SPBD')) {
    if (!isAreal(f.geometry)) continue
    const c = centroidOf(f.geometry)
    if (!c) continue
    const floors = num(f.properties.gro_flo_co)
    const under = isUnderground(floors, str(f.properties.buld_nm), null, null)
    const own = cover.shape(f.geometry, 0, '', under)
    // 지하상가·지하철역 위에 선 훨씬 작은 건물은 다른 건물
    const host = index.at(c[0], c[1]).find((b) => inside(c[0], c[1], b.geom) && (under || !b.underground || !own || own.area > b.area / 2))
    if (host) {
      fillFloors(host, floors)
      continue
    }
    // 가운데 점은 밖이어도(ㄱ자 건물 등) 이미 있는 건물들이 덮은 도형이면 같은 건물
    const over = own && cover.cover(own)
    if (over && over.share >= DUP_COVER) {
      if (over.host && over.hostShare * own.area >= over.host.area / 2) fillFloors(byGis[over.host.i], floors)
      goneBld.push({ geom: f.geometry, name: str(f.properties.buld_nm) })
      continue
    }
    addedFromAddr++
    buildings.push({
      geom: f.geometry,
      floors: floors && floors > 0 ? floors : null,
      use: '',
      year: null,
      area: safeArea(f.geometry),
      name: str(f.properties.buld_nm),
      src: 'addr',
      floorsFromAddr: !!floors,
      hGrade: floors && floors > 0 ? 'C' : 'D',
      hNote: floors && floors > 0 ? '도로명주소 건물 층수' : '층수 모름',
      underground: under,
      onSite: inside(c[0], c[1], boundary),
    })
  }

  // ── 수치지도를 올렸으면 그 도엽 안 건물은 수치지도(2025 측량 도형·층수)로 바꾸고,
  //    사용승인연도·용도는 겹치는 브이월드 건물에서 가져온다 (못 찾으면 수치지도 용도로)
  let ngii: NgiiData | null = null
  const sheetFeats = feats('ngii:sheets')
  if (sheetFeats.length) {
    // 1:1,000과 1:5,000이 겹치는 곳은 ④에서 항목마다 고른 자료로 (2026-11-13, 예전엔 모두 1:1,000) — model/sourcePick
    const st = pickState(project)
    const nfeats = (id: string) => selectNgii(project, st, id.replace(/^ngii:/, '') as NgiiKey)
    const lines = (id: string) => nfeats(id).filter((f) => isLinear(f.geometry))
    const pts = (id: string) =>
      nfeats(id)
        .filter((f) => f.geometry?.type === 'Point')
        .map((f) => ({ c: (f.geometry as { coordinates: number[] }).coordinates, p: f.properties }))
    // 표고점: 주변 1:1,000·1:5,000 등고선·표고점과 맞지 않게 튀는 점은 뺌(model/spotCheck) → 그다음 1:1,000을 골라도
    // 1:1,000 자료가 성긴 곳은 1:5,000 표고점을 보탬 (2026-12-03). 튀는 점을 먼저 빼야 그 옆 1:5,000 점이 들어옴
    // 등고선도 높이 오타(높이 칸이 비어 0m 등)는 뺌 (2026-12-09) — 표고점 보탬의 '1:1,000 자료가 있는 곳' 판단에도 뺀 뒤의 등고선을 씀
    const contourChk = checkContours(project, st.ctx, lines('ngii:contour'))
    const spotChk = checkSpots(project, st.ctx, nfeats('ngii:spot'))
    const spotFeats = spotChk.keep
    const spotExtra = checkSpots(project, st.ctx, supplementSpots(project, st, { contour: contourChk.keep, spot: spotFeats }))
    const spotAll = [...spotFeats, ...spotExtra.keep]
    const spotsDropped = [...spotChk.dropped, ...spotExtra.dropped].map(({ lon, lat, z, near }) => ({ lon, lat, z, near }))
    const spotZs = [...spotAll.flatMap((s) => (s.geometry?.type === 'Point' ? [{ lon: s.geometry.coordinates[0], lat: s.geometry.coordinates[1], z: Number(s.properties.z) }] : [])), ...spotsDropped]
    let up = new Set<number>()
    ngii = {
      sheets: sheetFeats.map((f) => ({
        code: str(f.properties.code),
        year: str(f.properties.year) || null,
        bounds: f.properties.bounds as [number, number, number, number],
        scale: Number(f.properties.scale) || 5000,
      })),
      year: [...new Set(sheetFeats.map((f) => str(f.properties.year)).filter(Boolean))].sort().join('·') || null,
      buildings: 0,
      minor: [],
      roads: nfeats('ngii:road').filter((f) => isAreal(f.geometry)).map((f) => f.geometry as Areal),
      walks: nfeats('ngii:walk').filter((f) => isAreal(f.geometry)).map((f) => f.geometry as Areal),
      walkLines: lines('ngii:walkline').map((f) => ({ geom: f.geometry as Lines, width: num(f.properties.width) })),
      kerbLines: oldKerbs(project, st).map((f) => ({ geom: f.geometry as Lines, width: num(f.properties.width) })),
      contours: contourChk.keep.map((f) => ({ geom: f.geometry as Lines, z: Number(f.properties.z), major: !!f.properties.major })),
      contoursDropped: contourChk.dropped,
      alt5000: (() => {
        const o = other5000Terrain(project, st)
        if (!o) return null
        return {
          contours: checkContours(project, st.ctx, o.contour.filter((f) => isLinear(f.geometry))).keep.map((f) => ({ geom: f.geometry as Lines, z: Number(f.properties.z) })),
          spots: checkSpots(project, st.ctx, o.spot.filter((f) => f.geometry?.type === 'Point')).keep.map((f) => {
            const c = (f.geometry as { coordinates: number[] }).coordinates
            return { lon: c[0], lat: c[1], z: Number(f.properties.z) }
          }),
        }
      })(),
      spots: spotAll
        .filter((f) => f.geometry?.type === 'Point')
        .map((f) => {
          const c = (f.geometry as { coordinates: number[] }).coordinates
          return { lon: c[0], lat: c[1], z: Number(f.properties.z), ...(f.properties.benchmark ? { benchmark: str(f.properties.benchmark) } : {}) }
        }),
      spotsDropped,
      walls: lines('ngii:wall').map((f) => ({ geom: f.geometry as Lines, kind: str(f.properties.kind), top: f.properties.top !== false, h: num(f.properties.h) })),
      cutfill: lines('ngii:cutfill').map((f) => ({ geom: f.geometry as Lines, kind: str(f.properties.kind), top: f.properties.top !== false })),
      centers: lines('ngii:center').map((f) => ({ geom: f.geometry as Lines, width: num(f.properties.width), lanes: num(f.properties.lanes), name: str(f.properties.name), oneway: f.properties.oneway === true })),
      crosswalks: nfeats('ngii:crosswalk').filter((f) => isAreal(f.geometry)).map((f) => f.geometry as Areal),
      safety: nfeats('ngii:safety')
        .filter((f) => isAreal(f.geometry))
        .map((f) => ({ geom: f.geometry as Areal, kind: str(f.properties.kind) })),
      stops: pts('ngii:stop').map(({ c, p }) => ({ lon: c[0], lat: c[1], name: str(p.name), use: str(p.use) })),
      trees: pts('ngii:tree').map(({ c, p }) => {
        const h = num(p.h)
        return { lon: c[0], lat: c[1], kind: str(p.kind), species: str(p.species), h: h && h > 0 ? h : null }
      }),
      fences: lines('ngii:fence').map((f) => ({ geom: f.geometry as Lines, kind: str(f.properties.kind), material: str(f.properties.material) })),
      lamps: pts('ngii:lamp').map(({ c, p }) => ({ lon: c[0], lat: c[1], kind: str(p.kind) })),
      water: nfeats('ngii:water')
        .filter((f) => isAreal(f.geometry))
        .map((f) => {
          const k = str(f.properties.wkind)
          return { geom: f.geometry as Areal, kind: (k === 'water' || k === 'bank' || k === 'lake' ? k : '') as 'water' | 'bank' | 'lake' | '' }
        }),
      // 1:1,000을 골라도 겹치지 않는 1:5,000 교량·고가차도는 보탬 (2026-12-03)
      bridges: [...nfeats('ngii:bridge'), ...supplementBridges(project, st, nfeats('ngii:bridge'))]
        .filter((f) => isAreal(f.geometry) && f.properties.deck !== 'tunnel')
        .map((f, i, all) => {
          // (지하차도로 적혔지만 실은 고가인 것 — lib/structures)
          if (!i) up = raisedPieces(all.map((o) => ({ geom: o.geometry as Areal, name: str(o.properties.name), deck: str(o.properties.deck), length: num(o.properties.length) })), spotZs)
          const raised = up.has(i)
          const deck = raised ? 'overpass' : str(f.properties.deck)
          return {
            geom: f.geometry as Areal,
            name: str(f.properties.name),
            kind: raised ? '고가차도' : str(f.properties.kind),
            length: num(f.properties.length),
            width: num(f.properties.width),
            height: num(f.properties.height),
            deck: (deck === 'overpass' || deck === 'underpass' ? deck : 'bridge') as 'bridge' | 'overpass' | 'underpass',
            river: str(f.properties.river),
          }
        }),
      tunnels: [...nfeats('ngii:bridge'), ...supplementBridges(project, st, nfeats('ngii:bridge'))]
        .filter((f) => isAreal(f.geometry) && f.properties.deck === 'tunnel')
        .map((f) => ({ geom: f.geometry as Areal, name: str(f.properties.name), height: num(f.properties.height) })),
      garages: nfeats('ngii:garage')
        .filter((f) => f.geometry && (isLinear(f.geometry) || isAreal(f.geometry)))
        .map((f) => ({ geom: f.geometry as Lines | Areal })),
      rails: (() => {
        const rs = lines('ngii:rail')
        const names = railLinesFill(rs.map((f) => railLines(str(f.properties.name), str(f.properties.kind))))
        return rs.map((f, i) => ({ geom: f.geometry as Lines, lines: names[i], kind: railKind(str(f.properties.kind)) }))
      })(),
      railCenters: (() => {
        const rs = lines('ngii:railcenter')
        const names = railLinesFill(rs.map((f) => railLines(str(f.properties.name), str(f.properties.kind))))
        return rs.map((f, i) => ({ geom: f.geometry as Lines, lines: names[i], kind: railKind(str(f.properties.kind)) }))
      })(),
      railAreas: nfeats('ngii:railarea').filter((f) => isAreal(f.geometry)).map((f) => f.geometry as Areal),
      // 1:1,000을 골라도 1:1,000에 없는 1:5,000 승강장은 보탬 (2026-12-03 광주송정역)
      platforms: [...nfeats('ngii:platform'), ...supplementPlatforms(project, st, nfeats('ngii:platform'))]
        .filter((f) => isAreal(f.geometry))
        .map((f) => ({ geom: f.geometry as Areal, name: str(f.properties.name), roof: f.properties.roof === true })),
      pick: st.picks,
      pickSig: pickSig(project),
      terrainYear: (() => {
        const ys = new Set<string>()
        for (const k of ['contour', 'spot'] as const) {
          const p = st.picks[k]
          if (p === '1000' && st.ctx.year1000) ys.add(st.ctx.year1000)
          if ((p === '5000' || (p === '1000' && st.change)) && st.ctx.year5000) ys.add(st.ctx.year5000)
          if (p === '1000' && !st.ctx.cover5000.length && st.ctx.year1000) ys.add(st.ctx.year1000)
          if (p === '5000' && !st.ctx.cover1000.length && st.ctx.year5000) ys.add(st.ctx.year5000)
        }
        return [...ys].sort().join('·') || null
      })(),
      bldgText: st.ctx.cover1000.length && st.ctx.cover5000.length ? pickText(st, 'bldg') : null,
    }
    const n = ngii
    // 건물을 '브이월드'로 고르면 수치지도 건물로 바꾸지 않음
    const kept = st.picks.bldg === 'vworld' ? [...buildings] : buildings.filter((b) => {
      const c = centroidOf(b.geom)
      return !c || !inNgii(n, c[0], c[1])
    })
    const added: Bld[] = []
    for (const f of nfeats('ngii:bldg')) {
      if (!isAreal(f.geometry)) continue
      const c = centroidOf(f.geometry)
      if (!c || !inNgii(n, c[0], c[1])) continue
      const kind = str(f.properties.kind)
      // 무벽건물(지붕만 있는 차양·주차장 지붕 등)·가건물은 건축물이 아니라 통계·계산에서 뺀다
      if (/무벽|가건물/.test(kind)) {
        n.minor.push(f.geometry)
        continue
      }
      const host = index.at(c[0], c[1]).find((b) => inside(c[0], c[1], b.geom))
      const floors = num(f.properties.floors)
      const name = str(f.properties.name) || str(f.properties.note).replace(/^\d+동$/, '') || host?.name || ''
      const fl = floors && floors > 0 ? floors : (host?.floors ?? null)
      // 브이월드 건물의 실측 높이는 층수가 같을 때만 (단지 전체 도형의 최고 높이를 동마다 씌우지 않게)
      const hM = host?.heightM && host.floors === fl ? host.heightM : null
      // 높이 등급: 층수는 수치지도가 먼저 (고라니 규칙 '아파트는 수치지도 층수 ≥ 대장 + 3이면 수치지도'보다 넓게 — 늘 수치지도)
      const ngFl = !!(floors && floors > 0)
      const [hGrade, hNote]: [HeightGrade, string] = hM
        ? ['A', '실측 높이 (건물통합정보, 수치지도와 층수 같음)']
        : ngFl && host?.floors === floors
          ? ['B', `수치지도·${host.floorsFromAddr ? '도로명주소 건물' : '건물통합정보'} 층수 같음`]
          : ngFl
            ? ['C', `수치지도 층수${host?.floors ? ` (${host.floorsFromAddr ? '도로명주소 건물' : '건물통합정보'} ${host.floors}층과 다름)` : ''}${host?.hNote?.startsWith('엉뚱한') ? ` · ${host.hNote}` : ''}`]
            : fl
              ? ['C', host?.floorsFromAddr ? '도로명주소 건물 층수 (수치지도에 층수 없음)' : '건물통합정보 층수 (수치지도에 층수 없음)']
              : ['D', '층수 모름']
      added.push({
        geom: f.geometry,
        floors: fl,
        heightM: hM,
        hGrade,
        hNote,
        use: host?.use || ngiiUse(kind, str(f.properties.use)),
        year: host?.year ?? null,
        area: safeArea(f.geometry),
        name,
        src: 'ngii',
        floorsFromAddr: false,
        underground: false,
        onSite: inside(c[0], c[1], boundary),
      })
    }
    n.buildings = added.length
    buildings.length = 0
    buildings.push(...kept, ...added)
  }

  // ── 정밀도로지도 (15-F)
  let hd: HdData | null = null
  const hdPts = (id: string) =>
    feats(id)
      .filter((f) => f.geometry?.type === 'Point')
      .map((f) => ({ c: (f.geometry as { coordinates: number[] }).coordinates, p: f.properties }))
  if (feats('hd:files').length) {
    hd = {
      lanes: feats('hd:lane')
        .filter((f) => isLinear(f.geometry))
        .map((f) => ({ geom: f.geometry as Lines, ...laneStyle(str(f.properties.type)), kind: str(f.properties.kind) })),
      marks: feats('hd:mark')
        .filter((f) => isAreal(f.geometry) && !hdCrosswalk(f.properties) && !hdGlyph(f.properties))
        .map((f) => f.geometry as Areal),
      glyphs: feats('hd:mark')
        .filter((f) => isAreal(f.geometry) && !hdCrosswalk(f.properties) && hdGlyph(f.properties))
        .map((f) => ({ geom: f.geometry as Areal, kind: str(f.properties.kind), az: num(f.properties.az) })),
      crosswalks: feats('hd:mark')
        .filter((f) => isAreal(f.geometry) && hdCrosswalk(f.properties))
        .map((f) => f.geometry as Areal),
      borders: feats('hd:border').filter((f) => isLinear(f.geometry)).map((f) => f.geometry as Lines),
      paths: feats('hd:path').filter((f) => isAreal(f.geometry)).map((f) => f.geometry as Areal),
      lights: hdPts('hd:light').map(({ c, p }) => {
        const h = num(p.h)
        const type = str(p.type)
        // 높이로 차량등(약 5.8m, 팔 끝)·보행등(약 3m) 가름, 높이를 모르면 유형 코드로
        const vehicle = h !== null ? h >= 4.5 : !['11', '14', '6', '110', '112', '300'].includes(type)
        return { lon: c[0], lat: c[1], h, vehicle, postid: str(p.postid), px: num(p.px), py: num(p.py) }
      }),
      signs: hdPts('hd:sign').map(({ c, p }) => ({
        lon: c[0],
        lat: c[1],
        h: num(p.h),
        ph: num(p.ph),
        pw: num(p.pw),
        az: num(p.az),
        cat: Number(p.cat) || 0,
        postid: str(p.postid),
        px: num(p.px),
        py: num(p.py),
      })),
      posts: hdPts('hd:post').map(({ c, p }) => ({ lon: c[0], lat: c[1], pid: str(p.pid ?? p.id) })),
      barriers: feats('hd:barrier')
        .filter((f) => isLinear(f.geometry))
        .map((f) => ({ geom: f.geometry as Lines, central: !!f.properties.central })),
      bumps: feats('hd:bump').filter((f) => isAreal(f.geometry)).map((f) => f.geometry as Areal),
      ground: feats('hd:ground').flatMap((f) =>
        f.geometry?.type === 'MultiPoint' ? f.geometry.coordinates.filter((c) => c.length > 2 && Number.isFinite(c[2])).map((c) => ({ lon: c[0], lat: c[1], z: c[2] })) : [],
      ),
      deck: feats('hd:deck').flatMap((f) =>
        f.geometry?.type === 'MultiPoint' ? f.geometry.coordinates.filter((c) => c.length > 2 && Number.isFinite(c[2])).map((c) => ({ lon: c[0], lat: c[1], z: c[2] })) : [],
      ),
    }
  }

  // 화살표 진행 방향이 저장되지 않은 노면표시(화살표 고치기 전에 올린 정밀도로지도)는 저장된 중앙선으로 정함 — 다시 올리지 않아도
  if (hd) fillArrowAz(hd)
  if (ngii && hd?.ground.length) ngii.hdGround = hd.ground

  // ④ 횡단보도 자료: 정밀도로지도를 고르면 1:1,000 횡단보도는 정밀도로지도가 덮지 않는 곳(차선이 15m 안에 없음)만, 안 씀이면 둘 다 뺌
  if (ngii) {
    const pc = ngii.pick.crosswalk
    if (pc === 'off') {
      ngii.crosswalks = []
      if (hd) hd.crosswalks = []
    } else if (pc === 'hd' && hd) {
      const covered = nearLanes(hd, 15)
      ngii.crosswalks = ngii.crosswalks.filter((g) => {
        const c = centroidOf(g)
        return !c || !covered(c[0], c[1])
      })
    }
  }

  // ── 필지: 연속지적도 + 토지특성
  const landChar = new Map<string, Record<string, unknown>>()
  for (const f of feats('ned:landCharArea')) landChar.set(str(f.properties.pnu), f.properties)
  const sitePnus = new Set(project.site.parcels.map((p) => p.pnu))
  const parcels: Parcel[] = []
  for (const f of feats('LP_PA_CBND_BUBUN')) {
    if (!isAreal(f.geometry)) continue
    const pnu = str(f.properties.pnu)
    const jibun = str(f.properties.jibun)
    const lc = landChar.get(pnu)
    parcels.push({
      geom: f.geometry,
      pnu,
      jibun,
      jimok: jimokOf(jibun),
      area: safeArea(f.geometry),
      onSite: sitePnus.has(pnu),
      hg: str(lc?.hg),
      road: str(lc?.road),
      use: str(lc?.use),
    })
  }

  // ── 도로중심선
  const roads: Road[] = []
  for (const f of feats('LT_L_N3A0020000')) {
    if (!isLinear(f.geometry)) continue
    const w = num(f.properties.rvwd)
    const l = num(f.properties.rdln)
    roads.push({ geom: f.geometry, width: w && w > 0 ? w : null, lanes: l && l > 0 ? l : null, oneway: str(f.properties.onsd) === 'ITH001' })
  }

  const areas = (ids: string[], nameOf: (p: Record<string, unknown>) => string) =>
    ids.flatMap((id) =>
      feats(id)
        .filter((f) => isAreal(f.geometry))
        .map((f) => ({ geom: f.geometry as Areal, name: nameOf(f.properties), layer: id, extra: {} as Record<string, never> })),
    )

  // 이름(uname) 없는 용도지역 도형은 도시지역 전체 윤곽(예: 광주 서구 일대 4,600ha, 결정연도·번호 '0000')이라
  // 이름 있는 용도지역이 있으면 뺀다 (안 빼면 반경 전체가 '미상'으로 덮임)
  const zoningAll = areas(['LT_C_UQ111', 'LT_C_UQ112', 'LT_C_UQ113', 'LT_C_UQ114'], (p) => str(p.uname))
  const zoningNamed = zoningAll.filter((z) => z.name)
  const zoning = zoningNamed.length ? zoningNamed : zoningAll.map((z) => ({ ...z, name: '용도지역 미상' }))
  const districts = areas(
    [
      'LT_C_UQ121',
      'LT_C_UQ123',
      'LT_C_UQ124',
      'LT_C_UQ125',
      'LT_C_UQ126',
      'LT_C_UQ128',
      'LT_C_UQ129',
      'LT_C_UQ130',
      'LT_C_UQ141',
      'LT_C_UD801',
      'LT_C_UPISUQ171',
      'LT_C_UO101',
      'LT_C_UO301',
      'LT_C_UO501',
      'LT_C_UO601',
      'LT_C_UP201',
      'LT_C_UP401',
      'LT_C_UB901',
      'LT_C_UD601',
    ],
    (p) => str(p.uname) || str(p.dgm_nm) || '이름 없음',
  )
  const facilityIds = ['LT_C_UPISUQ152', 'LT_C_UPISUQ153', 'LT_C_UPISUQ154', 'LT_C_UPISUQ155', 'LT_C_UPISUQ156', 'LT_C_UPISUQ157', 'LT_C_UPISUQ158', 'LT_C_UPISUQ159']
  const facilities = facilityIds.flatMap((id) =>
    feats(id)
      .filter((f) => isAreal(f.geometry))
      .map((f) => ({
        geom: f.geometry as Areal,
        name: str(f.properties.dgm_nm) || '이름 없음',
        layer: id,
        extra: { type: str(f.properties.mls_nam) || str(f.properties.lcl_nam) || '' },
      })),
  )

  const parkSrc: ParkSource[] = []
  for (const f of [...feats('LT_C_UQ162'), ...feats('LT_C_UPISUQ153')]) {
    if (!isAreal(f.geometry)) continue
    const name = str(f.properties.uname) || str(f.properties.dgm_nm)
    // 공간시설 중 공원·녹지·광장·유원지만 (공공공지 등도 열린 땅이라 함께)
    if (f.properties.dgm_nm !== undefined && !/공원|녹지|광장|유원지|공지/.test(`${name}${str(f.properties.mls_nam)}`)) continue
    parkSrc.push({ geom: f.geometry, name, props: f.properties })
  }
  // 같은 공원이 두 자료에 있고 옛 경계도 섞여 있음 → 한 겹으로 (2026-12-23 사용자 요청, parkOverlap.ts)
  const single = singleParks(parkSrc)
  const parkOf = (p: ParkSource): DiagramData['parks'][number] => ({ geom: p.geom, name: p.name || '공원·녹지', layer: 'park', extra: { kind: 'park' } })
  const parks: DiagramData['parks'] = single.kept.map(parkOf)
  // 브이월드 하천망(LT_C_WKMSTRM)은 옛 물길이 섞여 있어(2026-11-22 사용자 확인: 유스퀘어 광주천이 지금 건물 자리까지 덮음) 도판·모형에서 뺌
  for (const f of feats('LT_C_UPISUQ156')) {
    const name = str(f.properties.dgm_nm)
    if (isAreal(f.geometry) && /하천|천$|강$/.test(name)) parks.push({ geom: f.geometry, name, layer: 'river', extra: { kind: 'river', src: 'upis' } })
  }

  const pointOf = (g: Geometry | null) => (g && g.type === 'Point' ? g.coordinates : null)
  const stations: Pt[] = feats('kakao:poi')
    .filter((f) => f.properties.code === 'SW8')
    .map((f) => {
      const c = pointOf(f.geometry)!
      return { lon: c[0], lat: c[1], name: str(f.properties.name), kind: 'SW8', addr: str(f.properties.addr) || undefined, url: str(f.properties.url) || undefined }
    })
  const stops: Pt[] = feats('tago:stops')
    // 터미널 자체 기록(정류소 번호 0, 노선 없음)은 정류소가 아님 — 예전에 수집한 자료에도
    .filter((f) => !isPlaceholderStop(f.properties.nodeno, f.properties.routes))
    .map((f): Pt | null => {
      const c = pointOf(f.geometry)
      const no = str(f.properties.nodeno)
      return c ? { lon: c[0], lat: c[1], name: str(f.properties.nodenm), kind: 'bus', label: str(f.properties.routes), note: no ? `정류소 번호 ${no}` : undefined } : null
    })
    .filter((x): x is Pt => !!x)
  const statsAreas = feats('sgis:statsarea')
    .filter((f) => isAreal(f.geometry))
    .map((f) => ({
      geom: f.geometry as Areal,
      name: str(f.properties.adm_cd),
      layer: 'sgis',
      extra: { density: num(f.properties.ppltn_dnsty), year: num(f.properties.year) },
    }))
  const stores: Pt[] = feats('sbiz:stores')
    .map((f): Pt | null => {
      const c = pointOf(f.geometry)
      if (!c) return null
      const where = [str(f.properties.bld), str(f.properties.floor) ? `${str(f.properties.floor)}층` : ''].filter(Boolean).join(' ')
      return {
        lon: c[0],
        lat: c[1],
        name: str(f.properties.name),
        kind: str(f.properties.lcls) || '분류 없음',
        label: str(f.properties.mcls),
        detail: str(f.properties.scls),
        addr: str(f.properties.addr) || undefined,
        note: where || undefined,
      }
    })
    .filter((x): x is Pt => !!x)
  const pois: Pt[] = feats('kakao:poi')
    .map((f): Pt | null => {
      const c = pointOf(f.geometry)
      return c
        ? { lon: c[0], lat: c[1], name: str(f.properties.name), kind: str(f.properties.code), label: str(f.properties.label), addr: str(f.properties.addr) || undefined, url: str(f.properties.url) || undefined }
        : null
    })
    .filter((x): x is Pt => !!x)

  const links: Link[] = feats('LT_L_MOCTLINK')
    .filter((f) => isLinear(f.geometry))
    .map((f) => ({
      geom: f.geometry as LineString | MultiLineString,
      id: linkIdOf(f.properties),
      name: str(f.properties.road_name),
      maxSpd: num(f.properties.max_spd),
      roadType: str(f.properties.road_type ?? f.properties.ROAD_TYPE),
      lanes: num(f.properties.lanes ?? f.properties.LANES),
    }))
  const speedSnaps = feats('its:speed').map((f) => f.properties as unknown as SpeedSnapshot)
  const network = (feats('network:graph')[0]?.properties as unknown as NetworkResult | undefined) ?? null
  const wind = (feats('kma:wind')[0]?.properties as unknown as WindResult | undefined) ?? null
  // 보는 안의 결과 (설계안이면 그 안을 넣어 계산한 것, 없으면 null)
  const env = (feats(envKeyOf(project))[0]?.properties as unknown as EnvResult | undefined) ?? null
  // 토지이용계획·토지대장 (대지 필지)
  const luSeen = new Map<string, string>()
  for (const f of feats('ned:landUse')) {
    const name = str(f.properties.prposAreaDstrcCodeNm)
    if (!name) continue
    const kind = str(f.properties.cnflcAtNm) || '포함'
    const prev = luSeen.get(name)
    if (!prev || (prev !== '포함' && kind === '포함')) luSeen.set(name, kind)
  }
  const landUse = [...luSeen.entries()].map(([name, kind]) => ({ name, kind }))
  const lad = feats('ned:ladfrl')
  const ladPnu = new Map<string, number>()
  for (const f of lad) {
    const a = num(f.properties.lndpclAr)
    if (a && a > 0) ladPnu.set(str(f.properties._pnu) || String(ladPnu.size), a)
  }
  const officialArea = ladPnu.size ? [...ladPnu.values()].reduce((a, b) => a + b, 0) : null

  const observations: Pt[] = observationsOf(project)
    .filter((o) => o.observation?.location)
    .map((o) => {
      const d = o.observation!
      const kind = d.links.some((l) => l.relation === 'differ') ? 'differ' : d.discovery ? 'discovery' : 'normal'
      return { lon: d.location!.lon, lat: d.location!.lat, name: o.text.trim().slice(0, 40), kind, label: o.id.replace('O-', '') }
    })

  // 정성 조사: 확인한 카드만, 스케일 순서대로 (⑥ 도판 '스케일별 주요 이슈')
  const resCards = project.cards.filter((c) => c.auto_key?.startsWith(RESEARCH_KEY) && c.status === 'confirmed')
  const research = RESEARCH_SCALES.map((scale) => {
    const cs = resCards.filter((c) => c.fields?.['스케일'] === scale)
    return {
      scale,
      place: cs.map((c) => c.fields?.['지역'] ?? '').find(Boolean) ?? '',
      items: cs.map((c) => ({ id: c.id, theme: c.fields?.['주제'] ?? '', title: c.fields?.['제목'] || c.text.slice(0, 40), text: c.text, when: c.fields?.['시점'] ?? '', source: c.fields?.['출처'] ?? '' })),
    }
  })
  const out: DiagramData = {
    center,
    R,
    boundary,
    collectedAt: project.collectedAt ?? null,
    research,
    buildings,
    footprints: footprintsOf(col.LT_C_BLDGINFO, col.LT_C_SPBD),
    addedFromAddr,
    parcels,
    landUseYear: [...landChar.values()].map((r) => str(r.year)).filter(Boolean).sort().at(-1) ?? null,
    roads,
    zoning,
    districts,
    facilities,
    parks,
    stations,
    stops,
    transitGot: { stations: !!project.collected['kakao:poi'], stops: !!project.collected['tago:stops'] },
    statsAreas,
    stores,
    pois,
    observations,
    links,
    speedSnaps,
    network,
    wind,
    env,
    ngii,
    hd,
    roofs: Object.fromEntries((project.collected['hub:roofs']?.features ?? []).map((f) => [str(f.properties.pnu), (f.properties.titles as RoofTitle[]) ?? []])),
    treePlan: { settings: project.trees, edits: project.treeEdits, district: districtOf(project) },
    landUse,
    officialArea,
    has,
    hidden: { applied: 0, missing: [] },
    siteExisting: [],
    scenario: null,
    ...(surveyActive(project.survey) ? { survey: project.survey } : {}),
  }
  // 학생이 뺀 자료 (다시 수집해도 위치·이름으로 다시 찾아 뺌)
  out.hidden = applyHides(out, project.edits?.hides ?? [], single.dropped.map(parkOf), goneBld)
  // 학생이 더한 건물 (자료에 아직 없는 새 건물 — 지도에서 그리거나 라이노 '주변 변경' 레이어에서)
  for (const a of project.edits?.adds ?? []) {
    if (a.ring.length < 4) continue
    const geom: Areal = { type: 'Polygon', coordinates: [a.ring] }
    const c = centroidOf(geom)
    out.buildings.push({
      geom,
      floors: a.floors && a.floors > 0 ? a.floors : a.heightM && a.heightM > 0 ? Math.max(1, Math.round(a.heightM / 3.5)) : null,
      heightM: a.heightM && a.heightM > 0 ? a.heightM : null,
      use: a.use,
      year: null,
      area: safeArea(geom),
      name: a.name,
      src: 'user',
      floorsFromAddr: false,
      hGrade: a.heightM && a.heightM > 0 ? 'A' : a.floors && a.floors > 0 ? 'C' : 'D',
      hNote: a.heightM && a.heightM > 0 ? '직접 넣은 높이' : a.floors && a.floors > 0 ? '직접 넣은 층수' : '층수 모름',
      onSite: c ? inside(c[0], c[1], boundary) : false,
    })
  }
  // 대지 안 기존 건물은 모든 분석에서 처음부터 비움 (현황 도판에는 점선으로)
  out.siteExisting = out.buildings.filter((b) => b.onSite)
  out.buildings = out.buildings.filter((b) => !b.onSite)
  // 보는 안이 설계안이면 그 매스를 2.5D 덩어리 건물로 넣음
  const design = activeDesign(project)
  if (design) {
    const m = designMassing(design)
    if (m) {
      const [X0, Y0] = wgs84ToUtmk(center[0], center[1])
      const toLL = ([x, y]: number[]): [number, number] => utmkToWgs84(x + X0, y + Y0)
      for (const b of m.blocks) {
        const geom: Areal = { type: 'Polygon', coordinates: b.rings.map((r) => r.map(toLL)) }
        out.buildings.push({
          geom,
          heightM: b.height,
          // 층수는 높이 ÷ 3.5m로 어림 (층수로 색을 나누는 도판용 — 높이 계산은 heightM을 씀)
          floors: Math.max(1, Math.round(b.height / 3.5)),
          use: '',
          year: null,
          area: b.area,
          name: design.name,
          src: 'design',
          floorsFromAddr: false,
          onSite: false,
        })
      }
      out.scenario = { id: design.id, name: design.name, maxHeight: m.maxHeight, footprint: m.footprint, blocks: m.blocks.length, mesh: placedMesh(design), baseZ: m.baseZ }
    }
  }
  return out
}

// ───────────────────────── 학생이 뺀 자료 (2026-11-12) ─────────────────────────

/** 대략 거리(m) — 반경 수백 m 안에서 충분 */
function metersBetween(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const kx = 111320 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180)
  return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * 110574)
}

/** 도판에서 누른 곳의 자료 (빼기 후보) */
export interface HitCandidate {
  layer: HideLayer
  lon: number
  lat: number
  name: string
  desc: string
  /** 누른 곳에서 거리(m) — 가까운 것부터 */
  dist: number
}

const LAYER_LABEL: Record<HideLayer, string> = { building: '건물', stop: '버스정류소', station: '지하철역', store: '상가', poi: '생활 시설', park: '공원·녹지·하천', facility: '도시계획시설' }

export function hideLayerLabel(l: HideLayer): string {
  return LAYER_LABEL[l]
}

export function bldDesc(b: Bld): string {
  const h = bldHeight(b)
  return `건물 · ${b.name || '이름 없음'} · ${b.floors ? `${b.floors}층` : '층수 모름'}${h ? ` (약 ${Math.round(h)}m)` : ''}`
}

/** 누른 곳(경위도)에서 tolM 안의 점과, 누른 곳을 품은 도형 */
export function featuresAt(d: DiagramData, lon: number, lat: number, tolM: number): HitCandidate[] {
  const out: HitCandidate[] = []
  const pts: [HideLayer, Pt[]][] = [
    ['stop', d.stops],
    ['station', d.stations],
    ['store', d.stores],
    ['poi', d.pois],
  ]
  for (const [layer, list] of pts)
    for (const p of list) {
      const dist = metersBetween(lon, lat, p.lon, p.lat)
      if (dist > tolM) continue
      const extra = layer === 'store' && p.label ? ` (${p.label})` : ''
      out.push({ layer, lon: p.lon, lat: p.lat, name: p.name, desc: `${LAYER_LABEL[layer]} · ${p.name || '이름 없음'}${extra}`, dist })
    }
  for (const b of d.buildings) {
    // 설계안·학생이 더한 건물은 빼기가 아니라 그 목록에서 지움
    if (b.src === 'design' || b.src === 'user') continue
    if (!inside(lon, lat, b.geom)) continue
    const c = centroidOf(b.geom)
    if (c) out.push({ layer: 'building', lon: c[0], lat: c[1], name: b.name, desc: bldDesc(b), dist: tolM + 1 })
  }
  const areas: [HideLayer, Area<Record<string, unknown>>[]][] = [
    ['park', d.parks as Area<Record<string, unknown>>[]],
    ['facility', d.facilities as Area<Record<string, unknown>>[]],
  ]
  for (const [layer, list] of areas)
    for (const a of list) {
      if (!inside(lon, lat, a.geom)) continue
      const c = centroidOf(a.geom)
      if (c) out.push({ layer, lon: c[0], lat: c[1], name: a.name, desc: `${LAYER_LABEL[layer]} · ${a.name || '이름 없음'}`, dist: tolM + 2 })
    }
  return out.sort((a, b) => a.dist - b.dist).slice(0, 12)
}

/** 뺀 자료를 지금 자료에서 찾아 뺀다. 못 찾은 것은 missing (다시 수집으로 자료가 바뀐 경우 등) */
function applyHides(d: DiagramData, hides: HideEdit[], twins: DiagramData['parks'] = [], goneBld: { geom: Areal; name: string }[] = []): { applied: number; missing: HideEdit[] } {
  if (!hides.length) return { applied: 0, missing: [] }
  let applied = 0
  const missing: HideEdit[] = []
  const byLayer = (layer: HideLayer) => hides.filter((h) => h.layer === layer)
  // 점: 3m 안에서 가장 가까운 것 (이름이 같으면 6m까지)
  const dropPoints = (layer: HideLayer, list: Pt[]): Pt[] => {
    const hs = byLayer(layer)
    if (!hs.length) return list
    const drop = new Set<Pt>()
    for (const h of hs) {
      let best: Pt | null = null
      let bd = Infinity
      for (const p of list) {
        if (drop.has(p)) continue
        const dist = metersBetween(h.lon, h.lat, p.lon, p.lat)
        if ((dist <= 3 || (dist <= 6 && h.name && p.name === h.name)) && dist < bd) {
          best = p
          bd = dist
        }
      }
      if (best) {
        drop.add(best)
        applied++
      } else missing.push(h)
    }
    return list.filter((p) => !drop.has(p))
  }
  // 도형: 가운데 점이 6m 안 (또는 기억한 점을 품은 도형 중 이름이 같은 것)
  // gone: 겹쳐서 이미 뺀 것 — 학생이 겹친 것을 저마다 빼 두었으면 '못 찾음'이 아니라 뺀 것으로
  // same: 가장 가까운 것이 이미 뺀 도형이면 남긴 것은 그대로 둠 (건물 — 겹친 둘 중 하나만 빼 두었으면 예전에도 하나는 남았음)
  type Area = { geom: Areal; name: string }
  const dropAreas = <T extends Area>(layer: HideLayer, list: T[], gone: Area[] = [], same = false): T[] => {
    const hs = byLayer(layer)
    if (!hs.length) return list
    const drop = new Set<Area>()
    for (const h of hs) {
      const nearest = (from: Area[]): Area | null => {
        let best: Area | null = null
        let bd = Infinity
        for (const a of from) {
          if (drop.has(a)) continue
          const c = centroidOf(a.geom)
          if (!c) continue
          const dist = metersBetween(h.lon, h.lat, c[0], c[1])
          const ok = dist <= 6 || (h.name && a.name === h.name && inside(h.lon, h.lat, a.geom))
          if (ok && dist < bd) {
            best = a
            bd = dist
          }
        }
        return best
      }
      const best = same ? nearest([...list, ...gone]) : (nearest(list) ?? nearest(gone))
      if (best) {
        drop.add(best)
        applied++
      } else missing.push(h)
    }
    return list.filter((a) => !drop.has(a))
  }
  d.stops = dropPoints('stop', d.stops)
  d.stations = dropPoints('station', d.stations)
  d.stores = dropPoints('store', d.stores)
  d.pois = dropPoints('poi', d.pois)
  // 지하철역은 카카오 생활 시설(지하철역 분류)과 같은 자료 — 한쪽 도판에서 빼면 다른 쪽에서도 뺀다
  const sameStation = (h: HideEdit, p: Pt) => {
    const dist = metersBetween(h.lon, h.lat, p.lon, p.lat)
    return dist <= 3 || (dist <= 6 && !!h.name && p.name === h.name)
  }
  const stHides = byLayer('station')
  const poiHides = byLayer('poi')
  if (stHides.length) d.pois = d.pois.filter((p) => p.kind !== 'SW8' || !stHides.some((h) => sameStation(h, p)))
  if (poiHides.length) d.stations = d.stations.filter((p) => !poiHides.some((h) => sameStation(h, p)))
  d.buildings = dropAreas('building', d.buildings, goneBld, true)
  d.parks = dropAreas('park', d.parks, twins)
  d.facilities = dropAreas('facility', d.facilities)
  return { applied, missing }
}

// ④ 공간정보 › 항목별로 쓸 자료 고르기 (사용자 결정 2026-11-13).
// 1:1,000(예: 2019 촬영·2020 조사)과 1:5,000(예: 2025)을 함께 올리면 예전에는 1:1,000 도엽 안을 모두 1:1,000으로 바꿨으나,
// 1:1,000이 오래돼 지금과 다른 곳이 많아(같은 범위에서 땅 높이가 1m 넘게 다른 곳 34%, 2020에만 있는 건물 약 220동) 항목마다 고르게 한다.
//  - 기본: 새 1:5,000이 있으면 지형(등고선·표고점·옹벽·절성토)·건물·도로경계·인도·도로중심선·하천은 1:5,000,
//          1:5,000에 없거나 훨씬 덜 자세한 것(횡단보도·정류장·가로수·가로등·담장·교통섬)은 1:1,000, 횡단보도는 정밀도로지도가 있으면 정밀도로지도.
//  - 바뀐 곳 자동(기본 켬): 1:1,000을 고른 항목도 '바뀐 곳'(lib/sourceChange) 안은 1:1,000을 빼고 1:5,000으로 바꿔 넣는다(1:5,000에 없는 항목은 빼기만).
//    선(등고선·옹벽·담장·도로중심선 등)은 바뀐 곳 경계에서 잘라 나눈다. 5,000m²가 넘는 면(도로경계처럼 큰 면)은 바꾸지 않는다.
//  - 하천(2026-12-23 사용자): 새 1:5,000이 있으면 늘 1:5,000(1:1,000은 고를 수 없음), 도엽 선에서 잘라 두 해가 겹치지 않게.
//  - 1:1,000 도엽 밖은 지금처럼 1:5,000 (안 씀을 고르면 빼기). 1:5,000 도엽이 없는 1:1,000 범위는 1:5,000을 골라도 1:1,000.
//  - 표고점 보태기(2026-12-03 사용자 결정): 표고점을 1:1,000으로 골라도, 1:1,000 등고선·표고점이 40m 안에 없는 곳은 1:5,000 표고점을 더한다
//    (평지 도엽은 1:1,000 등고선이 몇 개뿐이라 지형이 비었음 — 유스퀘어 동쪽 도엽 등고선 5개·표고점 3개, 같은 곳 1:5,000 표고점은 수십 개).

import { area as turfArea, difference, feature as turfFeature, featureCollection } from '@turf/turf'
import type { Geometry, MultiPolygon, Polygon, Position } from 'geojson'
import { findChanges, inChange, interiorPoint, splitByChange, type Bounds, type ChangeAreas } from '../lib/sourceChange'
import { NGII5_READER_V, NGII_LABEL, ngiiLayer, type Feat, type NgiiKey } from '../sources/ngiiMap'
import type { Project, SourceId } from './types'
import { badContours } from './spotCheck'

export type PickKey = Exclude<NgiiKey, 'walkline' | 'railcenter' | 'railarea' | 'platform'>
/** 한 항목으로 함께 고르는 레이어 (인도 = 면 + 보도 중심선, 철도 = 선로 + 철도 땅 + 승강장·지붕) */
export const PICK_SUBKEYS: Partial<Record<PickKey, NgiiKey[]>> = { walk: ['walk', 'walkline'], rail: ['rail', 'railcenter', 'railarea', 'platform'] }
export const subKeys = (k: PickKey): NgiiKey[] => PICK_SUBKEYS[k] ?? [k]
/** 레이어를 고르는 항목 */
export const pickOf = (k: NgiiKey): PickKey => (k === 'walkline' ? 'walk' : k === 'railcenter' || k === 'railarea' || k === 'platform' ? 'rail' : k)

export const PICK_GROUPS: { title: string; keys: PickKey[] }[] = [
  { title: '지형', keys: ['contour', 'spot', 'wall', 'cutfill', 'garage'] },
  { title: '건물', keys: ['bldg'] },
  { title: '도로', keys: ['road', 'walk', 'center', 'crosswalk', 'safety', 'bridge'] },
  { title: '가로 시설', keys: ['stop', 'tree', 'lamp', 'fence'] },
  { title: '물', keys: ['water'] },
  { title: '철도', keys: ['rail'] },
]
export const PICK_KEYS: PickKey[] = PICK_GROUPS.flatMap((g) => g.keys)
export const PICK_LABEL: Record<PickKey, string> = { ...NGII_LABEL, walk: '인도 (면·보도 중심선)' }

/** 1:5,000에서 처음부터 읽은 항목 */
const BASE5000: PickKey[] = ['contour', 'spot', 'wall', 'cutfill', 'bldg', 'road', 'walk']
/** 1:5,000에서 나중에 읽기 시작한 항목과 그 읽기 판 (그 전에 올린 1:5,000에는 없음 — 다시 올려야): 판 4 = 2026-11-13, 판 5 = 2026-11-16 교량·고가차도, 판 6 = 2026-12-03 지하주차장 출입구, 판 7 = 2026-12-03 철도 */
export const NEW5000: Partial<Record<PickKey, number>> = { center: 4, safety: 4, fence: 4, water: 4, bridge: 5, garage: 6, rail: 7 }
/** 새 1:5,000이 있으면 기본으로 1:5,000 */
const PREFER_NEW: PickKey[] = ['contour', 'spot', 'wall', 'cutfill', 'bldg', 'road', 'walk', 'center', 'water', 'bridge', 'rail']
/** 이보다 큰 면은 바뀐 곳이라도 바꾸지 않음 (도로경계처럼 여러 블록에 걸친 면) */
const BIG_AREA = 5000

export interface PickCtx {
  scaleOf: Map<string, number>
  cover1000: Bounds[]
  cover5000: Bounds[]
  year1000: string | null
  year5000: string | null
  /** 1:5,000이 1:1,000보다 새 것 */
  newer5000: boolean
  /** 올린 1:5,000 중 가장 새 읽기 판 (4 = 도로중심선·교통섬·담장·하천, 5 = 교량·고가차도·하천 구분), 없으면 0 */
  v5000: number
  /** 예전에 올린 1:5,000이 있음 (다시 올리면 도로중심선 등이 더 들어감) */
  old5000: boolean
  hasHd: boolean
}

const yearsOf = (ps: Record<string, unknown>[]) => [...new Set(ps.map((p) => String(p.year ?? '')).filter(Boolean))].sort()

export function pickCtx(project: Project): PickCtx {
  const sheets = (project.collected[ngiiLayer('sheets')]?.features ?? []).map((f) => f.properties)
  const s1 = sheets.filter((p) => Number(p.scale) === 1000)
  const s5 = sheets.filter((p) => Number(p.scale) !== 1000)
  const y1 = yearsOf(s1)
  const y5 = yearsOf(s5)
  const max1 = y1.length ? Number(y1[y1.length - 1]) : NaN
  const min5 = y5.length ? Number(y5[0]) : NaN
  return {
    scaleOf: new Map(sheets.map((p) => [String(p.code), Number(p.scale) || 5000])),
    cover1000: s1.map((p) => p.bounds as Bounds).filter(Boolean),
    cover5000: s5.map((p) => p.bounds as Bounds).filter(Boolean),
    year1000: y1.join('·') || null,
    year5000: y5.join('·') || null,
    newer5000: Number.isFinite(max1) && Number.isFinite(min5) && min5 > max1,
    v5000: Math.max(0, ...s5.map((p) => Number(p.v ?? 0))),
    old5000: s5.some((p) => Number(p.v ?? 0) < NGII5_READER_V),
    hasHd: (project.collected['hd:files']?.features.length ?? 0) > 0,
  }
}

/** 이 항목에 고를 수 있는 자료 (안 씀 포함) */
export function sourcesFor(key: PickKey, ctx: PickCtx): SourceId[] {
  const out: SourceId[] = []
  if (ctx.cover1000.length) out.push('1000')
  const since = NEW5000[key]
  if (ctx.cover5000.length && (BASE5000.includes(key) || (since !== undefined && ctx.v5000 >= since))) out.push('5000')
  if (key === 'crosswalk' && ctx.hasHd) out.push('hd')
  out.push(key === 'bldg' ? 'vworld' : 'off')
  // 하천은 늘 새 자료 (2026-12-23 사용자: "하천은 최신값을 쓰는 게 맞는지") — 옛 하천은 지금 도로·둔치와 어긋남. 예전에 1:1,000을 골라 둔 프로젝트도 저절로 바뀜
  if (key === 'water' && ctx.newer5000 && out.includes('5000')) return out.filter((s) => s !== '1000')
  return out
}

export function defaultPick(key: PickKey, ctx: PickCtx): SourceId {
  const s = sourcesFor(key, ctx)
  if (key === 'crosswalk' && s.includes('hd')) return 'hd'
  if (s.includes('1000') && s.includes('5000')) return ctx.newer5000 && PREFER_NEW.includes(key) ? '5000' : '1000'
  return s.find((x) => x === '1000' || x === '5000') ?? (key === 'bldg' ? 'vworld' : 'off')
}

export type Picks = Record<PickKey, SourceId>

export function effectivePicks(project: Project, ctx: PickCtx): Picks {
  const out = {} as Picks
  for (const k of PICK_KEYS) {
    const want = project.sourcePick?.[k]
    out[k] = want && sourcesFor(k, ctx).includes(want) ? want : defaultPick(k, ctx)
  }
  return out
}

/** 바뀐 곳 자동을 쓸 수 있는지 (두 축척이 다 있고 1:5,000이 새 것) */
export const autoAvailable = (ctx: PickCtx) => ctx.cover1000.length > 0 && ctx.cover5000.length > 0 && ctx.newer5000
export const autoOn = (project: Project, ctx: PickCtx) => autoAvailable(ctx) && project.sourceAuto !== false

/** 자료 그리기·캐시용 서명 */
export function pickSig(project: Project): string {
  const p = project.sourcePick ?? {}
  return `${Object.keys(p)
    .sort()
    .map((k) => `${k}=${p[k]}`)
    .join(',')}|${project.sourceAuto === false ? 'm' : 'a'}`
}

// ───────────────────────── 바뀐 곳 (두 축척 비교, 올린 파일이 같으면 다시 계산하지 않음) ─────────────────────────

let changeCache: { key: string; val: ChangeAreas | null } | null = null

export function changeAreasFor(project: Project, ctx: PickCtx): ChangeAreas | null {
  if (!autoAvailable(ctx)) return null
  const col = project.collected
  const key = `${col[ngiiLayer('sheets')]?.retrieved_at ?? ''}|${(['contour', 'spot', 'bldg'] as const).map((k) => col[ngiiLayer(k)]?.features.length ?? 0).join(',')}|${ctx.cover1000.length},${ctx.cover5000.length}`
  if (changeCache?.key === key) return changeCache.val
  // 높이 오타로 뺀 등고선(높이 칸이 빈 0m 선 등)은 바뀐 곳으로 보지 않게 빼고 견줌 (2026-12-09)
  const bad = badContours(project, ctx)
  const side = (scale: number) => {
    const is = (f: Feat) => (ctx.scaleOf.get(String(f.properties.sheet)) ?? 5000) === scale
    const fs = (k: NgiiKey) => (col[ngiiLayer(k)]?.features ?? []).filter(is)
    return {
      contours: fs('contour')
        .filter((f) => f.geometry && /LineString/.test(f.geometry.type) && !bad?.(f))
        .map((f) => ({ geom: f.geometry as Geometry, z: Number(f.properties.z) })),
      spots: fs('spot')
        .filter((f) => f.geometry?.type === 'Point')
        .map((f) => {
          const c = (f.geometry as { coordinates: number[] }).coordinates
          return { lon: c[0], lat: c[1], z: Number(f.properties.z) }
        }),
      bldgs: fs('bldg')
        .filter((f) => f.geometry && /Polygon/.test(f.geometry.type))
        .map((f) => ({ geom: f.geometry as Geometry, kind: String(f.properties.kind ?? '') })),
    }
  }
  const val = findChanges(ctx.cover1000, ctx.cover5000, side(1000), side(5000))
  changeCache = { key, val }
  return val
}

// ───────────────────────── 항목별로 고른 도형 ─────────────────────────

const inAny = (bs: Bounds[], p: Position) => bs.some((b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3])

function outer(g: Geometry): Position[] | null {
  if (g.type === 'Polygon') return g.coordinates[0] ?? null
  if (g.type === 'MultiPolygon') return g.coordinates.reduce<Position[] | null>((m, p) => (!m || (p[0]?.length ?? 0) > m.length ? p[0] : m), null)
  return null
}

/** 대표점: 점은 그대로, 면은 안쪽 점, 선은 꼭짓점 평균 */
export function repPoint(g: Geometry | null): Position | null {
  if (!g) return null
  if (g.type === 'Point') return g.coordinates
  const o = outer(g)
  if (o && o.length >= 3) return interiorPoint(o.map((p) => [p[0], p[1]] as [number, number]))
  const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
  const pts = lines.flat()
  if (!pts.length) return null
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]
}

function areaM2(g: Geometry, ca: ChangeAreas): number {
  const o = outer(g)
  if (!o) return 0
  let s = 0
  for (let i = 0; i < o.length; i++) {
    const a = o[i]
    const b = o[(i + 1) % o.length]
    s += a[0] * ca.kx * (b[1] * ca.ky) - b[0] * ca.kx * (a[1] * ca.ky)
  }
  return Math.abs(s / 2)
}

const linesOf = (g: Geometry): Position[][] | null => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : null)

/** 선을 바뀐 곳 안(inside=true) 또는 밖 조각만 남긴 도형 (없으면 null) */
function clipLine(f: Feat, ca: ChangeAreas, inside: boolean): Feat | null {
  const ls = linesOf(f.geometry as Geometry)
  if (!ls) return null
  const parts: Position[][] = []
  for (const l of ls) {
    const r = splitByChange(ca, l)
    parts.push(...(inside ? r.inside : r.outside))
  }
  if (!parts.length) return null
  return { ...f, geometry: parts.length === 1 ? { type: 'LineString', coordinates: parts[0] } : { type: 'MultiLineString', coordinates: parts } }
}

export interface PickState {
  ctx: PickCtx
  picks: Picks
  change: ChangeAreas | null
}

export function pickState(project: Project): PickState {
  const ctx = pickCtx(project)
  const picks = effectivePicks(project, ctx)
  return { ctx, picks, change: autoOn(project, ctx) ? changeAreasFor(project, ctx) : null }
}

/**
 * 한 항목의 수치지도 도형 중 고른 자료만 (바뀐 곳은 바꿔 넣음).
 * 정밀도로지도 횡단보도('hd')는 여기서 1:1,000을 그대로 두고 data.ts에서 정밀도로지도가 덮는 곳만 뺀다.
 */
export function selectNgii(project: Project, st: PickState, key: NgiiKey): Feat[] {
  const { ctx, picks, change } = st
  const pick = picks[pickOf(key)]
  if (pick === 'off' || pick === 'vworld') return []
  const feats = (project.collected[ngiiLayer(key)]?.features ?? []) as Feat[]
  if (key === 'water') return oneWater(feats, ctx, pick === '1000')
  const out: Feat[] = []
  const keep1000 = pick === '1000' || pick === 'hd'
  for (const f of feats) {
    const g = f.geometry as Geometry | null
    if (!g) continue
    const scale = ctx.scaleOf.get(String(f.properties.sheet)) ?? 5000
    const rep = repPoint(g)
    if (!rep) continue
    const isLine = /LineString/.test(g.type)
    const swappable = !!change && (isLine || g.type === 'Point' || areaM2(g, change) <= BIG_AREA)
    if (scale === 1000) {
      // 새 자료를 고른 항목: 1:5,000이 덮는 곳의 1:1,000은 뺌
      if (!keep1000 && inAny(ctx.cover5000, rep)) continue
      if (swappable && change) {
        if (isLine) {
          const c = clipLine(f, change, false)
          if (c) out.push(c)
          continue
        }
        if (inChange(change, rep[0], rep[1])) continue
      }
      out.push(f)
      continue
    }
    // 1:5,000: 1:1,000 도엽 밖은 그대로
    if (!inAny(ctx.cover1000, rep) || pick === '5000') {
      out.push(f)
      continue
    }
    // 1:1,000을 고른 항목: 바뀐 곳 안만 1:5,000으로
    if (swappable && change) {
      if (isLine) {
        const c = clipLine(f, change, true)
        if (c) out.push(c)
        continue
      }
      if (inChange(change, rep[0], rep[1])) out.push(f)
    }
  }
  return out
}

/**
 * 보도를 1:5,000으로 쓸 때 1:1,000 연석선 (2026-12-23): 1:5,000 보도 면은 차도 쪽 변이 1.5~2.5m 어긋나 차도를 넘음.
 * 1:1,000 선은 정밀도로지도 연석과 10cm 안쪽이라, 그 사이 바뀌지 않은 곳에서는 변을 맞추는 데 씀.
 */
export function oldKerbs(project: Project, st: PickState): Feat[] {
  const { ctx, picks, change } = st
  if (picks.walk !== '5000' || !ctx.cover1000.length) return []
  return ((project.collected[ngiiLayer('walkline')]?.features ?? []) as Feat[]).flatMap((f) => {
    if (!f.geometry || !/LineString/.test(f.geometry.type) || ctx.scaleOf.get(String(f.properties.sheet)) !== 1000) return []
    if (!change) return [f]
    const c = clipLine(f, change, false)
    return c ? [c] : []
  })
}

/**
 * 하천·호수 면: 고른 축척의 도엽 안은 그 자료만, 밖은 다른 축척을 도엽 선에서 잘라 이음 (2026-12-23).
 * 하천은 도엽 여러 장에 걸친 큰 면이라, 대표점 하나로 고르면 두 해의 물이 겹쳐 들어갔음 (유스퀘어 1km 안 5,800㎡).
 */
function oneWater(feats: Feat[], ctx: PickCtx, old: boolean): Feat[] {
  const cover = old ? ctx.cover1000 : ctx.cover5000
  const is1000 = (f: Feat) => (ctx.scaleOf.get(String(f.properties.sheet)) ?? 5000) === 1000
  return feats.flatMap((f) => {
    if (!f.geometry) return []
    if (is1000(f) === old || !cover.length) return [f]
    const [w, s, e, n] = bboxOf(f.geometry)
    const hits = cover.filter((b) => b[0] < e && b[2] > w && b[1] < n && b[3] > s)
    if (!hits.length) return [f]
    if (hits.some((b) => b[0] <= w && b[2] >= e && b[1] <= s && b[3] >= n)) return []
    try {
      const sheet = (b: Bounds) => turfFeature<Polygon>({ type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] })
      const left = difference(featureCollection<Polygon | MultiPolygon>([turfFeature(f.geometry as Polygon | MultiPolygon), ...hits.map(sheet)]))
      return left && turfArea(left) > 20 ? [{ ...f, geometry: left.geometry as Geometry }] : []
    } catch {
      // 자르지 못하면 예전처럼 대표점으로
      const rep = repPoint(f.geometry)
      return rep && !inAny(cover, rep) ? [f] : []
    }
  })
}

/** 1:1,000 등고선·표고점에서 이만큼 떨어진 1:5,000 표고점만 보탬(m) */
export const SPOT_FILL_M = 40

/**
 * 표고점을 1:1,000으로 고른 경우 1:1,000 자료가 성긴 곳에 보탤 1:5,000 표고점 (고른 등고선·표고점에서 40m 넘게 떨어진 것만).
 * @param chosen 이미 고른 등고선·표고점 (selectNgii 결과)
 */
/**
 * 지형(등고선)을 1:1,000으로 골랐고 1:5,000도 올렸으면, 지형에 반씩 섞을 1:5,000 등고선·표고점 전부 (2026-12-10 — lib/terrainFine 1:5,000 반 섞기,
 * docs/지형-등고선-조사.md). 도판에 그리는 등고선은 고른 자료 그대로이고 이것은 지형 면에만 씀
 */
export function other5000Terrain(project: Project, st: PickState): { contour: Feat[]; spot: Feat[] } | null {
  const { ctx, picks } = st
  if (picks.contour !== '1000' || !ctx.cover5000.length || !ctx.cover1000.length) return null
  const of5 = (k: 'contour' | 'spot') => ((project.collected[ngiiLayer(k)]?.features ?? []) as Feat[]).filter((f) => f.geometry && (ctx.scaleOf.get(String(f.properties.sheet)) ?? 5000) !== 1000)
  const contour = of5('contour')
  const spot = of5('spot')
  return contour.length + spot.length ? { contour, spot } : null
}

export function supplementSpots(project: Project, st: PickState, chosen: { contour: Feat[]; spot: Feat[] }): Feat[] {
  const { ctx, picks } = st
  if (picks.spot !== '1000' || !ctx.cover5000.length || !ctx.cover1000.length) return []
  const have = new Set(chosen.spot)
  const cand = ((project.collected[ngiiLayer('spot')]?.features ?? []) as Feat[]).filter(
    (f) => f.geometry?.type === 'Point' && (ctx.scaleOf.get(String(f.properties.sheet)) ?? 5000) !== 1000 && !have.has(f),
  )
  if (!cand.length) return []
  const c0 = (cand[0].geometry as { coordinates: number[] }).coordinates
  const kx = 111320 * Math.cos((c0[1] * Math.PI) / 180)
  const ky = 110574
  const D = SPOT_FILL_M
  const grid = new Map<string, number[]>()
  const key = (x: number, y: number) => `${Math.floor(x / D)},${Math.floor(y / D)}`
  const put = (lon: number, lat: number) => {
    const x = lon * kx
    const y = lat * ky
    const k = key(x, y)
    const a = grid.get(k)
    if (a) a.push(x, y)
    else grid.set(k, [x, y])
  }
  for (const f of chosen.spot) if (f.geometry?.type === 'Point') put(f.geometry.coordinates[0], f.geometry.coordinates[1])
  for (const f of chosen.contour) {
    const ls = f.geometry ? linesOf(f.geometry as Geometry) : null
    for (const l of ls ?? [])
      for (let i = 0; i < l.length; i++) {
        put(l[i][0], l[i][1])
        if (i + 1 < l.length) {
          // 긴 변은 10m마다
          const n = Math.floor(Math.hypot((l[i + 1][0] - l[i][0]) * kx, (l[i + 1][1] - l[i][1]) * ky) / 10)
          for (let j = 1; j <= n; j++) put(l[i][0] + ((l[i + 1][0] - l[i][0]) * j) / (n + 1), l[i][1] + ((l[i + 1][1] - l[i][1]) * j) / (n + 1))
        }
      }
  }
  return cand.filter((f) => {
    const [lon, lat] = (f.geometry as { coordinates: number[] }).coordinates
    const x = lon * kx
    const y = lat * ky
    const gx = Math.floor(x / D)
    const gy = Math.floor(y / D)
    for (let i = gx - 1; i <= gx + 1; i++)
      for (let j = gy - 1; j <= gy + 1; j++) {
        const a = grid.get(`${i},${j}`)
        if (!a) continue
        for (let k = 0; k < a.length; k += 2) if (Math.hypot(a[k] - x, a[k + 1] - y) < D) return false
      }
    return true
  })
}

/** 고리 안 점 (경위도 그대로 — 작은 범위라 충분) */
function inOuter(p: Position, g: Geometry): boolean {
  const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((q) => q[0]) : []
  return rings.some((r) => {
    let ins = false
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i]
      const [xj, yj] = r[j]
      if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) ins = !ins
    }
    return ins
  })
}

/**
 * 다리·고가를 1:1,000으로 골라도, 1:1,000이 덮지 않는 1:5,000 교량·고가차도는 보탬 (2026-12-03 동운고가 —
 * 1:1,000 도엽은 고가 조각이 빠지거나 없는 곳이 있어, 연도를 모르는 묶음에서 기본이 1:1,000이 되면 고가가 빠졌음).
 * 넓이로 판단: 1:1,000에 20% 안 덮이면 통째로, 80% 넘게 덮이면 뺌, 그 사이면 덮이지 않은 부분만(20㎡ 넘는 조각)
 * — 처음엔 대표점 하나로 판단해 58%만 덮인 북서 갈래가 통째로 빠지고 96% 덮인 조각이 겹쳐 들어갔음.
 */
export function supplementBridges(project: Project, st: PickState, chosen: Feat[]): Feat[] {
  const { ctx, picks } = st
  if (picks.bridge !== '1000' || !ctx.cover5000.length) return []
  const have = new Set(chosen)
  const chosenPolys = chosen.filter((f) => f.geometry && /Polygon/.test(f.geometry.type)).map((f) => ({ f, b: bboxOf(f.geometry as Geometry) }))
  const out: Feat[] = []
  for (const f of (project.collected[ngiiLayer('bridge')]?.features ?? []) as Feat[]) {
    if (!f.geometry || !/Polygon/.test(f.geometry.type) || have.has(f) || (ctx.scaleOf.get(String(f.properties.sheet)) ?? 5000) === 1000) continue
    const g = f.geometry as Geometry
    const bb = bboxOf(g)
    const over = chosenPolys.filter(({ b }) => !(b[2] < bb[0] || b[0] > bb[2] || b[3] < bb[1] || b[1] > bb[3]))
    if (!over.length) {
      out.push(f)
      continue
    }
    // 2m 칸으로 덮인 비율
    const ky = 1 / 110574
    const kx = 1 / (111320 * Math.cos((((bb[1] + bb[3]) / 2) * Math.PI) / 180))
    let n = 0
    let cov = 0
    for (let x = bb[0]; x <= bb[2]; x += 2 * kx)
      for (let y = bb[1]; y <= bb[3]; y += 2 * ky) {
        if (!inOuter([x, y], g)) continue
        n++
        if (over.some(({ f: o }) => inOuter([x, y], o.geometry as Geometry))) cov++
      }
    const r = n ? cov / n : 1
    if (r < 0.2) out.push(f)
    else if (r <= 0.8) {
      try {
        const diff = difference(featureCollection([turfFeature(g as Polygon | MultiPolygon), ...over.map(({ f: o }) => turfFeature(o.geometry as Polygon | MultiPolygon))]))
        // 두 축척이 같은 다리를 조금 다르게 그려 남은 띠(평균 폭 3m 아래)는 다리가 아님 — 테두리만 남은 조각이 다리 하나로 서
        // 있었음 (2026-12-26 여수 제2산단IC1교·신기교)
        const rest = !diff ? [] : diff.geometry.type === 'Polygon' ? [diff.geometry.coordinates] : diff.geometry.coordinates
        const solid = rest.filter((rings) => {
          const p = { type: 'Polygon', coordinates: rings } as Polygon
          const round = rings.reduce((s, ring) => s + ring.reduce((l, v, i) => (i ? l + Math.hypot((v[0] - ring[i - 1][0]) / kx, (v[1] - ring[i - 1][1]) / ky) : l), 0), 0)
          const area = turfArea(turfFeature(p))
          return area > 20 && (2 * area) / Math.max(1, round) > 3
        })
        if (solid.length) out.push({ ...f, geometry: (solid.length === 1 ? { type: 'Polygon', coordinates: solid[0] } : { type: 'MultiPolygon', coordinates: solid }) as Geometry })
      } catch {
        // 도형 계산이 실패하면 통째로
        out.push(f)
      }
    }
  }
  return out
}

/** 1:1,000 승강장에서 이만큼 떨어진 1:5,000 승강장만 보탬(m) */
const PLATFORM_FILL_M = 20

/**
 * 철도를 1:1,000으로 골라도, 1:1,000에 없는 1:5,000 승강장·지붕은 보탬 (2026-12-03 광주송정역 — 1:1,000 도엽은 역을 새로 짓기 전이라
 * 승강장이 하나도 없고 1:5,000에는 10개). 같은 종류(승강장·지붕)의 고른 1:1,000 도형 안이거나 그 가운데에서 20m 안이면 뺌
 */
export function supplementPlatforms(project: Project, st: PickState, chosen: Feat[]): Feat[] {
  const { ctx, picks } = st
  if (picks.rail !== '1000' || !ctx.cover5000.length) return []
  const have = new Set(chosen)
  const mine = chosen.filter((f) => f.geometry && /Polygon/.test(f.geometry.type)).map((f) => ({ f, rep: repPoint(f.geometry as Geometry), roof: f.properties.roof === true }))
  const out: Feat[] = []
  for (const f of (project.collected[ngiiLayer('platform')]?.features ?? []) as Feat[]) {
    if (!f.geometry || !/Polygon/.test(f.geometry.type) || have.has(f) || (ctx.scaleOf.get(String(f.properties.sheet)) ?? 5000) === 1000) continue
    const rep = repPoint(f.geometry as Geometry)
    if (!rep) continue
    const roof = f.properties.roof === true
    const ky = 110574
    const kx = 111320 * Math.cos((rep[1] * Math.PI) / 180)
    const near = mine.some(
      (o) => o.roof === roof && (inOuter(rep, o.f.geometry as Geometry) || (o.rep && Math.hypot((o.rep[0] - rep[0]) * kx, (o.rep[1] - rep[1]) * ky) < PLATFORM_FILL_M)),
    )
    if (!near) out.push(f)
  }
  return out
}

function bboxOf(g: Geometry): [number, number, number, number] {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const rings = g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : []
  for (const r of rings)
    for (const [x, y] of r) {
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
    }
  return [x0, y0, x1, y1]
}

// ───────────────────────── 글 ─────────────────────────

export const SOURCE_SHORT: Record<SourceId, string> = { '1000': '1:1,000', '5000': '1:5,000', hd: '정밀도로지도', vworld: '브이월드', off: '안 씀' }

/** '1:5,000(2025년)' · '1:1,000(2020년, 바뀐 곳은 1:5,000 2025년)' 같은 글 */
export function pickText(st: PickState, key: PickKey): string {
  const { ctx, picks, change } = st
  const p = picks[key]
  const y = (s: '1000' | '5000') => {
    const v = s === '1000' ? ctx.year1000 : ctx.year5000
    return v ? `${v}년` : ''
  }
  if (p === '1000') {
    const swap = change && sourcesFor(key, ctx).includes('5000') ? `, 바뀐 곳은 1:5,000 ${y('5000')}` : change ? ', 바뀐 곳은 뺌' : ''
    const fill = key === 'spot' && ctx.cover5000.length ? `1:1,000 자료가 성긴 곳은 1:5,000 표고점을 보탬` : ''
    const inner = [y('1000') + swap, fill].filter(Boolean).join(', ').replace(/^, /, '')
    return inner ? `1:1,000(${inner})` : '1:1,000'
  }
  if (p === '5000') return `1:5,000(${y('5000')})`
  if (p === 'hd') return `정밀도로지도${ctx.cover1000.length ? ` + 정밀도로지도가 없는 곳은 1:1,000(${y('1000')})` : ''}`
  return SOURCE_SHORT[p]
}

/** 출처 기록에 남길 한 줄 */
export function pickSummary(project: Project): string {
  const st = pickState(project)
  if (!st.ctx.cover1000.length || !(st.ctx.cover5000.length || st.ctx.hasHd)) return ''
  const parts = PICK_GROUPS.map((g) => {
    const byText = new Map<string, string[]>()
    for (const k of g.keys) {
      const t = pickText(st, k)
      byText.set(t, [...(byText.get(t) ?? []), PICK_LABEL[k]])
    }
    return [...byText.entries()].map(([t, ls]) => `${ls.join(', ')} ${t}`).join('; ')
  })
  return `항목별 자료(1:1,000 도엽 안) — ${parts.join(' / ')}.`
}

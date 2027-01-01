// 대지 경계·반경을 기준으로 공공데이터를 모아 오는 작업.
// 결과는 프로젝트에 넣기 전 단계의 원자료이며, 출처 기록과 사실 카드는 model/applyCollection.ts가 만든다.

import { areaToAreaDistanceM, centerOf, expandedBoxFilter, queryPolygonWkt, radiusSquare, intersects, SQUARE_AREA_RATIO, type Areal } from '../lib/geo'
import type { ParcelRef, Project } from '../model/types'
import { hubRun, registerForParcel, type RegisterParcel } from './buildingRegister'
import type { DataCategory } from './categories'
import type { ApiKeys } from './keys'
import { toParcel } from './parcels'
import {
  households,
  industries,
  latestYear,
  populationSeries,
  regionAt,
  statsAreasAround,
  type HouseholdYear,
  type IndustryRow,
  type PopulationYear,
  type SgisRegion,
  type StatsAreaFeature,
} from './sgis'
import { analyzeTerrain, type TerrainAnalysis } from '../lib/terrainSite'
import { climateNear, type ClimateResult } from './climate'
import { toSnapshot, trafficInBox, type SpeedSnapshot } from './its'
import { networkAround, type NetworkResult } from './network'
import { windNear, type WindResult } from './wind'
import { poisAround, type PoiCategoryResult } from './kakao'
import { storesAround, type StoresResult } from './stores'
import { busStopsAround, type TransitResult } from './transit'
import { ALL_LAYERS, layerCategory, type CollectLayer } from './vworldLayers'
import { LAND_CHAR_PATH, LAND_DATASETS, nedByDong, nedForParcel } from './vworldLand'
import { PARCEL_LAYER, queryFeatures, queryFeaturesInArea, reverseGeocode, VWorldError, type GeoFeature, type VWorldConfig } from './vworld'
import { footprintsOf } from '../lib/bareTerrain'
import { terrainAround, terrainSourceLabel } from '../lib/terrain'

export type CollectState = 'pending' | 'running' | 'ok' | 'empty' | 'error'

export interface CollectProgress {
  id: string
  label: string
  group: string
  state: CollectState
  count?: number
  message?: string
  /** 이번에 고르지 않았거나 받지 못해 그대로 둔 자료 — 그 자료를 받은 때 (model/keepCollected) */
  kept?: string
}

export interface LayerOutcome {
  layer: CollectLayer
  state: 'ok' | 'empty' | 'error'
  features: GeoFeature[]
  total: number
  truncated: boolean
  url: string
  error: string | null
  retrievedAt: string
  scopeLabel: string
}

export interface LandParcelResult {
  pnu: string
  addr: string
  jibun: string
  items: Record<string, unknown>[]
  usedPnu: string
  error: string | null
}

export interface LandOutcome {
  retrievedAt: string
  datasets: Record<string, { url: string; parcels: LandParcelResult[] }>
}

/** 반경 안 모든 필지의 토지특성 (지형높이·형상·도로접면·이용상황) — 도판용 */
export interface LandAreaParcel {
  hg: string
  frm: string
  road: string
  use: string
  year: string
}

export interface LandAreaOutcome {
  retrievedAt: string
  url: string
  dongs: number
  byPnu: Record<string, LandAreaParcel>
  error: string | null
}

export interface RegisterOutcome {
  retrievedAt: string
  parcels: RegisterParcel[]
  adjacentError: string | null
}

export interface SgisOutcome {
  retrievedAt: string
  wants: { population: boolean; business: boolean }
  region: SgisRegion | null
  latestYear: number | null
  series: PopulationYear[]
  householdsLatest: HouseholdYear | null
  householdsFirst: HouseholdYear | null
  industriesLatest: IndustryRow[]
  industriesBase: IndustryRow[]
  baseYear: number | null
  statsAreas: StatsAreaFeature[]
  errors: { part: 'population' | 'statsArea' | 'business'; message: string }[]
}

/** 지형 분석 요약 (격자 자체는 저장하지 않고 도판에서 다시 받는다) */
export interface TerrainSummary {
  source: TerrainAnalysis['grid']['source']
  version: string | null
  /** 공개 지형에서 건물 높이를 걸렀는지 */
  bare?: boolean
  coverage: number
  high: TerrainAnalysis['high']
  low: TerrainAnalysis['low']
  site: TerrainAnalysis['site']
  slopeShare: number[]
}

/** 공공데이터포털·카카오 수집 결과 (실패하면 error에 사유) */
export interface ApiOutcome<T> {
  retrievedAt: string
  result: T | null
  error: string | null
}

export interface CollectOutcome {
  radiusM: number
  center: [number, number]
  address: { road?: string; parcel?: string } | null
  addressError: string | null
  addressAt: string
  layers: LayerOutcome[]
  land?: LandOutcome
  landArea?: LandAreaOutcome
  register?: RegisterOutcome
  sgis?: SgisOutcome
  transit?: ApiOutcome<TransitResult>
  climate?: ApiOutcome<ClimateResult>
  wind?: ApiOutcome<WindResult>
  speed?: ApiOutcome<SpeedSnapshot>
  network?: ApiOutcome<NetworkResult>
  stores?: ApiOutcome<StoresResult>
  poi?: ApiOutcome<PoiCategoryResult[]>
  terrain?: ApiOutcome<TerrainSummary>
  selection: DataCategory[]
  finishedAt: string
}

function errorText(e: unknown): string {
  if (e instanceof VWorldError) return `${e.code} — ${e.message}`
  return e instanceof Error ? e.message : String(e)
}

/** 동시에 너무 많이 요청하지 않도록 몇 개씩 나눠 실행 */
async function runPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]
      await worker(item)
    }
  })
  await Promise.all(runners)
}

const MAX_LAND_PARCELS = 40
const MAX_SITE_REGISTER = 20
const MAX_ADJACENT = 30

interface CollectInput {
  config: VWorldConfig
  keys: ApiKeys
  boundary: Areal
  parcels: ParcelRef[]
  radiusM: number
  selection: DataCategory[]
  /** 같은 대지·반경에서 전에 받은 자료 — 건물을 이번에 받지 않거나 못 받았을 때 지형 거르기에 씀 */
  prior?: Project['collected']
}

export async function collectSiteData(input: CollectInput, onProgress: (p: CollectProgress[]) => void): Promise<CollectOutcome> {
  const { config, keys, boundary, parcels, radiusM, selection } = input
  const want = (c: DataCategory) => selection.includes(c)
  const center = centerOf(boundary)
  const siteWkt = queryPolygonWkt(boundary)
  const pointWkt = `POINT(${center[0].toFixed(7)} ${center[1].toFixed(7)})`

  const layers = ALL_LAYERS.filter((l) => {
    const c = layerCategory(l)
    // 실시간 속도는 표준노드링크 도형에 칠하므로 '도로'를 고르지 않아도 받는다
    if (l.id === 'LT_L_MOCTLINK' && want('traffic')) return true
    return c === null || want(c)
  })

  const progress: CollectProgress[] = layers.map((l) => ({ id: l.id, label: l.label, group: l.group, state: 'pending' }))
  if (want('land')) for (const d of LAND_DATASETS) progress.push({ id: d.id, label: d.label, group: '토지', state: 'pending' })
  if (want('land')) progress.push({ id: 'ned:landCharArea', label: '반경 안 필지의 지형·도로접면 (토지특성)', group: '토지', state: 'pending' })
  if (want('register')) progress.push({ id: 'hub:register', label: '건축물대장 (대지 + 맞닿은 필지)', group: '건물', state: 'pending' })
  if (want('population')) {
    progress.push({ id: 'sgis:population', label: '행정동 인구·가구 추이', group: '인구·사업체', state: 'pending' })
    progress.push({ id: 'sgis:statsarea', label: '반경 안 집계구 분포', group: '인구·사업체', state: 'pending' })
  }
  if (want('business')) progress.push({ id: 'sgis:business', label: '사업체·산업 구조', group: '인구·사업체', state: 'pending' })
  if (want('transit')) progress.push({ id: 'tago:stops', label: '버스정류소·경유 노선', group: '대중교통·기후', state: 'pending' })
  if (want('climate')) progress.push({ id: 'kma:asos', label: '가까운 관측소 기후 (최근 3년)', group: '대중교통·기후', state: 'pending' })
  if (want('climate')) progress.push({ id: 'kma:wind', label: '바람장미 (관측소 매시 자료 3년)', group: '대중교통·기후', state: 'pending' })
  if (want('traffic')) progress.push({ id: 'its:speed', label: '실시간 도로 속도 (지금 한 장면)', group: '교통', state: 'pending' })
  if (want('network')) progress.push({ id: 'network', label: '길의 연결 (선택도·도보권·가구 계산)', group: '교통', state: 'pending' })
  if (want('env')) progress.push({ id: 'env', label: '일조·하늘·가시권·바람·열쾌적 (수집이 끝나면 계산)', group: '환경 계산', state: 'pending' })
  if (want('stores')) progress.push({ id: 'sbiz:stores', label: '상가업소 업종', group: '상권', state: 'pending' })
  if (want('poi')) progress.push({ id: 'kakao:poi', label: '주변 생활 시설 (카카오)', group: '주변 시설', state: 'pending' })
  if (want('terrain')) progress.push({ id: 'terrain', label: '지형 (10m 격자)', group: '토지', state: 'pending' })

  const report = () => onProgress(progress.map((p) => ({ ...p })))
  const set = (id: string, patch: Partial<CollectProgress>) => {
    const p = progress.find((x) => x.id === id)
    if (p) Object.assign(p, patch)
    report()
  }
  report()

  // ── 브이월드 레이어
  const layerOutcomes: LayerOutcome[] = []
  const layerTask = runPool(layers, 4, async (layer) => {
    set(layer.id, { state: 'running' })
    const geomFilter = layer.scope === 'center' ? pointWkt : layer.scope === 'site' ? siteWkt : ''
    const scopeLabel = layer.scope === 'center' ? '대지 중심점' : layer.scope === 'site' ? '대지 경계' : `반경 ${radiusM}m(감싼 정사각형)`
    const retrievedAt = new Date().toISOString()
    try {
      // 반경이 1km보다 넓으면 받는 개수 한도를 넓이만큼 늘림 (2026-11-18: 반경 직접 입력 최대 3km — 건물 등이 잘리지 않게)
      // 2026-12-19: 반경을 감싼 정사각형으로 받으므로 넓이가 원의 4/π배 — 한도도 그만큼 (1km 기준 한도는 원 넓이 기준이었음)
      const areaK = layer.scope === 'center' || layer.scope === 'site' ? 1 : Math.max(1, (radiusM / 1000) ** 2 * SQUARE_AREA_RATIO)
      const maxFeatures = areaK > 1 ? Math.round((layer.maxFeatures ?? 3000) * areaK) : layer.maxFeatures
      // 반경 조회는 넓으면 칸으로 나눠 받음 (브이월드 10㎢ 한도) — 받는 동안 몇 건째인지 알림
      const fmtN = (n: number) => n.toLocaleString('ko-KR')
      const r =
        layer.scope === 'center' || layer.scope === 'site'
          ? await queryFeatures(config, { layerId: layer.id, geomFilter, geometry: layer.geometry, maxFeatures, onPage: (got, total) => set(layer.id, { state: 'running', message: `${fmtN(got)}/${fmtN(total)}건 받는 중` }) })
          : await queryFeaturesInArea(config, {
              layerId: layer.id,
              area: radiusSquare(center, radiusM),
              maxVertices: 70,
              geometry: layer.geometry,
              maxFeatures,
              onProgress: (got, tile, tiles) => set(layer.id, { state: 'running', message: `${fmtN(got)}건 받는 중${tiles > 1 ? ` (범위를 ${tiles}칸으로 나눠 ${tile}번째)` : ''}` }),
            })
      const state = r.features.length > 0 ? 'ok' : 'empty'
      layerOutcomes.push({ layer, state, ...r, error: null, retrievedAt, scopeLabel })
      set(layer.id, {
        state,
        count: r.features.length,
        message: r.truncated ? `전체 ${r.total}건 중 ${r.features.length}건까지만 받음` : undefined,
      })
    } catch (e) {
      layerOutcomes.push({ layer, state: 'error', features: [], total: 0, truncated: false, url: '', error: errorText(e), retrievedAt, scopeLabel })
      set(layer.id, { state: 'error', message: errorText(e) })
    }
  })

  // ── 토지 (필지별)
  const landTask = (async (): Promise<LandOutcome | undefined> => {
    if (!want('land')) return undefined
    const targets = parcels.slice(0, MAX_LAND_PARCELS)
    const out: LandOutcome = { retrievedAt: new Date().toISOString(), datasets: {} }
    for (const d of LAND_DATASETS) {
      set(d.id, { state: 'running' })
      const results: LandParcelResult[] = []
      let url = ''
      await runPool(targets, 4, async (p) => {
        try {
          const r = await nedForParcel(config, d.path, p.pnu, p.addr, d.extra)
          url = url || r.url
          results.push({ pnu: p.pnu, addr: p.addr, jibun: p.jibun, items: r.items, usedPnu: r.usedPnu, error: null })
        } catch (e) {
          results.push({ pnu: p.pnu, addr: p.addr, jibun: p.jibun, items: [], usedPnu: p.pnu, error: errorText(e) })
        }
      })
      out.datasets[d.id] = { url, parcels: results }
      const withData = results.filter((r) => r.items.length > 0).length
      const failed = results.filter((r) => r.error).length
      set(d.id, {
        state: failed === results.length && results.length > 0 ? 'error' : withData > 0 ? 'ok' : 'empty',
        count: withData,
        message: [
          parcels.length > MAX_LAND_PARCELS ? `필지 ${MAX_LAND_PARCELS}개까지만 조회` : '',
          failed ? `${failed}필지 오류: ${results.find((r) => r.error)?.error}` : '',
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
      })
    }
    return out
  })()

  // ── 반경 안 필지 전체의 토지특성 (연속지적도 결과의 법정동별로 한 번씩)
  const landAreaTask = (async (): Promise<LandAreaOutcome | undefined> => {
    if (!want('land')) return undefined
    await layerTask
    const cad = layerOutcomes.find((o) => o.layer.kind === 'cadastral')
    const out: LandAreaOutcome = { retrievedAt: new Date().toISOString(), url: '', dongs: 0, byPnu: {}, error: null }
    if (!cad || cad.state !== 'ok') {
      set('ned:landCharArea', { state: cad?.state === 'error' ? 'error' : 'empty', message: '반경 안 필지를 받지 못해 건너뜀' })
      return out
    }
    set('ned:landCharArea', { state: 'running' })
    const dongs = new Map<string, string>()
    for (const f of cad.features) {
      const pnu = String(f.properties.pnu ?? '')
      if (pnu.length === 19 && !dongs.has(pnu.slice(0, 10))) dongs.set(pnu.slice(0, 10), String(f.properties.addr ?? ''))
    }
    out.dongs = dongs.size
    const errors: string[] = []
    let cut = 0
    // 올해 조사부터, 아직 안 나왔으면(1~4월) 지난해
    const thisYear = new Date().getFullYear()
    const years = [String(thisYear), String(thisYear - 1)]
    await runPool([...dongs.entries()], 3, async ([prefix, addr]) => {
      try {
        const r = await nedByDong(config, LAND_CHAR_PATH, prefix, addr, { years })
        cut += r.cut
        out.url = out.url || r.url
        for (const it of r.items) {
          const pnu = String(it.pnu ?? '')
          const year = String(it.stdrYear ?? '')
          const prev = out.byPnu[pnu]
          if (prev && prev.year >= year) continue
          out.byPnu[pnu] = {
            hg: String(it.tpgrphHgCodeNm ?? ''),
            frm: String(it.tpgrphFrmCodeNm ?? ''),
            road: String(it.roadSideCodeNm ?? ''),
            use: String(it.ladUseSittnNm ?? ''),
            year,
          }
        }
      } catch (e) {
        errors.push(errorText(e))
      }
    })
    const n = Object.keys(out.byPnu).length
    if (errors.length === dongs.size && dongs.size > 0) out.error = errors[0]
    set('ned:landCharArea', {
      state: out.error ? 'error' : n > 0 ? 'ok' : 'empty',
      count: n,
      message: [`법정동 ${dongs.size}곳`, cut ? `${cut.toLocaleString('ko-KR')}줄은 너무 많아 못 받음` : '', errors.length ? `${errors.length}곳 오류: ${errors[0]}` : ''].filter(Boolean).join(' · '),
    })
    return out
  })()

  // ── 건축물대장 (대지 + 맞닿은 필지)
  const registerTask = (async (): Promise<RegisterOutcome | undefined> => {
    if (!want('register')) return undefined
    set('hub:register', { state: 'running' })
    const out: RegisterOutcome = { retrievedAt: new Date().toISOString(), parcels: [], adjacentError: null }
    const sitePnus = new Set(parcels.map((p) => p.pnu))
    const targets: { pnu: string; addr: string; role: 'site' | 'adjacent' }[] = parcels
      .slice(0, MAX_SITE_REGISTER)
      .map((p) => ({ pnu: p.pnu, addr: p.addr, role: 'site' }))
    try {
      const r = await queryFeatures(config, {
        layerId: PARCEL_LAYER.id,
        geomFilter: expandedBoxFilter(boundary, 0.0001),
        geometry: true,
        maxFeatures: 400,
      })
      const adjacent = r.features
        .map((f) => toParcel(f))
        .filter((p): p is ParcelRef => !!p && !sitePnus.has(p.pnu))
        .map((p) => ({ p, d: areaToAreaDistanceM(p.geometry, boundary) }))
        .filter((x) => x.d <= 1.5)
        .sort((a, b) => a.d - b.d)
        .slice(0, MAX_ADJACENT)
      for (const { p } of adjacent) targets.push({ pnu: p.pnu, addr: p.addr, role: 'adjacent' })
    } catch (e) {
      out.adjacentError = errorText(e)
    }
    const run = hubRun()
    await runPool(targets, 4, async (t) => {
      out.parcels.push(await registerForParcel(keys, t.pnu, t.addr, t.role, run))
    })
    const errors = out.parcels.filter((p) => p.error)
    const buildings = out.parcels.reduce((n, p) => n + p.titles.length, 0)
    set('hub:register', {
      state: errors.length === out.parcels.length && out.parcels.length > 0 ? 'error' : buildings > 0 ? 'ok' : 'empty',
      count: buildings,
      message:
        [
          `대지 ${targets.filter((t) => t.role === 'site').length}필지 · 맞닿은 ${targets.filter((t) => t.role === 'adjacent').length}필지`,
          errors.length ? `오류 ${errors.length}건: ${errors[0].error}` : '',
          out.adjacentError ? `맞닿은 필지 찾기 실패: ${out.adjacentError}` : '',
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
    })
    return out
  })()

  // ── SGIS
  const sgisTask = (async (): Promise<SgisOutcome | undefined> => {
    if (!want('population') && !want('business')) return undefined
    const out: SgisOutcome = {
      retrievedAt: new Date().toISOString(),
      wants: { population: want('population'), business: want('business') },
      region: null,
      latestYear: null,
      series: [],
      householdsLatest: null,
      householdsFirst: null,
      industriesLatest: [],
      industriesBase: [],
      baseYear: null,
      statsAreas: [],
      errors: [],
    }
    const ids = [want('population') && 'sgis:population', want('population') && 'sgis:statsarea', want('business') && 'sgis:business'].filter(
      Boolean,
    ) as string[]
    for (const id of ids) set(id, { state: 'running' })
    try {
      out.region = await regionAt(keys, center[0], center[1])
      out.latestYear = await latestYear(keys, out.region.admCd)
    } catch (e) {
      const msg = errorText(e)
      for (const id of ids) set(id, { state: 'error', message: msg })
      out.errors.push({ part: 'population', message: msg })
      return out
    }
    const region = out.region
    const latest = out.latestYear
    const firstYear = 2015

    const jobs: Promise<void>[] = []
    if (want('population') || want('business')) {
      jobs.push(
        (async () => {
          try {
            out.series = await populationSeries(keys, region.admCd, firstYear, latest)
            if (want('population')) {
              out.householdsLatest = await households(keys, region.admCd, latest)
              out.householdsFirst = await households(keys, region.admCd, firstYear).catch(() => null)
              set('sgis:population', { state: out.series.length ? 'ok' : 'empty', count: out.series.length, message: `${region.name} · ${out.series[0]?.year ?? '-'}~${latest}년` })
            }
          } catch (e) {
            out.errors.push({ part: 'population', message: errorText(e) })
            set('sgis:population', { state: 'error', message: errorText(e) })
          }
        })(),
      )
    }
    if (want('population')) {
      jobs.push(
        (async () => {
          try {
            const r = await statsAreasAround(keys, center[0], center[1], radiusM, latest)
            // 반경을 감싼 정사각형에 걸친 집계구 (2026-12-19 — 사각 틀 도판 모서리까지)
            const square = radiusSquare(center, radiusM)
            out.statsAreas = r.features.filter((f) => f.geometry && intersects(f.geometry, square))
            set('sgis:statsarea', { state: out.statsAreas.length ? 'ok' : 'empty', count: out.statsAreas.length, message: `${latest}년 · 행정동 ${r.dongCodes.length}곳에 걸침` })
          } catch (e) {
            out.errors.push({ part: 'statsArea', message: errorText(e) })
            set('sgis:statsarea', { state: 'error', message: errorText(e) })
          }
        })(),
      )
    }
    if (want('business')) {
      jobs.push(
        (async () => {
          try {
            out.industriesLatest = await industries(keys, region.admCd, latest)
            out.baseYear = latest - 5
            out.industriesBase = await industries(keys, region.admCd, latest - 5).catch(() => [])
            set('sgis:business', { state: out.industriesLatest.length ? 'ok' : 'empty', count: out.industriesLatest.length, message: `${region.name} · ${out.baseYear}·${latest}년` })
          } catch (e) {
            out.errors.push({ part: 'business', message: errorText(e) })
            set('sgis:business', { state: 'error', message: errorText(e) })
          }
        })(),
      )
    }
    await Promise.all(jobs)
    return out
  })()

  // ── 공공데이터포털·카카오 (서로 독립)
  async function apiTask<T>(
    on: boolean,
    id: string,
    fetcher: () => Promise<T>,
    summarize: (r: T) => Pick<CollectProgress, 'state' | 'count' | 'message'>,
  ): Promise<ApiOutcome<T> | undefined> {
    if (!on) return undefined
    set(id, { state: 'running' })
    const retrievedAt = new Date().toISOString()
    try {
      const result = await fetcher()
      set(id, summarize(result))
      return { retrievedAt, result, error: null }
    } catch (e) {
      set(id, { state: 'error', message: errorText(e) })
      return { retrievedAt, result: null, error: errorText(e) }
    }
  }
  const [lon, lat] = center
  const transitTask = apiTask(want('transit'), 'tago:stops', () => busStopsAround(keys, lon, lat), (r) => ({
    state: r.stops.length ? 'ok' : 'empty',
    count: r.stops.length,
    message: r.stops.length ? `가장 가까운 ${r.stops[0].nodenm} 약 ${Math.round(r.stops[0].distance)}m` : undefined,
  }))
  const climateTask = apiTask(want('climate'), 'kma:asos', () => climateNear(keys, lon, lat), (r) => ({
    state: 'ok',
    count: r.rows.length,
    message: `${r.station.name} 관측소 (약 ${r.distanceKm.toFixed(1)}km) · ${r.years[0]}~${r.years.at(-1)}년`,
  }))
  const windTask = apiTask(want('climate'), 'kma:wind', () => windNear(keys, lon, lat), (r) => ({
    state: 'ok',
    count: r.tables[0].hours,
    message: `${r.station.name} 관측소 · ${r.years[0]}~${r.years.at(-1)}년 ${r.months}개월`,
  }))
  const box = (() => {
    const dLat = radiusM / 110574
    const dLon = radiusM / (111320 * Math.cos((lat * Math.PI) / 180))
    return [lon - dLon, lat - dLat, lon + dLon, lat + dLat] as [number, number, number, number]
  })()
  const speedTask = apiTask(want('traffic'), 'its:speed', async () => toSnapshot(await trafficInBox(keys, box)), (r) => {
    const n = Object.keys(r.speeds).length
    return { state: n ? 'ok' : 'empty', count: n, message: n ? undefined : '이 범위에 속도 자료가 있는 도로가 없음' }
  })
  const networkTask = apiTask(
    want('network'),
    'network',
    () => networkAround(config, center, radiusM, (text) => set('network', { state: 'running', message: text })),
    (r) => ({
      state: 'ok',
      count: r.edges.length,
      message: `반경 ${(r.fetchR / 1000).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}km 도로중심선 ${r.features.toLocaleString('ko-KR')}개${r.truncated ? `(전체 ${r.total.toLocaleString('ko-KR')}개 중)` : ''} → 길 ${r.edges.length.toLocaleString('ko-KR')}구간`,
    }),
  )
  // 2026-12-19: 반경을 감싼 정사각형 모서리까지 (원 반지름 × √2로 조회 — 원 밖은 도판에만, 카드 숫자는 원 안만)
  const storesTask = apiTask(want('stores'), 'sbiz:stores', () => storesAround(keys, lon, lat, Math.ceil(radiusM * Math.SQRT2)), (r) => ({
    state: r.stores.length ? 'ok' : 'empty',
    count: r.stores.length,
    message: [r.radiusM < Math.ceil(radiusM * Math.SQRT2) ? `반경 ${r.radiusM}m까지만 조회${r.radiusM < radiusM ? '' : ' (사각 틀 모서리 일부 빠짐)'}` : '', r.truncated ? `전체 ${r.total}곳 중 ${r.stores.length}곳` : '']
      .filter(Boolean)
      .join(' · ') || undefined,
  }))
  const poiTask = apiTask(want('poi'), 'kakao:poi', () => poisAround(keys, lon, lat, radiusM), (r) => {
    const failed = r.filter((c) => c.error)
    const total = r.reduce((n, c) => n + c.total, 0)
    return {
      state: failed.length === r.length ? 'error' : total > 0 ? 'ok' : 'empty',
      count: total,
      message: failed.length ? `${failed.length}개 분류 오류: ${failed[0].error}` : `${r.length}개 분류`,
    }
  })

  const terrainTask = apiTask(
    want('terrain'),
    'terrain',
    async (): Promise<TerrainSummary> => {
      // 공개 지형은 건물 높이가 섞여 있어, 건물 도형을 받은 뒤 거름 (타일은 먼저 받기 시작)
      void terrainAround(center[0], center[1], radiusM).catch(() => null)
      await layerTask
      const got = (id: string) => {
        const o = layerOutcomes.find((x) => x.layer.id === id)
        return o && o.state !== 'error' ? o : input.prior?.[id]
      }
      const t = await analyzeTerrain(center, boundary, radiusM, null, footprintsOf(got('LT_C_BLDGINFO'), got('LT_C_SPBD')))
      if (!t) throw new Error('지형 자료를 받지 못했습니다')
      return { source: t.grid.source, version: t.grid.version, ...(t.grid.bare ? { bare: true } : {}), coverage: t.coverage, high: t.high, low: t.low, site: t.site, slopeShare: t.slopeShare }
    },
    (r) => ({
      state: r.coverage > 0 ? 'ok' : 'empty',
      message: `${terrainSourceLabel(r.source, r.version, r.bare)} · 자료 있는 칸 ${Math.round(r.coverage * 100)}%`,
    }),
  )

  const [, land, landArea, register, sgis, transit, climate, stores, poi, terrain, wind, speed, network] = await Promise.all([
    layerTask,
    landTask,
    landAreaTask,
    registerTask,
    sgisTask,
    transitTask,
    climateTask,
    storesTask,
    poiTask,
    terrainTask,
    windTask,
    speedTask,
    networkTask,
  ])

  let address: CollectOutcome['address'] = null
  let addressError: string | null = null
  const addressAt = new Date().toISOString()
  try {
    address = await reverseGeocode(config, center[0], center[1])
  } catch (e) {
    addressError = errorText(e)
  }

  layerOutcomes.sort((a, b) => ALL_LAYERS.indexOf(a.layer) - ALL_LAYERS.indexOf(b.layer))

  return {
    radiusM,
    center,
    address,
    addressError,
    addressAt,
    layers: layerOutcomes,
    land,
    landArea,
    register,
    sgis,
    transit,
    climate,
    stores,
    poi,
    terrain,
    wind,
    speed,
    network,
    selection,
    finishedAt: new Date().toISOString(),
  }
}

// 일부만 다시 수집해도 나머지 자료가 남는지 (2026-12-23 자료 보호).
// 예전엔 '토지'만 골라 다시 수집하면 건물·도로·상가·환경 계산까지 지워졌고, 받다가 실패한 자료도 전의 것이 함께 사라졌음.
import { describe, expect, test } from 'vitest'
import { siteBoundary } from '../src/lib/geo'
import { applyCollection } from '../src/model/applyCollection'
import { applyEnv } from '../src/model/applyEnv'
import { sameScope, storedCategories, wouldLose } from '../src/model/keepCollected'
import { createProject, siteKey } from '../src/model/project'
import type { Project } from '../src/model/types'
import { ALL_CATEGORIES, type DataCategory } from '../src/sources/categories'
import type { CollectOutcome, CollectProgress, LayerOutcome } from '../src/sources/collect'
import type { EnvResult } from '../src/sources/env'
import { ALL_LAYERS, layerCategory } from '../src/sources/vworldLayers'
import { LAND_DATASETS } from '../src/sources/vworldLand'
import { fakeSiteProject } from './fixtures/fakeSite'
import { ll } from './fixtures/fakeTerrain'

const FIRST = '2026-12-01T00:00:00Z'
const AGAIN = '2026-12-20T00:00:00Z'

const popYear = (year: number, k: number) => ({
  year, tot_ppltn: 9000 * k, avg_age: 41 + k, ppltn_dnsty: 5200, aged_child_idx: 120, oldage_suprt_per: 20, juv_suprt_per: 14,
  tot_family: 4100, avg_fmember_cnt: 2.1, tot_house: 3900, corp_cnt: 800 * k, employee_cnt: 3000,
})
const rose = () => ({ hours: 8000, calm: 400, counts: Array.from({ length: 16 }, (_, i) => [i === 12 ? 900 : 100, 50, 10, 0]), meanSpeed: 2.1 })

/** 모든 자료를 다 받은 수집 결과. want에 든 것만, broken에 든 묶음은 오류로 */
function outcomeOf(at: string, want: DataCategory[] = ALL_CATEGORIES, broken: DataCategory[] = []): CollectOutcome {
  const src = fakeSiteProject()
  const has = (c: DataCategory) => want.includes(c)
  const bad = (c: DataCategory) => broken.includes(c)
  const layers: LayerOutcome[] = ALL_LAYERS.filter((l) => {
    const c = layerCategory(l)
    return c === null || has(c) || (l.id === 'LT_L_MOCTLINK' && has('traffic'))
  }).map((layer) => {
    const c = layerCategory(layer)
    const base = { layer, url: `https://example.test/${layer.id}`, retrievedAt: at, scopeLabel: '반경 300m(감싼 정사각형)' }
    if (c && bad(c)) return { ...base, state: 'error' as const, features: [], total: 0, truncated: false, error: '시간 초과' }
    const features =
      layer.id === 'LT_L_MOCTLINK'
        ? [{ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: [ll(-300, 25), ll(300, 25)] }, properties: { road_name: '시험대로', max_spd: '50', link_id: 'L1' } }]
        : (src.collected[layer.id]?.features ?? [])
    // 건물은 다 받지 못한 것으로 (한계 글에서 전체 수를 되살리는지)
    const cut = layer.id === 'LT_C_BLDGINFO'
    return { ...base, state: features.length ? ('ok' as const) : ('empty' as const), features, total: cut ? 5000 : features.length, truncated: cut, error: null }
  })
  const api = <T,>(c: DataCategory, result: T) => (has(c) ? { retrievedAt: at, result: bad(c) ? null : result, error: bad(c) ? '시간 초과' : null } : undefined)
  const station = { id: '156', name: '시험', lat: 35.17, lon: 126.89 }
  const k = at === FIRST ? 1 : 2
  const parcel = (n: number, items: Record<string, unknown>[], error: string | null = null) => ({ pnu: `000000000010001000${n}`, addr: `시험동 ${n}`, jibun: `${n} 대`, items, usedPnu: `000000000010001000${n}`, error })
  const landItem = { lndpclAr: `${1200 * k}`, stdrYear: '2026', tpgrphHgCodeNm: '평지', tpgrphFrmCodeNm: '정방형', roadSideCodeNm: '중로한면', ladUseSittnNm: '상업용', pblntfPclnd: `${1000000 * k}` }
  return {
    radiusM: 300,
    center: ll(0, 0),
    address: { road: '시험로 1' },
    addressError: null,
    addressAt: at,
    layers,
    land: has('land')
      ? { retrievedAt: at, datasets: Object.fromEntries(LAND_DATASETS.map((d) => [d.id, { url: '', parcels: bad('land') ? [parcel(1, [], '시간 초과')] : [parcel(1, [landItem])] }])) }
      : undefined,
    landArea: has('land')
      ? {
          retrievedAt: at, url: '', dongs: 1, error: bad('land') ? '시간 초과' : null,
          byPnu: bad('land') ? {} : Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`00000000001000${i}`, { hg: '평지', frm: '정방형', road: '중로한면', use: '상업용', year: '2026' }])),
        }
      : undefined,
    register: has('register')
      ? {
          retrievedAt: at, adjacentError: null,
          parcels: [{ pnu: '1', addr: '시험동 1', role: 'site', titles: bad('register') ? [] : [{ bldNm: '시험관', mainAtchGbCdNm: '주건축물', grndFlrCnt: '3', mainPurpsCdNm: '업무시설', useAprDay: '20000101' }], floors: [], error: bad('register') ? '시간 초과' : null }],
        }
      : undefined,
    sgis:
      has('population') || has('business')
        ? {
            retrievedAt: at,
            wants: { population: has('population'), business: has('business') },
            region: bad('population') ? null : { admCd: '24010510', name: '시험시 시험구 시험동', dongName: '시험동' },
            latestYear: 2024,
            series: bad('population') ? [] : [popYear(2015, 1), popYear(2024, k === 1 ? 0.9 : 0.5)],
            householdsLatest: has('population') && !bad('population') ? { year: 2024, total: 4100, onePerson: 2000 } : null,
            householdsFirst: null,
            industriesLatest: has('business') && !bad('business') ? [{ code: 'G', name: '도매 및 소매업', corp: 300 * k, worker: 900 }, { code: 'I', name: '숙박 및 음식점업', corp: 200, worker: 700 }] : [],
            industriesBase: [],
            baseYear: 2019,
            statsAreas: has('population') && !bad('population') ? (src.collected['sgis:statsarea'].features.map((f, i) => ({ ...f, properties: { ...f.properties, tot_ppltn: 500 + i, avg_age: 40 + i, tot_family: 200 } })) as never) : [],
            errors: bad('population') ? [{ part: 'population', message: '시간 초과' }] : bad('business') ? [{ part: 'business', message: '시간 초과' }] : [],
          }
        : undefined,
    transit: api('transit', { stops: [{ nodeid: 'n1', nodenm: '시험정류장', nodeno: '1001', citycode: '24', lon: ll(-100, 32)[0], lat: ll(-100, 32)[1], distance: 105, routes: [{ routeno: '1' }], routeError: null }], routeChecked: 1 }) as never,
    climate: api('climate', { station, distanceKm: 3, years: [2023, 2024, 2025], rows: Array.from({ length: 36 }, (_, i) => ({ tm: `2025-${String((i % 12) + 1).padStart(2, '0')}-10`, avgTa: `${i % 12}`, sumRn: '3' })), note: null }) as never,
    wind: api('climate', { station, distanceKm: 3, years: [2023, 2024, 2025], tables: Array.from({ length: 5 }, rose), months: 36, note: null }) as never,
    speed: api('traffic', { at, created: '20261201090000', speeds: { L1: 32 }, names: { L1: '시험대로' } }) as never,
    network: undefined,
    stores: api('stores', { stdrYm: '202609', radiusM: 425, total: 2, truncated: false, stores: [{ name: '가게1', lcls: '음식', mcls: '한식', scls: '한식', floor: '1', bldNm: '', addr: '', lon: ll(50, 50)[0], lat: ll(50, 50)[1] }, { name: '가게2', lcls: '소매', mcls: '편의점', scls: '편의점', floor: '1', bldNm: '', addr: '', lon: ll(-60, 60)[0], lat: ll(-60, 60)[1] }] }) as never,
    poi: api('poi', [{ code: 'SW8', label: '지하철역', total: 1, places: [{ id: '1', name: '시험역', code: 'SW8', group: '', category: '', lon: ll(30, 20)[0], lat: ll(30, 20)[1], distance: 36, addr: '', url: '' }], nearestBeyond: null, error: null }]) as never,
    terrain: api('terrain', { source: 'ngii', version: 'v1', coverage: 1, high: { lon: ll(200, 200)[0], lat: ll(200, 200)[1], rel: 22 }, low: { lon: ll(-200, -200)[0], lat: ll(-200, -200)[1], rel: -4 }, site: { range: 2, meanSlope: 1.5, aspect: 180, cells: 12 }, slopeShare: [0.9, 0.1, 0, 0, 0] }) as never,
    selection: want,
    finishedAt: at,
  }
}

const logOf = (o: CollectOutcome): CollectProgress[] => [
  ...o.layers.map((l) => ({ id: l.layer.id, label: l.layer.label, group: l.layer.group, state: l.state, count: l.features.length, message: l.error ?? undefined })),
  ...(o.stores ? [{ id: 'sbiz:stores', label: '상가업소 업종', group: '상권', state: o.stores.error ? ('error' as const) : ('ok' as const), message: o.stores.error ?? undefined }] : []),
]

function collect(p: Project, o: CollectOutcome): void {
  applyCollection(p, o, siteBoundary(p.site)!, logOf(o))
}

const ENV = { computedAt: FIRST, R: 300 } as unknown as EnvResult

function fullProject(): Project {
  const p = createProject()
  p.id = 'keep-test'
  p.site = structuredClone(fakeSiteProject().site)
  collect(p, outcomeOf(FIRST))
  p.collected = { ...p.collected, 'env:result': { dataset_id: 'env:result', retrieved_at: FIRST, features: [{ type: 'Feature', geometry: null, properties: ENV as unknown as Record<string, unknown> }] } }
  return p
}

const cards = (p: Project, skip: (key: string) => boolean = () => false) => p.cards.filter((c) => !skip(c.auto_key ?? '')).map((c) => [c.id, c.auto_key, c.text]).sort()
const isLand = (k: string) => /^(land-|landarea-|conflict-area|error:ned)/.test(k)
/** 카드가 기대는 출처가 모두 있고, 같은 출처가 겹치지 않음 */
function soundSources(p: Project): void {
  const ids = new Set(p.sources.map((s) => s.source_id))
  for (const c of p.cards) for (const s of c.related_source_ids) expect(ids.has(s), `${c.auto_key} → ${s}`).toBe(true)
  const names = p.sources.map((s) => `${s.dataset_id}|${s.dataset_name}`)
  expect(new Set(names).size).toBe(names.length)
}

describe('일부만 다시 수집', () => {
  test("'토지'만 다시 받으면 토지만 새것이 되고 나머지 자료·카드·출처는 그대로", () => {
    const p = fullProject()
    const before = structuredClone(p)
    // 시험이 정말 여러 자료를 담고 있는지
    for (const k of ['LT_C_BLDGINFO', 'LT_L_N3A0020000', 'LT_C_UQ111', 'hub:register', 'sgis:population', 'sgis:statsarea', 'tago:stops', 'kma:asos', 'kma:wind', 'its:speed', 'sbiz:stores', 'kakao:poi', 'terrain:summary', 'env:result', 'ned:ladfrl'])
      expect(before.collected[k], k).toBeTruthy()
    for (const k of ['enclosure', 'pop-trend', 'biz-trend', 'biz-industry', 'area-pop-sum', 'unknown-living-pop', 'reg-site', 'wind-rose', 'stores-count', 'poi-counts', 'zoning', 'legal-check', 'land-official-area'])
      expect(before.cards.some((c) => c.auto_key === k), k).toBe(true)

    collect(p, outcomeOf(AGAIN, ['land']))
    expect(Object.keys(p.collected).sort()).toEqual(Object.keys(before.collected).sort())
    for (const k of Object.keys(before.collected)) if (!k.startsWith('ned:') && k !== 'LP_PA_CBND_BUBUN' && layerCategory(ALL_LAYERS.find((l) => l.id === k) ?? ({ kind: 'x' } as never)) !== null) expect(p.collected[k], k).toEqual(before.collected[k])
    expect(cards(p, isLand)).toEqual(cards(before, isLand))
    // 토지는 새 값
    expect(p.cards.find((c) => c.auto_key === 'land-official-area')!.text).toContain('2,400')
    expect(p.collected['ned:ladfrl'].retrieved_at).toBe(AGAIN)
    // 건물을 다 받지 못했던 것도 그대로 적힘
    expect(p.sources.find((s) => s.dataset_id === 'LT_C_BLDGINFO')!.limitations).toContain('전체 5000건 중')
    expect(p.sources.find((s) => s.dataset_id === 'LT_C_BLDGINFO')!.retrieved_at).toBe(FIRST)
    soundSources(p)

    // 한 번 더 해도 쌓이거나 없어지지 않음
    const n = p.sources.length
    collect(p, outcomeOf(AGAIN, ['land']))
    expect(p.sources.length).toBe(n)
    expect(cards(p, isLand)).toEqual(cards(before, isLand))
    soundSources(p)
  })

  test('자료마다 하나만 골라 다시 받아도 다른 자료의 원자료·카드가 없어지지 않음', () => {
    const base = fullProject()
    for (const c of ALL_CATEGORIES) {
      const p = structuredClone(base)
      collect(p, outcomeOf(FIRST, [c]))
      expect(Object.keys(p.collected).sort(), c).toEqual(Object.keys(base.collected).sort())
      expect(cards(p).map((x) => x[1]).sort(), c).toEqual(cards(base).map((x) => x[1]).sort())
      soundSources(p)
    }
  })

  test('받다가 모두 실패해도 전에 받은 자료와 카드가 그대로', () => {
    const p = fullProject()
    const before = structuredClone(p)
    collect(p, outcomeOf(AGAIN, ALL_CATEGORIES, ALL_CATEGORIES))
    expect(Object.keys(p.collected).sort()).toEqual(Object.keys(before.collected).sort())
    expect(p.collected.LT_C_BLDGINFO).toEqual(before.collected.LT_C_BLDGINFO)
    expect(cards(p)).toEqual(cards(before))
    expect(p.sources.some((s) => s.status === 'error')).toBe(false)
    soundSources(p)
  })

  test('일부 필지만 실패하면 온전했던 전의 것을 씀, 전에도 온전하지 않았으면 새것', () => {
    const p = fullProject()
    const o = outcomeOf(AGAIN, ['land'])
    o.land!.datasets['ned:ladfrl'].parcels.push({ pnu: '2', addr: '시험동 2', jibun: '2 대', items: [], usedPnu: '2', error: '시간 초과' })
    collect(p, o)
    expect(p.collected['ned:ladfrl'].retrieved_at).toBe(FIRST)
    const q = createProject()
    q.site = structuredClone(p.site)
    collect(q, structuredClone(o))
    collect(q, { ...structuredClone(o), land: { ...o.land!, retrievedAt: '2026-12-21T00:00:00Z' } })
    expect(q.collected['ned:ladfrl'].retrieved_at).toBe('2026-12-21T00:00:00Z')
  })

  test('수집 결과 목록에 그대로 둔 자료가 받은 날과 함께 적힘', () => {
    const p = fullProject()
    collect(p, outcomeOf(AGAIN, ['land', 'stores'], ['stores']))
    const row = (id: string) => p.collectLog!.find((r) => r.id === id)!
    expect(row('LT_C_BLDGINFO')).toMatchObject({ state: 'ok', kept: FIRST })
    expect(row('sbiz:stores')).toMatchObject({ state: 'error', message: '시간 초과', kept: FIRST })
    expect(row('LP_PA_CBND_BUBUN').kept).toBeUndefined()
  })

  test('대지나 반경이 바뀌면 이어 쓰지 않음 (다른 곳의 자료가 섞이지 않게)', () => {
    const p = fullProject()
    expect(sameScope(p)).toBe(true)
    p.site.radiusM = 500
    expect(sameScope(p)).toBe(false)
    expect(storedCategories(p).has('buildings')).toBe(true)
    collect(p, { ...outcomeOf(AGAIN, ['land']), radiusM: 500 })
    expect(p.collected.LT_C_BLDGINFO).toBeUndefined()
    expect(p.collected['env:result']).toBeUndefined()
    expect(p.cards.some((c) => c.auto_key === 'stores-count')).toBe(false)

    const q = fullProject()
    q.site.drawn = { type: 'Polygon', coordinates: [[ll(-30, -15), ll(20, -15), ll(20, 15), ll(-30, 15), ll(-30, -15)]] }
    expect(q.collectedSiteKey).not.toBe(siteKey(q.site))
    collect(q, outcomeOf(AGAIN, ['land']))
    expect(q.collected.LT_C_BLDGINFO).toBeUndefined()
  })

  test('반경을 바꿔 받다가 실패하면 비워질 자료를 알려 줌 (적용하기 전에 물어보려고)', () => {
    const p = fullProject()
    const failed = outcomeOf(AGAIN, ALL_CATEGORIES, ['buildings', 'stores'])
    // 같은 반경이면 저절로 남으므로 물을 것이 없음
    expect(wouldLose(p, failed).size).toBe(0)
    p.site.radiusM = 500
    expect([...wouldLose(p, { ...failed, radiusM: 500 })].sort()).toEqual(['buildings', 'stores'])
    expect(wouldLose(p, { ...outcomeOf(AGAIN), radiusM: 500 }).size).toBe(0)
    expect(wouldLose(createProject(), failed).size).toBe(0)
  })

  test('예전 방식(원 안)으로 받은 도형을 이어 쓰면 정사각형으로 받은 것으로 바꾸지 않음', () => {
    const p = fullProject()
    delete p.collectedShape
    collect(p, outcomeOf(AGAIN, ['land']))
    expect(p.collectedShape).toBeUndefined()
    collect(p, outcomeOf(AGAIN))
    expect(p.collectedShape).toBe('square')
  })

  test('환경 계산이 실패해도 전의 결과가 남음', () => {
    const p = fullProject()
    applyEnv(p, null, '메모리 모자람')
    expect(p.collected['env:result'].retrieved_at).toBe(FIRST)
    expect(p.cards.some((c) => c.auto_key === 'env-error')).toBe(false)
    // 결과가 없었으면 예전처럼 알림
    delete p.collected['env:result']
    applyEnv(p, null, '메모리 모자람')
    expect(p.cards.some((c) => c.auto_key === 'env-error')).toBe(true)
  })
})

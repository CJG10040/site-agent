// 일부만 다시 수집해도 나머지 자료를 지킴 (2026-12-23 자료 보호).
// 예전엔 수집할 때마다 원자료를 비우고 새로 넣어서, '토지'만 골라 다시 수집하면 건물·도로·상가·환경 계산까지 사라지고
// 받다가 실패한 자료도 전에 받아 둔 것이 함께 사라졌음. 버전에는 원자료가 없어 되돌릴 수도 없었음.
//
// 이제 같은 대지·같은 반경이면 새로 받은 것만 바꾸고 나머지는 그대로 둔다:
//  - 브이월드 레이어: 안 골랐거나 실패한 것은 전에 받은 원자료로 채워 넣고, 카드·출처를 새로 받은 것과 똑같이 다시 만듦
//  - 그 밖(토지대장·건축물대장·인구·기후·상가·지형·환경 계산 …): 원자료·출처·사실 카드를 그대로 둠
// 대지나 반경이 바뀌면 전에 받은 것은 다른 곳의 자료라 이어 쓰지 않는다 (그 전에 ④에서 물어봄).

import type { CollectOutcome, CollectProgress, LayerOutcome } from '../sources/collect'
import type { DataCategory } from '../sources/categories'
import { ALL_LAYERS, layerCategory, type CollectLayer } from '../sources/vworldLayers'
import { LAND_DATASETS } from '../sources/vworldLand'
import { siteKey } from './project'
import type { Card, CollectedLayer, Project, SourceRecord } from './types'

/** 이번 수집에서 이 자료가 어떻게 됐는지 — none: 고르지 않음 */
type Got = 'none' | 'failed' | 'partial' | 'ok'

/** 브이월드 레이어가 아닌 자료 하나 (id는 수집 결과 목록의 줄 id와 같음) */
interface Unit {
  id: string
  cat: DataCategory
  /** 원자료 칸 */
  key: (k: string) => boolean
  /** 출처 기록 (dataset_id) */
  source: (datasetId: string) => boolean
  /** 출처로 알 수 없는 카드 (auto_key). 없으면 출처가 이 자료인 카드 */
  card?: (autoKey: string) => boolean
  got: (o: CollectOutcome) => Got
  /** 전에 받은 것을 쓰기로 했을 때 이번 결과에서 빼기 (o는 겉만 새로 만든 사본) */
  drop: (o: CollectOutcome) => void
}

const is =
  (...ids: string[]) =>
  (x: string): boolean =>
    ids.includes(x)

const apiGot = (r: { result: unknown; error: string | null } | undefined): Got => (!r ? 'none' : r.result ? 'ok' : 'failed')

/** 여럿을 따로 받는 자료: 다 실패하면 실패, 일부만 실패하면 일부 */
const manyGot = (errors: number, n: number): Got => (errors === 0 ? 'ok' : errors >= n ? 'failed' : 'partial')

const sgisGot = (o: CollectOutcome, want: 'population' | 'business', part: 'population' | 'statsArea' | 'business'): Got => {
  if (!o.sgis?.wants[want]) return 'none'
  // 행정동을 못 찾으면 'population' 오류 하나만 남기고 모두 멈춤 (collect.ts)
  if (!o.sgis.region) return 'failed'
  return o.sgis.errors.some((e) => e.part === part) ? 'failed' : 'ok'
}

const UNITS: Unit[] = [
  ...LAND_DATASETS.map(
    (d): Unit => ({
      id: d.id,
      cat: 'land',
      key: is(d.id),
      source: is(d.id),
      got: (o) => {
        const ds = o.land?.datasets[d.id]
        return ds ? manyGot(ds.parcels.filter((p) => p.error).length, ds.parcels.length) : 'none'
      },
      drop: (o) => {
        if (!o.land) return
        const { [d.id]: _gone, ...datasets } = o.land.datasets
        void _gone
        o.land = { ...o.land, datasets }
      },
    }),
  ),
  {
    id: 'ned:landCharArea',
    cat: 'land',
    key: is('ned:landCharArea'),
    source: is('ned:landCharArea'),
    got: (o) => {
      if (!o.landArea) return 'none'
      if (o.landArea.error) return 'failed'
      // 반경 안 필지(지적도)를 받지 못하면 이것도 건너뜀 — 오류로 적히지 않지만 못 받은 것
      const cad = o.layers.find((l) => l.layer.kind === 'cadastral')
      return cad?.state === 'error' ? 'failed' : 'ok'
    },
    drop: (o) => void delete o.landArea,
  },
  {
    id: 'hub:register',
    cat: 'register',
    key: is('hub:register'),
    source: is('hub:register'),
    got: (o) => {
      if (!o.register) return 'none'
      const g = manyGot(o.register.parcels.filter((p) => p.error).length, o.register.parcels.length)
      return g === 'ok' && o.register.adjacentError ? 'partial' : g
    },
    drop: (o) => void delete o.register,
  },
  {
    id: 'sgis:population',
    cat: 'population',
    key: is('sgis:population'),
    source: is('sgis:population', 'sgis:household'),
    card: (k) => k.startsWith('pop-') || k === 'unknown-living-pop',
    got: (o) => sgisGot(o, 'population', 'population'),
    drop: (o) => {
      if (o.sgis)
        o.sgis = {
          ...o.sgis,
          wants: { ...o.sgis.wants, population: false },
          householdsLatest: null,
          householdsFirst: null,
          errors: o.sgis.errors.filter((e) => e.part !== 'population'),
        }
    },
  },
  {
    id: 'sgis:statsarea',
    cat: 'population',
    key: is('sgis:statsarea'),
    source: is('sgis:statsarea'),
    card: (k) => k.startsWith('area-'),
    got: (o) => sgisGot(o, 'population', 'statsArea'),
    drop: (o) => {
      if (o.sgis) o.sgis = { ...o.sgis, statsAreas: [], errors: o.sgis.errors.filter((e) => e.part !== 'statsArea') }
    },
  },
  {
    id: 'sgis:business',
    cat: 'business',
    key: is(),
    // 사업체 추이는 총조사 주요지표에서 나옴 — 그 출처는 카드가 기대고 있으면 함께 남음
    source: is('sgis:company'),
    card: (k) => k.startsWith('biz-'),
    got: (o) => sgisGot(o, 'business', 'business'),
    drop: (o) => {
      if (o.sgis)
        o.sgis = {
          ...o.sgis,
          wants: { ...o.sgis.wants, business: false },
          industriesLatest: [],
          industriesBase: [],
          errors: o.sgis.errors.filter((e) => e.part !== 'business'),
        }
    },
  },
  { id: 'tago:stops', cat: 'transit', key: is('tago:stops'), source: is('tago:BusSttnInfoInqireService'), got: (o) => apiGot(o.transit), drop: (o) => void delete o.transit },
  {
    id: 'kma:asos',
    cat: 'climate',
    key: is('kma:asos'),
    source: (s) => s === 'kma:asos' || s.startsWith('kma:asos:'),
    got: (o) => apiGot(o.climate),
    drop: (o) => void delete o.climate,
  },
  { id: 'kma:wind', cat: 'climate', key: is('kma:wind'), source: (s) => s.startsWith('kma:asos-hr'), got: (o) => apiGot(o.wind), drop: (o) => void delete o.wind },
  { id: 'its:speed', cat: 'traffic', key: is('its:speed'), source: is('its:trafficInfo'), got: (o) => apiGot(o.speed), drop: (o) => void delete o.speed },
  { id: 'network', cat: 'network', key: is('network:graph'), source: is('network:graph'), got: (o) => apiGot(o.network), drop: (o) => void delete o.network },
  { id: 'sbiz:stores', cat: 'stores', key: is('sbiz:stores'), source: is('sbiz:storeListInRadius'), got: (o) => apiGot(o.stores), drop: (o) => void delete o.stores },
  {
    id: 'kakao:poi',
    cat: 'poi',
    key: is('kakao:poi'),
    source: is('kakao:local:category'),
    got: (o) => (o.poi?.result ? manyGot(o.poi.result.filter((c) => c.error).length, o.poi.result.length) : apiGot(o.poi)),
    drop: (o) => void delete o.poi,
  },
  { id: 'terrain', cat: 'terrain', key: is('terrain:summary'), source: is('terrain:grid'), got: (o) => apiGot(o.terrain), drop: (o) => void delete o.terrain },
  // 환경 계산은 수집이 끝난 뒤 따로 함(applyEnv가 새 결과로 바꿈) — 그때까지, 또는 고르지 않았으면 전의 결과를 둠.
  // 그 뒤 건물을 더하거나 뺐으면 ⑥의 '다시 계산' 안내가 뜸 (설계안마다의 결과 'env:result@…'도 함께)
  { id: 'env', cat: 'env', key: (k) => k === 'env:result' || k.startsWith('env:result@'), source: is('env:result'), got: () => 'none', drop: () => undefined },
]

/** 전에 받은 자료를 이어 써도 되는지: 같은 대지·같은 반경 */
export function sameScope(project: Project, radiusM = project.site.radiusM): boolean {
  return !!project.collectedAt && !!project.collectedSiteKey && project.collectedSiteKey === siteKey(project.site) && project.collectedRadiusM === radiusM
}

/** 전에 받아 둔 브이월드 레이어를 수집 결과 모양으로 (받은 적이 없거나 오류였으면 null) */
function storedLayer(project: Project, layer: CollectLayer): LayerOutcome | null {
  const c = project.collected[layer.id]
  const mine = project.sources.filter((s) => s.dataset_id === layer.id && s.status !== 'error')
  if (c) {
    const s = mine.find((x) => x.raw_ref === layer.id && x.retrieved_at === c.retrieved_at) ?? mine.find((x) => x.raw_ref === layer.id)
    // 다 못 받았으면 출처의 한계 글에 '전체 n건 중 m건만 받음'이 적혀 있음 (applyCollection)
    const cut = s?.limitations.match(/전체 ([\d,]+)건 중 [\d,]+건만 받음/)
    return {
      layer,
      state: 'ok',
      features: c.features,
      total: cut ? Number(cut[1].replace(/,/g, '')) : c.features.length,
      truncated: !!cut,
      url: s?.original_url ?? '',
      error: null,
      retrievedAt: c.retrieved_at,
      scopeLabel: s?.spatial_scale ?? '',
    }
  }
  const s = mine.find((x) => x.status === 'empty' && x.dataset_name === layer.label)
  if (!s) return null
  return { layer, state: 'empty', features: [], total: 0, truncated: false, url: s.original_url, error: null, retrievedAt: s.retrieved_at, scopeLabel: s.spatial_scale }
}

/** 전에 받아 둔 것이 있는지 (오류였으면 없는 것) — 'whole'이면 빠진 곳 없이 */
function stored(project: Project, u: Unit): 'no' | 'part' | 'whole' {
  const src = project.sources.filter((s) => u.source(s.dataset_id))
  const usable = src.filter((s) => s.status !== 'error')
  if (usable.length) return usable.every((s) => !s.error) ? 'whole' : 'part'
  // 출처 기록 없이 원자료만 있는 것 (환경 계산의 설계안 결과 등)
  return !src.length && Object.keys(project.collected).some(u.key) ? 'whole' : 'no'
}

export interface KeepPlan {
  /** 실패했거나 고르지 않은 것을 전에 받은 레이어로 채우고, 그대로 둘 자료는 뺀 수집 결과 */
  outcome: CollectOutcome
  /** 그대로 둘 원자료 */
  collected: Record<string, CollectedLayer>
  keepSource: (s: SourceRecord) => boolean
  keepCard: (c: Card) => boolean
  /** 이번에 받았거나 전에 받은 것이 남아 있는 자료 묶음 */
  categories: Set<DataCategory>
  /** 반경 안 도형(건물·도로 등)에 전에 받은 것이 섞임 */
  oldArea: boolean
  /** 수집 결과 목록에 '그대로 둔 자료'를 적음 */
  log: (rows: CollectProgress[]) => CollectProgress[]
}

/** 이번 수집 결과에서 무엇을 새것으로 바꾸고 무엇을 그대로 둘지 */
export function planKeep(project: Project, outcome: CollectOutcome): KeepPlan {
  const categories = new Set<DataCategory>(outcome.selection)
  if (!sameScope(project, outcome.radiusM))
    return { outcome, collected: {}, keepSource: () => false, keepCard: () => false, categories, oldArea: false, log: (rows) => rows.map((r) => ({ ...r })) }

  /** 그대로 둔 줄 id → 전에 받은 때 */
  const kept = new Map<string, string>()
  let oldArea = false

  // ── 브이월드 레이어: 전에 받은 원자료로 채움
  const got = new Map(outcome.layers.map((o) => [o.layer.id, o]))
  const layers: LayerOutcome[] = []
  for (const l of ALL_LAYERS) {
    const now = got.get(l.id)
    got.delete(l.id)
    const old = !now || now.state === 'error' ? storedLayer(project, l) : null
    if (old) {
      layers.push(old)
      kept.set(l.id, old.retrievedAt)
      if (l.scope === 'radius') oldArea = true
      const c = layerCategory(l)
      if (c) categories.add(c)
    } else if (now) layers.push(now)
  }
  layers.push(...got.values())

  // ── 그 밖의 자료: 원자료·출처·카드를 그대로
  const next: CollectOutcome = { ...outcome, layers }
  const units: Unit[] = []
  for (const u of UNITS) {
    const have = stored(project, u)
    if (have === 'no') continue
    const g = u.got(outcome)
    if (g === 'ok' || (g === 'partial' && have !== 'whole')) continue
    units.push(u)
    u.drop(next)
    categories.add(u.cat)
    const key = Object.keys(project.collected).find(u.key)
    const at = key ? project.collected[key].retrieved_at : project.sources.find((s) => u.source(s.dataset_id))?.retrieved_at
    if (at) kept.set(u.id, at)
  }

  const collected = Object.fromEntries(Object.entries(project.collected).filter(([k]) => units.some((u) => u.key(k))))
  // 가로 위요감은 길과 건물로 계산 — 둘 다 새로 받지 않았으면 전의 카드 그대로
  const encKept = !wantEnclosure(outcome, categories) && project.sources.some((s) => s.dataset_id === 'enclosure')
  const byCard = units.filter((u) => u.card)
  const bySource = units.filter((u) => !u.card)
  const datasetOf = new Map(project.sources.map((s) => [s.source_id, s.dataset_id]))
  const keepCard = (c: Card): boolean => {
    if (!c.auto_key) return false
    if (byCard.some((u) => u.card!(c.auto_key!))) return true
    return c.related_source_ids.some((id) => {
      const d = datasetOf.get(id)
      return !!d && ((encKept && d === 'enclosure') || bySource.some((u) => u.source(d)))
    })
  }
  const leaned = new Set(project.cards.filter(keepCard).flatMap((c) => c.related_source_ids))

  return {
    outcome: next,
    collected,
    keepSource: (s) => leaned.has(s.source_id) || units.some((u) => u.source(s.dataset_id)),
    keepCard,
    categories,
    oldArea,
    log: (rows) => {
      const mark = (r: CollectProgress): CollectProgress => {
        const at = r.state === 'error' ? kept.get(r.id) : undefined
        return at ? { ...r, kept: at } : { ...r }
      }
      const seen = new Set(rows.map((r) => r.id))
      const before = (project.collectLog ?? []).filter((r) => !seen.has(r.id) && kept.has(r.id))
      // 전에도 실패해 더 전의 것을 쓰던 줄이면 오류 글은 지움 (이번엔 시도하지 않음)
      return [...rows.map(mark), ...before.map((r) => (r.state === 'error' ? { ...r, state: 'ok' as const, message: undefined } : { ...r })).map((r) => ({ ...r, kept: kept.get(r.id) }))]
    },
  }
}

/** 가로 위요감을 다시 계산할지: 길이나 건물을 새로 받았고 둘 다 있음 */
export function wantEnclosure(outcome: Pick<CollectOutcome, 'selection'>, categories: Set<DataCategory>): boolean {
  const s = outcome.selection
  return (s.includes('roads') || s.includes('buildings')) && categories.has('roads') && categories.has('buildings')
}

/** 전에 받은 자료가 있는 묶음 (대지·반경이 바뀌어 이어 쓸 수 없을 때, 비워질 것을 미리 알리기 위함) */
export function storedCategories(project: Project): Set<DataCategory> {
  const out = new Set<DataCategory>()
  if (!project.collectedAt) return out
  for (const l of ALL_LAYERS) {
    const c = layerCategory(l)
    if (c && project.collected[l.id]) out.add(c)
  }
  for (const u of UNITS) if (stored(project, u) !== 'no') out.add(u.cat)
  return out
}

/** 대지·반경이 바뀐 뒤 받다가 실패해, 적용하면 전에 받은 것까지 비워질 묶음 (이어 쓸 수 있으면 없음) */
export function wouldLose(project: Project, outcome: CollectOutcome): Set<DataCategory> {
  const out = new Set<DataCategory>()
  if (!project.collectedAt || sameScope(project, outcome.radiusM)) return out
  for (const o of outcome.layers) {
    const c = layerCategory(o.layer)
    if (c && o.state === 'error' && project.collected[o.layer.id]) out.add(c)
  }
  for (const u of UNITS) if (u.got(outcome) === 'failed' && stored(project, u) !== 'no') out.add(u.cat)
  return out
}

// 15-C 렌더링 모델 단계·항목 (2026-11-12 인터뷰: "단계(가벼움·보통·자세히) + 항목별 켜고 끄기").
// 대지 모형(SiteModel)에서 끈 항목을 비워 .3dm·DXF·미리보기·물체 수가 같은 것을 보게 한다.

import type { RenderLevel, RenderModelSettings } from '../model/types'
import type { DimDef } from './modelDims'
import { railTieCount } from './railMesh'
import type { SiteModel } from './siteModel'

export type ModelItem =
  | 'terrain'
  | 'buildings'
  | 'roofs'
  | 'site'
  | 'contours'
  | 'spots'
  | 'walls'
  | 'garages'
  | 'minor'
  | 'roads'
  | 'roadCenters'
  | 'walks'
  | 'parcels'
  | 'parks'
  | 'rivers'
  | 'bridges'
  | 'piers'
  | 'underpass'
  | 'rails'
  | 'railTies'
  | 'trees'
  | 'stops'
  | 'lamps'
  | 'crosswalks'
  | 'safety'
  | 'signals'
  | 'signs'
  | 'barriers'
  | 'bumps'
  | 'fences'
  | 'lanes'
  | 'marks'
  | 'hdPaths'
  | 'curbs'

export const LEVELS: { id: RenderLevel; label: string; note: string }[] = [
  { id: 'light', label: '가벼움', note: '지형 면 + 건물 매스 + 대지 경계' },
  { id: 'normal', label: '보통', note: '+ 도로·인도·다리·고가·철도·공원·하천·필지·등고선·옹벽' },
  { id: 'detail', label: '자세히', note: '+ 가로수·정류장 쉘터·가로등·횡단보도 줄무늬·교통섬·담장·차선·노면표시·연석' },
]

/** 묶음 (2026-12-22 사용자 결정: 묶음으로 한 번에 켜고 끄고, 펼치면 낱개와 치수) */
export type ItemGroup = 'ground' | 'road' | 'bridge' | 'walk' | 'lane' | 'rail' | 'street' | 'green' | 'bldg'
export const ITEM_GROUPS: { id: ItemGroup; label: string }[] = [
  { id: 'ground', label: '땅·옹벽' },
  { id: 'road', label: '도로' },
  { id: 'bridge', label: '고가·다리·지하차도' },
  { id: 'walk', label: '인도' },
  { id: 'lane', label: '차선·노면표시' },
  { id: 'rail', label: '철도' },
  { id: 'street', label: '가로 시설' },
  { id: 'green', label: '나무·녹지·하천' },
  { id: 'bldg', label: '건물' },
]

/** 어림 치수가 놓일 묶음 (2026-12-22: 치수도 묶음 안에서 고침) */
export function dimItemGroup(d: Pick<DimDef, 'key' | 'group'>): ItemGroup {
  if (d.group === 'bld') return 'bldg'
  if (d.group === 'tree') return 'green'
  if (d.group === 'rail') return 'rail'
  if (d.group === 'street') return 'street'
  if (d.group === 'river') return ['riverDepth', 'waterCarve', 'bankStep', 'bankSlope', 'groundSoft'].includes(d.key) ? 'green' : 'bridge'
  if (/^(curb|hatch)/.test(d.key)) return 'walk'
  if (/^(lane|dash|zebra)/.test(d.key)) return 'lane'
  return 'road'
}

/** 묶음 하나의 상태: 자료가 있는 항목 가운데 켠 것 */
export function groupState(g: ItemGroup, items: readonly string[], counts: Record<string, number> | null): { ids: ModelItem[]; on: number; state: 'on' | 'some' | 'off' | 'none' } {
  const ids = MODEL_ITEMS.filter((it) => it.group === g && (!counts || counts[it.id] !== 0)).map((it) => it.id)
  const on = ids.filter((id) => items.includes(id)).length
  return { ids, on, state: !ids.length ? 'none' : on === ids.length ? 'on' : on ? 'some' : 'off' }
}

/** 묶음을 한 번에 켜고 끄기 (자료가 없는 항목도 같이 — 나중에 자료를 올리면 그대로 들어가게) */
export function toggleGroup(g: ItemGroup, items: readonly string[], on: boolean): string[] {
  const ids = MODEL_ITEMS.filter((it) => it.group === g).map((it) => it.id as string)
  const rest = items.filter((id) => !ids.includes(id))
  return on ? [...rest, ...ids] : rest
}

/** 항목: 그 항목이 처음 들어가는 단계 + 묶음 */
export const MODEL_ITEMS: { id: ModelItem; label: string; level: RenderLevel; unit: string; group: ItemGroup }[] = [
  { id: 'terrain', label: '지형 면', level: 'light', unit: '칸', group: 'ground' },
  { id: 'buildings', label: '건물 매스', level: 'light', unit: '동', group: 'bldg' },
  { id: 'site', label: '대지 경계', level: 'light', unit: '', group: 'ground' },
  { id: 'contours', label: '등고선', level: 'normal', unit: '줄', group: 'ground' },
  { id: 'spots', label: '표고점', level: 'normal', unit: '개', group: 'ground' },
  { id: 'walls', label: '옹벽·석축·절성토', level: 'normal', unit: '곳', group: 'ground' },
  { id: 'garages', label: '지하주차장 출입구 표시', level: 'normal', unit: '곳', group: 'road' },
  { id: 'minor', label: '지붕 구조물·가건물', level: 'normal', unit: '곳', group: 'bldg' },
  { id: 'roads', label: '도로 면', level: 'normal', unit: '', group: 'road' },
  { id: 'roadCenters', label: '도로중심선', level: 'normal', unit: '줄', group: 'road' },
  { id: 'walks', label: '인도 (수치지도)', level: 'normal', unit: '', group: 'walk' },
  { id: 'parcels', label: '필지', level: 'normal', unit: '필', group: 'ground' },
  { id: 'parks', label: '공원·녹지', level: 'normal', unit: '곳', group: 'green' },
  { id: 'rivers', label: '하천 (물·둔치)', level: 'normal', unit: '곳', group: 'green' },
  { id: 'bridges', label: '다리·고가 (끄면 위에 놓인 길·기둥도 빠짐)', level: 'normal', unit: '곳', group: 'bridge' },
  { id: 'piers', label: '기둥·교대', level: 'normal', unit: '개', group: 'bridge' },
  { id: 'underpass', label: '지하차도 (끄면 땅 높이 길로 덮음)', level: 'normal', unit: '곳', group: 'bridge' },
  { id: 'rails', label: '철도 (자갈 둑·레일·승강장·지붕)', level: 'normal', unit: '줄', group: 'rail' },
  { id: 'railTies', label: '철도 침목 (콘크리트, 많으면 무거움)', level: 'detail', unit: '개', group: 'rail' },
  { id: 'roofs', label: '지붕 모양 (박공·파라펫)', level: 'detail', unit: '동', group: 'bldg' },
  { id: 'trees', label: '나무 (가로수·공원·직접 심음)', level: 'detail', unit: '그루', group: 'green' },
  { id: 'stops', label: '버스정류장', level: 'detail', unit: '곳', group: 'street' },
  { id: 'lamps', label: '가로등', level: 'detail', unit: '개', group: 'street' },
  { id: 'crosswalks', label: '횡단보도 (줄무늬)', level: 'detail', unit: '곳', group: 'lane' },
  { id: 'safety', label: '교통섬·안전지대', level: 'detail', unit: '곳', group: 'walk' },
  { id: 'signals', label: '신호등·지주 (정밀도로지도)', level: 'detail', unit: '개', group: 'street' },
  { id: 'signs', label: '교통안전표지 (정밀도로지도)', level: 'detail', unit: '개', group: 'street' },
  { id: 'barriers', label: '방호시설 (정밀도로지도)', level: 'detail', unit: '줄', group: 'street' },
  { id: 'bumps', label: '과속방지턱', level: 'detail', unit: '개', group: 'road' },
  { id: 'fences', label: '담장·가드레일', level: 'detail', unit: '줄', group: 'street' },
  { id: 'lanes', label: '차선', level: 'detail', unit: '줄', group: 'lane' },
  { id: 'marks', label: '노면표시 (화살표 모양)', level: 'detail', unit: '개', group: 'lane' },
  { id: 'hdPaths', label: '보도 면 (정밀도로지도)', level: 'detail', unit: '', group: 'walk' },
  { id: 'curbs', label: '연석', level: 'detail', unit: '줄', group: 'walk' },
]

const RANK: Record<RenderLevel, number> = { light: 0, normal: 1, detail: 2 }

/** 단계에 들어가는 항목 */
export function itemsOfLevel(level: RenderLevel): ModelItem[] {
  return MODEL_ITEMS.filter((it) => RANK[it.level] <= RANK[level]).map((it) => it.id)
}

/** 예전에 저장한 항목 (2026-12-22 전): 다리·고가 하나였던 것을 상판·기둥·지하차도로 나눔 — 켜 둔 것은 켜진 채로 */
export function upgradeItems(rs: RenderModelSettings): RenderModelSettings {
  if (rs.itemsV === 2) return rs
  const add = rs.items.includes('bridges') ? (['piers', 'underpass'] as const).filter((id) => !rs.items.includes(id)) : []
  return { ...rs, itemsV: 2, items: [...rs.items, ...add] }
}

/** 항목마다 개수 (자료가 없으면 0 → 화면에서 고를 수 없게) */
export function itemCounts(m: SiteModel): Record<ModelItem, number> {
  return {
    terrain: m.terrain ? m.terrain.cols * m.terrain.rows : 0,
    buildings: m.buildings.length,
    roofs: m.buildings.filter((b) => b.roof).length,
    site: m.site.length,
    contours: m.contours.length + m.mapContours.length,
    spots: m.spots.length,
    walls: m.walls.length + m.cutfill.length,
    garages: m.garages.length,
    minor: m.minor.length,
    roads: m.roads.length,
    roadCenters: m.roadCenters.length,
    walks: m.walks.length,
    parcels: m.parcels.length,
    parks: m.parks.length,
    rivers: m.rivers.length + m.banks.length,
    bridges: m.decks.filter((d) => d.kind !== 'under').length,
    piers: m.decks.reduce((s, d) => s + d.piers.length, 0) || m.struct.filter((s) => s.item === 'piers').length,
    underpass: m.decks.filter((d) => d.kind === 'under').length,
    rails: m.rails.length + m.platforms.length + m.platformRoofs.length,
    railTies: m.rails.reduce((s, r) => s + railTieCount(r, m.dims.railTieGap), 0),
    trees: m.trees.length,
    stops: m.stops.length,
    lamps: m.lamps.length,
    crosswalks: m.crosswalks.length,
    safety: m.safety.length,
    signals: m.signals.length,
    signs: m.signs.length,
    barriers: m.barriers.length,
    bumps: m.bumps.length,
    fences: m.fences.length,
    lanes: m.lanes.length,
    marks: m.marks.length + m.arrows.length,
    hdPaths: m.hdPaths.length,
    curbs: m.curbs.length,
  }
}

/** 끈 항목을 비운 모형 (높이 함수 zAt은 그대로 — 남은 것을 땅에 얹을 때 씀) */
export function filterModel(m: SiteModel, items: Iterable<string>): SiteModel {
  const on = new Set(items)
  const keep = <T>(id: ModelItem, v: T[]): T[] => (on.has(id) ? v : [])
  if (!on.has('underpass') && m.shut) m = shutUnderpass(m)
  // 새 방식: 다리·고가를 끄면 그 위 길·차선·시설과 밑기둥도 (종이 같은 도로가 공중에 떠 있지 않게)
  if (!on.has('bridges') && m.method === 'net') m = dropDecks(m)
  return {
    ...m,
    // 새 방식 구조물: 상판·난간·옹벽 / 기둥·교대 / 지하차도
    struct: m.struct.filter((s) => on.has(s.item)),
    terrain: on.has('terrain') ? m.terrain : null,
    // 지붕 모양을 끄면 평평한 매스 (파라펫 없음)
    buildings: keep('buildings', on.has('roofs') ? m.buildings : m.buildings.map((b) => ({ ...b, roof: null }))),
    site: keep('site', m.site),
    contours: keep('contours', m.contours),
    mapContours: keep('contours', m.mapContours),
    spots: keep('spots', m.spots),
    walls: keep('walls', m.walls),
    cutfill: keep('walls', m.cutfill),
    garages: keep('garages', m.garages),
    minor: keep('minor', m.minor),
    roads: keep('roads', m.roads),
    roadsOnDeck: keep('roads', m.roadsOnDeck),
    roadCenters: keep('roadCenters', m.roadCenters),
    walks: keep('walks', m.walks),
    walksOnDeck: keep('walks', m.walksOnDeck),
    parcels: keep('parcels', m.parcels),
    parks: keep('parks', m.parks),
    rivers: keep('rivers', m.rivers),
    banks: keep('rivers', m.banks),
    // 예전 방식: 다리·고가를 끄면 구조물만 빠지고 위 도로는 상판 높이 그대로 (roadAt)
    decks: m.decks.filter((d) => on.has(d.kind === 'under' ? 'underpass' : 'bridges')),
    rails: keep('rails', m.rails),
    platforms: keep('rails', m.platforms),
    platformRoofs: keep('rails', m.platformRoofs),
    railTies: on.has('railTies') && m.railTies,
    trees: keep('trees', m.trees),
    stops: keep('stops', m.stops),
    lamps: keep('lamps', m.lamps),
    crosswalks: keep('crosswalks', m.crosswalks),
    zebra: keep('crosswalks', m.zebra),
    safety: keep('safety', m.safety),
    hatch: keep('safety', m.hatch),
    signals: keep('signals', m.signals),
    signs: keep('signs', m.signs),
    // 지주: 달린 것이 켜져 있을 때만 (아무것도 안 달린 지주는 신호등·표지판 중 하나라도 켜면)
    poles: m.poles.filter((p) =>
      p.kinds.length ? (p.kinds.includes('signal') && on.has('signals')) || (p.kinds.includes('sign') && on.has('signs')) : on.has('signals') || on.has('signs'),
    ),
    barriers: keep('barriers', m.barriers),
    bumps: keep('bumps', m.bumps),
    fences: keep('fences', m.fences),
    lanes: keep('lanes', m.lanes),
    marks: keep('marks', m.marks),
    arrows: keep('marks', m.arrows),
    yellowMarks: keep('marks', m.yellowMarks),
    hdPaths: keep('hdPaths', m.hdPaths),
    curbs: keep('curbs', m.curbs),
  }
}

/** 선로에서 철교 위 토막을 뺀 나머지 (점마다 적은 값도 같은 자리로 잘라서) */
function offDeck(r: SiteModel['rails'][number]): SiteModel['rails'] {
  if (!r.onDeck.some(Boolean)) return [r]
  const out: SiteModel['rails'] = []
  const cut = <T>(v: T[] | undefined, a: number, b: number) => v?.slice(a, b)
  for (let a = 0; a < r.pts.length; a++) {
    if (r.onDeck[a]) continue
    let b = a
    while (b < r.pts.length && !r.onDeck[b]) b++
    if (b - a > 1)
      out.push({
        ...r,
        pts: r.pts.slice(a, b),
        z: r.z.slice(a, b),
        bw: r.bw.slice(a, b),
        onDeck: r.onDeck.slice(a, b),
        ...(r.zg ? { zg: cut(r.zg, a, b) } : {}),
        ...(r.nbL ? { nbL: cut(r.nbL, a, b), nbR: cut(r.nbR, a, b), nbZL: cut(r.nbZL, a, b), nbZR: cut(r.nbZR, a, b) } : {}),
      })
    a = b
  }
  return out
}

/** 다리·고가를 끈 모형: 상판에 놓인 것을 모두 뺌 (땅의 길은 그대로 이어짐) */
function dropDecks(m: SiteModel): SiteModel {
  const gone = new Set(m.samp.decks.flatMap((d, i) => (d.kind === 'under' ? [] : [i])))
  const stay = (o: { lv?: number }) => o.lv === undefined || !gone.has(o.lv)
  return {
    ...m,
    struct: m.struct.filter((s) => s.item === 'underpass'),
    roadsOnDeck: m.roadsOnDeck.filter((o) => o.deck.kind === 'under'),
    walksOnDeck: m.walksOnDeck.filter((o) => o.deck.kind === 'under'),
    rails: m.rails.flatMap(offDeck),
    stops: m.stops.filter(stay),
    lamps: m.lamps.filter(stay),
    crosswalks: m.crosswalks.filter(stay),
    zebra: m.zebra.filter(stay),
    safety: m.safety.filter((s) => stay(s.poly)),
    hatch: m.hatch.filter(stay),
    signals: m.signals.filter(stay),
    signs: m.signs.filter(stay),
    poles: m.poles.filter(stay),
    barriers: m.barriers.filter(stay),
    bumps: m.bumps.filter(stay),
    lanes: m.lanes.filter(stay),
    marks: m.marks.filter(stay),
    arrows: m.arrows.filter(stay),
    yellowMarks: m.yellowMarks.filter(stay),
    hdPaths: m.hdPaths.filter(stay),
    curbs: m.curbs.filter((_, i) => stay({ lv: m.curbLv?.[i] })),
    curbLv: m.curbLv?.filter((lv) => stay({ lv })),
  }
}

/** 지하차도를 끈 모형: 파낸 자리를 땅 높이 길로 덮고, 지하 길에 놓인 물건은 땅으로 */
function shutUnderpass(m: SiteModel): SiteModel {
  const under = new Set(m.samp.decks.flatMap((d, i) => (d.kind === 'under' ? [i] : [])))
  const up = <T extends { lv?: number }>(o: T): T => (o.lv !== undefined && under.has(o.lv) ? { ...o, lv: undefined } : o)
  return {
    ...m,
    terrain: m.shut!.terrain,
    roads: [...m.roads, ...m.shut!.roads],
    roadsOnDeck: m.roadsOnDeck.filter((o) => o.deck.kind !== 'under'),
    stops: m.stops.map(up),
    lamps: m.lamps.map(up),
    crosswalks: m.crosswalks.map(up),
    zebra: m.zebra.map(up),
    safety: m.safety.map((s) => ({ ...s, poly: up(s.poly) })),
    hatch: m.hatch.map(up),
    signals: m.signals.map(up),
    signs: m.signs.map(up),
    poles: m.poles.map(up),
    barriers: m.barriers.map(up),
    bumps: m.bumps.map(up),
    lanes: m.lanes.map(up),
    marks: m.marks.map(up),
    arrows: m.arrows.map(up),
    yellowMarks: m.yellowMarks.map(up),
    curbLv: m.curbLv?.map((l) => (l !== undefined && under.has(l) ? undefined : l)),
  }
}

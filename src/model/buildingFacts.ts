// ⑤ 주변 건물 사실 카드 (건물 수·층수·용도·준공 연대·높이 모름).
// 2026-12-19 사용자 결정: 학생이 더하거나 뺀 건물(⑥ '학생이 고친 것', ⑩ 주변 변경)을 넣어 다시 세고 카드 끝에 한 줄로 밝힌다.
// 수집할 때(applyCollection)와 고친 것이 바뀔 때(useProject applyUpdate → refreshBuildingFacts) 같은 계산을 쓴다.

import type { Feature, Geometry } from 'geojson'
import { centroidOf } from '../diagrams/frame'
import { centerOf, circleFilter, siteBoundary, type Areal } from '../lib/geo'
import { dedupeBuildings } from '../lib/dupBuildings'
import type { DraftFact } from './applyCollection'
import { useName } from './codes'
import { makeCard, nowIso } from './project'
import { fmt, median, pct, str } from './textUtil'
import type { AddEdit, Card, HideEdit, Project } from './types'

export const BLDG_KEYS = ['bldg-count', 'bldg-floors', 'bldg-use', 'bldg-age', 'bldg-height-unknown']

interface Row {
  floors: number | null
  use: string
  year: number | null
  heightKnown: boolean
}

export interface BuildingFactInput {
  /** 반경 원에 걸친 GIS건물통합정보 건물 */
  features: Feature<Geometry | null>[]
  radiusM: number
  truncated: boolean
  total: number
  /** 그 겹친 도형 */
  gone?: Feature<Geometry | null>[]
  /** 같은 건물이 두 번 들어 하나로 센 도형 수 (반경 안) */
  merged?: number
  sources: string[]
  hides: HideEdit[]
  adds: AddEdit[]
  /** 반경 원 (더한 건물을 셀지) */
  inCircle: (g: Geometry | null | undefined) => boolean
}

function meters(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const kx = 111320 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180)
  return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * 110574)
}

/** 뺀 건물 찾기: 도판과 같은 규칙(가운데 점이 6m 안)으로, 한 기록에 한 동 */
function hiddenSet(kept: Feature<Geometry | null>[], gone: Feature<Geometry | null>[], hides: HideEdit[]): Set<number> {
  const drop = new Set<number>()
  // 겹쳐서 이미 뺀 도형이 더 가까우면 남긴 건물은 그대로 (번호가 kept를 넘어 아무것도 빼지 않음)
  const features = [...kept, ...gone]
  const cs = features.map((f) => centroidOf(f.geometry))
  for (const h of hides) {
    if (h.layer !== 'building') continue
    let best = -1
    let bd = Infinity
    cs.forEach((c, i) => {
      if (!c || drop.has(i)) return
      const d = meters(h.lon, h.lat, c[0], c[1])
      if (d <= 6 && d < bd) {
        best = i
        bd = d
      }
    })
    if (best >= 0) drop.add(best)
  }
  return drop
}

export function buildingDrafts(x: BuildingFactInput): DraftFact[] {
  const thisYear = new Date().getFullYear()
  const drop = hiddenSet(x.features, x.gone ?? [], x.hides)
  const rows: Row[] = []
  x.features.forEach((f, i) => {
    if (drop.has(i)) return
    const p = f.properties ?? {}
    const fl = Number(p.grnd_flr)
    const y = Number(str(p.useapr_day).slice(0, 4))
    rows.push({
      floors: Number.isFinite(fl) && fl > 0 ? fl : null,
      use: str(p.usability),
      year: Number.isInteger(y) && y >= 1900 && y <= thisYear ? y : null,
      heightKnown: Number(p.height) > 0,
    })
  })
  let added = 0
  for (const a of x.adds) {
    if (a.ring.length < 4 || !x.inCircle({ type: 'Polygon', coordinates: [a.ring] })) continue
    added++
    const fl = a.floors && a.floors > 0 ? a.floors : a.heightM && a.heightM > 0 ? Math.max(1, Math.round(a.heightM / 3.5)) : null
    rows.push({ floors: fl, use: a.use, year: null, heightKnown: !!(a.heightM && a.heightM > 0) })
  }
  const removed = drop.size
  const n = rows.length
  // 학생이 고친 것을 넣었으면 카드 끝에 한 줄로
  const what = [added ? `더한 ${fmt(added)}동` : '', removed ? `뺀 ${fmt(removed)}동` : ''].filter(Boolean).join('·')
  // 끝 마침표 앞에 넣음: '… 11동이 있다 (학생이 더한 1동·뺀 1동 반영).' — 끝이 괄호면 그 안에 '(… 4층 · 학생이 뺀 1동 반영).'
  const withNote = (s: string) => (!what ? s : s.endsWith(').') ? `${s.slice(0, -2)} · 학생이 ${what} 반영).` : s.replace(/\.?$/, ` (학생이 ${what} 반영).`))
  const src = x.sources
  const out: DraftFact[] = []
  const fact = (auto_key: string, text: string) => out.push({ auto_key, type: 'FACT', topic: '주변 건물', text: withNote(text), sources: src, confidence: 'high', human_validation_required: false })

  const note = x.truncated ? ` (전체 ${fmt(x.total)}동 중 ${fmt(x.features.length)}동 기준)` : ''
  fact('bldg-count', `반경 ${x.radiusM}m 안에 건물 ${fmt(n)}동이 있다${note}${x.merged ? ` (겹쳐 든 도형 ${fmt(x.merged)}개는 같은 건물로 보고 하나로 셈)` : ''}.`)

  const floors = rows.map((r) => r.floors).filter((v): v is number => v !== null)
  if (floors.length > 0) {
    const low = floors.filter((f) => f <= 3).length
    const mid = floors.filter((f) => f >= 4 && f <= 7).length
    const high = floors.filter((f) => f >= 8).length
    fact(
      'bldg-floors',
      `반경 안 건물의 지상층수는 1~3층 ${pct(low, floors.length)}%, 4~7층 ${pct(mid, floors.length)}%, 8층 이상 ${pct(high, floors.length)}%이며, 가장 높은 건물은 지상 ${Math.max(...floors)}층이다 (층수 확인 ${fmt(floors.length)}동 기준, 중앙값 ${fmt(median(floors), 1)}층).`,
    )
  }

  // 용도가 비어 있는 건물이 많으므로, 용도가 확인되는 건물만으로 비율을 낸다
  const useCounts = new Map<string, number>()
  let useKnown = 0
  for (const r of rows) {
    if (!r.use) continue
    useKnown++
    const u = useName(r.use)
    useCounts.set(u, (useCounts.get(u) ?? 0) + 1)
  }
  const topUses = [...useCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
  if (topUses.length > 0)
    fact('bldg-use', `주용도가 확인되는 ${fmt(useKnown)}동 중 ${topUses.map(([u, c]) => `${u} ${pct(c, useKnown)}%`).join(', ')} 순으로 많다 (반경 안 건물의 ${pct(n - useKnown, n)}%는 용도 정보 없음).`)

  const years = rows.map((r) => r.year).filter((v): v is number => v !== null)
  if (years.length > 0) {
    const cutoff = thisYear - 30
    const old = years.filter((y) => y < cutoff).length
    fact(
      'bldg-age',
      `사용승인 연도가 확인되는 ${fmt(years.length)}동 중 ${pct(old, years.length)}%가 ${cutoff}년 이전에 지어진(30년 이상) 건물이며, 사용승인 연도 중앙값은 ${Math.round(median(years))}년이다.`,
    )
  }

  const heightKnown = rows.filter((r) => r.heightKnown).length
  if (pct(heightKnown, n) < 50)
    out.push({
      auto_key: 'bldg-height-unknown',
      type: 'UNKNOWN',
      topic: '주변 건물',
      text: withNote(`반경 안 건물 중 높이(m)가 기록된 건물은 ${pct(heightKnown, n)}%뿐이다. 실제 높이와 스카이라인은 현장이나 다른 자료로 확인해야 한다.`),
      sources: src,
      confidence: 'low',
      human_validation_required: true,
    })
  return out
}

/**
 * 고친 것이 바뀐 뒤 주변 건물 카드를 다시 센다 (수집한 건물 자료가 있을 때만).
 * 학생이 고치거나 제외했거나 다른 카드가 기대는 카드는 덮어쓰지 않는다(다시 수집할 때와 같은 규칙).
 * project.cards·counters를 새 물건으로 바꾸므로 예전 프로젝트 물건은 건드리지 않는다.
 */
export function refreshBuildingFacts(project: Project): boolean {
  const raw = project.collected.LT_C_BLDGINFO
  const radiusM = project.collectedRadiusM
  const boundary = siteBoundary(project.site)
  const srcRec = [...project.sources].reverse().find((s) => s.dataset_id === 'LT_C_BLDGINFO' && s.status === 'ok')
  if (!raw || !radiusM || !boundary || !srcRec) return false
  const inCircle = circleFilter(centerOf(boundary as Areal), radiusM)
  const all = raw.features.filter((f) => inCircle(f.geometry)).length
  const once = dedupeBuildings(raw.features)
  const features = once.keep.filter((f) => inCircle(f.geometry))
  const m = /전체 (\d+)건 중 (\d+)건만/.exec(srcRec.limitations ?? '')
  const drafts = buildingDrafts({
    features,
    radiusM,
    truncated: !!m,
    total: m ? Number(m[1]) : features.length,
    merged: all - features.length,
    gone: once.gone,
    sources: [srcRec.source_id],
    hides: project.edits?.hides ?? [],
    adds: project.edits?.adds ?? [],
    inCircle,
  })
  const referenced = new Set<string>()
  for (const c of project.cards) {
    for (const r of c.related_card_ids) referenced.add(r)
    for (const l of c.observation?.links ?? []) referenced.add(l.cardId)
  }
  const free = (c: Card) => c.origin === 'data' && !c.edited && c.status !== 'rejected' && !c.user_note.trim() && !referenced.has(c.id)
  const t = nowIso()
  let changed = false
  const cards = project.cards.flatMap((c): Card[] => {
    if (!c.auto_key || !BLDG_KEYS.includes(c.auto_key)) return [c]
    const d = drafts.find((x) => x.auto_key === c.auto_key)
    if (!d) {
      // 이번에 안 나오는 카드(예: 높이 모름이 50%를 넘지 않게 됨)는 손대지 않은 것만 지움
      if (free(c)) {
        changed = true
        return []
      }
      return [c]
    }
    // 다른 카드가 기대는 카드도 글은 새로 (그래서 ⑦·⑧에 '기대는 카드가 바뀜' 표시가 뜸) — 학생이 고치거나 제외한 카드만 그대로
    if (c.origin !== 'data' || c.edited || c.status === 'rejected' || c.text === d.text) return [c]
    changed = true
    return [{ ...c, text: d.text, type: d.type, confidence: d.confidence, human_validation_required: d.human_validation_required, updated_at: t, history: [...c.history, { at: t, text: c.text }] }]
  })
  for (const d of drafts) {
    if (cards.some((c) => c.auto_key === d.auto_key)) continue
    changed = true
    // 번호 세는 칸도 새 물건으로 (예전 프로젝트 물건을 건드리지 않게)
    project.counters = { ...project.counters }
    project.cards = cards
    cards.push(
      makeCard(project, {
        type: d.type,
        topic: d.topic,
        text: d.text,
        related_source_ids: d.sources,
        related_card_ids: [],
        origin: 'data',
        confidence: d.confidence,
        human_validation_required: d.human_validation_required,
        status: 'confirmed',
        user_note: '',
        auto_key: d.auto_key,
      }),
    )
  }
  if (changed) project.cards = cards
  return changed
}

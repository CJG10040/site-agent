// ⑤ '대지 높낮이' 사실 카드의 글 (2026-12-23 실측 높이): 직접 잰 값이 있으면 그 값으로 말하고 지도 값은 괄호로.
// 수집할 때(applyNearby)와 잰 높이가 바뀔 때(useProject applyUpdate) 같은 글을 쓴다.

import { centerOf, siteBoundary, type Areal } from '../lib/geo'
import { wgs84ToUtmk } from '../lib/proj'
import { rangeText } from '../lib/terrainSite'
import { bearingOf } from '../lib/xy'
import type { TerrainSummary } from '../sources/collect'
import { nowIso } from './project'
import { baseOf, measured, surveyRows } from './survey'
import { fmt } from './textUtil'
import type { Card, Project, SurveyState } from './types'

const DIR8_NAMES = ['북', '북동', '동', '남동', '남', '남서', '서', '북서']
export const dirName8 = (b: number) => DIR8_NAMES[Math.round(b / 45) % 8]

export function slopeWord(deg: number): string {
  if (deg < 3) return '거의 평지'
  if (deg < 8) return '완만한 경사'
  if (deg < 15) return '경사지'
  return '급경사지'
}

/** 대지(경계 위와 안)에서 잰 높이의 높낮이 차. 잰 곳이 둘보다 적으면 null */
export function measuredRange(s: SurveyState | null | undefined, boundary: Areal | null): { n: number; range: number; low: string; high: string; step: number } | null {
  if (!s || !boundary) return null
  const got = new Set(measured(s))
  const base = baseOf(s)
  const [cx, cy] = wgs84ToUtmk(...centerOf(boundary))
  const own = surveyRows(s, boundary).flatMap((r) => {
    if (!r.point || r.kind === 'out' || !got.has(r.point)) return []
    const [x, y] = wgs84ToUtmk(r.lon, r.lat)
    const v = r.point === base ? 0 : (r.point.v ?? 0)
    return [{ v, dir: Math.hypot(x - cx, y - cy) < 2 ? '가운데' : `${dirName8(bearingOf([x - cx, y - cy]))}쪽`, step: r.kind !== 'in' && typeof r.point.out === 'number' ? Math.abs(r.point.out - v) : 0 }]
  })
  if (own.length < 2) return null
  const low = own.reduce((a, b) => (b.v < a.v ? b : a))
  const high = own.reduce((a, b) => (b.v > a.v ? b : a))
  return { n: own.length, range: high.v - low.v, low: low.dir, high: high.dir, step: Math.max(...own.map((p) => p.step)) }
}

/** 공개 지형으로 계산했을 때의 카드 글과 출처의 한계 */
export const PUBLIC_TERRAIN_NOTE = '반경 안 높낮이와 경사도는 30m 간격의 공개 지형으로 계산했다. 건물·숲 높이가 섞여 도심에서는 몇 m 다를 수 있다. 도판과 3D 모형은 올린 수치지도의 높이를 쓴다.'
export const PUBLIC_TERRAIN_LIMIT = '내 PC의 10m 지형 자료가 없어 30m 간격의 공개 지형으로 계산함. 도심에서는 건물 높이가 섞여 10m 넘게 틀릴 수 있음.'
/** 건물 높이를 거른 공개 지형일 때 (2027-01-02) */
export const BARE_TERRAIN_NOTE = '반경 안 높낮이와 경사도는 30m 간격의 공개 지형에서 건물 때문에 솟은 곳을 둘레 땅 높이로 메워 계산했다. 숲 높이와 자료에 없는 건물은 남아 몇 m 다를 수 있다. 도판과 3D 모형은 올린 수치지도의 높이를 쓴다.'
export const BARE_TERRAIN_LIMIT = '내 PC의 10m 지형 자료가 없어 30m 간격의 공개 지형으로 계산함. 건물 높이는 건물 도형으로 걸렀지만 몇 m 틀릴 수 있음.'
/** 광주 안 대지에도 '격자 밖'이라고 적던 예전 글 (2026-12-27 — 실제 까닭은 PC 자료가 이어지지 않은 것) */
const OLD_NOTE = '이 대지는 국토지리정보원 지형 격자(광주·전남·전북) 밖이라 오차가 큰 대체 자료를 썼다. 도심의 높낮이는 지형도나 현장에서 다시 확인해야 한다.'
const OLD_LIMIT = '광주·전남·전북 밖이라 전 세계 지형 타일로 대신함. 도심에서는 건물 높이가 섞여 10m 넘게 틀릴 수 있음.'

/** 이미 저장된 카드·출처의 틀린 글을 바로잡음. 고칠 것이 없으면 받은 프로젝트 그대로 */
export function fixOldTerrainNote(project: Project): Project {
  const card = (c: Card) => c.auto_key === 'terrain-fallback' && !c.edited && c.text === OLD_NOTE
  if (!project.cards.some(card) && !project.sources.some((s) => s.limitations === OLD_LIMIT)) return project
  return {
    ...project,
    cards: project.cards.map((c) => (card(c) ? { ...c, text: PUBLIC_TERRAIN_NOTE } : c)),
    sources: project.sources.map((s) => (s.limitations === OLD_LIMIT ? { ...s, limitations: PUBLIC_TERRAIN_LIMIT } : s)),
  }
}

/** 'terrain-site' 카드의 글 */
export function terrainSiteText(site: TerrainSummary['site'], survey: SurveyState | null | undefined, boundary: Areal | null): string {
  const slope = `평균 경사는 약 ${fmt(site.meanSlope, 1)}°(${slopeWord(site.meanSlope)})이다${
    site.aspect === null ? '. 비탈 방향은 뚜렷하지 않다' : `. 대지는 ${dirName8(site.aspect)}쪽으로 낮아지는 비탈에 있다`
  } (50m 평활).`
  const m = measuredRange(survey, boundary)
  if (!m) return `대지 안 높낮이 차는 ${rangeText(site.range)}이고, ${slope}`
  const where = m.range < 0.005 ? '' : ` — 가장 낮은 곳은 ${m.low}, 가장 높은 곳은 ${m.high}`
  const step = m.step >= 0.1 ? ` 경계에는 최대 ${fmt(m.step, 2)}m 단이 있다.` : ''
  return `대지에서 직접 잰 ${m.n}곳의 높낮이 차는 ${fmt(m.range, 2)}m이다${where}.${step} 지도로 본 ${slope}`
}

/** 잰 높이(또는 그것이 놓인 경계)가 바뀐 뒤 카드 글을 다시 씀. 학생이 고치거나 제외한 카드는 그대로 */
export function refreshTerrainFact(project: Project): boolean {
  const r = project.collected['terrain:summary']?.features[0]?.properties as unknown as TerrainSummary | undefined
  const i = project.cards.findIndex((c) => c.auto_key === 'terrain-site')
  if (!r?.site || i < 0) return false
  const c: Card = project.cards[i]
  if (c.origin !== 'data' || c.edited || c.status === 'rejected') return false
  const text = terrainSiteText(r.site, project.survey, siteBoundary(project.site))
  if (text === c.text) return false
  const t = nowIso()
  project.cards = project.cards.map((x, k) => (k === i ? { ...c, text, updated_at: t, history: [...c.history, { at: t, text: c.text }] } : x))
  return true
}

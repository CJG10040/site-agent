// 종합 다이어그램 (Phase 12): 긴장·기회·가설 카드를 지도에 놓고 화살표·영역·포인트·글상자로 대지해석을 한 장에 모은다.
// 사용자 결정(2026-11-11): 카드에서 놓고 직접 그리기 / 기호 = 화살표·영역·포인트(점·별·번개)·글상자 /
// 바탕 = 회색 건물·도로(기본), 다른 도판을 골라 연하게 깔 수 있음 / ⑧ 해석·가설 탭에서 그리고 ⑨ 리포트·보드에는 마지막 도판으로.

import { cardTitle } from '../model/prompts'
import type { Card, Project, SynthFinding, SynthItem, SynthState, SynthTone } from '../model/types'
import type { LegendItem, PanelLayer, PanelOutput, Statement } from './compose'
import { mix } from './palette'
import type { DiagramData } from './data'
import type { PanelCtx, PanelDef } from './panels'
import { sketchSvg } from './sketch'
import { SYM_ORDER, SYMS, symGlyph, symOf, synthItemsSvg, TONE_ORDER, TONES, weightGlyph, type SynthCard } from './synthSymbols'

// 기호·색·그리기는 synthSymbols.ts (2판)
export { synthItemsSvg, TONE_ORDER, TONES, type SynthCard } from './synthSymbols'

/** 1판 이름 (도판 요약 등) */
export const KIND_LABEL: Record<SynthItem['kind'], string> = { arrow: '화살표', line: '선', vector: '두 점 기호', area: '영역', point: '포인트', note: '글상자', card: '카드' }

/** 카드의 '방향' 칸 → 색 */
export function toneOfDirection(dir: string | undefined): SynthTone {
  const v = dir ?? ''
  if (v.includes('보존')) return 'keep'
  if (v.includes('드러')) return 'reveal'
  if (v.includes('피할') || v.includes('피하')) return 'avoid'
  if (v.includes('변환')) return 'transform'
  return 'neutral'
}

export interface SynthCtx {
  state: SynthState
  cards: Record<string, SynthCard>
  /** 편집 화면용: 기호 없이 바탕만 */
  baseOnly?: boolean
}

export const SYNTH_DEFAULT: SynthState = { items: [], base: 'plain', radius: null, updatedAt: '' }

export const SYNTH_CARD_TYPES = new Set(['TENSION', 'OPPORTUNITY', 'HYPOTHESIS'])
export const CARD_TYPE_LABEL: Record<string, string> = { TENSION: '긴장', OPPORTUNITY: '기회', HYPOTHESIS: '가설' }

/** 카드 번호 모양 (F-03, O-12 …) */
const CARD_ID_RE = /\b[FOITPQHU]-\d{2,}\b/g

const uniq = (a: string[]) => [...new Set(a)]

/** 카드의 근거 카드 번호: 관련 카드 + '근거' 칸에 적힌 번호 */
export function cardRefs(c: Card): string[] {
  return uniq([...(c.related_card_ids ?? []), ...((c.fields?.['근거'] ?? '').match(CARD_ID_RE) ?? [])]).filter((id) => id !== c.id)
}

export interface Evidence {
  cards: string[]
  panels: string[]
}

/** 기호의 근거 (2판 12-B): 직접 이은 카드·도판 + 카드 배지는 그 카드와 카드의 근거 */
export function evidenceOf(it: SynthItem, cards: Record<string, SynthCard>): Evidence {
  const own = it.kind === 'card' && it.cardId ? [it.cardId, ...(cards[it.cardId]?.refs ?? [])] : []
  return { cards: uniq([...own, ...(it.evidence?.cards ?? [])]), panels: uniq(it.evidence?.panels ?? []) }
}

export function hasEvidence(ev: Evidence): boolean {
  return ev.cards.length + ev.panels.length > 0
}

/** 'F-03, O-02 · 도판 12 바람장미' */
export function evidenceText(ev: Evidence, panelLabel: (id: string) => string = (id) => `도판 ${id}`): string {
  return [ev.cards.join(', '), ev.panels.map(panelLabel).join(', ')].filter(Boolean).join(' · ')
}

/** 근거를 따지지 않는 기호 (글상자는 메모) */
export const needsEvidence = (it: SynthItem) => it.kind !== 'note'

export function synthCtxOf(project: Project): SynthCtx {
  return synthCtxFrom(project.cards, project.synth ?? null)
}

/** 카드와 그림만으로 (저장한 버전을 다시 그릴 때) */
export function synthCtxFrom(cardList: Card[], synth: SynthState | null): SynthCtx {
  const cards: Record<string, SynthCard> = {}
  for (const c of cardList) {
    if (!SYNTH_CARD_TYPES.has(c.type) || c.status === 'rejected') continue
    cards[c.id] = { id: c.id, title: cardTitle(c), type: c.type, tone: toneOfDirection(c.fields?.['방향']), refs: cardRefs(c) }
  }
  return { state: { ...SYNTH_DEFAULT, ...(synth ?? {}) }, cards }
}

/** 도판 바탕으로 쓰지 않는 것 (지도가 아닌 그림) */
export const NOT_MAP_PANELS = new Set(['sectionA', 'sectionB', 'storesCompare', 'poiReach', 'skyDome', 'wind', 'synth', 'synthSite', 'exploded', 'scaleIssues', 'envelope', 'massing'])

// ───────────────────────── 두 스케일 (2026-12-13 사용자 결정) ─────────────────────────
// 큰 스케일 = 도판 56(주변 전체 흐름, 반경은 수집 반경 또는 고른 반경), 작은 스케일 = 도판 57(대지 주변 — 입구·접도 등).
// 예전 그림의 기호는 모두 큰 스케일. 주장·핵심 발견은 하나로(글은 도판 56에, 번호는 두 도판 지도에 각각).

export type SynthScale = 'wide' | 'site'
export const SYNTH_SITE_ID = 'synthSite'
export const isSynthId = (id: string) => id === 'synth' || id === SYNTH_SITE_ID
export const scaleOf = (it: Pick<SynthItem, 'scale'>): SynthScale => (it.scale === 'site' ? 'site' : 'wide')
export const SITE_RADII = [100, 150, 200, 300, 400, 500]

/** 작은 스케일 자동 반경: 대지가 틀의 약 절반을 채우게 (대지 꼭짓점의 가장 먼 거리 × 2, 최소 100m, 수집 반경 안) */
export function autoSiteRadius(d: Pick<DiagramData, 'center' | 'boundary' | 'R'>): number {
  const [lon0, lat0] = d.center
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
  const rings = d.boundary.type === 'Polygon' ? [d.boundary.coordinates[0]] : d.boundary.coordinates.map((p) => p[0])
  const far = Math.max(0, ...rings.flat().map(([lon, lat]) => Math.hypot((lon - lon0) * kx, (lat - lat0) * 110574)))
  const want = SITE_RADII.find((r) => r >= far * 2) ?? Math.ceil((far * 2) / 100) * 100
  return Math.min(d.R, Math.max(100, want))
}

/** 이 스케일의 도판 반경(m) */
export function synthRadius(d: Pick<DiagramData, 'center' | 'boundary' | 'R'>, state: Pick<SynthState, 'radius' | 'siteRadius'>, scale: SynthScale): number {
  const r = scale === 'site' ? state.siteRadius : state.radius
  if (r && r > 0) return Math.min(r, d.R)
  return scale === 'site' ? autoSiteRadius(d) : d.R
}

function summaryOf(items: SynthItem[], cards: Record<string, SynthCard>, panelLabel?: (id: string) => string): string[] {
  return items.map((it) => {
    const ev = evidenceOf(it, cards)
    const evText = needsEvidence(it) ? (hasEvidence(ev) ? ` — 근거: ${evidenceText(ev, panelLabel)}${it.basis ? ` (${it.basis})` : ''}` : ' — 근거 없음') : ''
    return summaryLine(it, cards) + evText
  })
}

/** 기호 이름 (목록·발견 잇기·리포트): 글이 있으면 글, 없으면 기호 이름. 카드는 번호 + 제목 */
export function itemName(it: SynthItem, cards: Record<string, SynthCard>): string {
  if (it.kind === 'card') return `${it.cardId} ${it.label.trim() || cards[it.cardId ?? '']?.title || ''}`.trim()
  return it.label.trim() || SYMS[symOf(it)].label
}

/** 글이 있는 핵심 발견 (번호 = 줄 차례 + 1, 빈 줄도 번호는 그대로) */
export function findingsOf(state: Pick<SynthState, 'findings'>): { n: number; f: SynthFinding }[] {
  return (state.findings ?? []).map((f, i) => ({ n: i + 1, f })).filter(({ f }) => f.result.trim() || f.response.trim() || f.evidence.trim())
}

/** 도판의 주장·발견 칸 (없으면 undefined) */
export function statementOf(state: SynthState): Statement | undefined {
  const claim = state.claim?.trim() ?? ''
  const fds = findingsOf(state)
  if (!claim && !fds.length) return undefined
  return { claim, findings: fds.map(({ n, f }) => ({ n, evidence: f.evidence, result: f.result, response: f.response })) }
}

/** 범례 그림 (손그림이면 범례도 같은 느낌으로 — 씨앗은 기호 이름) */
export function legendGlyph(sym: SynthItem['sym'] & string, ink: string, sketch?: boolean, paper?: string): string {
  const g = paper ? symGlyph(sym, ink).replaceAll('"#ffffff"', `"${paper}"`) : symGlyph(sym, ink)
  return sketch ? sketchSvg(g, `범례:${sym}`, { amp: 0.4, overshoot: 1 }) : g
}

/** 기호 한 줄 (도판 요약·리포트 표) */
export function summaryLine(it: SynthItem, cards: Record<string, SynthCard>): string {
  const tone = TONES[it.tone].label
  if (it.kind === 'card') {
    const c = it.cardId ? cards[it.cardId] : undefined
    return `카드 ${it.cardId ?? ''} (${c ? CARD_TYPE_LABEL[c.type] : '?'}, ${tone}): ${it.label.trim() || c?.title || ''}`
  }
  const sym = symOf(it)
  const extra = [
    SYMS[sym].weighted && it.weight === 3 ? '주' : SYMS[sym].weighted && it.weight === 1 ? '작은 것' : '',
    it.both ? '양방향' : '',
    sym === 'view' ? `폭 ${it.spread ?? 60}°` : sym === 'buffer' ? `폭 ${it.spread ?? 15}m` : '',
  ].filter(Boolean)
  return `${SYMS[sym].label}${extra.length ? `(${extra.join(', ')})` : ''} · ${tone}: ${it.label.trim() || '(글 없음)'}`
}

function plainBase(c: PanelCtx): PanelLayer[] {
  const b = c.d.buildings.map((x) => c.f.path(x.geom, false)).join('')
  const r = c.d.roads.map((x) => c.f.path(x.geom)).join('')
  const areas = c.d.ngii?.roads.length ? `<path d="${c.d.ngii.roads.map((g) => c.f.path(g)).join('')}" fill="${mix(c.pal.paper, c.pal.ink, 0.07)}"/>` : ''
  return [
    { id: '바탕_도로', svg: `${areas}${r ? `<path d="${r}" fill="none" stroke="${mix(c.pal.paper, c.pal.ink, 0.2)}" stroke-width="1" stroke-linecap="round"/>` : ''}` },
    { id: '바탕_건물', svg: b ? `<path d="${b}" fill="${mix(c.pal.paper, c.pal.ink, 0.16)}"/>` : '' },
  ]
}

function synthPanel(scale: SynthScale): PanelDef {
  const site = scale === 'site'
  return {
  id: site ? SYNTH_SITE_ID : 'synth',
  title: site ? '종합 다이어그램 (대지 주변)' : '종합 다이어그램',
  group: '종합',
  needs: site
    ? '⑧ 해석·가설 › 종합 다이어그램 › 작은 스케일(대지 주변)에서 입구·접도·경계 같은 기호를 그리면 들어갑니다.'
    : '⑧ 해석·가설 › 종합 다이어그램에서 카드를 놓고 흐름·경계·영역 같은 기호를 그리면 들어갑니다.',
  frameR: (d, x) => synthRadius(d, x?.synth?.state ?? { radius: null }, scale),
  render: async (c): Promise<PanelOutput> => {
    const s = c.synth
    const items = (s?.state.items ?? []).filter((i) => scaleOf(i) === scale)
    if (!s || (!items.length && !s.baseOnly)) {
      return { layers: plainBase(c), legend: [], summary: [], caption: '', empty: site ? '⑧ 해석·가설 › 종합 다이어그램 › 작은 스케일에서 그리세요' : '⑧ 해석·가설 › 종합 다이어그램에서 그리세요' }
    }
    // 바탕
    let base: PanelLayer[] = plainBase(c)
    let baseName = '회색 건물·도로'
    if (s.state.base !== 'plain' && c.basePanel) {
      const o = await c.basePanel(s.state.base).catch(() => null)
      if (o && !o.empty && !o.noFrame) {
        base = o.layers.map((l) => ({ ...l, id: `바탕_${l.id}`, svg: `<g opacity="0.45">${l.svg}</g>` }))
        baseName = o.legendTitle ? `${o.legendTitle}` : s.state.base
      }
    }
    if (s.baseOnly) return { layers: base, legend: [], summary: [], caption: '' }
    const sketch = !!s.state.sketch
    const findings = s.state.findings ?? []
    // 범례: 색(방향 / 조건 먹색) → 기호 모양(먹색으로) → 굵기
    const used = TONE_ORDER.filter((t) => items.some((i) => i.tone === t))
    // 어두운 바탕에서는 먹색 대신 묶음의 글자색
    const ink = c.pal.dark || c.pal.single ? c.pal.ink : TONES.neutral.color
    const tones = c.pal.tones
    const bg = c.pal.dark ? c.pal.paper : undefined
    const legend: LegendItem[] = used.map((t) => ({ color: t === 'neutral' ? ink : (tones?.[t] ?? TONES[t].color), label: t === 'neutral' ? '조건 (방향 없음, 먹색)' : TONES[t].label }))
    const syms = new Set(items.map(symOf))
    for (const sym of SYM_ORDER) if (syms.has(sym) && sym !== 'note' && sym !== 'card') legend.push({ color: ink, label: SYMS[sym].label, glyph: legendGlyph(sym, ink, sketch, bg) })
    const weights = new Set(items.filter((i) => SYMS[symOf(i)].weighted).map((i) => i.weight ?? 2))
    if (weights.size > 1) legend.push({ color: ink, label: '굵기 = 중요도 (주·부·작은 것)', glyph: weightGlyph(ink) })
    const ids = new Set(items.map((i) => i.id))
    if (findings.some((f) => f.items?.some((id) => ids.has(id))))
      legend.push({ color: ink, label: '번호 = 핵심 발견', glyph: `<circle cx="13" cy="9" r="7.5" fill="${bg ?? '#ffffff'}" stroke="${ink}" stroke-width="1.5"/><text x="13" y="12.6" font-size="10" font-weight="700" text-anchor="middle" fill="${ink}">1</text>` })
    const nCand = items.filter((i) => i.from).length
    const hasCond = used.includes('neutral')
    const hasDir = used.some((t) => t !== 'neutral')
    const nCards = items.filter((i) => i.kind === 'card').length
    const judged = items.filter(needsEvidence)
    const nEv = { total: judged.length, linked: judged.filter((i) => hasEvidence(evidenceOf(i, s.cards))).length }
    return {
      layers: [...base, { id: '종합_기호', svg: synthItemsSvg(items, c.f, s.cards, null, false, ink, c.ty, { sketch, findings, tones, paper: bg }) }],
      legendTitle: hasCond && hasDir ? '먹색 = 대지의 조건 · 색 = 설계 방향' : hasDir ? '색 = 설계 방향' : '먹색 = 대지의 조건',
      legend,
      summary: summaryOf(items, s.cards, c.panelLabel),
      // 주장·발견 글은 큰 스케일 도판에만 (작은 스케일은 지도 위 번호만)
      statement: site ? undefined : statementOf(s.state),
      caption: `학생이 그린 종합 다이어그램${site ? ' (대지 주변 — 큰 흐름은 도판 56)' : ''} · 바탕: ${s.state.base === 'plain' ? '회색 건물·도로' : `${baseName} 도판(연하게)`}${nCards ? ` · 번호는 ⑧ 해석·가설의 카드(${nCards}장)` : ''}${nCand ? ` · 먹색 기호 ${nCand}개는 분석 결과에서 골라 넣음(수치 근거는 요약)` : ''}${nEv.total ? ` · 근거를 이은 기호 ${nEv.linked}/${nEv.total}개` : ''} · 해석이며 사실이 아님 — 근거는 카드의 출처와 도판을 볼 것`,
    }
  },
  }
}

export const SYNTH_PANEL: PanelDef = synthPanel('wide')
/** 작은 스케일 (대지 주변, 2026-12-13) */
export const SYNTH_SITE_PANEL: PanelDef = synthPanel('site')

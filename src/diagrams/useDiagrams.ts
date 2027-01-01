// 도판 화면과 리포트가 함께 쓰는 그리기 훅.
// 2026-11-22 사용자 결정: 화면에 들어가기만 해도 50장 넘게 그려 버벅임 → **알아서 그리지 않음**.
// 들어가면 지금 자료·설정의 열쇠만 계산하고, 그려 둔 그림(이 세션 메모리 → 브라우저 저장소)을 보여 준다.
// 열쇠가 다르면 '바뀜'으로 두고 예전 그림을 그대로 보여 주며, generate()를 불러야 그린다.
// 예외는 opts.auto — 크게 보기에서 고치는 그 한 장·종합 다이어그램 편집기처럼 바로 보여야 하는 도판만 바로 그림.

import { pickSig } from '../model/sourcePick'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { siteFineAsync } from '../lib/siteFine'
import { surveySig } from '../model/survey'
import { analyzeTerrain, type TerrainAnalysis } from '../lib/terrainSite'
import { observationsOf } from '../model/observations'
import { siteKey } from '../model/project'
import type { DiagramSettings, Project } from '../model/types'
import { designKey, envAt, envFresh, envKeyOf, ENV_KEY, scenarioSig } from '../model/designs'
import { COMPARE_3D, COMPARE_IDS, COMPARE_SUN, compareIds } from './panelsCompare'
import { addsSig } from '../model/edits'
import { buildDiagramData, type DiagramData } from './data'
import { diagramDataOf } from './dataCache'
import { isSynthId, synthCtxOf } from './synth'
import { svgBlob } from './export'
import { paletteKey } from './palette'
import { isOverlayId, OVERLAY_IDS, overlaySpec } from './overlay'
import { EXPLODED_ID, explodedAz, explodedLayers, SITE_LAYER } from './exploded'
import { ORDERED_PANELS } from './panels'
import { collectedDate, renderPanel, settingsOf, type RenderedPanel } from './render'
import { drawsOnMain, PanelWorker } from './panelJob'
import { isCancelled } from '../lib/jobCancel'
import { panelRulesKey, rulesFor } from './panelRules'
import { fontStyleBlob, svgBlobWithFont } from '../lib/fonts'
import { lawCtxAlways } from '../law/envelopeData'
import { limitRegion, loadOrdinances, regionOf, stampFor } from '../law/ordinances'
import { useOrdinances } from '../law/useOrdinances'
import { getPanelImage, listPanelImageIds, putPanelImage } from '../model/db'
import { idle, makeThumb } from './thumb'
import { useLocalData } from '../lib/localData'
import { nowIso } from '../model/project'
import { ENVELOPE_ID } from './panelsEnvelope'
import { LAW_ID } from './panelsLaw'
import { readSetting, writeSetting } from '../lib/storage'

export interface CachedPanel extends RenderedPanel {
  url: string
  key: string
  /** n = 보통 도판, p = 패널 모드 */
  mode: 'n' | 'p'
  /** 화면에 보일 작은 그림 주소 (없으면 아직 만드는 중 — SVG 주소를 씀) */
  thumb?: string
  /** 작은 그림 원본 (저장할 때) */
  thumbBlob?: Blob
}

/** 화면에 보일 그림 주소: 작은 그림이 있으면 그것, 없으면 SVG (2026-12-13) */
export const shownUrl = (p: CachedPanel): string => p.thumb ?? p.url

/**
 * 도판을 그리는 코드를 바꿔 브라우저에 저장해 둔 그림이 달라져야 하면 하나 올림
 * (올리면 저장해 둔 도판이 모두 '바뀜'으로 보이고, 생성을 눌러야 새로 그림)
 */
const DRAW_REV = 21 // 2026-12-31: 21 3D 판을 칸 채움 틀에서도 도판 폭에 맞춤·분해 다이어그램 크기·긴 범례 제목 줄바꿈·생활 시설 이름표 · 2026-12-10: 20 곡면 보간(능선·골짜기) · 15 표고점이 드문 곳을 부드럽게 이음(자연 이웃) · 2026-12-03: 14 건물 높이 용도별 식(a + b×층수)·엉뚱한 대장 층수 버림 · 13 철도(바탕도 철도 땅·선로, 교통 도판 선로·승강장) · 12 성긴 삼각형 메우기 뺌(표고점마다 절벽 두른 평평한 판 — 가짜 언덕) · 11 주변과 맞지 않게 튀는 표고점 빼기(신세계 앞 32.47m) · 10 범례 수치 · 9 도판 디자인 개편(A3 가로 판형·바탕도·칸 채움 틀·영문 부제·축척 막대) · 8 1:5,000 고가를 넓이로 보탬 · 7 1:1,000을 골라도 1:5,000 고가 보탬 · 6 지하주차장 출입구·지하차도·상판 위 표고점 거르기 · 5 빈 구멍 메우기·1:5,000 표고점 보태기 · 4 등고선 평평한 삼각형 보정·가장자리 이음 · 2026-11-22: 3 기본 지형을 Mapterhorn으로 · 2 브이월드 하천망(옛 물길)을 뺌

/** 열쇠 → 그린 도판 (이 세션 메모리, 설정을 오갈 때 다시 그리지 않게) */
const cache = new Map<string, CachedPanel>()
/** `${프로젝트}|${보기}|${도판}` → 마지막으로 그린(또는 저장소에서 꺼낸) 한 장 — 열쇠가 달라도 '바뀜'으로 보여 줄 그림 */
const latest = new Map<string, CachedPanel>()
/** 저장소에서 이미 꺼낸 `${프로젝트}|${보기}` */
const loaded = new Set<string>()

/** 짧은 열쇠 (문자열 해시) */
function hashOf(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36) + s.length.toString(36)
}
const TERRAIN_IDS = new Set(['terrain', 'slopeWater', 'aspect', 'sectionA', 'sectionB'])
/** 화면에 걸려 있지 않은(latest가 아닌) 그림을 이만큼만 메모리에 둠 */
const MAX_LOOSE = 60

function cachePut(p: CachedPanel) {
  cache.delete(p.key)
  cache.set(p.key, p)
  const pinned = new Set([...latest.values()].map((x) => x.key))
  let loose = [...cache.keys()].filter((k) => !pinned.has(k)).length
  for (const [k, old] of cache) {
    if (loose <= MAX_LOOSE) break
    if (pinned.has(k)) continue
    URL.revokeObjectURL(old.url)
    if (old.thumb) URL.revokeObjectURL(old.thumb)
    cache.delete(k)
    loose--
  }
}

/** 저장소에서 꺼내는 중인 `${프로젝트}|${보기}` (여러 화면이 함께 기다림) */
const restoring = new Map<string, Promise<void>>()
/** 꺼낸 그림·만든 작은 그림이 생기면 부르는 화면들 */
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((f) => f())

/**
 * 새로고침 뒤 처음: 브라우저 저장소에 둔 그림을 **한 장씩** 꺼냄 (그리지 않음).
 * 예전에는 한꺼번에 꺼내 반경 1.5km에서 0.9초 + 0.4초 멈췄음 (2026-12-13). order 순서(화면 순서)대로.
 */
function restorePanels(pid: string, mode: 'n' | 'p', order: string[], fontOf: (panelId: string) => ReturnType<typeof rulesFor>['font']): Promise<void> {
  const tag = `${pid}|${mode}`
  if (loaded.has(tag)) return Promise.resolve()
  const cur = restoring.get(tag)
  if (cur) return cur
  const run = (async () => {
    const ids = await listPanelImageIds(pid, mode).catch(() => [] as string[])
    const rank = (id: string) => {
      const i = order.indexOf(id.slice(tag.length + 1))
      return i < 0 ? order.length : i
    }
    ids.sort((a, b) => rank(a) - rank(b))
    let shown = performance.now()
    for (const slot of ids) {
      if (latest.has(slot)) continue
      const r = await getPanelImage(slot).catch(() => undefined)
      if (!r || latest.has(slot)) continue
      const known = cache.get(r.key)
      if (known) {
        latest.set(slot, known)
        continue
      }
      const font = mode === 'p' ? fontOf(r.panelId) : undefined
      const fontCss = font ? await fontStyleBlob(font).catch(() => null) : null
      const cp: CachedPanel = {
        id: r.panelId,
        svg: r.svg,
        out: r.out,
        key: r.key,
        mode,
        url: URL.createObjectURL(fontCss ? svgBlobWithFont(r.svg, fontCss) : svgBlob(r.svg)),
        thumb: r.thumb ? URL.createObjectURL(r.thumb) : undefined,
        thumbBlob: r.thumb,
      }
      latest.set(slot, cp)
      cachePut(cp)
      if (!cp.thumb) queueThumb(pid, cp)
      // 화면은 0.1초에 한 번만 다시 그림
      if (performance.now() - shown > 100) {
        notify()
        shown = performance.now()
      }
    }
    loaded.add(tag)
  })().finally(() => {
    restoring.delete(tag)
    notify()
  })
  restoring.set(tag, run)
  return run
}

/** 작은 그림을 만들 차례 (쉬는 틈에 한 장씩 — 한 장에 0.05~0.1초) */
const thumbQueue: { pid: string; p: CachedPanel }[] = []
let thumbRunning = false

function queueThumb(pid: string, p: CachedPanel) {
  if (p.thumb || thumbQueue.some((q) => q.p.key === p.key && q.p.mode === p.mode)) return
  thumbQueue.push({ pid, p })
  if (!thumbRunning) void runThumbs()
}

async function runThumbs() {
  thumbRunning = true
  try {
    while (thumbQueue.length) {
      await idle()
      const { pid, p } = thumbQueue.shift()!
      const slot = `${pid}|${p.mode}|${p.id}`
      // 그새 메모리에서 빠졌거나 이미 만든 그림이면 건너뜀
      const now = cache.get(p.key)
      if (!now || now.thumb) continue
      const blob = await makeThumb(now.url)
      if (!blob || cache.get(p.key) !== now) continue
      const next: CachedPanel = { ...now, thumb: URL.createObjectURL(blob), thumbBlob: blob }
      cache.set(p.key, next)
      if (latest.get(slot) === now) latest.set(slot, next)
      void savePanel(pid, next)
      notify()
    }
  } finally {
    thumbRunning = false
  }
}

/** 겹쳐 보기·분해도가 쓰는 도판 (지형·속도 열쇠에) */
function usesOf(id: string, s: DiagramSettings): string[] {
  if (id === EXPLODED_ID) return explodedLayers(s)
  const o = isOverlayId(id) ? overlaySpec(s, id) : null
  return o ? [o.base, o.top] : [id]
}

/** 건폐율·용적률 글이 실리는 도판: 9번과, 9번을 고른 겹쳐 보기 */
export const showsLaw = (id: string, s: DiagramSettings): boolean => id === LAW_ID || (isOverlayId(id) && usesOf(id, s).includes(LAW_ID))

/** 조례가 개정되면 다시 그려야 하는 도판의 열쇠 조각 (9번·겹쳐 보기 = 도시계획 조례, 10번 = 도시계획·건축 조례). 표에 없는 지역은 빈 글 */
export function ordinanceKey(id: string, s: DiagramSettings, stamp: string, parcelArea: number | null): string {
  if (!stamp) return ''
  if (id === ENVELOPE_ID) return `|ord:${hashOf(stamp)}`
  return showsLaw(id, s) ? `|ord:${hashOf(`${stamp.split('/')[0]}|${parcelArea ?? ''}`)}` : ''
}

async function analyze(data: DiagramData): Promise<TerrainAnalysis | null> {
  // 2m 지형 격자는 일꾼에서 (화면이 멈추지 않게, 2026-12-12)
  const fine = await siteFineAsync(data)
  return analyzeTerrain(data.center, data.boundary, data.R, fine, data.footprints).catch(() => null)
}

/** 같은 자료·같은 지형 출처(공개 / 내 PC)면 지형 분석을 한 번만 (2026-12-13 — 단계를 옮길 때마다 다시 해 멈췄음) */
const terrainMemo = new WeakMap<DiagramData, Map<string, Promise<TerrainAnalysis | null>>>()
/** 끝난 지형 분석 (다시 들어오면 기다리지 않고 바로 보이게) */
const terrainDone = new WeakMap<DiagramData, Map<string, TerrainAnalysis>>()
/** 2m 지형 일꾼이 실패한 까닭 (화면에 알림 — 2026-12-13, 예전엔 화면에서 몰래 다시 계산하며 멈췄음) */
const terrainFailed = new WeakMap<DiagramData, Map<string, string>>()

/** 지형 분석을 못 한 까닭이 일꾼 오류면 그 글 (없으면 null) */
export function terrainErrorOf(data: DiagramData, dem: string): string | null {
  return terrainFailed.get(data)?.get(dem) ?? null
}

export function terrainOf(data: DiagramData, dem: string): Promise<TerrainAnalysis | null> {
  let byDem = terrainMemo.get(data)
  if (!byDem) terrainMemo.set(data, (byDem = new Map()))
  const hit = byDem.get(dem)
  if (hit) return hit
  const run = analyze(data).catch((e: unknown) => {
    let failed = terrainFailed.get(data)
    if (!failed) terrainFailed.set(data, (failed = new Map()))
    failed.set(dem, e instanceof Error ? e.message : String(e))
    return null
  })
  terrainFailed.get(data)?.delete(dem)
  byDem.set(dem, run)
  // 못 했으면 다음에 다시 해 봄
  void run.then((t) => {
    if (!t && byDem.get(dem) === run) byDem.delete(dem)
    if (t) {
      let done = terrainDone.get(data)
      if (!done) terrainDone.set(data, (done = new Map()))
      done.set(dem, t)
    }
  })
  return run
}

/**
 * 화면에 보이는 도판: 겹쳐 보기는 고른 칸(과 다음 빈 칸 하나)만, 설계안 비교는 설계안을 올렸을 때만.
 * 숨은 도판은 그려도 빈 도판이라 생성·'그려야 함' 개수에서 뺀다 (⑥ 화면·리포트 같이)
 */
export function visiblePanelIds(project: Project, s: DiagramSettings): string[] {
  const hasDesigns = (project.designs ?? []).length > 0
  return ORDERED_PANELS.filter((p) => {
    if (COMPARE_IDS.includes(p.id) && !hasDesigns) return false
    const i = OVERLAY_IDS.indexOf(p.id)
    return i <= 0 || !!s.overlays?.[i - 1] || !!s.overlays?.[i]
  }).map((p) => p.id)
}

/** 그리기 요청: all = 이 훅이 맡은 도판 전부, ids = 그 도판만 */
interface DrawRequest {
  all: boolean
  ids: string[]
}

/** 도판마다 영향을 주는 설정만 골라 열쇠로 (3D면 보는 방향도). 도판 화면이 '바뀐 도판'을 셀 때도 씀 */
export function settingsKey(id: string, s: DiagramSettings): string {
  const c = s.view3d?.includes(id) ? s.cam3d ?? {} : null
  return flatKey(id, s) + (c ? `|3d:${c.az ?? ''},${c.tilt ?? ''},${c.vex ?? ''}` : '')
}

function flatKey(id: string, s: DiagramSettings): string {
  const common = `${s.frame}|${paletteKey(s, id)}|${s.background}|${s.siteMark}`
  if (id === 'high') return `${common}|${s.highFloors}`
  if (id === 'low') return `${common}|${s.lowFloors}`
  if (id === 'sun') return `${common}|${s.sunDay}|${s.sunHour}`
  if (id === 'wind') return `${common}|${s.windSeason}`
  if (id === 'speed' || id === 'speedLocal') return `${common}|${s.speedSnap}`
  if (id === 'sunSite' || id === 'sunWide') return `${common}|${s.sunDay}|${s.fieldStyle}`
  if (id === 'viewshed') return `${common}|${s.planFloors}|${s.fieldStyle}`
  if (id === 'heat') return `${common}|${s.fieldStyle}`
  if (id === 'windSummer' || id === 'windWinter') return `${common}|${s.fieldStyle}|${s.windStyle}`
  if (id === 'terrain' || id === 'slopeWater') return `${common}|${s.fieldStyle}|${s.terrainShade}`
  if (id === 'aspect') return `${common}|${s.terrainShade}`
  if (id === 'svfMap' || id === 'noise') return `${common}|${s.fieldStyle}`
  if (id === EXPLODED_ID) {
    const ls = explodedLayers(s)
    return `${common}|${ls.join('>')}|${explodedAz(s)}|${ls.filter((x) => x !== SITE_LAYER).map((x) => settingsKey(x, s)).join('|')}`
  }
  if (isOverlayId(id)) {
    const o = overlaySpec(s, id)
    return o ? `${common}|${o.base}>${o.top}|${o.opacity}|${o.mode}|${settingsKey(o.base, s)}|${settingsKey(o.top, s)}` : common
  }
  if (isSynthId(id)) return `${common}|${s.fieldStyle}|${s.windStyle}|${s.terrainShade}`
  if (id === COMPARE_SUN) return `${common}|${(s.compare ?? []).join(',')}|${s.sunDay}|${s.fieldStyle}`
  if (id === ENVELOPE_ID) return `${common}|${s.cam3d?.az ?? ''},${s.cam3d?.tilt ?? ''},${s.cam3d?.vex ?? ''}`
  if (id === COMPARE_3D) return `${common}|${(s.compare ?? []).join(',')}|${s.cam3d?.az ?? ''},${s.cam3d?.tilt ?? ''},${s.cam3d?.vex ?? ''}`
  if (id === 'sectionA' || id === 'sectionB') return `${common}|${s.sectionAngle}|${s.sectionVex}|${s.sectionRange}`
  return common
}

export function useDiagrams(project: Project, vworldKey: string, only?: string[], opts: { panel?: boolean; fontsSig?: string; auto?: string[] } = {}) {
  const settings = settingsOf(project)
  // 패널 모드 (2026-11-21 묶음 D2): ⑥ 화면에서만 켬 — 보드·리포트는 늘 보통 도판
  const panel = !!opts.panel
  const mode: 'n' | 'p' = panel ? 'p' : 'n'
  const pid = project.id
  // 올린 글꼴이 바뀌면 그 글꼴을 쓰는 패널 도판만 다시 (묶음 D3)
  const fSig = panel ? (opts.fontsSig ?? '') : ''
  const obsSig = observationsOf(project)
    .map((o) => {
      const d = o.observation!
      return `${o.id}:${d.location ? `${d.location.lon.toFixed(6)},${d.location.lat.toFixed(6)}` : ''}:${d.discovery ? 1 : 0}:${d.links.some((l) => l.relation === 'differ') ? 1 : 0}`
    })
    .join('|')
  // 환경 계산은 수집 뒤에 따로 끝나므로 그 시각도 넣는다
  const envSig = project.collected[envKeyOf(project)]?.retrieved_at ?? ''
  // 수치지도는 수집과 따로 올리므로 그 시각도
  const ngiiSig = `${project.collected['ngii:sheets']?.retrieved_at ?? ''}${project.collected['hd:files']?.retrieved_at ?? ''}`
  // 학생이 뺀 자료가 바뀌면 자료부터 다시
  const hideSig = (project.edits?.hides ?? []).map((h) => h.id).join(',')
  // ④ 항목별 자료를 바꾸면 자료부터 다시
  const srcSig = pickSig(project)
  // 정성 조사 카드를 확인·제외·고치면 '스케일별 주요 이슈' 도판을 다시
  const researchSig = project.cards
    .filter((c) => c.auto_key?.startsWith('research:') && c.status === 'confirmed')
    .map((c) => `${c.id}:${c.updated_at}`)
    .join(',')
  // 보는 안(설계안)을 바꾸거나 안을 다시 올리면 자료부터 다시
  const designSig = `${scenarioSig(project)}|${hashOf(addsSig(project))}`
  // 지형 자료(공개 / 내 PC 10m 타일 — 묶음 H2)가 바뀌면 자료부터 다시
  const local = useLocalData()
  const demSig = local.index?.dem ? 'L' : 'P'
  // 잰 높이가 바뀌면 지형부터 다시 (없으면 아무 글도 붙이지 않음 — 그려 둔 도판이 그대로 최신)
  const measuredSig = surveySig(project.survey)
  const heightSig = measuredSig ? `|h:${hashOf(measuredSig)}` : ''
  // 공개 자료 거르기(겹친 건물·지형의 건물 높이, 2027-01-02) 전에 그린 도판은 '바뀜'으로
  const cleanSig = '|clean2'
  const dataSig = `${local.index?.dem ? 'L' : 'P'}|${project.collectedAt ?? ''}|${envSig}|${ngiiSig}|${siteKey(project.site)}|${project.collectedRadiusM ?? project.site.radiusM}|${obsSig}|${hashOf(hideSig)}|${srcSig}|${hashOf(researchSig)}|${designSig}${heightSig}${cleanSig}`
  const labelEdits = project.edits?.labels ?? []
  const labelSig = labelEdits.map((l) => `${l.panelId}:${l.key}:${l.dx.toFixed(1)},${l.dy.toFixed(1)}:${l.hidden ? 1 : 0}`).join('|')
  // 결론을 고칠 때마다 프로젝트 객체가 바뀌므로, 자료가 실제로 바뀐 때만 다시 만든다
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // 다른 단계에서 같은 자료로 만든 것이 있으면 그대로 (2026-12-13 — 단계를 옮길 때마다 다시 만들어 멈췄음)
  const data: DiagramData | null = useMemo(() => diagramDataOf(project), [dataSig, project.collected])
  const date = collectedDate(project)
  const wantedIds = only ?? ORDERED_PANELS.map((p) => p.id)
  const ids = wantedIds.join(',')
  const autoIds = (opts.auto ?? []).filter((id) => wantedIds.includes(id))
  const autoSig = autoIds.join(',')
  const allKey = ORDERED_PANELS.map((p) => settingsKey(p.id, settings) + (panel ? `|p:${panelRulesKey(settings, p.id)}` : '')).join(';')
  // 종합 다이어그램: 그림·카드가 바뀌면 그 도판만 다시
  const synthSig = JSON.stringify([project.synth ?? null, project.cards.filter((c) => ['TENSION', 'OPPORTUNITY', 'HYPOTHESIS'].includes(c.type)).map((c) => [c.id, c.status, c.text, c.fields?.['제목'], c.fields?.['방향'], c.fields?.['근거'], c.related_card_ids])])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const synth = useMemo(() => synthCtxOf(project), [synthSig])
  // 설계안 비교 도판: 고른 안마다 자료 (그릴 때만 만듦)
  const designs = project.designs ?? []
  const cmpIds = compareIds(designs.map((d) => d.id), settings.compare)
  const compareSig = cmpIds
    .map((id) => {
      const d = designs.find((x) => x.id === id)
      const envKey = d ? `${ENV_KEY}@${designKey(d)}` : ENV_KEY
      return `${d ? designKey(d) : 'now'}@${project.collected[envKey]?.retrieved_at ?? ''}@${envFresh(envAt(project, envKey), project) ? 1 : 0}`
    })
    .join('|')
  const envStaleOf = (id: string) => {
    const d = designs.find((x) => x.id === id)
    return !envFresh(envAt(project, d ? `${ENV_KEY}@${designKey(d)}` : ENV_KEY), project)
  }
  const compareScenarios = () =>
    designs.length
      ? cmpIds.map((id) => ({ id, name: designs.find((x) => x.id === id)?.name ?? '현황', d: buildDiagramData({ ...project, scenario: id || null })!, envStale: envStaleOf(id) })).filter((s) => !!s.d)
      : []
  // 건축 가능 영역 도판 (2026-11-21 묶음 E6): ⑪ 입력·주용도·주소(조례 지역)·필지 면적이 바뀌면 그 도판만 다시
  const lawSig = JSON.stringify(lawCtxAlways(project))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const law = useMemo(() => lawCtxAlways(project), [lawSig])

  // 조례 표 (2026-12-31): 이 대지의 조례가 개정되면 9·10번에 '바뀜'이 뜨게. 표를 받는 동안은 지난번에 본 판으로 봄(잠깐 '바뀜'이 깜빡이지 않게)
  const table = useOrdinances()
  const stampKey = `site-agent:ordinance-stamp:${law.regionId ?? ''}`
  const lawStamp = stampFor(table, project, readSetting(stampKey))
  useEffect(() => {
    if (table && law.regionId) writeSetting(stampKey, lawStamp)
  }, [table, stampKey, lawStamp, law.regionId])

  // 도판마다 지금 자료·설정의 열쇠 (계산만 — 그리지 않음)
  const jobs = useMemo(() => {
    if (!data) return []
    const dKey = hashOf(dataSig)
    return ORDERED_PANELS.filter((p) => wantedIds.includes(p.id)).map((def) => {
      const used = usesOf(def.id, settings)
      // 지형 자료(수치지도)가 바뀌는 것은 dataSig에 들어 있음
      // 속도 장면은 수집 뒤에도 늘어나므로 장면 수를 열쇠에 넣는다
      const sKey = used.some((x) => x === 'speed' || x === 'speedLocal') ? `|snaps:${data.speedSnaps.length}` : ''
      const yKey = isSynthId(def.id) ? `|synth:${hashOf(synthSig)}` : ''
      const labels = labelEdits.filter((l) => l.panelId === def.id)
      const lKey = labels.length ? `|labels:${hashOf(labels.map((l) => `${l.key}:${l.dx.toFixed(1)},${l.dy.toFixed(1)}:${l.hidden ? 1 : 0}`).join('|'))}` : ''
      // 설계안 비교: 고른 안들의 서명(안·위치·환경 계산 시각)
      const cKey = COMPARE_IDS.includes(def.id) ? `|cmp:${hashOf(compareSig)}` : ''
      const oKey = ordinanceKey(def.id, settings, lawStamp, law.parcelArea)
      const wKey = (def.id === ENVELOPE_ID ? `|law:${hashOf(lawSig)}` : '') + oKey
      const pKey = panel ? `|panel:${hashOf(panelRulesKey(settings, def.id))}${rulesFor(settings, def.id).font ? `|f:${hashOf(fSig)}` : ''}` : ''
      const key = `r${DRAW_REV}|${dKey}|${def.id}|${settingsKey(def.id, settings)}|${vworldKey ? 'k' : '-'}${sKey}${yKey}${lKey}${cKey}${wKey}${pKey}`
      return { def, key, labels }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, dataSig, allKey, vworldKey, ids, synthSig, labelSig, panel, fSig, lawSig, lawStamp, compareSig])
  const jobsSig = jobs.map((j) => j.key).join('\n')
  const slotOf = (id: string) => `${pid}|${mode}|${id}`

  const [panels, setPanels] = useState<Record<string, CachedPanel>>({})
  const [busy, setBusy] = useState(false)
  /** 그리는 중: 새로 그릴 도판 수 중 몇 장째, 지금 그리는 도판 이름 (저장해 둔 도판은 세지 않음) */
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null)
  /** 이번에 그릴 차례를 기다리는 도판 */
  const [queue, setQueue] = useState<string[]>([])
  const [terrain, setTerrain] = useState<TerrainAnalysis | null>(null)
  const [req, setReq] = useState<DrawRequest | null>(null)
  /** 일꾼이 도판을 그리지 못한 까닭·지형 일꾼 오류 — 화면에 그대로 보이는 한 문장 (다음 생성 때 지움) */
  const [drawError, setDrawError] = useState<string | null>(null)
  /** 저장소에서 그림을 꺼낸 뒤 다시 맞추기 */
  const [tick, setTick] = useState(0)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  // 그려 둔 그림 보여 주기: 지금 열쇠로 그린 것(메모리) → 없으면 그 도판의 마지막 그림('바뀜')
  useEffect(() => {
    setPanels((cur) => {
      const next: Record<string, CachedPanel> = {}
      let changed = Object.keys(cur).length !== jobs.length
      for (const j of jobs) {
        const id = j.def.id
        const fresh = cache.get(j.key)
        if (fresh && latest.get(slotOf(id)) !== fresh) {
          latest.set(slotOf(id), fresh)
          void savePanel(pid, fresh)
        }
        const show = fresh ?? latest.get(slotOf(id))
        if (show) next[id] = show
        if (next[id] !== cur[id]) changed = true
      }
      return changed ? next : cur
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobsSig, pid, mode, tick])

  // 대지 개요·보드의 '대지 높이' 줄: 지형 분석 하나만 (도판은 그리지 않음) — 화면이 먼저 뜨도록 조금 뒤에
  useEffect(() => {
    if (!data) return
    const done = terrainDone.get(data)?.get(demSig)
    if (done) {
      setTerrain(done)
      return
    }
    let alive = true
    const h = window.setTimeout(() => {
      void terrainOf(data, demSig).then((t) => alive && t && setTerrain(t))
    }, 800)
    return () => {
      alive = false
      window.clearTimeout(h)
    }
  }, [data, demSig])

  // 새로고침 뒤 처음: 브라우저 저장소에 둔 그림을 한 장씩 꺼냄 (그리지 않음) — 꺼내는 동안은 '불러오는 중'
  const [restoringNow, setRestoringNow] = useState(() => !loaded.has(`${pid}|${mode}`))
  useEffect(() => {
    const tag = `${pid}|${mode}`
    let alive = true
    const on = () => {
      if (!alive) return
      setTick((t) => t + 1)
      setRestoringNow(!loaded.has(tag))
    }
    listeners.add(on)
    setRestoringNow(!loaded.has(tag))
    void restorePanels(pid, mode, ORDERED_PANELS.map((p) => p.id), (id) => rulesFor(settingsRef.current, id).font).then(on)
    return () => {
      alive = false
      listeners.delete(on)
    }
  }, [pid, mode])

  // 그리기: 요청한 도판(generate)과 바로 그릴 도판(opts.auto) 중 지금 열쇠로 그린 적 없는 것만
  useEffect(() => {
    // 저장해 둔 그림을 다 꺼낸 뒤에 (꺼내기 전에 그리면 저장해 둔 것을 또 그림)
    if (!data || restoringNow) return
    const wantDraw = jobs.filter((j) => !cache.has(j.key) && ((req && (req.all || req.ids.includes(j.def.id))) || autoIds.includes(j.def.id)))
    // 도판을 짚어 부르면 부른 차례대로 (⑥: 보고 있는 묶음부터, 2026-12-22)
    if (req && !req.all) wantDraw.sort((a, b) => req.ids.indexOf(a.def.id) - req.ids.indexOf(b.def.id))
    if (!wantDraw.length) {
      if (req) setReq(null)
      setBusy(false)
      setProgress(null)
      setQueue([])
      return
    }
    let alive = true
    // 도판은 일꾼에서 그림 (2026-12-12 화면 멈춤 줄이기) — 이번 차례 동안 하나 열어 두고, 끝나거나 멈추면 닫음
    let pw: PanelWorker | null = null
    const runReq = req
    void (async () => {
      setBusy(true)
      setDrawError(null)
      // 조례 값을 쓰는 도판은 표를 받은 뒤에 — 받는 중에 정한 열쇠와 실제 표가 다르면(개정·받지 못함) 그만두고, 표가 화면에 들어온 뒤 새 열쇠로 다시 시작함
      if (wantDraw.some((j) => j.def.id === ENVELOPE_ID || showsLaw(j.def.id, settings))) {
        const now = stampFor(await loadOrdinances(), project, null)
        // 그릴 도판의 열쇠가 달라질 때만 (열쇠가 바뀌면 이 차례가 저절로 다시 시작됨)
        if (!alive || wantDraw.some((j) => ordinanceKey(j.def.id, settings, now, law.parcelArea) !== ordinanceKey(j.def.id, settings, lawStamp, law.parcelArea))) return
      }
      setQueue(wantDraw.map((j) => j.def.id))
      const needsTerrain = wantDraw.some((j) => usesOf(j.def.id, settings).some((x) => TERRAIN_IDS.has(x)) || (isSynthId(j.def.id) && TERRAIN_IDS.has(synth.state.base)))
      if (needsTerrain) setProgress({ done: 0, total: wantDraw.length, label: '지형 분석' })
      const t = needsTerrain ? await terrainOf(data, demSig) : null
      if (!alive) return
      if (t) setTerrain(t)
      // 2m 지형 일꾼이 실패했으면 알림 (지형 없이 그린 도판은 그대로 보임)
      const terrainErr = needsTerrain && !t ? terrainErrorOf(data, demSig) : null
      if (terrainErr) setDrawError(`지형 분석을 하지 못해 지형 도판은 지형 없이 그렸습니다 — ${terrainErr}`)
      let drawn = 0
      for (const { def, key, labels } of wantDraw) {
        setProgress({ done: drawn, total: wantDraw.length, label: def.title })
        // 진행도를 먼저 그리게 한 번 쉼
        await new Promise((r) => setTimeout(r, 0))
        if (!alive) return
        try {
          const pr = panel ? rulesFor(settings, def.id) : null
          const extra = isSynthId(def.id) ? { synth, labels, panel: pr } : COMPARE_IDS.includes(def.id) ? { labels, scenarios: compareScenarios(), panel: pr } : { labels, panel: pr, law, region: showsLaw(def.id, settings) ? limitRegion(regionOf(await loadOrdinances(), project)) : null }
          let r: RenderedPanel
          if (drawsOnMain(def.id, usesOf(def.id, settings), synth.state.base)) r = await renderPanel(def, data, settings, vworldKey, date, t, extra)
          else {
            try {
              pw ??= new PanelWorker()
              r = await pw.render(def, data, settings, vworldKey, date, t, extra)
            } catch (e) {
              // 멈춤이면 조용히, 일꾼 오류면 화면에 알리고 이번 차례를 그만둠 (화면에서 몰래 다시 그리지 않음)
              if (!alive || isCancelled(e)) return
              console.error(`도판 ${def.id}를 일꾼에서 그리지 못함`, e)
              setDrawError(`도판을 그리지 못했습니다: ${e instanceof Error ? e.message : String(e)}`)
              break
            }
          }
          // 패널 모드의 올린 글꼴은 그림 안에 넣어 화면에 보이게 (받는 SVG 글에는 이름만)
          const fontCss = pr?.font ? await fontStyleBlob(pr.font) : null
          const hit: CachedPanel = { ...r, url: URL.createObjectURL(fontCss ? svgBlobWithFont(r.svg, fontCss) : svgBlob(r.svg)), key, mode }
          // 다 그린 것은 요청이 바뀌어도 버리지 않음 (다음 차례에 그대로 씀)
          latest.set(slotOf(def.id), hit)
          cachePut(hit)
          void savePanel(pid, hit)
          // 화면에 보일 작은 그림은 쉬는 틈에 (다 그리면 저장도 다시)
          queueThumb(pid, hit)
          if (alive) setPanels((cur) => ({ ...cur, [def.id]: hit }))
        } catch (e) {
          console.error(`도판 ${def.id}를 그리지 못함`, e)
        }
        drawn++
        if (alive) setQueue((q) => q.filter((x) => x !== def.id))
      }
      pw?.close()
      if (alive) {
        setBusy(false)
        setProgress(null)
        setQueue([])
        setReq((cur) => (cur === runReq ? null : cur))
      }
    })()
    return () => {
      alive = false
      pw?.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobsSig, req, autoSig, data, restoringNow])

  /** 도판 생성: ids를 주면 그 도판만, 없으면 이 화면이 맡은 도판 전부 — 지금 열쇠로 그린 적 없는 것만 그림 */
  const generate = useCallback((ids?: string[]) => {
    setReq((cur) => ({ all: !!cur?.all || !ids, ids: [...new Set([...(cur?.ids ?? []), ...(ids ?? [])])] }))
  }, [])

  /** 멈추기 (2026-12-12 사용자 결정): 그리던 차례를 그만둠 — 다 그린 도판은 그대로 */
  const stop = useCallback(() => setReq(null), [])

  /** 그린 적 없거나 그린 뒤 자료·설정이 바뀐 도판 */
  // 저장소에서 꺼내는 동안은 아직 안 꺼낸 도판을 '그려야 함'으로 세지 않음
  const stale = jobs.filter((j) => (panels[j.def.id] || !restoringNow) && panels[j.def.id]?.key !== j.key && !cache.has(j.key)).map((j) => j.def.id)

  return { data, settings, panels, busy, terrain, progress, stale, queue, generate, stop, drawError, restoring: restoringNow }
}

/** 그린 도판을 브라우저 저장소에 (실패해도 이 세션에서는 그대로 보임) */
async function savePanel(projectId: string, p: CachedPanel): Promise<void> {
  try {
    await putPanelImage({ id: `${projectId}|${p.mode}|${p.id}`, projectId, mode: p.mode, panelId: p.id, key: p.key, svg: p.svg, out: p.out, savedAt: nowIso(), ...(p.thumbBlob ? { thumb: p.thumbBlob } : {}) })
  } catch (e) {
    console.warn('그린 도판을 브라우저에 저장하지 못함', e)
  }
}

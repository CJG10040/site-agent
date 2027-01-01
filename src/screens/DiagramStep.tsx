import { X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import type { BasisItem, PanelOutput } from '../diagrams/compose'
import { hideLayerLabel } from '../diagrams/data'
import BasisList from '../components/BasisList'
import EnvStaleNotice from '../components/EnvStaleNotice'
import ScenarioPicker from '../components/ScenarioPicker'
import CompareControls from '../components/CompareControls'
import StepPage, { SideGroup, type SideView } from '../components/StepPage'
import { COMPARE_IDS } from '../diagrams/panelsCompare'
import { svgBlob, svgToPng, zipBlob } from '../diagrams/export'
import { siteOverview } from '../diagrams/overview'
import { useOrdinances } from '../law/useOrdinances'
import { ORDERED_PANELS, PANEL_GROUP_ORDER, panelNumber, type PanelDef, type PanelGroup } from '../diagrams/panels'
import { buildPanelPrompt, parsePanelAnswer } from '../diagrams/prompt'
import { DEFAULT_SETTINGS, panelFileName, settingsOf } from '../diagrams/render'
import { changedSettings } from '../diagrams/settingsDiff'
import { settingsKey, shownUrl, useDiagrams, visiblePanelIds } from '../diagrams/useDiagrams'
import PanelEditor from '../components/PanelEditor'
import { addDesc, editsOf, newEditId } from '../model/edits'
import { ENV_EMPTY, envNeeds } from '../model/designs'
import StylePanel from '../components/StylePanel'
import PanelRules, { PanelRulesOne } from '../components/PanelRules'
import { panelRulesKey, pngWidthForMM, rulesFor } from '../diagrams/panelRules'
import { fontsSig, fontStyleBlob } from '../lib/fonts'
import { readSetting, writeSetting } from '../lib/storage'
import { useFonts } from '../lib/useFonts'

import OverlayControls from '../components/OverlayControls'
import ExplodedControls from '../components/ExplodedControls'
import { EXPLODED_ID } from '../diagrams/exploded'
import { can3d } from '../diagrams/render'
import { BASE_CHOOSABLE, baseOn } from '../diagrams/basemap'
import { CORE_DEFAULT, readCore, writeCore } from '../diagrams/coreSet'
import { isOverlayId, OVERLAY_IDS } from '../diagrams/overlay'
import { upsertDrafts } from '../model/applyCollection'
import { FB_STATUS_LABEL, feedbackForPanel } from '../model/feedback'
import { appendSpeedSnapshot } from '../model/applyMove'
import { downloadBlob, nowIso } from '../model/project'
import { splitPrompt } from '../model/prompts'
import type { DiagramSettings, PanelNote, Project } from '../model/types'
import { snapshotLabel, timeBand, toSnapshot, trafficInBox } from '../sources/its'
import type { ApiKeys } from '../sources/keys'
import type { VWorldConfig } from '../sources/vworld'
import { SEASONS } from '../sources/wind'

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
  config: VWorldConfig
  keys: ApiKeys
  onGoData: () => void
  onGoModel: () => void
  onNext: () => void
}

/** 묶음 탭 (2026-12-22 사용자 결정: 한 묶음씩 보기 + 맨 앞 '전체'). 한 장뿐인 위치·현장은 이웃 묶음과 한 탭에 */
const TABS: { id: string; label: string; groups: PanelGroup[] }[] = [
  { id: 'all', label: '전체', groups: PANEL_GROUP_ORDER },
  // 수업에서 늘 쓰는 도판만 여러 묶음에서 모음 (2026-12-31 사용자 결정, src/diagrams/coreSet.ts)
  { id: 'core', label: '기본', groups: [] },
  { id: 'land', label: '위치·땅의 조건', groups: ['위치', '땅의 조건'] },
  { id: 'terrain', label: '지형', groups: ['지형'] },
  { id: 'around', label: '주변 현황', groups: ['주변 현황'] },
  { id: 'link', label: '연계와 접근', groups: ['연계와 접근'] },
  { id: 'env', label: '환경', groups: ['환경'] },
  { id: 'social', label: '사회·현장', groups: ['사회·경제', '현장'] },
  { id: 'overlay', label: '겹쳐 보기', groups: ['겹쳐 보기'] },
  { id: 'synth', label: '종합', groups: ['종합'] },
  { id: 'compare', label: '설계안 비교', groups: ['설계안 비교'] },
]
/** 보던 묶음 (이 브라우저에 기억) */
const TAB_KEY = 'site-agent:diagram-tab'

/** 대지 개요 한 줄에 보일 것 (나머지는 눌러서 표로) */
const BRIEF_ITEMS = ['대지 면적', '용도지역', '건폐율·용적률 상한', '개별공시지가', '대지 안 높낮이 차', '건물', '평균 층수', '가장 가까운 역', '버스정류소']

const EMPTY_NOTE: PanelNote = { conclusion: '', suggestions: [], include: true, source: null, updatedAt: '' }

/** 그림에 영향을 주지 않아 바로 저장하는 설정 */
const INSTANT_KEYS: (keyof DiagramSettings)[] = ['pngWidth']
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function noteOf(project: Project, id: string): PanelNote {
  return { ...EMPTY_NOTE, ...(project.diagrams?.panels[id] ?? {}) }
}

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg-field">
      <span className="label">{label}</span>
      <div className="segmented small" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={String(o.v)} type="button" role="radio" aria-checked={value === o.v} className={value === o.v ? 'on' : ''} onClick={() => onChange(o.v)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function DiagramStep({ project, update, config, keys, onGoData, onGoModel, onNext }: Props) {
  // 그려진 도판은 저장된 설정(applied)으로. 설정 칸에서 고친 것은 초안(draft)에 모았다가 '도판 생성'을 누르면 저장·그리기
  // (2026-11-13 사용자 요청: 설정을 바꿀 때마다 다시 그려 버벅임)
  // 2026-11-22 사용자 결정: 화면에 들어가도 알아서 그리지 않음 — '도판 생성'(전부)·'이 도판만 생성'을 눌러야 그림.
  // 그려 둔 도판은 브라우저에 저장해 다시 열면 바로 보이고, 자료·설정이 바뀐 도판은 예전 그림에 '바뀜' 표시.
  // 크게 보기에서 고치는 그 한 장만 바로 다시 그림
  // 패널 모드 (2026-11-21 묶음 D2): ⑥ 화면에서만 — 보드·리포트는 늘 보통 도판
  const panelView = !!settingsOf(project).panelView
  // 올린 글꼴 (묶음 D3, 이 브라우저에만)
  const fonts = useFonts()
  const [viewing, setViewing] = useState<string | null>(null)
  const { data, settings: applied, panels, busy, terrain, progress, stale, queue, generate: draw, stop, drawError, restoring } = useDiagrams(project, config.key, undefined, {
    panel: panelView,
    fontsSig: fontsSig(fonts),
    auto: viewing ? [viewing] : [],
  })
  const [draft, setDraft] = useState<Partial<DiagramSettings>>({})
  const settings: DiagramSettings = { ...applied, ...draft }
  const edits = editsOf(project)
  const [answer, setAnswer] = useState('')
  const [chatbot, setChatbot] = useState('')
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [copied, setCopied] = useState<number | null>(null)
  const [exporting, setExporting] = useState<string | null>(null)
  const [speedBusy, setSpeedBusy] = useState(false)
  /** 도판 생성을 멈췄음 (다음 생성 때 지움) */
  const [stopped, setStopped] = useState(false)
  /** 보는 묶음 */
  const [tabId, setTabId] = useState(() => readSetting(TAB_KEY) ?? 'core')
  /** 기본 묶음에 든 도판 */
  const [core, setCore] = useState(readCore)
  const tabs = TABS.filter((t) => t.id !== 'compare' || (project.designs ?? []).length > 0)
  const tab = tabs.find((t) => t.id === tabId) ?? tabs[1]
  /** 탭에 든 도판 */
  const tabDefs = (t: (typeof TABS)[number]) => ORDERED_PANELS.filter((p) => (t.id === 'core' ? core.includes(p.id) && visibleIds.includes(p.id) : t.groups.includes(p.group)))
  const scroller = useRef<HTMLDivElement>(null)
  const pageTop = useRef<HTMLDivElement>(null)
  const goTab = (id: string) => {
    setTabId(id)
    writeSetting(TAB_KEY, id)
    // 카드를 한참 내려 보던 중이면 새 묶음의 첫 카드부터 (탭 줄이 붙어 있는 자리까지만 올림)
    const box = scroller.current
    const bar = box?.querySelector<HTMLElement>('.step-sticky')
    if (box && bar && pageTop.current) box.scrollTop = Math.min(box.scrollTop, pageTop.current.offsetTop - bar.offsetHeight - 12)
  }

  const ordinances = useOrdinances()
  const overview = useMemo(() => (data ? siteOverview(project, data, terrain, ordinances) : null), [data, project, terrain, ordinances])

  const applySettings = (patch: Partial<DiagramSettings>) =>
    update((d) => {
      const cur = d.diagrams ?? { settings: { ...DEFAULT_SETTINGS }, panels: {} }
      cur.settings = { ...DEFAULT_SETTINGS, ...cur.settings, ...patch }
      d.diagrams = cur
    })
  /** 설정 칸·도판 카드에서 고친 것: 초안에만 (저장된 값과 같아지면 초안에서 뺌) */
  const setSettings = (patch: Partial<DiagramSettings>) => {
    const instant = Object.fromEntries(Object.entries(patch).filter(([k]) => INSTANT_KEYS.includes(k as keyof DiagramSettings))) as Partial<DiagramSettings>
    if (Object.keys(instant).length) applySettings(instant)
    setDraft((cur) => {
      const next: Record<string, unknown> = { ...cur }
      for (const [k, v] of Object.entries(patch)) {
        if (INSTANT_KEYS.includes(k as keyof DiagramSettings) || sameValue(v, applied[k as keyof DiagramSettings])) delete next[k]
        else next[k] = v
      }
      return next as Partial<DiagramSettings>
    })
  }
  const draftKeys = Object.keys(draft)
  // 설정이 바뀌어 다시 그려야 하는 도판
  const keyOf = (id: string, s: DiagramSettings) => settingsKey(id, s) + (panelView ? `|${panelRulesKey(s, id)}` : '')
  const changedIds = new Set(draftKeys.length ? ORDERED_PANELS.filter((p) => keyOf(p.id, settings) !== keyOf(p.id, applied)).map((p) => p.id) : [])
  // 화면에 보이는 도판 (겹쳐 보기는 고른 칸만, 설계안 비교는 설계안을 올렸을 때만)
  const visibleIds = visiblePanelIds(project, settings)
  const staleSet = new Set(stale)
  /** 그려야 하는 도판: 아직 안 그림 · 그린 뒤 자료·설정이 바뀜 · 설정 칸에서 바꿈(생성 전) */
  const needsDraw = (id: string) => staleSet.has(id) || changedIds.has(id)
  const toDraw = visibleIds.filter(needsDraw)
  const missingN = toDraw.filter((id) => !panels[id]).length
  /** 도판 생성: 바꾼 설정을 저장하고, ids를 주면 그 도판만 · 없으면 보이는 도판 전부를 그림 */
  const generate = (ids?: string[]) => {
    setStopped(false)
    if (draftKeys.length) {
      applySettings(draft)
      setDraft({})
    }
    // 전부 그릴 때는 지금 보는 묶음부터
    const first = new Set(tabDefs(tab).map((p) => p.id))
    draw(ids ?? [...visibleIds.filter((id) => first.has(id)), ...visibleIds.filter((id) => !first.has(id))])
  }

  const toggle3d = (id: string, on: boolean) => {
    const cur = new Set(settings.view3d ?? [])
    if (on) cur.add(id)
    else cur.delete(id)
    setSettings({ view3d: cur.size ? [...cur] : undefined })
  }
  const cam = { az: settings.cam3d?.az ?? 225, tilt: settings.cam3d?.tilt ?? 45, vex: settings.cam3d?.vex ?? 1 }

  /** 근거 자료 목록에서 빼기 → 자료 빼기 기록 (모든 도판·개요·3D·환경 계산에서 빠짐) */
  const hideBasis = (x: BasisItem, reason: string) =>
    update((d) => {
      const e = editsOf(d)
      const label = hideLayerLabel(x.layer)
      const desc = `${label} · ${x.name || '이름 없음'}${x.kind && x.kind !== label ? ` (${x.kind})` : ''}`
      d.edits = { ...e, hides: [...e.hides, { id: newEditId(), layer: x.layer, lon: x.lon, lat: x.lat, name: x.name, desc, reason: reason.trim(), createdAt: nowIso() }] }
    })

  const patchNote = (id: string, patch: Partial<PanelNote>) =>
    update((d) => {
      const cur = d.diagrams ?? { settings: { ...DEFAULT_SETTINGS }, panels: {} }
      cur.panels = { ...cur.panels, [id]: { ...EMPTY_NOTE, ...cur.panels[id], ...patch, updatedAt: nowIso() } }
      d.diagrams = cur
    })

  /** 실시간 도로 속도 한 장면 더 받기 (출근·낮·퇴근 시간 비교용) */
  const fetchSpeed = async () => {
    if (!data || speedBusy) return
    setSpeedBusy(true)
    setMsg(null)
    try {
      const R = data.R
      const [lon, lat] = data.center
      const dLat = R / 110574
      const dLon = R / (111320 * Math.cos((lat * Math.PI) / 180))
      const snap = toSnapshot(await trafficInBox(keys, [lon - dLon, lat - dLat, lon + dLon, lat + dLat]))
      if (!Object.keys(snap.speeds).length) throw new Error('이 범위에 속도 자료가 있는 도로가 없습니다')
      const last = data.speedSnaps[data.speedSnaps.length - 1]
      if (last && snap.created && last.created === snap.created)
        throw new Error(`아직 새 자료가 없습니다 (${snapshotLabel(last)} 자료가 최신, 약 5분마다 갱신)`)
      update((d) => {
        appendSpeedSnapshot(d, snap, R, upsertDrafts)
        const cur = d.diagrams ?? { settings: { ...DEFAULT_SETTINGS }, panels: {} }
        cur.settings = { ...DEFAULT_SETTINGS, ...cur.settings, speedSnap: -1 }
        d.diagrams = cur
      })
      setMsg({ kind: 'ok', text: `${snapshotLabel(snap)}(${timeBand(snap)}) 속도 장면을 더했습니다. 사실 카드 '교통'도 고쳤습니다.` })
    } catch (e) {
      setMsg({ kind: 'error', text: `속도를 받지 못했습니다: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      setSpeedBusy(false)
    }
  }


  const ready = ORDERED_PANELS.filter((p) => panels[p.id] && !panels[p.id].out.empty)
  // 환경 계산을 기다리는 안이 있으면 빈 환경 도판에 '맨 위 계산하기'를 안내 (공간정보 수집 안내 대신)
  const envWaiting = envNeeds(project).length > 0
  const written = ORDERED_PANELS.filter((p) => noteOf(project, p.id).conclusion.trim()).length

  const prompt = useMemo(
    () => buildPanelPrompt(project, ready.map((p) => ({ id: p.id, out: panels[p.id].out as PanelOutput }))),
    // 결론을 쓰는 동안에도 프롬프트에 반영되도록 project 전체에 따름
    [project, panels, ready],
  )
  const parts = splitPrompt(prompt, 9000)

  const copy = async (text: string, i: number) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(i)
      window.setTimeout(() => setCopied(null), 1500)
    } catch {
      setMsg({ kind: 'error', text: '복사하지 못했습니다. 프롬프트를 직접 선택해 복사하세요.' })
    }
  }

  const importAnswer = () => {
    const r = parsePanelAnswer(answer)
    const ids = Object.keys(r.byId)
    if (!ids.length) {
      setMsg({ kind: 'error', text: "답변에서 '### [도판] 도판id' 와 '결론1:' 형식을 찾지 못했습니다. 챗봇에게 형식을 지켜 달라고 다시 요청해 보세요." })
      return
    }
    update((d) => {
      const cur = d.diagrams ?? { settings: { ...DEFAULT_SETTINGS }, panels: {} }
      const t = nowIso()
      for (const id of ids) {
        const prev = { ...EMPTY_NOTE, ...cur.panels[id] }
        cur.panels[id] = { ...prev, suggestions: r.byId[id].slice(0, 4), updatedAt: t }
      }
      cur.chatLog = [...(cur.chatLog ?? []), { at: t, chatbot: chatbot.trim(), prompt, answer, matched: ids.length }]
      d.diagrams = cur
    })
    setAnswer('')
    setMsg({ kind: 'ok', text: `${ids.length}개 도판에 결론 후보를 붙였습니다. 각 도판에서 후보를 눌러 고르거나 고쳐 쓰세요.${r.unknown.length ? ` (알아보지 못한 제목 ${r.unknown.length}개)` : ''}` })
  }

  const fileName = (def: PanelDef, ext: 'svg' | 'png') => (panelView ? panelFileName(project, def, ext).replace(new RegExp(`\\.${ext}$`), `_패널.${ext}`) : panelFileName(project, def, ext))
  /** PNG 가로 픽셀: 패널 모드는 판 크기(mm) × 해상도 */
  const pngWidthOf = (def: PanelDef, svg: string) => (panelView ? (pngWidthForMM(svg, rulesFor(applied, def.id).dpi) ?? settings.pngWidth) : settings.pngWidth)
  /** PNG에 넣을 올린 글꼴 (패널 모드) */
  const pngFont = async (def: PanelDef) => (panelView && rulesFor(applied, def.id).font ? await fontStyleBlob(rulesFor(applied, def.id).font) : null)
  const downloadSvg = (def: PanelDef) => {
    const p = panels[def.id]
    if (p) downloadBlob(fileName(def, 'svg'), svgBlob(p.svg))
  }
  const downloadPng = async (def: PanelDef) => {
    const p = panels[def.id]
    if (!p) return
    try {
      downloadBlob(fileName(def, 'png'), await svgToPng(p.svg, pngWidthOf(def, p.svg), applied.background === 'white' ? '#ffffff' : null, await pngFont(def)))
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
    }
  }
  const downloadAll = async (kind: 'svg' | 'png') => {
    setExporting(kind)
    try {
      const files: { name: string; data: Blob | string }[] = []
      for (const def of ready) {
        const p = panels[def.id]
        files.push({
          name: fileName(def, kind),
          data: kind === 'svg' ? `<?xml version="1.0" encoding="UTF-8"?>\n${p.svg}` : await svgToPng(p.svg, pngWidthOf(def, p.svg), applied.background === 'white' ? '#ffffff' : null, await pngFont(def)),
        })
      }
      const name = (project.brief.projectName || '대지').replace(/[\\/:*?"<>|\s]+/g, '_')
      downloadBlob(`${name}_${panelView ? '패널' : '도판'}_${kind.toUpperCase()}.zip`, await zipBlob(files))
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setExporting(null)
    }
  }

  const title = '도판으로 보고 결론 한 문장 쓰기'
  if (!data) {
    return (
      <StepPage
        num="06 도판"
        title={title}
        notices={
          <div className="notice">
            <p>먼저 대지를 정하고 공간정보를 수집해야 도판을 그릴 수 있습니다.</p>
            <button type="button" className="btn small" onClick={onGoData}>
              공간정보 수집하러 가기
            </button>
          </div>
        }
      >
        {null}
      </StepPage>
    )
  }

  const viewDef = viewing ? ORDERED_PANELS.find((p) => p.id === viewing) : null
  /** 묶음의 도판 카드 (겹쳐 보기 칸은 앞 칸을 채우면 다음 칸이 나타남) */
  const defsOf = (g: PanelGroup) =>
    ORDERED_PANELS.filter((p) => p.group === g).filter((p) => {
      const i = OVERLAY_IDS.indexOf(p.id)
      return i <= 0 || !!settings.overlays?.[i - 1] || !!settings.overlays?.[i]
    })
  const drawIn = (t: (typeof TABS)[number]) => tabDefs(t).filter((p) => toDraw.includes(p.id))

  // ───────── 옆 판 (가끔 쓰는 것) ─────────
  const changed = changedSettings(settings, { wind: !!data.wind, env: !!data.env, speeds: data.speedSnaps.length })
  const changedN = Object.values(changed).reduce((n, l) => n + l.length, 0)
  const editN = edits.hides.length + edits.labels.length + edits.adds.length

  const settingsView = () => (
    <>
      <p className="muted small">
        바꾼 것은 모아 두었다가 <strong>'도판 생성'</strong>을 누르면 저장하고 그립니다.
      </p>
      <SideGroup id="diagrams:color" title="도판 색" changed={changed.color}>
        {() => <StylePanel settings={settings} setSettings={setSettings} />}
      </SideGroup>
      <SideGroup id="diagrams:time" title="날짜·시각·장면" changed={changed.time} note="그림자 · 바람 · 도로 속도">
        {() => (
          <div className="diagram-settings">
            <Seg
              label="그림자·일조 날짜"
              value={settings.sunDay}
              options={[
                { v: 'winter', label: '동지' },
                { v: 'equinox', label: '춘·추분' },
                { v: 'summer', label: '하지' },
              ]}
              onChange={(v) => setSettings({ sunDay: v })}
            />
            <label className="num-field">
              <span className="label">그림자 시각 {settings.sunHour}시</span>
              <input type="range" min={7} max={18} step={1} value={settings.sunHour} onChange={(e) => setSettings({ sunHour: Number(e.target.value) })} />
            </label>
            {data.wind && (
              <Seg label="바람장미" value={settings.windSeason} options={SEASONS.map((s, i) => ({ v: i, label: s }))} onChange={(v) => setSettings({ windSeason: v })} />
            )}
            {(data.speedSnaps.length > 0 || project.dataSelection?.includes('traffic')) && (
              <div className="seg-field speed-field">
                <span className="label">도로 속도 장면</span>
                <div className="row">
                  {data.speedSnaps.length > 0 && (
                    <select
                      value={settings.speedSnap >= 0 && settings.speedSnap < data.speedSnaps.length ? settings.speedSnap : data.speedSnaps.length - 1}
                      onChange={(e) => setSettings({ speedSnap: Number(e.target.value) })}
                      aria-label="도로 속도 장면"
                    >
                      {data.speedSnaps.map((s, i) => (
                        <option key={s.at} value={i}>
                          {snapshotLabel(s)} · {timeBand(s)}
                        </option>
                      ))}
                    </select>
                  )}
                  <button type="button" className="btn small" disabled={speedBusy || !keys.itsKey.trim()} onClick={() => void fetchSpeed()} title={keys.itsKey.trim() ? '' : '설정에서 국가교통정보센터 키를 넣으세요'}>
                    {speedBusy ? '받는 중…' : '지금 한 번 더 받기'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </SideGroup>
      <SideGroup id="diagrams:sheet" title="판형·그리는 방식" changed={changed.sheet} note="틀 · 대지 표시 · 바탕 · 음영">
        {() => (
          <div className="diagram-settings">
            {/* 판형·틀·영문 부제 (2026-12-03 사용자 결정 — 고라니 도판에서 배움) */}
            <Seg
              label="판형"
              value={settings.sheetLayout ?? 'side'}
              options={[
                { v: 'side', label: 'A3 가로 (오른쪽 정보 열)' },
                { v: 'bottom', label: '세로 (아래 정보)' },
              ]}
              onChange={(v) => setSettings({ sheetLayout: v })}
            />
            <Seg
              label="틀"
              value={settings.frame}
              options={[
                { v: 'fill', label: '칸 채움 + 범위 점선' },
                { v: 'circle', label: '원형' },
                { v: 'square', label: '사각형' },
              ]}
              onChange={(v) => setSettings({ frame: v })}
            />
            <Seg
              label="영문 부제"
              value={settings.subtitleEn === false ? 'off' : 'on'}
              options={[
                { v: 'on', label: '넣기' },
                { v: 'off', label: '빼기' },
              ]}
              onChange={(v) => setSettings({ subtitleEn: v === 'on' })}
            />
            <Seg label="바탕" value={settings.background} options={[{ v: 'white', label: '종이색 칠함' }, { v: 'none', label: '투명' }]} onChange={(v) => setSettings({ background: v })} />
            <Seg
              label="대지 표시"
              value={settings.siteMark}
              options={[
                { v: 'outline', label: '경계선' },
                { v: 'fill', label: '채움' },
                { v: 'dot', label: '점' },
              ]}
              onChange={(v) => setSettings({ siteMark: v })}
            />
            <Seg
              label="계산·지형 칠하기"
              value={settings.fieldStyle}
              options={[
                { v: 'smooth', label: '매끄럽게' },
                { v: 'cells', label: '칸 그대로' },
              ]}
              onChange={(v) => setSettings({ fieldStyle: v })}
            />
            <Seg
              label="바람 실험"
              value={settings.windStyle}
              options={[
                { v: 'lines', label: '흐름선' },
                { v: 'arrows', label: '화살표' },
              ]}
              onChange={(v) => setSettings({ windStyle: v })}
            />
            <Seg
              label="지형 음영"
              value={settings.terrainShade ? 'on' : 'off'}
              options={[
                { v: 'on', label: '켬' },
                { v: 'off', label: '끔' },
              ]}
              onChange={(v) => setSettings({ terrainShade: v === 'on' })}
            />
          </div>
        )}
      </SideGroup>
      <SideGroup id="diagrams:basis" title="층수·단면 기준" changed={changed.basis} note="고층 · 저층 · 단면 방향">
        {() => (
          <div className="diagram-settings">
            <label className="num-field">
              <span className="label">고층 기준</span>
              <input type="number" min={3} max={60} value={settings.highFloors} onChange={(e) => setSettings({ highFloors: Math.max(3, Number(e.target.value) || 10) })} />
              <span className="muted small">층 이상</span>
            </label>
            <label className="num-field">
              <span className="label">저층 기준</span>
              <input type="number" min={1} max={20} value={settings.lowFloors} onChange={(e) => setSettings({ lowFloors: Math.max(1, Number(e.target.value) || 4) })} />
              <span className="muted small">층 이하</span>
            </label>
            {data.env && (
              <label className="num-field">
                <span className="label">계획 층수 (가시권)</span>
                <input type="number" min={1} max={80} value={settings.planFloors} onChange={(e) => setSettings({ planFloors: Math.max(1, Math.min(80, Number(e.target.value) || 5)) })} />
                <span className="muted small">층 × 3m</span>
              </label>
            )}
            <label className="num-field">
              <span className="label">단면 방향 {settings.sectionAngle}°</span>
              <input type="range" min={0} max={165} step={15} value={settings.sectionAngle} onChange={(e) => setSettings({ sectionAngle: Number(e.target.value) })} />
            </label>
            <Seg
              label="단면 범위"
              value={settings.sectionRange}
              options={[
                { v: 'site', label: '대지와 주변' },
                { v: 'radius', label: '반경 전체' },
              ]}
              onChange={(v) => setSettings({ sectionRange: v })}
            />
            <Seg
              label="단면 높이"
              value={settings.sectionVex}
              options={[
                { v: 1, label: '실제 비율' },
                { v: 2, label: '×2' },
                { v: 4, label: '×4' },
              ]}
              onChange={(v) => setSettings({ sectionVex: v })}
            />
          </div>
        )}
      </SideGroup>
      <SideGroup id="diagrams:view3d" title="3D 보는 방향" changed={changed.view3d} note={settings.view3d?.length ? `3D로 보는 도판 ${settings.view3d.length}장` : '3D로 본 도판에 씀'}>
        {() => (
          <div className="diagram-settings">
            <Seg
              label="3D 보는 방향"
              value={cam.az}
              options={[0, 45, 90, 135, 180, 225, 270, 315].map((a) => ({ v: a, label: ['북', '북동', '동', '남동', '남', '남서', '서', '북서'][a / 45] }))}
              onChange={(v) => setSettings({ cam3d: { ...settings.cam3d, az: v } })}
            />
            <Seg label="3D 기울기" value={cam.tilt} options={[30, 45, 60].map((t) => ({ v: t, label: `${t}°` }))} onChange={(v) => setSettings({ cam3d: { ...settings.cam3d, tilt: v } })} />
            <Seg label="3D 높이" value={cam.vex} options={[1, 1.5, 2, 3].map((x) => ({ v: x, label: `×${x}` }))} onChange={(v) => setSettings({ cam3d: { ...settings.cam3d, vex: v } })} />
          </div>
        )}
      </SideGroup>
      <SideGroup id="diagrams:panel" title="패널 모드 (조판용)" changed={changed.panel} note="mm 크기로 다이어그램만">
        {() => <PanelRules settings={settings} fonts={fonts} setView={(v) => applySettings({ panelView: v || undefined })} setSettings={setSettings} />}
      </SideGroup>
    </>
  )

  const exportView = () => (
    <>
      <p className="muted small">그린 도판 {ready.length}장을 한꺼번에 받습니다. 한 장씩은 카드 아래 SVG·PNG 단추로 받으세요.</p>
      {!panelView && <Seg label="PNG 크기" value={settings.pngWidth} options={[{ v: 2000, label: '2000px' }, { v: 4000, label: '4000px' }]} onChange={(v) => setSettings({ pngWidth: v })} />}
      <div className="side-buttons">
        <button type="button" className="btn small" disabled={!!exporting || busy || !ready.length} onClick={() => void downloadAll('svg')}>
          {exporting === 'svg' ? '묶는 중…' : 'SVG 모두 (ZIP)'}
        </button>
        <button type="button" className="btn small" disabled={!!exporting || busy || !ready.length} onClick={() => void downloadAll('png')}>
          {exporting === 'png' ? '만드는 중…' : 'PNG 모두 (ZIP)'}
        </button>
      </div>
      <p className="small muted">
        라이노 .3dm·DXF는 ⑩에서 받습니다.{' '}
        <button type="button" className="link-btn small" onClick={onGoModel}>
          ⑩ 3D 모형 열기
        </button>
      </p>
    </>
  )

  const chatView = () => (
    <ol className="steps-list">
      <li>
        프롬프트를 복사해 챗봇에 붙여넣으세요{parts.length > 1 ? ` (길어서 ${parts.length}개로 나눔 — 차례로 붙여넣기)` : ''}.
        <div className="row">
          {parts.map((p, i) => (
            <button key={i} type="button" className="btn small" disabled={busy && !ready.length} onClick={() => void copy(p, i)}>
              {copied === i ? '복사됨' : parts.length > 1 ? `프롬프트 ${i + 1}/${parts.length} 복사` : '프롬프트 복사'}
            </button>
          ))}
          {busy && <span className="muted small">도판을 그리는 중이라 아직 모든 도판이 들어가지 않았습니다.</span>}
        </div>
      </li>
      <li>
        챗봇의 답변 전체를 붙여넣고 [후보 넣기]를 누르세요.
        <input type="text" className="chatbot-name" placeholder="쓴 챗봇 이름 (선택)" value={chatbot} onChange={(e) => setChatbot(e.target.value)} />
        <textarea rows={5} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="### [도판] use&#10;결론1: …&#10;결론2: …" />
        <div className="row">
          <button type="button" className="btn primary small" disabled={!answer.trim()} onClick={importAnswer}>
            후보 넣기
          </button>
        </div>
      </li>
    </ol>
  )

  const editsView = () => (
    <div className="edits-record">
      <p className="muted small">도판을 크게 열어 '자료 빼기'·'건물 더하기'·'표기 옮기기'로 고친 것입니다. 다시 수집해도 유지됩니다.</p>
      {edits.adds.length > 0 && (
        <>
          <h4>더한 건물 ({edits.adds.length}) — 모든 도판·분석·3D 모형에 들어감</h4>
          <ul className="edit-list">
            {edits.adds.map((a) => (
              <li key={a.id}>
                <span>
                  {addDesc(a)}
                  {a.reason && <span className="muted"> — {a.reason}</span>} <span className="muted small">{a.createdAt.slice(0, 10)}</span>
                </span>
                <button type="button" className="link-btn small" onClick={() => update((d) => void (d.edits = { ...editsOf(d), adds: editsOf(d).adds.filter((x) => x.id !== a.id) }))}>
                  되돌리기
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {edits.hides.length > 0 && (
        <>
          <h4>뺀 자료 ({edits.hides.length}) — 모든 도판·분석에서 빠짐</h4>
          <ul className="edit-list">
            {edits.hides.map((h) => (
              <li key={h.id}>
                <span>
                  {h.desc}
                  {h.reason && <span className="muted"> — {h.reason}</span>} <span className="muted small">{h.createdAt.slice(0, 10)}</span>
                  {data.hidden.missing.some((m) => m.id === h.id) && <span className="edit-missing small"> 지금 자료에서 못 찾음</span>}
                </span>
                <button type="button" className="link-btn small" onClick={() => update((d) => void (d.edits = { ...editsOf(d), hides: editsOf(d).hides.filter((x) => x.id !== h.id) }))}>
                  되돌리기
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {edits.labels.length > 0 && (
        <>
          <h4>옮기거나 숨긴 표기 ({edits.labels.length}) — 그 도판에만</h4>
          <ul className="edit-list">
            {edits.labels.map((l) => (
              <li key={l.id}>
                <span>
                  <span className="muted">{String(panelNumber(l.panelId)).padStart(2, '0')}</span> {l.text || l.key.replace(/#\d+$/, '')} <span className="muted small">{l.hidden ? '숨김' : '옮김'}</span>
                </span>
                <button type="button" className="link-btn small" onClick={() => update((d) => void (d.edits = { ...editsOf(d), labels: editsOf(d).labels.filter((x) => x.id !== l.id) }))}>
                  되돌리기
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )

  const views: SideView[] = [
    { id: 'chat', label: '챗봇 결론', title: '챗봇에게 결론 후보 받기', badge: `${written}/${ready.length}`, tip: `결론을 쓴 도판 ${written}장 / 그린 도판 ${ready.length}장`, body: chatView },
    ...(editN ? [{ id: 'edits', label: '고친 것', title: '학생이 고친 것', badge: editN, tip: '도판에서 빼거나 더하거나 옮긴 것', body: editsView }] : []),
    { id: 'export', label: '모두 받기', badge: !panelView && settings.pngWidth !== DEFAULT_SETTINGS.pngWidth ? `${settings.pngWidth}px` : null, changed: true, tip: 'SVG·PNG를 ZIP 하나로', body: exportView },
    { id: 'settings', label: '도판 설정', badge: changedN || null, changed: true, tip: changedN ? `기본값과 다르게 바꾼 설정 ${changedN}개` : '색 · 날짜 · 판형 · 단면 · 패널 모드', body: settingsView },
  ]

  // ───────── 도판 카드 ─────────
  const card = (def: PanelDef) => {
    const p = panels[def.id]
    const note = noteOf(project, def.id)
    const empty = p?.out.empty
    const need = needsDraw(def.id)
    const waiting = queue.includes(def.id)
    return (
      <article key={def.id} className={`diagram-card${empty ? ' empty' : ''}${need ? ' changed' : ''}`}>
        <button type="button" className="diagram-thumb" onClick={() => p && setViewing(def.id)} aria-label={`${def.title} 크게 보기`} disabled={!p}>
          {p ? <img src={shownUrl(p)} alt={def.title} loading="lazy" decoding="async" /> : <span className="muted small">{waiting ? '그리는 중…' : restoring ? '불러오는 중…' : '아직 그리지 않음'}</span>}
          {p && need && <span className="changed-badge small">{changedIds.has(def.id) ? '설정' : '자료·설정'} 바뀜 · {waiting ? '그리는 중' : '도판 생성 전'}</span>}
        </button>
        <div className="diagram-body">
          <h4>
            <span className="muted">{String(panelNumber(def.id)).padStart(2, '0')}</span> {def.title}
          </h4>
          {need && !waiting && (
            <div className="row card-gen">
              <button type="button" className="btn small" onClick={() => generate([def.id])}>
                이 도판만 생성
              </button>
              {draftKeys.length > 0 && <span className="muted small">바꾼 설정을 저장하고 이 도판만 그림</span>}
            </div>
          )}
          {isOverlayId(def.id) && <OverlayControls id={def.id} settings={settings} setSettings={setSettings} />}
          {def.id === EXPLODED_ID && <ExplodedControls settings={settings} setSettings={setSettings} />}
          {COMPARE_IDS.includes(def.id) && <CompareControls project={project} settings={settings} setSettings={setSettings} />}
          {empty ? (
            <p className="muted small">
              {empty}. {empty === ENV_EMPTY && envWaiting ? "맨 위 주황 안내의 '계산하기'(또는 '다시 계산')를 누른 뒤 이 도판을 다시 생성하세요." : def.needs}
            </p>
          ) : (
            <ul className="diagram-summary">
              {(p?.out.summary ?? []).map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          )}
          {!empty && p?.out.basis && <BasisList basis={p.out.basis} onHide={hideBasis} />}
          {feedbackForPanel(project, def.id).map((f) => (
            <p key={f.id} className="small diagram-feedback">
              <span className={`fb-badge status-${f.status}`}>{FB_STATUS_LABEL[f.status]}</span> {f.id} {f.who}: {f.text}
            </p>
          ))}
          {/* 아래쪽(규칙·결론·단추)은 카드 바닥에 붙여 한 줄의 카드끼리 높이를 맞춤 (2026-12-19 사용자: 레이아웃 통일) */}
          {!empty && (
            <div className="diagram-foot">
              {panelView && <PanelRulesOne id={def.id} settings={settings} fonts={fonts} setSettings={setSettings} />}
              <label className="field">
                <span className="label">결론 한 문장</span>
                <textarea
                  rows={2}
                  value={note.conclusion}
                  placeholder="이 도판에서 대지에 대해 판단할 수 있는 것"
                  onChange={(e) => patchNote(def.id, { conclusion: e.target.value, source: 'user' })}
                />
              </label>
              {note.suggestions.length > 0 && (
                <div className="suggestions">
                  <span className="muted small">챗봇 후보 (눌러서 쓰기)</span>
                  {note.suggestions.map((s, i) => (
                    <button key={i} type="button" className={`chip small suggestion${note.conclusion === s ? ' on' : ''}`} onClick={() => patchNote(def.id, { conclusion: s, source: 'chatbot' })}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
              {/* 단추는 늘 두 줄: 위 = 리포트에 넣기 · 바탕도 · 평면/3D (없는 도판도 같은 높이), 아래 = 내려받기 */}
              <div className="row diagram-actions">
                <label className="check-row small">
                  <input type="checkbox" checked={note.include} onChange={(e) => patchNote(def.id, { include: e.target.checked })} />
                  리포트에 넣기
                </label>
                <span className="spacer" />
                {BASE_CHOOSABLE.has(def.id) && (
                  <label className="check-row small" title="가구·도로·물·녹지를 그림 밑에 연하게 (2026-12-03)">
                    <input
                      type="checkbox"
                      checked={baseOn(settings, def.id)}
                      onChange={(e) => setSettings({ baseMap: { ...(settings.baseMap ?? {}), [def.id]: e.target.checked } })}
                    />
                    바탕도
                  </label>
                )}
                {can3d(def.id) && (
                  <div className="segmented small view3d-toggle" role="radiogroup" aria-label={`${def.title} 보기`}>
                    {(
                      [
                        [false, '평면'],
                        [true, '3D'],
                      ] as const
                    ).map(([v, l]) => {
                      const on = !!settings.view3d?.includes(def.id) === v
                      return (
                        <button key={l} type="button" role="radio" aria-checked={on} className={on ? 'on' : ''} onClick={() => toggle3d(def.id, v)}>
                          {l}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
              <div className="row diagram-downloads">
                <button type="button" className="btn small ghost" disabled={!p} onClick={() => downloadSvg(def)}>
                  SVG
                </button>
                <button type="button" className="btn small ghost" disabled={!p} onClick={() => void downloadPng(def)}>
                  PNG
                </button>
              </div>
            </div>
          )}
        </div>
      </article>
    )
  }

  const bar = (
    <div className={`gen-status${busy ? ' busy' : ''}`} role="status" aria-live="polite">
      {busy ? (
        <div className="gen-progress">
          <span>
            도판 생성 중{progress && progress.total > 0 ? ` ${progress.done + 1}/${progress.total}` : ''}
            {progress?.label ? <span className="muted"> — {progress.label}</span> : null}
          </span>
          <progress max={progress?.total || 1} value={progress && progress.total > 0 ? progress.done : 0} aria-label="도판 생성 진행도" />
          <span className="muted small">그리는 동안에도 화면을 쓸 수 있습니다</span>
        </div>
      ) : drawError ? (
        <span className="error">{drawError}</span>
      ) : restoring ? (
        <span className="muted">그려 둔 도판을 불러오는 중… {visibleIds.filter((id) => panels[id]).length}장</span>
      ) : stopped && toDraw.length ? (
        <span>
          도판 생성을 멈췄습니다 — 다 그린 도판은 그대로입니다. <strong>{toDraw.length}장</strong>이 남았습니다
        </span>
      ) : toDraw.length ? (
        <span>
          {panelView ? '패널 모드 · ' : ''}
          {missingN === visibleIds.length ? (
            <>
              아직 도판을 그리지 않았습니다 — 설정을 고른 뒤 <strong>'도판 생성'</strong>을 누르면 <strong>{toDraw.length}장</strong>을 그립니다 (알아서 그리지 않음)
            </>
          ) : (
            <>
              <strong>도판 {toDraw.length}장</strong>을 그려야 합니다
              <span className="muted">
                {' '}
                ({[missingN ? `아직 안 그림 ${missingN}장` : '', toDraw.length - missingN ? `${draftKeys.length ? '설정' : '자료·설정'} 바뀜 ${toDraw.length - missingN}장` : ''].filter(Boolean).join(' · ')})
              </span>{' '}
              — '도판 생성'을 누르세요
            </>
          )}
        </span>
      ) : draftKeys.length ? (
        <span>설정을 바꿨습니다 — 그림이 바뀌지 않는 설정입니다</span>
      ) : (
        <span className="muted">
          {panelView ? '패널 모드 · ' : ''}도판 {visibleIds.filter((id) => panels[id]).length}장 · 지금 자료·설정으로 그린 그림입니다
        </span>
      )}
    </div>
  )
  const tabToDraw = drawIn(tab)
  const nextTab = tab.id === 'all' ? undefined : tabs[tabs.findIndex((t) => t.id === tab.id) + 1]

  return (
    <>
      <StepPage
        num="06 도판"
        title={title}
        className="diagrams-page"
        scrollRef={scroller}
        help={
          <>
            <p>
              도판 한 장에는 사실 하나만 담았습니다. 각 도판에서 <strong>무엇을 판단할 수 있는지 한 문장</strong>으로 적어 보세요. 챗봇에게 결론 후보를 받을 수도 있습니다('챗봇 결론' 단추).
            </p>
            <p>적은 결론은 해석 단계의 프롬프트와 리포트에 함께 들어갑니다. 모르는 값은 회색 '미상'으로 두었습니다.</p>
          </>
        }
        aside={<ScenarioPicker project={project} update={update} onGoModel={onGoModel} compact />}
        notices={
          <>
            <EnvStaleNotice project={project} update={update} />
            {!project.collectedAt && (
              <p className="notice">
                아직 공간정보를 수집하지 않았습니다.{' '}
                <button type="button" className="link-btn" onClick={onGoData}>
                  공간정보 수집
                </button>
              </p>
            )}

            {project.collectedAt && !project.collectedShape && (settings.frame !== 'circle' || panelView) && (
              <p className="notice">
                이 프로젝트는 예전 방식(반경 원 안)으로 수집해서 사각 틀 도판의 모서리가 비어 있습니다. 공간정보를 다시 수집하면 반경을 감싼 정사각형까지 받아 모서리가 찹니다
                (원형 틀 도판은 그대로).{' '}
                <button type="button" className="link-btn" onClick={onGoData}>
                  공간정보 수집
                </button>
              </p>
            )}
            {overview && (
              <details className="overview-strip">
                <summary>
                  <span className="overview-brief">
                    {[...overview.site, ...overview.around]
                      .filter((it) => BRIEF_ITEMS.includes(it.label))
                      .map((it) => (
                        <span key={it.label}>
                          <span className="muted">{it.label === '건물' ? `반경 ${data.R}m 건물` : it.label}</span> {it.value}
                        </span>
                      ))}
                  </span>
                </summary>
                <section className="overview-card">
                  <div>
                    <h3>대지</h3>
                    <dl>
                      {overview.site.map((it) => (
                        <div key={it.label}>
                          <dt>{it.label}</dt>
                          <dd>
                            {it.value}
                            {it.note && <span className="muted small"> {it.note}</span>}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <div>
                    <h3>주변 (반경 {data.R}m)</h3>
                    <dl>
                      {overview.around.map((it) => (
                        <div key={it.label}>
                          <dt>{it.label}</dt>
                          <dd>
                            {it.value}
                            {it.note && <span className="muted small"> {it.note}</span>}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <p className="muted small overview-note">{overview.note}</p>
                </section>
              </details>
            )}
          </>
        }
        bar={
          <>
            {bar}
            {draftKeys.length > 0 && (
              <button type="button" className="btn small ghost" onClick={() => setDraft({})}>
                되돌리기
              </button>
            )}
            {busy && (
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  stop()
                  setStopped(true)
                }}
              >
                멈추기
              </button>
            )}
            {tab.id !== 'all' && tabToDraw.length > 0 && tabToDraw.length < toDraw.length && (
              <button type="button" className="btn small" onClick={() => generate(tabToDraw.map((p) => p.id))}>
                이 묶음만 생성 ({tabToDraw.length}장)
              </button>
            )}
            <button type="button" className="btn small primary" disabled={!draftKeys.length && !toDraw.length} onClick={() => generate()}>
              도판 생성
            </button>
          </>
        }
        barDirty={draftKeys.length > 0}
        under={
          <>
            {msg && (
              <div className={`notice row-notice ${msg.kind === 'error' ? 'error' : 'ok'}`} role={msg.kind === 'error' ? 'alert' : 'status'}>
                <span>{msg.text}</span>
                <button type="button" className="btn ghost small icon-only" aria-label="안내 닫기" onClick={() => setMsg(null)}>
                  <X aria-hidden="true" />
                </button>
              </div>
            )}
            <nav className="segmented group-tabs" role="tablist" aria-label="도판 묶음">
              {tabs.map((t) => {
                const n = drawIn(t).length
                return (
                  <button key={t.id} type="button" role="tab" aria-selected={tab.id === t.id} className={tab.id === t.id ? 'on' : ''} title={n ? `그려야 할 도판 ${n}장` : undefined} onClick={() => goTab(t.id)}>
                    {t.id === 'core' ? `${t.label} ${tabDefs(t).length}장` : t.label}
                    {n > 0 && <span className="dot-warn" role="img" aria-label={`그려야 할 도판 ${n}장`} />}
                  </button>
                )
              })}
            </nav>
          </>
        }
        views={views}
      >
        <div ref={pageTop} className="diagram-page">
          {tab.id === 'all' ? (
            PANEL_GROUP_ORDER.map((g) =>
              // 설계안 비교는 설계안을 올렸을 때만
              g === '설계안 비교' && !(project.designs ?? []).length ? null : (
                <section key={g} className="diagram-group">
                  <h3>{g}</h3>
                  <div className="diagram-grid">{defsOf(g).map(card)}</div>
                </section>
              ),
            )
          ) : (
            <section key={tab.id} className="diagram-group" aria-label={tab.label}>
              {tab.id === 'core' && (
                <details className="core-pick">
                  <summary>기본 도판 고르기</summary>
                  <p className="muted small">설계 수업에서 늘 쓰는 도판만 모은 묶음입니다. 넣고 빼도 도판은 원래 묶음에 그대로 있습니다.</p>
                  <div className="core-pick-list">
                    {ORDERED_PANELS.filter((p) => visibleIds.includes(p.id) && p.group !== '설계안 비교').map((p) => {
                      const on = core.includes(p.id)
                      return (
                        <label key={p.id} className="check-row small">
                          <input type="checkbox" checked={on} disabled={on && tabDefs(tab).length === 1} onChange={() => setCore(writeCore(on ? core.filter((x) => x !== p.id) : [...core, p.id]))} />
                          {String(panelNumber(p.id)).padStart(2, '0')} {p.title}
                        </label>
                      )
                    })}
                  </div>
                  <button type="button" className="btn small" onClick={() => setCore(writeCore(CORE_DEFAULT))}>
                    처음 {CORE_DEFAULT.length}장으로
                  </button>
                </details>
              )}
              <div className="diagram-grid">{(tab.id === 'core' ? tabDefs(tab) : tab.groups.flatMap(defsOf)).map(card)}</div>
            </section>
          )}
        </div>

        <div className="panel-foot">
          <p className="muted small">결론 {written}개 작성 · 결론은 해석 단계 프롬프트와 리포트에 함께 들어갑니다.</p>
          <span className="spacer" />
          {nextTab && (
            <button type="button" className="btn" onClick={() => goTab(nextTab.id)}>
              다음 묶음: {nextTab.label}
            </button>
          )}
          <button type="button" className={`btn${nextTab ? '' : ' primary'}`} onClick={onNext}>
            현장 관찰로
          </button>
        </div>
      </StepPage>

      {viewing && viewDef && panels[viewing] && data && (
        <PanelEditor
          project={project}
          update={update}
          def={viewDef}
          panel={panels[viewing]}
          data={data}
          settings={applied}
          onClose={() => setViewing(null)}
          onSvg={() => downloadSvg(viewDef)}
          onPng={() => void downloadPng(viewDef)}
        />
      )}
    </>
  )
}

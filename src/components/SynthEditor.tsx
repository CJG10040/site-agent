// ⑧ 해석·가설 › 종합 다이어그램: 긴장·기회·가설 카드를 지도에 놓고 화살표·영역·포인트·글상자를 그린다.
// 바탕 그림(도판 틀)은 한 번 그려 두고, 기호는 위에 겹친 SVG에서 바로 그린다 (완성 도판과 같은 그리기 함수).

import { useEffect, useMemo, useRef, useState } from 'react'
import { FONT } from '../diagrams/compose'
import { svgBlob, svgToPng } from '../diagrams/export'
import { makeFrame } from '../diagrams/frame'
import { ORDERED_PANELS, panelNumber } from '../diagrams/panels'
import { paletteFor, paletteKey } from '../diagrams/palette'
import { collectedDate, panelFileName, renderPanel } from '../diagrams/render'
import { svgViewSize } from '../diagrams/synthStage'
import { autoSiteRadius, CARD_TYPE_LABEL, evidenceOf, evidenceText, hasEvidence, itemName, needsEvidence, NOT_MAP_PANELS, scaleOf, SITE_RADII, SYNTH_DEFAULT, SYNTH_PANEL, SYNTH_SITE_ID, SYNTH_SITE_PANEL, synthCtxOf, synthItemsSvg, synthRadius, TONES, type SynthScale } from '../diagrams/synth'
import { MANY_SYMBOLS } from '../diagrams/synthCandidates'
import { symNo } from '../diagrams/synthPrompt'
import { BUFFER_WIDTHS, DASH_LABEL, DIRECTION_TONES, SYM_GROUPS, SYM_ORDER, symOf, SYMS, VIEW_SPREADS, WEIGHT_LABEL } from '../diagrams/synthSymbols'
import { terrainOf, useDiagrams } from '../diagrams/useDiagrams'
import { useLocalData } from '../lib/localData'
import { downloadBlob, nowIso } from '../model/project'
import type { Project, SynthItem, SynthKind, SynthState, SynthSym, SynthTone } from '../model/types'
import type { VWorldConfig } from '../sources/vworld'
import RefPicker from './RefPicker'
import { SideGroup } from './StepPage'
import SynthCandidatesPanel, { SymIcon } from './SynthCandidatesPanel'
import SynthStatement from './SynthStatement'

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
  config: VWorldConfig
}

/** 고르기 또는 그릴 기호 */
type Tool = 'select' | SynthSym
type LL = [number, number]
type Weight = 1 | 2 | 3
type Dash = NonNullable<SynthItem['dash']>

const SELECT_HELP = '기호를 눌러 고르고 끌어 옮깁니다. 고른 기호의 꼭짓점(흰 점)을 끌면 모양이 바뀝니다. Delete로 지웁니다.'

/** 서로 바꿀 수 있는 기호 (점 찍는 방식이 같은 것) */
const FAMILY: Record<SynthKind, string> = { arrow: 'path', line: 'path', vector: 'vector', point: 'point', area: 'area', note: 'note', card: 'card' }

const RADII = [150, 300, 500, 800]
const TERRAIN_BASES = new Set(['terrain', 'slopeWater'])

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

export default function SynthEditor({ project, update, config }: Props) {
  // 편집기는 고친 기호를 바로 보여야 하므로 종합 다이어그램 한 장은 바로 그림 (2026-11-22: 다른 곳은 알아서 그리지 않음)
  const { data, settings, panels } = useDiagrams(project, config.key, ['synth', SYNTH_SITE_ID], { auto: ['synth', SYNTH_SITE_ID] })
  // 지형 분석은 ⑥·리포트와 같은 것을 같이 씀 (2026-12-13)
  const demSig = useLocalData().index?.dem ? 'L' : 'P'
  const synth = useMemo(() => synthCtxOf(project), [project])
  const state = synth.state
  const [tool, setTool] = useState<Tool>('select')
  const [tone, setTone] = useState<SynthTone>('reveal')
  const [weight, setWeight] = useState<Weight>(2)
  const [dash, setDash] = useState<Dash>('solid')
  /** 조건 기호를 그린 뒤 해석 기호로 돌아올 때 쓸 방향색 */
  const lastDir = useRef<SynthTone>('reveal')
  const [draft, setDraft] = useState<LL[]>([])
  const [hover, setHover] = useState<[number, number] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [placingCard, setPlacingCard] = useState<string | null>(null)
  const [leaderFor, setLeaderFor] = useState<string | null>(null)
  const [dragItems, setDragItems] = useState<SynthItem[] | null>(null)
  const [base, setBase] = useState<{ url: string; W: number; H: number } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  /** 분석 후보 미리 보기 (넣기 전) */
  const [preview, setPreview] = useState<SynthItem[]>([])
  const svgRef = useRef<SVGSVGElement | null>(null)
  const labelRef = useRef<HTMLTextAreaElement | null>(null)
  const drag = useRef<{ mode: 'move' | 'vertex'; id: string; idx?: number; start: LL; orig: SynthItem[] } | null>(null)

  /** 큰 스케일(도판 56) / 작은 스케일(대지 주변, 도판 57) — 2026-12-13 사용자 결정 */
  const [scale, setScale] = useState<SynthScale>('wide')
  const allItems = dragItems ?? state.items
  /** 지금 스케일의 기호만 지도에 */
  const items = allItems.filter((i) => scaleOf(i) === scale)
  const selected = items.find((i) => i.id === selectedId) ?? null
  const R = data ? synthRadius(data, state, scale) : 0
  const panelDef = scale === 'site' ? SYNTH_SITE_PANEL : SYNTH_PANEL
  const frame = useMemo(() => (data ? makeFrame(data.center[0], data.center[1], R, settings.frame) : null), [data, R, settings.frame])

  const save = (next: SynthItem[], patch: Partial<SynthState> = {}) =>
    update((d) => {
      d.synth = { ...SYNTH_DEFAULT, ...(d.synth ?? {}), ...patch, items: next, updatedAt: nowIso() }
    })
  const patchItem = (id: string, patch: Partial<SynthItem>) => save(state.items.map((i) => (i.id === id ? { ...i, ...patch } : i)))
  const add = (it: Omit<SynthItem, 'id'>) => {
    const item: SynthItem = { ...it, ...(scale === 'site' ? { scale: 'site' as const } : {}), id: newId() }
    save([...state.items, item])
    setSelectedId(item.id)
    return item
  }
  const remove = (id: string) => {
    // 이 기호와 이은 발견 번호도 함께 뺌
    save(
      state.items.filter((i) => i.id !== id),
      state.findings?.some((f) => f.items?.includes(id)) ? { findings: state.findings.map((f) => (f.items?.includes(id) ? { ...f, items: f.items.filter((x) => x !== id) } : f)) } : {},
    )
    setSelectedId(null)
  }
  const patchState = (patch: Partial<SynthState>) => save(state.items, patch)
  const sketch = !!state.sketch
  const findings = state.findings ?? []

  // ── 바탕 그림 (기호 없이)
  const synthPal = paletteFor(settings, panelDef.id)
  const synthInk = synthPal.dark || synthPal.single ? synthPal.ink : TONES.neutral.color
  /** 방향색 (단색 묶음이면 그 색에서) */
  const toneOf = (t: SynthTone) => synthPal.tones?.[t] ?? TONES[t].color
  const baseKey = `${scale}|${state.base}|${R}|${settings.frame}|${paletteKey(settings, panelDef.id)}|${settings.background}|${project.collectedAt ?? ''}`
  useEffect(() => {
    if (!data) return
    let alive = true
    let url = ''
    void (async () => {
      const t = TERRAIN_BASES.has(state.base) ? await terrainOf(data, demSig) : null
      const r = await renderPanel(panelDef, data, settings, config.key, collectedDate(project), t, { synth: { ...synth, baseOnly: true } })
      if (!alive) return
      const size = svgViewSize(r.svg)
      url = URL.createObjectURL(svgBlob(r.svg))
      setBase({ url, ...size })
    })()
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, baseKey])

  const geo: SynthKind | null = tool === 'select' ? null : SYMS[tool].geo
  const multi = geo === 'arrow' || geo === 'line' || geo === 'area'

  /** 새 기호 (지금 고른 색·굵기·선 모양으로) */
  const make = (sym: SynthSym, pts: LL[]): Omit<SynthItem, 'id'> => {
    const def = SYMS[sym]
    return {
      kind: def.geo,
      sym,
      pts,
      tone,
      label: '',
      ...(def.weighted && weight !== 2 ? { weight } : {}),
      ...((sym === 'arrow' || sym === 'line') && dash !== 'solid' ? { dash } : {}),
      ...(sym === 'view' ? { spread: 60 } : sym === 'buffer' ? { spread: 15 } : {}),
    }
  }

  const pickTool = (t: Tool) => {
    setTool(t)
    setDraft([])
    setHover(null)
    if (t !== 'card') setPlacingCard(null)
    if (t === 'select' || t === 'card' || t === 'note') return
    // 대지의 조건(바람·차량·소음 등)은 먹색, 해석 기호는 방향색으로 (사용자 결정 2026-11-11)
    if (SYMS[t].cond) setTone('neutral')
    else if (tone === 'neutral') setTone(lastDir.current)
  }

  const finishDraft = () => {
    const pts = draft.filter((p, i) => i === 0 || Math.hypot(p[0] - draft[i - 1][0], p[1] - draft[i - 1][1]) > 1e-7)
    if (tool !== 'select' && (geo === 'arrow' || geo === 'line') && pts.length >= 2) add(make(tool, pts))
    if (tool !== 'select' && geo === 'area' && pts.length >= 3) add(make(tool, pts))
    setDraft([])
    setHover(null)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select')
      if (e.key === 'Enter' && draft.length && !typing) finishDraft()
      if (e.key === 'Escape') {
        setDraft([])
        setPlacingCard(null)
        setLeaderFor(null)
        setSelectedId(null)
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId && !typing) remove(selectedId)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const toSvg = (e: { clientX: number; clientY: number }): [number, number] | null => {
    const svg = svgRef.current
    const m = svg?.getScreenCTM()
    if (!svg || !m) return null
    const pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const p = pt.matrixTransform(m.inverse())
    return [p.x, p.y]
  }

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!frame) return
    const p = toSvg(e)
    if (!p) return
    const ll = frame.inv(p[0], p[1])
    if (leaderFor) {
      const it = state.items.find((i) => i.id === leaderFor)
      if (it) patchItem(it.id, { pts: [it.pts[0], ll] })
      setLeaderFor(null)
      return
    }
    const target = e.target as Element
    if (tool === 'select') {
      const v = target.closest('[data-vertex]')
      if (v && selectedId) {
        drag.current = { mode: 'vertex', id: selectedId, idx: Number(v.getAttribute('data-vertex')), start: ll, orig: state.items }
        svgRef.current?.setPointerCapture(e.pointerId)
        return
      }
      const g = target.closest('[data-id]')
      if (g) {
        const id = g.getAttribute('data-id')!
        setSelectedId(id)
        drag.current = { mode: 'move', id, start: ll, orig: state.items }
        svgRef.current?.setPointerCapture(e.pointerId)
      } else setSelectedId(null)
      return
    }
    if (multi) setDraft((d) => [...d, ll])
    else if (geo === 'vector') {
      // 첫 점 = 기준(보는 곳·소리 나는 곳·입구), 둘째 점 = 방향
      if (!draft.length) setDraft([ll])
      else {
        add(make(tool as SynthSym, [draft[0], ll]))
        setDraft([])
        setHover(null)
      }
    } else if (geo === 'point') add(make(tool as SynthSym, [ll]))
    else if (tool === 'note') {
      add({ kind: 'note', sym: 'note', pts: [ll], tone, label: '' })
      setTimeout(() => labelRef.current?.focus(), 50)
    } else if (tool === 'card' && placingCard) {
      add({ kind: 'card', pts: [ll], tone: synth.cards[placingCard]?.tone ?? tone, label: '', cardId: placingCard })
      setPlacingCard(null)
      setTool('select')
    }
  }

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = toSvg(e)
    if (!p || !frame) return
    const dr = drag.current
    if (dr) {
      const ll = frame.inv(p[0], p[1])
      const dx = ll[0] - dr.start[0]
      const dy = ll[1] - dr.start[1]
      setDragItems(
        dr.orig.map((i) =>
          i.id !== dr.id
            ? i
            : dr.mode === 'move'
              ? { ...i, pts: i.pts.map(([a, b]) => [a + dx, b + dy] as LL) }
              : { ...i, pts: i.pts.map((q, k) => (k === dr.idx ? ([q[0] + dx, q[1] + dy] as LL) : q)) },
        ),
      )
    } else if (draft.length) setHover(p)
  }

  const onUp = () => {
    if (drag.current && dragItems) save(dragItems)
    drag.current = null
    setDragItems(null)
  }

  const cardsList = Object.values(synth.cards)
  const placed = new Set(state.items.filter((i) => i.kind === 'card').map((i) => i.cardId))
  const baseOptions = ORDERED_PANELS.filter((p) => !NOT_MAP_PANELS.has(p.id))
  const final = scale === 'site' ? panels[SYNTH_SITE_ID] : panels.synth
  const counts = { wide: state.items.filter((i) => scaleOf(i) === 'wide').length, site: state.items.filter((i) => scaleOf(i) === 'site').length }
  const toolHelp = tool === 'select' ? SELECT_HELP : SYMS[tool].help
  const drawWeighted = tool !== 'select' && !!SYMS[tool].weighted
  const sSym: SynthSym = selected ? symOf(selected) : 'dot'
  const sameFamily = selected && !SYMS[sSym].cand ? SYM_ORDER.filter((s) => s !== 'note' && s !== 'card' && !SYMS[s].cand && FAMILY[SYMS[s].geo] === FAMILY[SYMS[sSym].geo]) : []
  // 근거 (12-B)
  const shortPanel = (id: string) => `도판 ${panelNumber(id)}`
  const panelTitleNo = (id: string) => `도판 ${panelNumber(id)} ${ORDERED_PANELS.find((p) => p.id === id)?.title ?? id}`
  const noEvidence = state.items.filter((i) => scaleOf(i) === scale && needsEvidence(i) && !hasEvidence(evidenceOf(i, synth.cards))).length
  const selRefs = selected?.kind === 'card' && selected.cardId ? (synth.cards[selected.cardId]?.refs ?? []) : []

  if (!data || !frame) {
    return <p className="notice">먼저 ④ 공간정보를 수집해야 종합 다이어그램을 그릴 수 있습니다.</p>
  }

  const px = (ll: LL) => frame.pt(ll[0], ll[1])
  const draftPx = [...draft.map(px), ...(hover ? [hover] : [])]

  return (
    <div className="synth">
      <div className="synth-body">
        <div className="synth-palette" role="radiogroup" aria-label="기호">
          <div className="synth-pal-group">
            <button type="button" role="radio" aria-checked={tool === 'select'} className={`synth-sym-btn select${tool === 'select' ? ' on' : ''}`} onClick={() => pickTool('select')}>
              고르기·옮기기
            </button>
          </div>
          {SYM_GROUPS.map((g) => (
            <div key={g} className="synth-pal-group">
              <span className="synth-pal-label">{g}</span>
              {SYM_ORDER.filter((s) => SYMS[s].group === g && !SYMS[s].cand).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={tool === s}
                  title={SYMS[s].help}
                  aria-label={SYMS[s].label}
                  className={`synth-sym-btn${tool === s ? ' on' : ''}`}
                  onClick={() => {
                    pickTool(s)
                    if (s !== 'card') setSelectedId(null)
                  }}
                >
                  <SymIcon sym={s} />
                  {SYMS[s].label}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="synth-main">
          <div className="synth-scales" role="tablist" aria-label="스케일">
            {(['wide', 'site'] as SynthScale[]).map((sc) => (
              <button
                key={sc}
                type="button"
                role="tab"
                aria-selected={scale === sc}
                title={sc === 'wide' ? '주변 전체 흐름을 그리는 도판' : '입구·접도·경계처럼 대지 가까이를 그리는 도판'}
                className={`synth-scale-tab${scale === sc ? ' on' : ''}`}
                onClick={() => {
                  setScale(sc)
                  setSelectedId(null)
                  setDraft([])
                  setPreview([])
                }}
              >
                <strong>{sc === 'wide' ? '큰 스케일 · 도판 56' : '작은 스케일 · 도판 57'}</strong>
                <span className="muted small">
                  {sc === 'wide' ? '주변 전체 흐름' : '대지 주변'} · 반경 {synthRadius(data, state, sc).toLocaleString('ko-KR')}m · 기호 {counts[sc]}
                </span>
              </button>
            ))}
          </div>
          <div className="synth-toolbar">
            <div className="synth-tones" role="radiogroup" aria-label="색 (조건 먹색 / 설계 방향)">
              {(['neutral', ...DIRECTION_TONES] as SynthTone[]).map((t) => {
                // 고르기 도구일 때만 고른 기호의 색을 바꾸고, 그리는 도구에서는 다음에 그릴 색
                const editing = selected && tool === 'select'
                const on = editing ? selected.tone === t : tone === t
                return (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={`tone-chip${on ? ' on' : ''}${t === 'neutral' ? ' cond' : ''}`}
                    style={{ ['--tone' as string]: toneOf(t) }}
                    onClick={() => {
                      setTone(t)
                      if (t !== 'neutral') lastDir.current = t
                      if (editing) patchItem(selected.id, { tone: t })
                    }}
                  >
                    {t === 'neutral' ? '조건 (먹색)' : TONES[t].label}
                  </button>
                )
              })}
            </div>
            {drawWeighted && (
              <div className="segmented small" role="radiogroup" aria-label="굵기">
                {([3, 2, 1] as Weight[]).map((w) => (
                  <button key={w} type="button" role="radio" aria-checked={weight === w} className={weight === w ? 'on' : ''} onClick={() => setWeight(w)}>
                    {WEIGHT_LABEL[w]}
                  </button>
                ))}
              </div>
            )}
            {(tool === 'arrow' || tool === 'line') && (
              <select value={dash} onChange={(e) => setDash(e.target.value as Dash)} aria-label="선 모양">
                {(Object.keys(DASH_LABEL) as Dash[]).map((k) => (
                  <option key={k} value={k}>
                    {DASH_LABEL[k]}
                  </option>
                ))}
              </select>
            )}
            <label className="check-row small synth-sketch" title="기호 선만 살짝 흔들어 손으로 그린 느낌으로 (바탕 지도와 글씨는 반듯하게). 다시 그려도·내보내도 같은 모양입니다.">
              <input type="checkbox" checked={sketch} onChange={(e) => patchState({ sketch: e.target.checked || undefined })} />
              손그림 느낌 (기호 선만)
            </label>
          </div>
          <p className="help">
            {leaderFor ? '지시선 끝을 지도에서 누르세요 (Esc로 취소).' : placingCard ? `${placingCard} 카드를 놓을 곳을 지도에서 누르세요.` : toolHelp}
            {draft.length > 0 && geo === 'vector' && ' — 이제 방향 쪽을 누르세요 · Esc 취소'}
            {draft.length > 0 && multi && ` — 점 ${draft.length}개 · Enter 또는 두 번 눌러 마치기 · Esc 취소`}
          </p>
          <div className="synth-stage">
            {base ? <img src={base.url} alt="종합 다이어그램 바탕" draggable={false} /> : <p className="muted">바탕을 그리는 중…</p>}
            {base && (
              <svg
                ref={svgRef}
                className={`synth-overlay tool-${tool}`}
                viewBox={`0 0 ${base.W} ${base.H}`}
                fontFamily={FONT}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onDoubleClick={() => multi && finishDraft()}
              >
                <g dangerouslySetInnerHTML={{ __html: synthItemsSvg(items, frame, synth.cards, selectedId, true, synthInk, undefined, { sketch, findings, tones: synthPal.tones, paper: synthPal.dark ? synthPal.paper : undefined }) }} />
                {preview.length > 0 && <g className="synth-preview" opacity="0.55" pointerEvents="none" dangerouslySetInnerHTML={{ __html: synthItemsSvg(preview, frame, synth.cards, null, false, synthInk, undefined, { sketch, tones: synthPal.tones, paper: synthPal.dark ? synthPal.paper : undefined }) }} />}
                {draftPx.length > 0 && (
                  <polyline
                    points={[...draftPx, ...(geo === 'area' && draftPx.length > 2 ? [draftPx[0]] : [])].map(([x, y]) => `${x},${y}`).join(' ')}
                    fill={geo === 'area' ? toneOf(tone) : 'none'}
                    fillOpacity={0.12}
                    stroke={toneOf(tone)}
                    strokeWidth={4}
                    strokeDasharray="6 5"
                  />
                )}
                {draftPx.map(([x, y], i) => (
                  <circle key={i} cx={x} cy={y} r={5} fill="#ffffff" stroke={toneOf(tone)} strokeWidth={2} />
                ))}
                {selected &&
                  tool === 'select' &&
                  selected.pts.map((ll, i) => {
                    const [x, y] = px(ll)
                    return <circle key={i} data-vertex={i} cx={x} cy={y} r={8} fill="#ffffff" stroke="#1d1d1b" strokeWidth={2} className="synth-handle" />
                  })}
              </svg>
            )}
          </div>
        </div>
        <aside className="synth-side">
          <SynthCandidatesPanel
            key={scale}
            data={data}
            R={R}
            scale={scale}
            items={state.items}
            panelLabel={panelTitleNo}
            onPreview={setPreview}
            onInsert={(list) => {
              const added = list.map((it, k) => ({ ...it, id: `${newId()}${k}` }))
              save([...state.items, ...added])
              setSelectedId(null)
              setTool('select')
            }}
          />
          {state.items.length > MANY_SYMBOLS && (
            <p className="notice small">기호가 {state.items.length}개입니다 — 분석 결과를 모두 담기보다 설계를 움직일 것만 남기면 한눈에 읽힙니다.</p>
          )}
          {selected ? (
            <section className="block">
              <h3>
                고른 기호: {SYMS[sSym].label}
                {selected.cardId ? ` ${selected.cardId}` : ''}
              </h3>
              <label className="field">
                <span className="label">{selected.kind === 'card' ? '글 (비우면 카드 제목)' : '글'}</span>
                <textarea ref={labelRef} rows={3} value={selected.label} onChange={(e) => patchItem(selected.id, { label: e.target.value })} placeholder={selected.kind === 'card' ? synth.cards[selected.cardId ?? '']?.title : '짧게 (예: 금남로 축을 대지까지 끌어들이기)'} />
              </label>
              {needsEvidence(selected) && (
                <div className="field synth-evidence">
                  <span className="label">근거 (카드·도판)</span>
                  {selected.kind === 'card' && (
                    <p className="muted small">
                      카드 {selected.cardId}
                      {selRefs.length ? `과 그 카드의 근거(${selRefs.join(', ')})` : ''}가 근거로 따라갑니다. 더 이을 것이 있으면 고르세요.
                    </p>
                  )}
                  <RefPicker
                    project={project}
                    cardIds={selected.evidence?.cards ?? []}
                    panelIds={selected.evidence?.panels ?? []}
                    onChange={(c, p) => patchItem(selected.id, { evidence: c.length || p.length ? { cards: c, panels: p } : undefined })}
                    cardPlaceholder="+ 근거 카드"
                    panelPlaceholder="+ 근거 도판"
                    excludePanels={['synth']}
                  />
                  {selected.basis && <p className="muted small synth-basis">분석에서 넣음: {selected.basis}</p>}
                  {!hasEvidence(evidenceOf(selected, synth.cards)) && <p className="synth-noev small">근거 없음 — 이 기호를 그린 까닭이 되는 사실·관찰 카드나 도판을 이어 주세요.</p>}
                </div>
              )}
              {sameFamily.length > 1 && (
                <label className="field">
                  <span className="label">기호 바꾸기</span>
                  <select
                    value={sSym}
                    onChange={(e) => {
                      const ns = e.target.value as SynthSym
                      patchItem(selected.id, { sym: ns, kind: SYMS[ns].geo, mark: undefined })
                    }}
                  >
                    {sameFamily.map((s) => (
                      <option key={s} value={s}>
                        {SYMS[s].label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {SYMS[sSym].weighted && (
                <div className="field">
                  <span className="label">굵기 (중요도)</span>
                  <div className="segmented small" role="radiogroup" aria-label="굵기">
                    {([3, 2, 1] as Weight[]).map((w) => (
                      <button key={w} type="button" role="radio" aria-checked={(selected.weight ?? 2) === w} className={(selected.weight ?? 2) === w ? 'on' : ''} onClick={() => patchItem(selected.id, { weight: w === 2 ? undefined : w })}>
                        {WEIGHT_LABEL[w]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {(sSym === 'arrow' || sSym === 'line') && (
                <label className="field">
                  <span className="label">선 모양</span>
                  <select value={selected.dash ?? 'solid'} onChange={(e) => patchItem(selected.id, { dash: e.target.value === 'solid' ? undefined : (e.target.value as Dash) })}>
                    {(Object.keys(DASH_LABEL) as Dash[]).map((k) => (
                      <option key={k} value={k}>
                        {DASH_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {sSym === 'view' && (
                <label className="field">
                  <span className="label">부채꼴 폭</span>
                  <select value={selected.spread ?? 60} onChange={(e) => patchItem(selected.id, { spread: Number(e.target.value) })}>
                    {VIEW_SPREADS.map((v) => (
                      <option key={v} value={v}>
                        {v}°
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {sSym === 'buffer' && (
                <label className="field">
                  <span className="label">띠 폭</span>
                  <select value={selected.spread ?? 15} onChange={(e) => patchItem(selected.id, { spread: Number(e.target.value) })}>
                    {BUFFER_WIDTHS.map((v) => (
                      <option key={v} value={v}>
                        {v}m
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(sSym === 'arrow' || sSym === 'car' || sSym === 'walk') && (
                <label className="check-row small">
                  <input type="checkbox" checked={!!selected.both} onChange={(e) => patchItem(selected.id, { both: e.target.checked })} />
                  양쪽 방향
                </label>
              )}
              {sSym === 'edge' && (
                <label className="check-row small">
                  <input type="checkbox" checked={!!selected.flip} onChange={(e) => patchItem(selected.id, { flip: e.target.checked })} />
                  톱니를 반대쪽에
                </label>
              )}
              {selected.kind === 'note' && (
                <div className="row">
                  <button type="button" className="btn small" onClick={() => setLeaderFor(selected.id)}>
                    {selected.pts[1] ? '지시선 끝 다시 찍기' : '지시선 끝 찍기'}
                  </button>
                  {selected.pts[1] && (
                    <button type="button" className="link-btn small" onClick={() => patchItem(selected.id, { pts: [selected.pts[0]] })}>
                      지시선 없애기
                    </button>
                  )}
                </div>
              )}
              <div className="row">
                <button type="button" className="btn small ghost" onClick={() => remove(selected.id)}>
                  지우기
                </button>
                <button type="button" className="link-btn small" onClick={() => setSelectedId(null)}>
                  고르기 풀기
                </button>
              </div>
            </section>
          ) : (
            <p className="muted small">
              기호를 고르면 여기서 글·색·굵기·모양을 바꿉니다. 대지의 조건(차량·보행·바람·소음·시선·경계 등)은 <strong>먹색</strong>으로 그려지고, 방향을 정한 해석은 긴장·기회 카드의 '방향'과 같은 네 가지 색입니다.
            </p>
          )}

          {counts[scale] > 0 && (
            <section className="block">
              <h3>
                그린 기호 ({counts[scale]}){noEvidence > 0 && <span className="synth-noev-count"> · 근거 없음 {noEvidence}</span>}
              </h3>
              <ul className="synth-items">
                {state.items.map((it, k) => {
                  // 번호(S1…)는 두 스케일을 통틀어 그림 차례 — 챗봇 명령어·발견 잇기와 같게
                  if (scaleOf(it) !== scale) return null
                  const ev = evidenceOf(it, synth.cards)
                  const sym = symOf(it)
                  const name = itemName(it, synth.cards)
                  const nums = findings.map((f, i) => (f.items?.includes(it.id) ? i + 1 : 0)).filter(Boolean)
                  return (
                    <li key={it.id}>
                      <button
                        type="button"
                        className={it.id === selectedId ? 'on' : ''}
                        onClick={() => {
                          pickTool('select')
                          setSelectedId(it.id)
                        }}
                      >
                        <span className="synth-item-icon" style={{ color: toneOf(it.tone) }}>
                          <SymIcon sym={sym} />
                        </span>
                        <span className="synth-item-no">{symNo(k)}</span>
                        <span className="synth-item-text">
                          {name}
                          {nums.length > 0 && <span className="synth-item-fd"> · 발견 {nums.join('·')}</span>}
                        </span>
                        {needsEvidence(it) &&
                          (hasEvidence(ev) ? <span className="synth-item-ev">{evidenceText(ev, shortPanel)}</span> : <span className="synth-noev small">근거 없음</span>)}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <section className="block">
            <h3>카드 ({cardsList.length})</h3>
            {cardsList.length === 0 && <p className="muted small">아직 긴장·기회·가설 카드가 없습니다. '챗봇 왕복'에서 만든 뒤 놓을 수 있고, 카드 없이 기호만 그려도 됩니다.</p>}
            <ul className="synth-cards">
              {cardsList.map((c) => (
                <li key={c.id} className={placingCard === c.id ? 'on' : ''}>
                  <span className="synth-card-dot" style={{ background: toneOf(c.tone) }} />
                  <span className="synth-card-text">
                    <strong>{c.id}</strong> <span className="muted small">{CARD_TYPE_LABEL[c.type]}</span> {c.title}
                  </span>
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => {
                      setTool('card')
                      setPlacingCard(c.id)
                      setSelectedId(null)
                    }}
                  >
                    {placed.has(c.id) ? '한 번 더' : '놓기'}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <SideGroup
            id="interpret:base"
            title="바탕·범위"
            changed={[state.base !== SYNTH_DEFAULT.base && '바탕', (scale === 'wide' ? state.radius : state.siteRadius) && '반경'].filter((x): x is string => !!x)}
            note={`회색 건물·도로 · ${R.toLocaleString('ko-KR')}m`}
          >
            {() => (
              <div className="synth-base-fields">
                <label className="field">
                  <span className="label">바탕</span>
                  <select value={state.base} onChange={(e) => save(state.items, { base: e.target.value })}>
                    <option value="plain">회색 건물·도로 (기본)</option>
                    {baseOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} (연하게)
                      </option>
                    ))}
                  </select>
                </label>
                {scale === 'wide' ? (
                  <label className="field">
                    <span className="label">도판 반경 (큰 스케일)</span>
                    <select value={state.radius ?? 0} onChange={(e) => save(state.items, { radius: Number(e.target.value) || null })}>
                      <option value={0}>수집 반경 ({data.R}m)</option>
                      {RADII.filter((r) => r < data.R).map((r) => (
                        <option key={r} value={r}>
                          {r}m (대지 가까이)
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="field">
                    <span className="label">도판 반경 (작은 스케일)</span>
                    <select value={state.siteRadius ?? 0} onChange={(e) => save(state.items, { siteRadius: Number(e.target.value) || null })}>
                      <option value={0}>대지 크기에 맞춰 ({autoSiteRadius(data)}m)</option>
                      {SITE_RADII.filter((r) => r < data.R).map((r) => (
                        <option key={r} value={r}>
                          {r}m
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
          </SideGroup>

          <section className="block">
            <h3>내보내기</h3>
            <p className="muted small">완성 도판(큰 스케일 56 · 작은 스케일 57)은 ⑨ 리포트·보드의 마지막 도판으로 자동으로 들어갑니다 (⑥ 도판의 '리포트에 넣기'로 뺄 수 있음).</p>
            <div className="row">
              <button type="button" className="btn small" disabled={!final || !!final.out.empty} onClick={() => final && downloadBlob(panelFileName(project, panelDef, 'svg'), svgBlob(final.svg))}>
                SVG
              </button>
              <button
                type="button"
                className="btn small"
                disabled={!final || !!final.out.empty}
                onClick={() =>
                  final &&
                  void svgToPng(final.svg, settings.pngWidth, settings.background === 'white' ? '#ffffff' : null)
                    .then((b) => downloadBlob(panelFileName(project, panelDef, 'png'), b))
                    .catch((e) => setMsg(String(e)))
                }
              >
                PNG
              </button>
              {counts[scale] > 0 && (
                <button
                  type="button"
                  className="link-btn small"
                  onClick={() => {
                    if (window.confirm(`이 스케일의 기호 ${counts[scale]}개를 모두 지울까요? (주장·발견 글은 남고 그 기호 잇기만 풀림)`)) {
                      const keep = state.items.filter((i) => scaleOf(i) !== scale)
                      const ids = new Set(keep.map((i) => i.id))
                      save(keep, findings.length ? { findings: findings.map((f) => ({ ...f, items: f.items?.filter((id) => ids.has(id)) })) } : {})
                      setSelectedId(null)
                    }
                  }}
                >
                  모두 지우기
                </button>
              )}
            </div>
            {msg && <p className="notice error">{msg}</p>}
          </section>
        </aside>
      </div>

      <SynthStatement
        project={project}
        state={state}
        items={state.items}
        cards={synth.cards}
        save={patchState}
        panelLabel={panelTitleNo}
        onPickItem={(id) => {
          pickTool('select')
          setSelectedId(id)
        }}
      />
    </div>
  )
}

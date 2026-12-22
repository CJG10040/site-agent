// 15-B 콘타 모형 작업대 (⑩ 3D 모형 '콘타 모형' 탭): 축척·판 두께·모형 크기·재료 판·도로 처리 → 판 계산(작업자 스레드)
// → 3D 조립 모습·레이저 판 도면 미리보기 → 라이노 .3dm (mm). 설정은 프로젝트에 저장.

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { DiagramData } from '../diagrams/data'
import type { ContourPlan } from '../export/contour'
import {
  contourInputOf,
  contourSettingsOf,
  effectiveSize,
  halfOfSize,
  ROAD_MODE_LABEL,
  ROAD_MODE_NOTE,
  runContour,
  SCALE_OPTIONS,
  sizeOptions,
  THICK_OPTIONS,
} from '../export/contourJob'
import { buildModelFor, siteFarOf } from '../export/modelBuild'
import { isCancelled } from '../export/modelJob'
import type { SiteModel } from '../export/siteModel'
import { downloadBlob } from '../model/project'
import type { ContourSettings } from '../model/types'
import ContourSheets from './ContourSheets'

const ModelPreview = lazy(() => import('./ModelPreview'))

interface Props {
  data: DiagramData
  baseName: string
  meta: { title: string; address: string; collected: string }
  settings?: ContourSettings
  onSettings?: (s: ContourSettings) => void
  onExported?: () => void
  /** 어림 치수 (렌더링 모델과 같은 값 — 콘타에는 하천 둘레 땅 모양만 영향) */
  modelDims?: Partial<Record<string, number>>
}

const fmt = (n: number, d = 0) => n.toLocaleString('ko-KR', { maximumFractionDigits: d })
const realLabel = (m: number) => (m >= 1000 ? `${fmt(m / 1000, 2)}km` : `${fmt(m)}m`)

/** 숫자 칸: 입력하는 동안은 그대로 두고, 칸을 벗어나거나 Enter일 때 반영 */
function NumField({ value, min, max, step = 1, onCommit, label, suffix }: { value: number; min: number; max: number; step?: number; onCommit: (v: number) => void; label: string; suffix?: string }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const v = Number(draft)
    if (Number.isFinite(v) && v >= min && v <= max) {
      if (v !== value) onCommit(v)
    } else setDraft(String(value))
  }
  return (
    <label className="num-field small">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {suffix && <span>{suffix}</span>}
    </label>
  )
}

export default function ContourBench({ data, baseName, meta, settings, onSettings, onExported, modelDims }: Props) {
  const [local, setLocal] = useState<ContourSettings>(() => contourSettingsOf(settings))
  // 저장된 설정이 바뀌면 (다른 탭·되돌리기) 따라감
  useEffect(() => {
    if (settings) setLocal(contourSettingsOf(settings))
  }, [settings])
  const s = local
  const set = (patch: Partial<ContourSettings>) => {
    const next = { ...s, ...patch }
    setLocal(next)
    onSettings?.(next)
  }

  const siteFar = useMemo(() => siteFarOf(data), [data])
  const opts = useMemo(() => sizeOptions(s.scale, siteFar, data.R), [s.scale, siteFar, data.R])
  const size = effectiveSize(s, opts, siteFar, data.R)
  const half = size ? halfOfSize(size, s.scale) : null
  const minSize = Math.ceil(((siteFar + 5) * 2 * 1000) / s.scale)
  const maxSize = Math.floor((data.R * 2 * 1000) / s.scale)

  const [model, setModel] = useState<SiteModel | null>(null)
  const [plan, setPlan] = useState<ContourPlan | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [view, setView] = useState<'3d' | 'sheets'>('3d')
  const [busy, setBusy] = useState<string | null>(null)
  const [frac, setFrac] = useState<number | null>(null)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  // 판 계산 (2026-12-03 사용자 요청: 도판처럼): 축척·두께·크기·재료 판·도로·어림 치수를 바꿔도 바로 다시 계산하지 않고 '판 계산'을 눌러야.
  // 화면에 들어가도 알아서 계산하지 않음. 설정은 고르는 대로 저장되고, 계산한 판과 다르면 위 막대에 '바뀜' 표시.
  const [riverN, setRiverN] = useState(0)
  const dimsKey = JSON.stringify(modelDims ?? {})
  const modelSig = `${half}|${dimsKey}`
  const planSig = JSON.stringify([half, dimsKey, s.scale, s.thickness, s.sheetW, s.sheetH, s.roads])
  /** 대지 모형(지형·도로·건물)은 범위·어림 치수·자료가 같으면 다시 쓰고 판만 다시 계산 */
  const modelFor = useRef<{ data: DiagramData; sig: string } | null>(null)
  const [built, setBuilt] = useState<{ data: DiagramData; sig: string } | null>(null)
  const [calc, setCalc] = useState(false)
  const runRef = useRef(0)
  const jobRef = useRef<ReturnType<typeof runContour> | null>(null)
  /** 대지 모형 계산 (일꾼, 2026-12-12) — 멈추기·화면을 떠나면 닫음 */
  const modelJobRef = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      runRef.current++
      jobRef.current?.cancel()
      modelJobRef.current?.abort()
    },
    [],
  )
  /** 멈추기 (2026-12-12 사용자 결정): 모형 계산·판 계산을 그만둠 — 전에 계산한 판은 그대로 */
  const stop = () => {
    runRef.current++
    modelJobRef.current?.abort()
    jobRef.current?.cancel()
    setCalc(false)
    setProgress(null)
    setMsg({ kind: 'ok', text: '판 계산을 멈췄습니다 — 전에 계산한 판은 그대로입니다.' })
  }
  const generate = async () => {
    if (half === null || calc || busy) return
    jobRef.current?.cancel()
    const run = ++runRef.current
    const next = { data, sig: planSig }
    setCalc(true)
    setErr(null)
    setMsg(null)
    try {
      let m = model
      if (!m || modelFor.current?.data !== data || modelFor.current.sig !== modelSig) {
        setProgress('지형·도로·건물 모으는 중')
        const ac = new AbortController()
        modelJobRef.current = ac
        // 콘타 판의 땅 모양은 예전 계산 그대로 (2026-12-22 리뉴얼은 렌더링 모델만)
        m = await buildModelFor(data, half, { dims: modelDims, signal: ac.signal, method: 'old' })
        if (modelJobRef.current === ac) modelJobRef.current = null
        if (run !== runRef.current) return
        modelFor.current = { data, sig: modelSig }
        setModel(m)
        setRiverN(m.rivers.length)
      }
      setProgress('판 계산 준비')
      const job = runContour(contourInputOf(m, s), setProgress)
      jobRef.current = job
      const p = await job.promise
      if (run !== runRef.current) return
      setPlan(p)
      setBuilt(next)
      setProgress(null)
    } catch (e) {
      if (run !== runRef.current || isCancelled(e) || (e instanceof Error && e.message === 'cancelled')) return
      setErr(`${modelFor.current?.data === data ? '판을 계산하지' : '모형 자료를 만들지'} 못했습니다: ${e instanceof Error ? e.message : String(e)}`)
      setProgress(null)
    } finally {
      if (run === runRef.current) setCalc(false)
    }
  }
  const dataChanged = !!built && built.data !== data
  const settingsChanged = !!built && built.sig !== planSig
  const stale = !built || dataChanged || settingsChanged

  const download = async () => {
    if (!plan) return
    setBusy('라이노 모듈 불러오는 중')
    setMsg(null)
    try {
      const { contourTo3dm } = await import('../export/contour3dm')
      const bytes = await contourTo3dm(plan, meta, model?.origin.elev ?? null, (x, f) => {
        setBusy(x)
        if (f !== undefined) setFrac(f)
      })
      downloadBlob(`${baseName}_콘타_1-${plan.scale}_${plan.thickness}mm.3dm`, new Blob([bytes as BlobPart], { type: 'application/octet-stream' }))
      onExported?.()
      setMsg({ kind: 'ok', text: `콘타 모형 라이노 파일을 내려받았습니다 — ${fmt(bytes.length / 1e6, 1)}MB (단위 mm).` })
    } catch (e) {
      setMsg({ kind: 'error', text: `만들지 못했습니다: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      setBusy(null)
      setFrac(null)
    }
  }

  const platePieces = plan?.pieces.filter((p) => p.kind === 'plate') ?? []
  const roadPieces = plan?.pieces.filter((p) => p.kind === 'road') ?? []
  const plateGroup = plan?.groups.find((g) => g.material === 'plate')
  const roadGroup = plan?.groups.find((g) => g.material === 'road')
  const hidden = platePieces.filter((p) => p.label.hidden).length

  return (
    <div className="workbench-body">
      <aside className="workbench-side">
        <div className={`gen-bar model-gen${stale && !calc ? ' dirty' : ''}`} role="status" aria-live="polite">
          <button type="button" className="btn primary" disabled={half === null || calc || !!busy} onClick={() => void generate()}>
            {calc ? '판 계산 중…' : '판 계산'}
          </button>
          {calc && (
            <button type="button" className="btn small" onClick={stop}>
              멈추기
            </button>
          )}
          <span className="small">
            {calc
              ? `${progress ?? '준비 중'}…`
              : half === null
                ? '모형 크기를 먼저 정하세요'
                : !built
                  ? "아직 판을 계산하지 않았습니다 — 설정을 고른 뒤 '판 계산'을 누르세요 (알아서 계산하지 않음)"
                  : stale
                    ? `${[dataChanged ? '자료' : '', settingsChanged ? '설정' : ''].filter(Boolean).join('·')}이 바뀌었습니다 — '판 계산'을 누르면 반영 (내려받기는 그다음)`
                    : <span className="muted">지금 설정으로 계산한 판입니다</span>}
          </span>
        </div>

        <section>
          <h3>축척</h3>
          <div className="segmented small" role="radiogroup" aria-label="축척">
            {SCALE_OPTIONS.map((v) => (
              <button key={v} type="button" role="radio" aria-checked={s.scale === v} className={s.scale === v ? 'on' : ''} onClick={() => set({ scale: v })}>
                1:{fmt(v)}
              </button>
            ))}
          </div>
          <NumField label="직접 1:" value={s.scale} min={50} max={10000} onCommit={(v) => set({ scale: Math.round(v) })} />
        </section>

        <section>
          <h3>판 두께 (우드락·폼보드)</h3>
          <div className="segmented small" role="radiogroup" aria-label="판 두께">
            {THICK_OPTIONS.map((v) => (
              <button key={v} type="button" role="radio" aria-checked={s.thickness === v} className={s.thickness === v ? 'on' : ''} onClick={() => set({ thickness: v })}>
                {v}mm
              </button>
            ))}
          </div>
          <NumField label="직접" value={s.thickness} min={0.5} max={20} step={0.5} suffix="mm" onCommit={(v) => set({ thickness: v })} />
          <p className="muted small">
            등고 간격 = 두께 × 축척 = <strong>{fmt((s.thickness * s.scale) / 1000, 2)}m</strong>
          </p>
        </section>

        <section>
          <h3>모형 크기 (가로·세로)</h3>
          {opts.length ? (
            <div className="segmented small wrap" role="radiogroup" aria-label="모형 크기">
              {opts.map((v) => (
                <button key={v} type="button" role="radio" aria-checked={size === v} className={size === v ? 'on' : ''} onClick={() => set({ sizeMm: v })}>
                  {v}mm
                </button>
              ))}
            </div>
          ) : (
            <p className="muted small">이 축척에서 대지가 들어가면서 수집 반경 안인 기본 크기가 없습니다 — 직접 넣거나 축척을 바꾸세요.</p>
          )}
          {minSize <= maxSize && <NumField label="직접" value={size ?? minSize} min={minSize} max={maxSize} suffix={`mm (${fmt(minSize)}~${fmt(maxSize)})`} onCommit={(v) => set({ sizeMm: Math.round(v) })} />}
          {half !== null && (
            <p className="muted small">
              실제 {realLabel(half * 2)} 정사각, 대지 중심이 가운데. {s.sizeMm === 0 ? '재료 판에 들어가는 가장 큰 크기로 골랐습니다.' : ''}
            </p>
          )}
        </section>

        <section>
          <h3>재료 판</h3>
          <div className="num-row">
            <NumField label="가로" value={s.sheetW} min={100} max={3000} suffix="mm" onCommit={(v) => set({ sheetW: Math.round(v) })} />
            <NumField label="세로" value={s.sheetH} min={100} max={3000} suffix="mm" onCommit={(v) => set({ sheetH: Math.round(v) })} />
          </div>
        </section>

        <section>
          <h3>도로</h3>
          <div className="segmented small" role="radiogroup" aria-label="도로 처리">
            {(['engrave', 'pieces', 'cutout'] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={s.roads === v} className={s.roads === v ? 'on' : ''} onClick={() => set({ roads: v })}>
                {ROAD_MODE_LABEL[v]}
              </button>
            ))}
          </div>
          <p className="muted small">{ROAD_MODE_NOTE[s.roads]}. 건물은 자리만 새김.</p>
        </section>

        {riverN > 0 && (
          <p className="muted small">
            하천 깊이 강조{modelDims?.riverDepth !== undefined ? ` ${modelDims.riverDepth}%` : ''}·물 밑 파기 등 하천 둘레 땅 모양은 '렌더링 모델' 탭의 어림 치수 → 하천·다리에서 고칩니다 (이 판에도 같이 들어감).
          </p>
        )}

        <section>
          <h3>만들어지는 것{stale && plan ? <span className="muted small"> (계산한 판 기준)</span> : null}</h3>
          {progress && <p className="muted small">{progress}…</p>}
          {!plan && !calc && !err && <p className="muted small">'판 계산'을 누르면 판 수·재료 판 수가 나옵니다.</p>}
          {err && <p className="notice error">{err}</p>}
          {plan && (
            <table className="workbench-stats">
              <tbody>
                <tr>
                  <td>판</td>
                  <td className="num">{fmt(plan.plates)}</td>
                  <td className="muted small">장 (땅 높이 차 {fmt(plan.hi - plan.lo, 1)}m)</td>
                </tr>
                <tr>
                  <td>판 조각</td>
                  <td className="num">{fmt(platePieces.length)}</td>
                  <td className="muted small">개{plan.removed ? ` (작은 섬·구멍 ${fmt(plan.removed)}곳 정리)` : ''}</td>
                </tr>
                {roadPieces.length > 0 && (
                  <tr>
                    <td>도로 조각</td>
                    <td className="num">{fmt(roadPieces.length)}</td>
                    <td className="muted small">개</td>
                  </tr>
                )}
                <tr>
                  <td>모형</td>
                  <td className="num">{fmt(plan.side)}</td>
                  <td className="muted small">
                    mm 정사각 × 높이 {fmt(plan.height, 1)}mm
                  </td>
                </tr>
                {plateGroup && (
                  <tr>
                    <td>판 재료</td>
                    <td className="num">{fmt(plateGroup.sheets.length)}</td>
                    <td className="muted small">
                      장 ({plan.sheetW}×{plan.sheetH}mm, 쓰는 비율 {Math.round(plateGroup.use * 100)}%)
                    </td>
                  </tr>
                )}
                {roadGroup && (
                  <tr>
                    <td>도로 재료</td>
                    <td className="num">{fmt(roadGroup.sheets.length)}</td>
                    <td className="muted small">장 ({roadGroup.thickness}mm)</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {plan && (
            <p className="muted small">
              판 번호는 아래에서부터 쌓는 순서({platePieces.length ? `${hidden}/${platePieces.length}개는 위 판에 가려지는 자리` : ''}). 계산 {fmt(plan.ms / 1000, 1)}초.
            </p>
          )}
          {plan?.warnings.map((w) => (
            <p key={w} className="notice error">
              {w}
            </p>
          ))}
        </section>

        <section className="workbench-actions">
          <button type="button" className="btn primary" disabled={!plan || stale || calc || !!busy} onClick={() => void download()}>
            {busy ? `만드는 중… ${busy}${frac !== null ? ` ${Math.round(frac * 100)}%` : ''}` : '라이노 .3dm 내려받기 (판 도면 + 조립 안내)'}
          </button>
          {stale && plan && !busy && <p className="muted small">설정·자료가 바뀌어 '판 계산'을 누른 뒤 받을 수 있습니다.</p>}
          {msg && <p className={`notice ${msg.kind === 'error' ? 'error' : 'ok'}`}>{msg.text}</p>}
          <p className="muted small">
            선 색: <span className="laser-swatch outer" /> 외곽 자르기(분홍) · <span className="laser-swatch inner" /> 구멍 자르기(빨강) · <span className="laser-swatch engrave" /> 새김(파랑). 단위 mm, 판마다 레이어.
          </p>
        </section>
      </aside>

      <main className="workbench-view">
        <div className="workbench-view-head">
          <div className="segmented small" role="tablist" aria-label="보기">
            {(
              [
                ['3d', '3D 조립 모습'],
                ['sheets', '레이저 판 도면'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
                {l}
              </button>
            ))}
          </div>
          {view === '3d' && <span className="muted small">끌어서 돌리기 · 휠로 확대 · 판 높이는 실제 등고 간격</span>}
        </div>
        {!plan ? (
          <div className="model-preview-empty muted">{err ? '계산하지 못했습니다' : calc ? `${progress ?? '준비 중'}…` : "'판 계산'을 누르면 여기에 조립 모습·판 도면이 보입니다"}</div>
        ) : view === '3d' ? (
          <Suspense fallback={<p className="model-preview-note">3D 미리보기 불러오는 중…</p>}>
            <ModelPreview plan={plan} />
          </Suspense>
        ) : (
          <ContourSheets plan={plan} />
        )}
      </main>
    </div>
  )
}

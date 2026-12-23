// 15-A 모형 작업대 (2026-11-12 사용자 결정) = ⑩ 3D 모형 화면. 결과물 두 가지 — 렌더링 모델(실제 크기 .3dm) · 콘타 모형(15-B, ContourBench).
// 범위를 고르면 모형을 만들어 돌려 볼 수 있는 3D로 보여 주고, 물체 수·예상 파일 크기·너무 크면 경고, 그다음 내려받기.
// 2026-12-22 화면 정리: 단계 공통 틀(StepPage)에 — 모형 생성·받기는 위 작업 막대, 범위·디테일 단계는 왼쪽 칸, 나머지 설정은 옆 판('모형 설정').
// 3D 미리보기는 모형을 만들었을 때만 불러온다.

import { X } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { DiagramData } from '../diagrams/data'
import type { AerialTex } from '../export/aerialTexture'
import { buildModelFor, modelStats } from '../export/modelBuild'
import { filterModel, itemCounts, itemsOfLevel, LEVELS, upgradeItems } from '../export/modelItems'
import { isCancelled, previewSpecInWorker } from '../export/modelJob'
import type { PreviewSpec } from '../export/previewMesh'
import { LAYER_MAT, materialSet, RENDER_HELP, texturesOf, type MaterialStyle, type MatId } from '../export/renderMaterials'
import type { SiteModel } from '../export/siteModel'
import { siteModelToDxf } from '../export/toDxf'
import { groundCell, QUALITIES, qualityLabel, qualityNote, qualityOf, type Quality } from '../export/modelQuality'
import { changedContour, changedDimLabels, changedRender } from '../model/modelSettingsDiff'
import { downloadBlob } from '../model/project'
import type { ContourSettings, RenderLevel, RenderModelSettings } from '../model/types'
import { contourSettingsOf } from '../export/contourJob'
import { envelopeForModel, type LawCtx } from '../law/envelopeData'
import ContourBench from './ContourBench'
import { ContourMoreSettings, RenderSettings } from './ModelSettings'
import RangeSlider, { fmtDist } from './RangeSlider'
import StepPage, { OpenSide, SideGroup, type SideView, type StepPageProps } from './StepPage'

const ModelPreview = lazy(() => import('./ModelPreview'))

interface Props {
  /** 단계 틀에 그대로 넘길 것 (번호·제목·설명·보는 안·안내) */
  page: Pick<StepPageProps, 'num' | 'title' | 'help' | 'aside' | 'notices'>
  /** '모형 설정' 옆에 둘 판 (설계안·자료) */
  views: SideView[]
  data: DiagramData
  /** 파일 이름 앞부분 */
  baseName: string
  meta: { title: string; address: string; collected: string }
  /** 범위 (반경 = 정사각 반쪽, m): 대지가 다 들어가는 값 ~ 조사 반경 */
  halfRange: { min: number; max: number }
  initialHalf: number
  /** 내려받았을 때 (단계 완료 표시) */
  onExported?: () => void
  /** 콘타 모형 설정 (프로젝트에 저장) */
  contour?: ContourSettings
  onContour: (s: ContourSettings) => void
  /** 렌더링 모델 단계·항목 (프로젝트에 저장) */
  render?: RenderModelSettings
  onRender?: (s: RenderModelSettings) => void
  /** 브이월드 키 (지형에 항공사진 입히기) */
  vworldKey?: string
  /** 어림 치수 (기본값과 다른 것만, 프로젝트에 저장) */
  modelDims?: Partial<Record<string, number>>
  onModelDims: (d: Partial<Record<string, number>>) => void
  /** ⑪ 법규 검토 입력 (2026-11-21 묶음 E6): 정했으면 '법규_가능영역' 레이어 */
  law?: LawCtx | null
}

type Tab = 'render' | 'contour'

/** 파일 이름: 반경 (2026-11-18: 조사 반경과 같은 말로) */
const radiusLabel = (h: number) => `반경${fmtDist(h)}`
const H_TICKS = [150, 300, 500, 1000, 2000, 3000]
const fmt = (n: number, d = 0) => n.toLocaleString('ko-KR', { maximumFractionDigits: d })

export default function ModelWorkbench({ page, views, data, baseName, meta, halfRange, initialHalf, onExported, contour, onContour, render, onRender, vworldKey = '', modelDims, onModelDims, law = null }: Props) {
  const [tab, setTab] = useState<Tab>('render')
  const [contourOpened, setContourOpened] = useState(false)
  useEffect(() => {
    if (tab === 'contour') setContourOpened(true)
  }, [tab])
  /** 콘타 탭의 할 일·단추가 들어갈 작업 막대 자리 */
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null)
  const [half, setHalf] = useState(initialHalf)
  // 조사 반경이 바뀌어 범위 밖이 되면 범위 안으로
  useEffect(() => {
    if (half > halfRange.max || half < halfRange.min) setHalf(Math.min(halfRange.max, Math.max(halfRange.min, half)))
  }, [half, halfRange.min, halfRange.max])
  const [model, setModel] = useState<SiteModel | null>(null)
  const [building, setBuilding] = useState(false)
  // 모형 생성 진행 (2026-12-12 화면 멈춤 줄이기: 계산은 일꾼에서 — 그동안 단계·지난 시간과 멈추기 단추)
  const [stage, setStage] = useState<string | null>(null)
  const [genAt, setGenAt] = useState<number | null>(null)
  /** 지금 돌고 있는 모형 계산 (멈추기·화면을 떠나면 닫음) */
  const genRef = useRef<AbortController | null>(null)
  const [showPreview, setShowPreview] = useState(true)
  const [previewInfo, setPreviewInfo] = useState<{ triangles: number; ms: number } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // 진행도 (2026-11-16 사용자 요청: 내려받기 중 멈춘 건지 진행 중인지 모르겠음): 0~1, 모르면 null
  const [frac, setFrac] = useState<number | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [, setNow] = useState(0)
  // 3D 미리보기 장면 자료 (일꾼에서 만듦): 어느 모형으로 만들었는지 + 만드는 데 걸린 시간
  const [spec, setSpec] = useState<{ m: SiteModel; s: PreviewSpec; ms: number } | null>(null)
  const [specBusy, setSpecBusy] = useState(false)
  const [previewStopped, setPreviewStopped] = useState(false)
  const [previewErr, setPreviewErr] = useState<string | null>(null)
  const specRef = useRef<AbortController | null>(null)
  const ticking = !!busy || building || specBusy
  useEffect(() => {
    if (!ticking) return
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [ticking])
  const begin = (label: string) => {
    setBusy(label)
    setFrac(0)
    setStartedAt(Date.now())
  }
  const finish = () => {
    setBusy(null)
    setFrac(null)
    setStartedAt(null)
  }
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  // 15-C 단계·항목: 끈 항목을 비운 모형으로 물체 수·미리보기·내려받기
  const [rs, setRs] = useState<RenderModelSettings>(() => (render ? upgradeItems(render) : { level: 'detail', items: itemsOfLevel('detail'), itemsVer: 2 }))
  useEffect(() => {
    if (render) setRs(upgradeItems(render))
  }, [render])
  const setRender = (next: RenderModelSettings) => {
    setRs(next)
    onRender?.(next)
  }
  const itemsKey = [...rs.items].sort().join(',')
  const custom = itemsKey !== [...itemsOfLevel(rs.level)].sort().join(',')

  // 모형 생성 (2026-12-03 사용자 요청: 도판처럼): 범위·디테일 항목·어림 치수를 바꿔도 바로 다시 만들지 않고, '모형 생성'을 눌러야 만듦.
  // 화면에 들어가도 알아서 만들지 않음. 설정은 고르는 대로 저장되고, 만든 모형과 다르면 위 막대에 '바뀜' 표시.
  // 재질·항공사진은 내려받을 때만 쓰여 생성과 상관없음.
  const dimsKey = JSON.stringify(modelDims ?? {})
  const lawKey = JSON.stringify(law)
  const quality = qualityOf(rs)
  /** 수치지도·실측이 있으면 땅을 잘게 나눌 수 있음 (없으면 공개 지형 10m 그대로) */
  const fine = !!(data.ngii || data.survey)
  const baseSig = `${half}|${dimsKey}|${lawKey}|${rs.siteFlat ? 'flat' : ''}|${Object.values(quality).join('·')}`
  /** 만든 모형이 어떤 자료·설정으로 만들어졌는지 (항목만 바뀌면 다시 만들지 않고 거르기만) */
  const [built, setBuilt] = useState<{ data: DiagramData; base: string; items: string[]; itemsKey: string; half: number; level: RenderLevel; quality: Quality } | null>(null)
  const buildRun = useRef(0)
  useEffect(
    () => () => {
      // 화면을 떠나면 하던 계산은 그만둠 (2026-12-12 사용자 결정)
      buildRun.current++
      genRef.current?.abort()
      specRef.current?.abort()
    },
    [],
  )
  const generate = async () => {
    if (building || busy) return
    const run = ++buildRun.current
    const next = { data, base: baseSig, items: [...rs.items], itemsKey, half, level: rs.level, quality }
    setMsg(null)
    setPreviewStopped(false)
    if (model && built && built.data === data && built.base === baseSig) {
      setBuilt(next)
      return
    }
    const ac = new AbortController()
    genRef.current = ac
    setBuilding(true)
    setGenAt(Date.now())
    setStage(law ? '법규 가능 영역' : '지형 격자 준비')
    try {
      // ⑪ 건축 가능 영역 (못 그려도 모형은 그대로)
      const envelope = law ? await envelopeForModel(data, law).catch(() => null) : null
      const m = await buildModelFor(data, half, { dims: modelDims, siteFlat: !!rs.siteFlat, quality, envelope, signal: ac.signal, sizes: true, onStep: (s) => run === buildRun.current && setStage(s) })
      if (run !== buildRun.current) return
      setModel(m)
      setBuilt(next)
      setPreviewInfo(null)
    } catch (e) {
      if (run !== buildRun.current) return
      if (isCancelled(e)) setMsg({ kind: 'ok', text: '모형 생성을 멈췄습니다 — 전에 만든 모형은 그대로입니다.' })
      else setMsg({ kind: 'error', text: `모형을 만들지 못했습니다: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      if (run === buildRun.current) {
        setBuilding(false)
        setStage(null)
        if (genRef.current === ac) genRef.current = null
      }
    }
  }
  /** 멈추기: 모형 계산·미리보기 만들기를 그만둠 (전에 만든 모형·미리보기는 그대로) */
  const stop = () => {
    genRef.current?.abort()
    if (specRef.current) {
      specRef.current.abort()
      setPreviewStopped(true)
    }
  }
  const dataChanged = !!built && built.data !== data
  const settingsChanged = !!built && (built.base !== baseSig || built.itemsKey !== itemsKey)
  const stale = !built || dataChanged || settingsChanged

  const counts = useMemo(() => (model ? itemCounts(model) : null), [model])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (model && built ? filterModel(model, built.items) : null), [model, built?.itemsKey])
  // 미리보기는 항목을 연달아 끄고 켤 때 매번 다시 그리지 않게 조금 기다렸다가
  const [previewModel, setPreviewModel] = useState<SiteModel | null>(null)
  useEffect(() => {
    if (!shown) {
      setPreviewModel(null)
      return
    }
    const t = window.setTimeout(() => setPreviewModel(shown), previewModel ? 400 : 0)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown])
  // 미리보기 장면 자료는 일꾼에서 (2026-12-12 — 반경 1.5km에서 화면이 2초 넘게 굳었음). 새 자료가 올 때까지 앞 미리보기를 그대로 보여 줌
  useEffect(() => {
    if (!previewModel) {
      setSpec(null)
      return
    }
    if (!showPreview || previewStopped || spec?.m === previewModel) return
    const ac = new AbortController()
    specRef.current = ac
    setSpecBusy(true)
    setPreviewErr(null)
    const t0 = performance.now()
    previewSpecInWorker(previewModel, ac.signal)
      .then((s) => {
        if (!ac.signal.aborted) setSpec({ m: previewModel, s, ms: performance.now() - t0 })
      })
      .catch((e) => {
        if (!isCancelled(e)) setPreviewErr(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (specRef.current === ac) {
          specRef.current = null
          setSpecBusy(false)
        }
      })
    return () => ac.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewModel, showPreview, previewStopped])
  const stats = useMemo(() => (shown ? modelStats(shown, rs.material ?? 'tex') : null), [shown, rs.material])
  // 파일 이름은 만든 모형 기준
  const bHalf = built?.half ?? half
  const bLevel = built?.level ?? rs.level
  const bCustom = built ? built.itemsKey !== [...itemsOfLevel(bLevel)].sort().join(',') : custom
  const levelLabel = LEVELS.find((l) => l.id === bLevel)?.label ?? ''
  // 품질을 올렸으면 파일 이름에 (부분마다 다르면 '품질고침')
  const bq = [...new Set(Object.values(built?.quality ?? quality))]
  const qLabel = bq.length > 1 ? '_품질고침' : bq[0] === 'normal' ? '' : `_품질${qualityLabel(bq[0])}`
  const name = `${baseName}_3D_${radiusLabel(bHalf)}_${levelLabel}${bCustom ? '_고침' : ''}${qLabel}`

  // 렌더 재질 (2026-11-16): 방식은 학생이 고름, 항공사진은 키가 있을 때만
  const material: MaterialStyle = rs.material ?? 'tex'
  const hasKey = !!vworldKey.trim()
  const aerialOn = !!rs.aerial && hasKey && material !== 'none'
  const withTextures = material === 'tex' || aerialOn
  // 같은 범위면 항공사진을 한 번만 받음 (.3dm과 ZIP이 같이 씀)
  const aerialRef = useRef<{ sig: string; tex: AerialTex | null } | null>(null)
  const getAerial = async (m: SiteModel): Promise<AerialTex | null> => {
    if (!aerialOn) return null
    const sig = `${m.origin.x5179.toFixed(1)},${m.origin.y5179.toFixed(1)},${m.half}`
    if (aerialRef.current?.sig === sig && aerialRef.current.tex) return aerialRef.current.tex
    setBusy('항공사진 타일 받는 중')
    const { aerialForModel } = await import('../export/aerialTexture')
    // 항공사진은 전체의 앞 20%
    const tex = await aerialForModel(m, vworldKey, (s) => {
      setBusy(s)
      const t = /(\d+)\/(\d+)/.exec(s)
      if (t) setFrac((0.2 * Number(t[1])) / Number(t[2]))
    })
    aerialRef.current = { sig, tex }
    return tex
  }

  const download3dm = async () => {
    if (!shown) return
    begin('라이노 모듈 불러오는 중')
    setMsg(null)
    try {
      const t0 = performance.now()
      const aerial = await getAerial(shown)
      // 2026-11-17: 일꾼(Web Worker)에서 만들어 파일 쓰는 동안에도 화면이 멈추지 않음
      const { siteModelTo3dmInWorker } = await import('../export/model3dmJob')
      const base = aerialOn ? 0.2 : 0
      const bytes = await siteModelTo3dmInWorker(
        shown,
        meta,
        (s, f) => {
          setBusy(s)
          if (f !== undefined) setFrac(base + (1 - base) * f)
        },
        { materials: material, aerial },
      )
      setFrac(1)
      downloadBlob(`${name}.3dm`, new Blob([bytes as BlobPart], { type: 'application/octet-stream' }))
      onExported?.()
      const miss = aerialOn && !aerial ? ' 항공사진은 받지 못해 땅 재질로 넣었습니다(키·연결 확인).' : ''
      setMsg({ kind: miss ? 'error' : 'ok', text: `라이노 파일을 내려받았습니다 — ${fmt(bytes.length / 1e6, 1)}MB, 만드는 데 ${fmt((performance.now() - t0) / 1000, 1)}초.${miss}` })
    } catch (e) {
      setMsg({ kind: 'error', text: `만들지 못했습니다: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      finish()
    }
  }
  /** 무늬 이미지만 따로 (D5에서 .3dm을 바로 불러와 무늬가 안 보일 때 .3dm 옆에 풀기) */
  const downloadTextures = async () => {
    if (!shown) return
    begin('재질 무늬 그리는 중')
    setFrac(null)
    setMsg(null)
    try {
      const aerial = await getAerial(shown)
      const [{ textureJpeg, TEX_FILE }, { zipSync, strToU8 }] = await Promise.all([import('../export/textures'), import('fflate')])
      const set = materialSet(material)
      const files: Record<string, Uint8Array> = {}
      if (set) for (const t of texturesOf(set, [...(Object.values(LAYER_MAT) as MatId[]), 'stone'])) files[TEX_FILE[t]] = await textureJpeg(t)
      if (aerial) files[aerial.file] = aerial.bytes
      const readme = [
        '대지해석 에이전트 — 렌더 재질 무늬 이미지',
        '',
        '이 이미지들은 .3dm 파일 안에도 들어 있습니다. 라이노는 열 때 알아서 꺼내 씁니다.',
        '렌더러에서 무늬가 안 보이면 이 ZIP을 .3dm 파일과 같은 폴더에 푸세요 (라이노는 모형 폴더에서 같은 이름의 이미지를 찾습니다).',
        '',
        ...RENDER_HELP.map(([k, v]) => `[${k}] ${v}`),
        '',
        '무늬(SA_asphalt 등)는 앱이 그린 이미지입니다. SA_aerial.jpg는 브이월드 위성영상(국토교통부)입니다 — 쓸 때 출처를 밝히세요.',
      ].join('\r\n')
      files['읽어보기.txt'] = strToU8(readme)
      const zip = zipSync(files, { level: 0 })
      downloadBlob(`${name}_재질무늬.zip`, new Blob([zip as BlobPart], { type: 'application/zip' }))
      setMsg({ kind: 'ok', text: `무늬 이미지 ${Object.keys(files).length - 1}장을 ZIP으로 내려받았습니다 — .3dm과 같은 폴더에 푸세요.` })
    } catch (e) {
      setMsg({ kind: 'error', text: `무늬 이미지를 만들지 못했습니다: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      finish()
    }
  }
  const downloadDxf = () => {
    if (!shown) return
    downloadBlob(`${baseName}_평면_${radiusLabel(bHalf)}.dxf`, new Blob([siteModelToDxf(shown, meta)], { type: 'application/dxf' }))
    onExported?.()
    setMsg({ kind: 'ok', text: 'DXF(평면 밑그림)를 내려받았습니다.' })
  }

  const canGet = !!shown && !stale && !building && !busy
  const seconds = (from: number | null) => (from === null ? '' : ` · ${Math.floor((Date.now() - from) / 1000)}초 지남`)
  const levelNote = LEVELS.find((l) => l.id === rs.level)?.note

  // ───────── 옆 판: 모형 설정 (보는 탭에 맞춰) ─────────
  const contourNow = contourSettingsOf(contour)
  const dimLabels = changedDimLabels(modelDims, tab === 'contour' ? 'river' : undefined)
  const setDims = (d: Partial<Record<string, number>>) => onModelDims(d)
  const changedList = Object.values(tab === 'render' ? changedRender(rs, hasKey) : changedContour(contourNow))
    .flat()
    .concat(dimLabels)
  const settingsView: SideView = {
    id: 'settings',
    label: '모형 설정',
    title: tab === 'render' ? '모형 설정 — 렌더링 모델' : '모형 설정 — 콘타 모형',
    badge: changedList.length || null,
    changed: true,
    tip: changedList.length ? `바꾼 것: ${changedList.join(', ')}` : tab === 'render' ? '내 대지 · 항목 켜고 끄기 · 부분별 면 품질 · 렌더 재질 · 어림 치수' : '재료 판 크기 · 도로 표현 · 어림 치수',
    body: () =>
      tab === 'render' ? (
        <RenderSettings key="render" rs={rs} onChange={setRender} counts={counts} hasKey={hasKey} half={half} fine={fine} disabled={!!busy} onTextures={canGet && withTextures ? () => void downloadTextures() : null} dims={modelDims} onDims={setDims} />
      ) : (
        <ContourMoreSettings key="contour" s={contourNow} onChange={onContour} dims={modelDims} onDims={setDims} />
      ),
  }

  return (
    <StepPage
      {...page}
      className="model-step"
      barDirty={tab === 'render' && !!built && stale && !building}
      bar={
        <>
          <div className="segmented small model-tabs" role="tablist" aria-label="결과물">
            {(
              [
                ['render', '렌더링 모델'],
                ['contour', '콘타 모형'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" role="tab" aria-selected={tab === v} className={tab === v ? 'on' : ''} onClick={() => setTab(v)}>
                {l}
              </button>
            ))}
          </div>
          {tab === 'contour' ? (
            <div className="model-bar-slot" ref={setBarSlot} />
          ) : (
            <>
              <span className="model-bar-say small" role="status" aria-live="polite">
                {building ? (
                  <>
                    {stage ?? '모형 만드는 중'}
                    <span className="muted">
                      {seconds(genAt)}
                      {half > 1000 ? ' (반경이 넓어 몇십 초 걸릴 수 있음)' : ''}
                    </span>
                  </>
                ) : specBusy ? (
                  '3D 미리보기 만드는 중'
                ) : !built ? (
                  "범위를 고르고 '모형 생성'을 누르세요"
                ) : stale ? (
                  `${[dataChanged ? '자료' : '', settingsChanged ? '설정' : ''].filter(Boolean).join('·')}${settingsChanged ? '이' : '가'} 바뀌어 '모형 생성'을 다시 눌러야 합니다`
                ) : (
                  <span className="muted">지금 설정으로 만든 모형입니다</span>
                )}
              </span>
              <div className="model-bar-acts">
                {(building || specBusy) && (
                  <button type="button" className="btn small" onClick={stop}>
                    멈추기
                  </button>
                )}
                <button type="button" className={`btn small${canGet ? '' : ' primary'}`} disabled={building || !!busy} onClick={() => void generate()}>
                  {building ? '모형 만드는 중…' : '모형 생성'}
                </button>
                <button type="button" className={`btn small${canGet ? ' primary' : ''}`} disabled={!canGet} onClick={() => void download3dm()}>
                  {busy ? `만드는 중…${frac !== null ? ` ${Math.round(frac * 100)}%` : ''}` : '라이노 .3dm 받기'}
                </button>
                <button type="button" className="btn small" disabled={!canGet} title="평면 밑그림 (AutoCAD R12)" onClick={downloadDxf}>
                  DXF 받기
                </button>
              </div>
            </>
          )}
        </>
      }
      views={[settingsView, ...views]}
    >
      {tab === 'render' && busy && (
        <div className="export-progress" role="status" aria-live="polite">
          <div className={`export-bar${frac === null ? ' indeterminate' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={frac === null ? undefined : Math.round(frac * 100)}>
            <span style={frac === null ? undefined : { width: `${Math.max(2, Math.round(frac * 100))}%` }} />
          </div>
          <p className="small">
            {busy}
            {frac !== null && <strong> · {Math.round(frac * 100)}%</strong>}
            <span className="muted">{seconds(startedAt)} — 넓거나 '자세히'면 1분 넘게 걸릴 수 있고, 마지막 '파일 쓰는 중'은 퍼센트가 한동안 그대로입니다.</span>
          </p>
        </div>
      )}
      {tab === 'render' && msg && (
        <div className={`notice row-notice ${msg.kind === 'error' ? 'error' : 'ok'}`} role={msg.kind === 'error' ? 'alert' : 'status'}>
          <span>{msg.text}</span>
          <button type="button" className="btn ghost small icon-only" aria-label="안내 닫기" onClick={() => setMsg(null)}>
            <X aria-hidden="true" />
          </button>
        </div>
      )}

      {tab === 'render' && (
        <div className="workbench">
          <section className="workbench-side" aria-label="모형 범위">
            <div>
              <h3>범위</h3>
              <RangeSlider
                label="반경"
                value={half}
                min={halfRange.min}
                max={halfRange.max}
                step={50}
                ticks={H_TICKS}
                format={fmtDist}
                sub={(h) => `가로·세로 ${fmtDist(2 * h)}`}
                disabled={!!busy || building}
                onCommit={setHalf}
              />
              {half > 1000 && (
                <p className="notice error small">
                  반경 1km를 넘으면 모형이 커서(넓이 {Math.round((half / 1000) ** 2 * 10) / 10}배) 만들기·미리보기가 느리고 라이노 파일이 수백 MB가 될 수 있습니다. 지형은 {fine ? groundCell(half, quality.ground) : 10}m 칸으로 넣습니다 — 디테일 단계나 면 품질을 낮추거나 재질을 '재질 없음'으로 받으면 가볍습니다.
                </p>
              )}
            </div>

            <div>
              <h3>디테일 단계</h3>
              <div className="segmented small" role="radiogroup" aria-label="디테일 단계">
                {LEVELS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    role="radio"
                    aria-checked={rs.level === l.id}
                    className={rs.level === l.id ? 'on' : ''}
                    disabled={!!busy}
                    onClick={() => setRender({ ...rs, level: l.id as RenderLevel, items: itemsOfLevel(l.id) })}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              <p className="muted small">
                {levelNote} <OpenSide id="settings">{custom ? '켜고 끈 항목 있음' : '항목 고르기'}</OpenSide>
              </p>
            </div>

            <div>
              <h3>면 품질</h3>
              <div className="segmented small" role="radiogroup" aria-label="면 품질">
                {QUALITIES.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    role="radio"
                    aria-checked={(rs.quality ?? 'normal') === q.id}
                    className={(rs.quality ?? 'normal') === q.id ? 'on' : ''}
                    disabled={!!busy}
                    onClick={() => setRender({ ...rs, quality: q.id, qualityBy: undefined })}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
              <p className="muted small">
                땅 {qualityNote('ground', quality.ground, half, fine)} · 도로 {qualityNote('road', quality.road, half, fine)} <OpenSide id="settings">{rs.qualityBy ? '부분별로 고른 것 있음' : '부분별로 고르기'}</OpenSide>
              </p>
            </div>

            <div>
              <h3>파일 크기{stale && stats ? <span className="muted small"> (만든 모형 기준)</span> : null}</h3>
              {!stats && <p className="muted small">{building ? '모형 만드는 중…' : "'모형 생성'을 누르면 물체 수·예상 파일 크기가 나옵니다."}</p>}
              {stats && (
                <>
                  <p className="small">
                    예상 파일 약 <strong>{fmt(stats.mb, stats.mb < 10 ? 1 : 0)}MB</strong>
                    {material === 'tex' ? ' + 무늬 이미지 약 1MB' : ''}
                    {aerialOn ? ' + 항공사진 약 1~4MB' : ''}
                    <br />
                    라이노 물체 약 <strong>{fmt(stats.objects)}</strong>개
                  </p>
                  {stats.warn && <p className="notice error small">{stats.warn}</p>}
                  <SideGroup id="model:stats" title="들어가는 것" note={`${fmt(stats.rows.length)}가지`}>
                    {() => (
                      <>
                        <table className="workbench-stats">
                          <tbody>
                            {stats.rows.map((r) => (
                              <tr key={r.label}>
                                <td>{r.label}</td>
                                <td className="num">{fmt(r.n)}</td>
                                <td className="muted small">{r.unit}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {previewInfo && (
                          <p className="muted small">
                            미리보기 삼각형 {fmt(previewInfo.triangles)}개 ({fmt(previewInfo.ms / 1000, 1)}초)
                          </p>
                        )}
                        <p className="muted small">
                          레이어·재질·DXF 설명은 <OpenSide id="help">파일에 든 것</OpenSide>
                        </p>
                      </>
                    )}
                  </SideGroup>
                </>
              )}
            </div>
          </section>

          <section className="workbench-view" aria-label="3D 미리보기">
            <div className="workbench-view-head">
              <label className="check-row small">
                <input type="checkbox" checked={showPreview} onChange={(e) => setShowPreview(e.target.checked)} />
                3D 미리보기
              </label>
              <span className="muted small">{specBusy && spec ? '바뀐 미리보기 만드는 중…' : '끌어서 돌리기 · 휠로 확대 · 오른쪽 끌기로 옮기기'}</span>
            </div>
            {showPreview && spec && previewModel ? (
              <Suspense fallback={<p className="model-preview-empty muted">3D 미리보기 불러오는 중…</p>}>
                <ModelPreview spec={spec.s} onReady={(i) => setPreviewInfo({ triangles: i.triangles, ms: i.ms + spec.ms })} />
              </Suspense>
            ) : (
              <div className="model-preview-empty muted">
                {building ? (
                  '모형 만드는 중…'
                ) : !showPreview ? (
                  '미리보기를 끈 상태'
                ) : specBusy ? (
                  '3D 미리보기 만드는 중…'
                ) : previewErr ? (
                  <span className="error">미리보기를 만들지 못했습니다: {previewErr}</span>
                ) : previewStopped && previewModel ? (
                  <>
                    미리보기를 멈췄습니다{' '}
                    <button type="button" className="btn small" onClick={() => setPreviewStopped(false)}>
                      미리보기 만들기
                    </button>
                  </>
                ) : (
                  "'모형 생성'을 누르면 여기에 3D로 보입니다"
                )}
              </div>
            )}
          </section>
        </div>
      )}
      {/* 콘타 탭은 한 번 열면 계속 붙여 둠 — 탭을 오가도 계산한 판이 남게 (2026-12-03 판 계산 버튼) */}
      {contourOpened && (
        <div className="contour-keep" hidden={tab !== 'contour'}>
          <ContourBench data={data} baseName={baseName} meta={meta} settings={contour} onSettings={onContour} onExported={onExported} modelDims={modelDims} barSlot={tab === 'contour' ? barSlot : null} />
        </div>
      )}
    </StepPage>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import MapView, { type MapFit } from '../components/MapView'
import MapToolbar from '../components/MapToolbar'
import { DensityLegend, FloorLegend, OverlayLegend, SunLegend } from '../components/Legends'
import { buildOverlays, type OverlayId } from '../components/overlays'
import { analyzeTerrain, contourLonLatLines } from '../lib/terrainSite'
import SiteLinks from '../components/SiteLinks'
import StepPage, { OpenSide, SideGroup, type SideView } from '../components/StepPage'
import { areaM2, centerOf, radiusCircle, siteBoundary } from '../lib/geo'
import { sunPathFeatures } from '../lib/sun'
import { applyCollection } from '../model/applyCollection'
import { applyEnv } from '../model/applyEnv'
import { nextTask, prepareCollection } from '../model/prepareCollection'
import { diagramDataOf } from '../diagrams/dataCache'
import { hasNgii, refreshNgiiFacts } from '../model/applyNgii'
import { saveVersion } from '../model/db'
import NgiiUpload, { type NgiiStatus } from '../components/NgiiUpload'
import SourcePicker, { canPickSource } from '../components/SourcePicker'
import { regrantFolder, useLocalData } from '../lib/localData'
import { sameScope, storedCategories, wouldLose } from '../model/keepCollected'
import { siteKey } from '../model/project'
import type { Project } from '../model/types'
import { ALL_CATEGORIES, DATA_CATEGORIES, type DataCategory, type KeyNeed } from '../sources/categories'
import { collectSiteData, type CollectProgress } from '../sources/collect'
import { computeEnv } from '../sources/env'
import type { ApiKeys } from '../sources/keys'
import { effectiveDomain, type BaseMap, type GeoFeature, type VWorldConfig } from '../sources/vworld'
import { footprintsOf } from '../lib/bareTerrain'
import { dedupeBuildings } from '../lib/dupBuildings'
import { terrainSourceLabel } from '../lib/terrain'

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
  config: VWorldConfig
  keys: ApiKeys
  baseMap: BaseMap
  onBaseMap: (b: BaseMap) => void
  onGoSite: () => void
  onGoQuestion: () => void
  onOpenSettings: () => void
  onNext: () => void
}

const STATE_LABEL: Record<CollectProgress['state'], string> = {
  pending: '대기',
  running: '수집 중',
  ok: '완료',
  empty: '해당 없음',
  error: '오류',
}

const GROUP_ORDER = ['행정', '규제', '토지', '건물', '교통', '시설', '인구·사업체', '재해·하천', '공공·교육', '상권', '대중교통·기후', '주변 시설', '환경 계산']

const KEY_LABEL: Record<KeyNeed, string> = { vworld: '브이월드', sgis: 'SGIS', dataGoKr: '공공데이터포털', kakao: '카카오', its: '국가교통정보센터', none: '' }

function fmt(n: number): string {
  return Math.round(n).toLocaleString('ko-KR')
}

export default function DataStep(props: Props) {
  const { project, update, config, keys, baseMap, onBaseMap, onGoSite, onGoQuestion, onOpenSettings, onNext } = props
  /** 수집이 끝났을 때의 최신 프로젝트 (수집하는 동안 다른 것을 고쳤을 수 있음) */
  const projectRef = useRef(project)
  projectRef.current = project
  const site = project.site
  const [wms, setWms] = useState<string[]>([])
  const [showBuildings, setShowBuildings] = useState(true)
  const [showRoads, setShowRoads] = useState(false)
  const [showStats, setShowStats] = useState(false)
  const [showSun, setShowSun] = useState(false)
  const [progress, setProgress] = useState<CollectProgress[] | null>(null)
  const [running, setRunning] = useState(false)
  // 수집 진행도 (2026-11-18 사용자 요청: 멈춘 건지 진행 중인지 모르겠음): 시작 시각·단계, 0.5초마다 지난 시간 다시 그림
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [phase, setPhase] = useState<'collect' | 'apply' | 'env'>('collect')
  const [, setNow] = useState(0)
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [running])
  const [error, setError] = useState<string | null>(null)
  const [fit, setFit] = useState<MapFit | null>(null)
  const [shown, setShown] = useState<OverlayId[]>([])
  const [info, setInfo] = useState<{ name: string; sub: string } | null>(null)
  const [showContours, setShowContours] = useState(false)
  const [contours, setContours] = useState<{ key: string; prints: object; features: GeoFeature[]; note: string } | null>(null)
  const [contourBusy, setContourBusy] = useState(false)
  /** 판에 숨은 '정밀 자료'가 하는 일 (자료 폴더에서 스스로 넣기 등) */
  const [ngii, setNgii] = useState<NgiiStatus>({ busy: null, msg: null, todo: null })
  const folder = useLocalData()

  const boundary = useMemo(() => siteBoundary(site), [site])
  const center = useMemo(() => (boundary ? centerOf(boundary) : null), [boundary])
  const radius = useMemo(() => (center ? radiusCircle(center, site.radiusM) : null), [center, site.radiusM])
  const sun = useMemo<GeoFeature[]>(
    () => (showSun && center ? (sunPathFeatures(center[0], center[1], Math.min(site.radiusM * 0.6, 220)) as GeoFeature[]) : []),
    [showSun, center, site.radiusM],
  )
  const rawBuildings = project.collected.LT_C_BLDGINFO?.features
  const buildings = useMemo(() => dedupeBuildings(rawBuildings ?? []).keep as GeoFeature[], [rawBuildings])
  const footprints = footprintsOf(project.collected.LT_C_BLDGINFO, project.collected.LT_C_SPBD)
  const roads = (project.collected.LT_L_MOCTLINK?.features ?? []) as GeoFeature[]
  const statsAreas = (project.collected['sgis:statsarea']?.features ?? []) as GeoFeature[]
  const statsYear = statsAreas[0]?.properties?.year as number | undefined
  // collected는 프로젝트를 고쳐도 같은 객체로 유지되므로(useProject) 다시 수집할 때만 새로 만든다
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const overlays = useMemo(() => buildOverlays(project), [project.collected])
  const visible = useMemo(() => overlays.filter((o) => shown.includes(o.id) && o.count > 0), [overlays, shown])
  const overlayAreas = useMemo(() => visible.flatMap((o) => o.areas), [visible])
  const overlayPoints = useMemo(() => visible.flatMap((o) => o.points), [visible])
  const toggleOverlay = (id: OverlayId) => setShown((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))

  // 등고선: 켤 때 지형 격자를 받아 그린다 (대지·반경이 바뀌면 다시)
  const contourKey = center ? `${center[0].toFixed(6)},${center[1].toFixed(6)},${site.radiusM}` : ''
  useEffect(() => {
    if (!showContours || !boundary || !center || (contours?.key === contourKey && contours.prints === footprints)) return
    let alive = true
    setContourBusy(true)
    void analyzeTerrain(center, boundary, site.radiusM, null, footprints)
      .then((t) => {
        if (!alive) return
        if (!t) {
          setContours({ key: contourKey, prints: footprints, features: [], note: '지형 자료를 받지 못했습니다' })
          return
        }
        const lines = contourLonLatLines(t)
        setContours({
          key: contourKey,
          prints: footprints,
          features: lines.map((l) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: l.coords }, properties: { major: l.major, level: l.level } })),
          note: lines.length ? terrainSourceLabel(t.grid.source, null, t.grid.bare) : '기복 3m 미만 평지',
        })
      })
      .finally(() => alive && setContourBusy(false))
    return () => {
      alive = false
    }
  }, [showContours, boundary, center, contourKey, contours, footprints, site.radiusM])

  const fitted = useRef(false)
  useEffect(() => {
    if (fitted.current || !radius) return
    fitted.current = true
    setFit({ geometry: radius, seq: Date.now() })
  }, [radius])

  const selection = (project.dataSelection as DataCategory[] | undefined) ?? ALL_CATEGORIES
  const hasKey: Record<KeyNeed, boolean> = {
    vworld: !!config.key.trim(),
    sgis: !!(keys.sgisKey.trim() && keys.sgisSecret.trim()),
    dataGoKr: !!keys.dataGoKr.trim(),
    kakao: !!keys.kakaoRest.trim(),
    its: !!keys.itsKey.trim(),
    none: true,
  }
  const runnable = selection.filter((c) => hasKey[DATA_CATEGORIES.find((d) => d.id === c)!.needs])
  const skippedForKey = selection.filter((c) => !runnable.includes(c))

  const setAll = (on: boolean) =>
    update((d) => {
      d.dataSelection = on ? [...ALL_CATEGORIES] : []
    })

  const toggleCategory = (c: DataCategory) =>
    update((d) => {
      const cur = (d.dataSelection as DataCategory[] | undefined) ?? ALL_CATEGORIES
      d.dataSelection = cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]
    })

  const questionEmpty = !project.question.curiosity.trim() && project.question.lenses.length === 0
  const radiusChanged = project.collectedAt && project.collectedRadiusM !== site.radiusM
  const siteChanged = !!project.collectedAt && !!project.collectedSiteKey && project.collectedSiteKey !== siteKey(site)

  // 같은 대지·반경이면 고르지 않은 자료는 전에 받은 것이 그대로 남음. 바뀌었으면 이어 쓸 수 없어 비워지므로 먼저 물어봄 (2026-12-23)
  const canKeep = sameScope(project)
  const run = async () => {
    if (!boundary) return
    if (project.collectedAt && !canKeep) {
      const had = storedCategories(project)
      const gone = DATA_CATEGORIES.filter((c) => had.has(c.id) && !runnable.includes(c.id)).map((c) => c.label)
      if (
        gone.length &&
        !window.confirm(
          `대지나 조사 반경이 바뀌어 전에 받은 자료는 이어 쓸 수 없습니다.\n이번에 받지 않는 자료(${gone.join(', ')})는 비워집니다.\n\n[확인] 지금 고른 것만 새로 모으기\n[취소] 돌아가서 더 고르기`,
        )
      )
        return
    }
    setRunning(true)
    setStartedAt(Date.now())
    setPhase('collect')
    setError(null)
    // 다시 수집하면 자동 카드가 바뀌므로 그 전 해석을 버전으로 남긴다 (바뀐 것이 없으면 건너뜀)
    if (project.collectedAt) await saveVersion(project, '다시 수집 전', 'recollect').catch(() => null)
    let last: CollectProgress[] = []
    try {
      const outcome = await collectSiteData(
        { config, keys, boundary, parcels: site.parcels, radiusM: site.radiusM, selection: runnable, prior: canKeep ? project.collected : undefined },
        (p) => {
          last = p
          setProgress(p)
        },
      )
      // 대지·반경을 바꾼 뒤 받다가 실패했으면 전의 자료가 비워지므로 적용하기 전에 물어봄 (같은 대지·반경이면 저절로 남음)
      const lose = wouldLose(projectRef.current, outcome)
      if (
        lose.size &&
        !window.confirm(
          `받지 못한 자료가 있습니다: ${DATA_CATEGORIES.filter((c) => lose.has(c.id))
            .map((c) => c.label)
            .join(', ')}\n지금 적용하면 전에 받은 것까지 비워집니다.\n\n[확인] 받은 것만 적용\n[취소] 적용하지 않고 전의 자료 그대로 두기`,
        )
      ) {
        setProgress(null)
        setError('받지 못한 자료가 있어 적용하지 않았습니다. 전에 받은 자료가 그대로 있습니다 — 잠시 뒤 다시 수집해 보세요.')
        return
      }
      let after = null as Project | null
      // 모은 자료 정리·사실 카드: 단계 글을 먼저 그리고, 무거운 계산(도판 자료·가로 위요감·길 그래프)은 조각조각 미리 (2026-12-13 — 예전엔 한 번에 0.5초 멈춤)
      setPhase('apply')
      await new Promise((r) => window.setTimeout(r, 60))
      const moveData = await prepareCollection(projectRef.current, outcome, boundary, last)
      update((d) => {
        applyCollection(d, outcome, boundary, last, { moveData })
        // 올려 둔 수치지도(같은 대지)는 남아 있으므로 그 사실 카드도 다시
        if (hasNgii(d)) refreshNgiiFacts(d)
        after = d
      })
      // 그대로 둔 자료까지 적힌 목록으로 (applyCollection이 적음)
      const log = (after as Project | null)?.collectLog
      if (log) {
        last = log.map((p) => ({ ...p }))
        setProgress(last)
      }
      setShowBuildings(true)
      if (outcome.sgis?.statsAreas.length) setShowStats(false)
      // 환경 계산: 수집한 건물·지형·기후로 (몇 초~1분)
      if (runnable.includes('env') && after) {
        const setEnv = (patch: Partial<CollectProgress>) => {
          last = last.map((p) => (p.id === 'env' ? { ...p, ...patch } : p))
          setProgress(last)
        }
        const t0 = performance.now()
        setPhase('env')
        setEnv({ state: 'running', message: '계산 준비' })
        // 환경 계산과 그 카드가 쓸 도판 자료를 따로 한 조각에서 (같은 자료면 단계 화면들도 그대로 씀)
        await nextTask()
        const envData = diagramDataOf(after)
        await nextTask()
        try {
          const r = await computeEnv(after, config, (text) => setEnv({ state: 'running', message: text }))
          setEnv({
            state: 'ok',
            message: `${Math.round((performance.now() - t0) / 1000)}초${r.thermal ? '' : ' · 열쾌적은 기후·바람 필요'}`,
          })
          update((d) => {
            applyEnv(d, r, null, envData)
            d.collectLog = last.map((p) => ({ ...p }))
          })
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          setEnv({ state: 'error', message: msg, kept: projectRef.current.collected['env:result']?.retrieved_at })
          update((d) => {
            applyEnv(d, null, msg)
            d.collectLog = last.map((p) => ({ ...p }))
          })
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRunning(false)
      setStartedAt(null)
    }
  }

  const rows: CollectProgress[] = progress ?? project.collectLog ?? []
  // 진행도: 끝난 항목 수 / 전체, 지금 받는 항목
  const doneN = rows.filter((r) => r.state === 'ok' || r.state === 'empty' || r.state === 'error').length
  const runningRows = rows.filter((r) => r.state === 'running')
  const frac = rows.length ? doneN / rows.length : 0
  const elapsed = startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0
  const phaseLabel =
    phase === 'apply'
      ? '모은 자료 정리·사실 카드 만드는 중 (넓은 반경이면 몇 초 화면이 멈출 수 있음)'
      : phase === 'env'
        ? `환경 계산 중${runningRows.find((r) => r.id === 'env')?.message ? ` — ${runningRows.find((r) => r.id === 'env')!.message}` : ''}`
        : runningRows.length
          ? `받는 중: ${runningRows
              .slice(0, 3)
              .map((r) => `${r.label}${r.message ? ` (${r.message})` : ''}`)
              .join(' · ')}${runningRows.length > 3 ? ` 외 ${runningRows.length - 3}개` : ''}`
          : '준비 중'
  const grouped = GROUP_ORDER.map((g) => ({ group: g, rows: rows.filter((r) => r.group === g) })).filter((g) => g.rows.length)
  const autoCards = project.cards.filter((c) => c.origin === 'data' && (c.type === 'FACT' || c.type === 'UNKNOWN') && c.status !== 'rejected').length

  /** 이번에 고르지 않아 그대로 둔 자료는 완료·해당 없음에 세지 않음 */
  const count = (st: CollectProgress['state']) => rows.filter((r) => r.state === st && (st === 'error' || !r.kept)).length
  const keptN = rows.filter((r) => r.kept).length
  // 고른 자료가 처음과 다르면(항목별로 쓸 자료·바뀐 곳 넣기) 단추에 표시
  // collected는 다시 수집·올리기 때만 새 객체
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const canPick = useMemo(() => canPickSource(project), [project.collected])
  const picked = canPick ? Object.keys(project.sourcePick ?? {}).length + (project.sourceAuto === false ? 1 : 0) : 0
  const sheetN = project.collected['ngii:sheets']?.features.length ?? 0

  const views: SideView[] = !boundary
    ? []
    : [
        {
          id: 'pick',
          label: '수집할 자료',
          badge: `${selection.length}/${ALL_CATEGORIES.length}`,
          changed: selection.length < ALL_CATEGORIES.length,
          tip: '어떤 자료를 모을지 고르기 (처음엔 모두)',
          body: () => (
            <>
              <div className="block-head">
                <p className="small muted">
                  고른 자료만 새로 모읍니다.{project.collectedAt && canKeep ? ' 고르지 않은 것은 전에 받은 자료가 그대로 남습니다.' : ''}
                </p>
                <span className="spacer" />
                <button type="button" className="link-btn" onClick={() => setAll(true)}>
                  전체 선택
                </button>
                <button type="button" className="link-btn" onClick={() => setAll(false)}>
                  전체 해제
                </button>
              </div>
              <ul className="category-list">
                {DATA_CATEGORIES.map((c) => {
                  const on = selection.includes(c.id)
                  const keyOk = hasKey[c.needs]
                  return (
                    <li key={c.id} className={on ? 'on' : ''}>
                      <label>
                        <input type="checkbox" checked={on} onChange={() => toggleCategory(c.id)} />
                        <span className="category-text">
                          <span className="category-label">
                            {c.label}
                            {!keyOk && <span className="badge warn">{KEY_LABEL[c.needs]} 키 필요</span>}
                          </span>
                          <span className="category-detail">{c.detail}</span>
                          <span className="category-meta">
                            {c.source} · {c.scope}
                          </span>
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </>
          ),
        },
        {
          id: 'fine',
          label: '정밀 자료',
          title: '정밀 자료 (수치지도·정밀도로지도)',
          badge: picked ? `바꿈 ${picked}` : sheetN ? `도엽 ${sheetN}` : null,
          changed: picked > 0,
          tip: '국토정보플랫폼에서 받은 수치지도·정밀도로지도 올리기, 항목별로 쓸 자료 고르기',
          // 자료 폴더를 이어 두었으면 대지에 걸친 도엽을 스스로 넣으므로 처음부터 붙여 둠
          eager: true,
          body: () => (
            <>
              <NgiiUpload project={project} update={update} config={config} onStatus={setNgii} />
              {canPick && (
                <SideGroup id="data:source" title="항목별로 쓸 자료" changed={picked ? [`${picked}가지`] : []} note="겹치는 도엽에서 항목마다 고르기">
                  {() => <SourcePicker project={project} update={update} config={config} />}
                </SideGroup>
              )}
            </>
          ),
        },
        { id: 'links', label: '바로가기', title: '직접 확인할 자료', tip: '로드뷰·토지이음·과거 항공사진 열기', body: () => <SiteLinks site={site} /> },
      ]

  return (
    <StepPage
      num="04 공간정보"
      title="주변 공공데이터 모으기"
      className="data-step"
      help={
        <>
          <p>대지와 조사 반경 안의 공공데이터를 한 번에 모읍니다. 모은 자료로 사실 카드·도판·3D 모형을 만듭니다.</p>
          <p>
            <strong>수집할 자료</strong>에서 모을 것을 고르고, 국토정보플랫폼에서 받은 수치지도가 있으면 <strong>정밀 자료</strong>에 올립니다. 지도 왼쪽 위 <strong>레이어</strong>에서 모은 자료를 켜고 끕니다.
          </p>
          <p>'해당 없음'은 오류가 아니라 대지·반경 안에 그 자료가 없다는 뜻입니다. 기준 연도가 자료마다 다르니 사실 카드의 출처를 확인하세요.</p>
        </>
      }
      notices={
        !boundary ? (
          <div className="notice">
            <p>먼저 대지를 정해야 합니다.</p>
            <button type="button" className="btn small" onClick={onGoSite}>
              대지 정하러 가기
            </button>
          </div>
        ) : (
          <>
            <p className="stat-line">
              대지 약 <strong>{fmt(areaM2(boundary))}㎡</strong> · 조사 반경 <strong>{site.radiusM}m</strong>
              <button type="button" className="link-btn" onClick={onGoSite}>
                바꾸기
              </button>
            </p>
            {siteChanged && !running && (
              <p className="notice error">수집한 뒤 대지 경계가 바뀌었습니다. 지금 보이는 자료와 사실 카드는 이전 대지 기준입니다. 다시 수집하세요.</p>
            )}
            {questionEmpty && (
              <p className="notice">
                아직 첫 질문을 적지 않았습니다. 질문을 먼저 적어 두면 자료에 끌려가지 않고 자료를 고를 수 있습니다.{' '}
                <button type="button" className="link-btn" onClick={onGoQuestion}>
                  첫 질문 적기
                </button>
              </p>
            )}
          </>
        )
      }
      bar={
        boundary && (
          <button type="button" className="btn primary" onClick={() => void run()} disabled={running || runnable.length === 0}>
            {running ? '수집 중…' : project.collectedAt ? '다시 수집' : '공간정보 수집'}
          </button>
        )
      }
      views={views}
      map={
        <MapView
          vworldKey={config.key}
          vworldDomain={effectiveDomain(config)}
          baseMap={baseMap}
          wms={wms}
          data={{
            boundary,
            radius,
            buildings: showBuildings ? buildings : [],
            roads: showRoads ? roads : [],
            contours: showContours && contours?.key === contourKey ? contours.features : [],
            statsAreas: showStats ? statsAreas : [],
            sun,
            overlayAreas,
            overlayPoints,
          }}
          fit={fit}
          mode="click"
          onOverlayClick={setInfo}
        >
          <MapToolbar
            baseMap={baseMap}
            onBaseMap={onBaseMap}
            wms={wms}
            onWms={setWms}
            extra={[
              {
                id: 'bldg',
                label: `수집한 건물 (층수별 색) ${buildings.length ? `${fmt(buildings.length)}동` : ''}`,
                on: showBuildings,
                onToggle: () => setShowBuildings((v) => !v),
                disabled: buildings.length === 0,
              },
              { id: 'roads', label: '수집한 도로망', on: showRoads, onToggle: () => setShowRoads((v) => !v), disabled: roads.length === 0 },
              {
                id: 'stats',
                label: `집계구 인구밀도 ${statsAreas.length ? `${statsAreas.length}곳` : ''}`,
                on: showStats,
                onToggle: () => setShowStats((v) => !v),
                disabled: statsAreas.length === 0,
              },
              { id: 'sun', label: '태양 궤적', on: showSun, onToggle: () => setShowSun((v) => !v), disabled: !center },
              {
                id: 'contours',
                label: `등고선${contourBusy ? ' (받는 중…)' : contours?.key === contourKey && showContours ? ` (${contours.note})` : ''}`,
                on: showContours,
                onToggle: () => setShowContours((v) => !v),
                disabled: !center,
              },
              ...overlays.map((o) => ({
                id: `ov:${o.id}`,
                label: `${o.label} ${o.count ? `${fmt(o.count)}` : ''}`,
                on: shown.includes(o.id),
                onToggle: () => toggleOverlay(o.id),
                disabled: o.count === 0,
              })),
            ]}
          />
          {info && (
            <div className="map-info" role="status">
              <strong>{info.name || '이름 없음'}</strong>
              {info.sub && <span className="muted small">{info.sub}</span>}
              <button type="button" className="link-btn" onClick={() => setInfo(null)} aria-label="닫기">
                ×
              </button>
            </div>
          )}
          {((showBuildings && buildings.length > 0) || (showStats && statsAreas.length > 0) || (showSun && center) || visible.length > 0) && (
            <div className="map-legend">
              {showBuildings && buildings.length > 0 && <FloorLegend />}
              {showStats && statsAreas.length > 0 && <DensityLegend year={statsYear} />}
              {showSun && center && <SunLegend />}
              {visible.map((o) => (
                <OverlayLegend key={o.id} title={o.label} entries={o.legend} />
              ))}
            </div>
          )}
        </MapView>
      }
    >
      {boundary && (
        <div className="collect-now">
          {running && (
            <div className="export-progress collect-progress" role="status" aria-live="polite">
              <div className="export-bar" role="progressbar" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={doneN}>
                <span style={{ width: `${Math.max(2, Math.round(frac * 100))}%` }} />
              </div>
              <p className="small">
                <strong>
                  {doneN}/{rows.length}개 끝남 · {Math.round(frac * 100)}%
                </strong>
                <span className="muted"> · {elapsed}초 지남</span>
              </p>
              <p className="small muted">{phaseLabel}</p>
              <p className="small muted">막대 위 빛이 움직이고 지난 시간이 늘면 진행 중입니다. 건물처럼 큰 자료는 몇 건째 받는지 아래 목록에 보입니다.</p>
            </div>
          )}
          {error && <p className="notice error">{error}</p>}
          {project.collectedAt && !running && (
            <p className="help">
              마지막 수집 {new Date(project.collectedAt).toLocaleString('ko-KR')}
              {radiusChanged && ` · 반경이 ${project.collectedRadiusM}m에서 바뀌었습니다. 다시 수집하세요.`}
            </p>
          )}
          {skippedForKey.length > 0 && (
            <p className="help">
              키가 없는 자료 {skippedForKey.length}가지는 건너뜁니다{project.collectedAt && canKeep ? ' (전에 받은 것은 그대로 둡니다)' : ''}.{' '}
              <button type="button" className="link-btn" onClick={onOpenSettings}>
                설정에서 키 입력
              </button>
            </p>
          )}
          {selection.length === 0 && (
            <p className="notice">
              <span>
                모을 자료를 하나도 고르지 않았습니다. <OpenSide id="pick">수집할 자료 고르기</OpenSide>
              </span>
            </p>
          )}
          {site.radiusM >= 1000 && !running && (
            <p className="help">
              반경 {`${Math.round(site.radiusM / 10) / 100}km`}는 건물이 {site.radiusM > 1000 ? '수만' : '수천'} 동일 수 있어 {site.radiusM > 1500 ? `${Math.ceil((site.radiusM / 1000) ** 2)}분 넘게` : '1분 정도'} 걸릴 수 있습니다.
            </p>
          )}
          {folder.state === 'prompt' && (
            <div className="notice">
              <p>내 PC 자료 폴더의 허락이 풀렸습니다. 다시 허락하면 대지에 걸친 수치지도를 넣습니다.</p>
              <button type="button" className="btn small" onClick={() => void regrantFolder()}>
                자료 폴더 다시 허락
              </button>
            </div>
          )}
          {ngii.busy && <p className="loading">정밀 자료: {ngii.busy}…</p>}
          {ngii.msg && !ngii.busy && <p className={`notice small ${ngii.msg.kind === 'error' ? 'error' : 'ok'}`}>{ngii.msg.text}</p>}
          {ngii.todo && <p className="notice">{ngii.todo}</p>}
        </div>
      )}

      {rows.length > 0 && (
        <section className="block">
          <h3>
            수집 결과{' '}
            <span className="muted">
              완료 {count('ok')} · 해당 없음 {count('empty')}
              {keptN > 0 && ` · 전에 받은 것 그대로 ${keptN}`}
            </span>
            {count('error') > 0 && <span className="collect-err"> · 오류 {count('error')}</span>}
          </h3>
          {grouped.map((g) => (
            <div key={g.group} className="collect-group">
              <p className="collect-group-title">{g.group}</p>
              <ul className="collect-list">
                {g.rows.map((r) => (
                  <li key={r.id} className={`state-${r.state}`}>
                    <span className="dot" aria-hidden="true" />
                    <span className="collect-label">{r.label}</span>
                    <span className="collect-state">{r.state === 'ok' && r.count !== undefined ? `${fmt(r.count)}건` : STATE_LABEL[r.state]}</span>
                    {r.message && <span className="collect-msg">{r.message}</span>}
                    {r.kept && <span className="collect-msg">{new Date(r.kept).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}에 받은 자료를 그대로 둠</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {project.collectedAt && !running && (
        <div className="panel-foot">
          <p className="muted small">사실 카드 {autoCards}개를 만들었습니다</p>
          <span className="spacer" />
          <button type="button" className="btn primary" onClick={onNext}>
            다음: 사실 카드
          </button>
        </div>
      )}
    </StepPage>
  )
}

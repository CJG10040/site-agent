import { useEffect, useMemo, useRef, useState } from 'react'
import type { Polygon } from 'geojson'
import MapView, { type MapFit, type MapFocus, type MapMode, type MapObservation } from '../components/MapView'
import MapToolbar from '../components/MapToolbar'
import { SunLegend } from '../components/Legends'
import SearchPanel from '../components/SearchPanel'
import SurveyPanel from '../components/SurveyPanel'
import StepPage, { type SideView } from '../components/StepPage'
import RangeSlider, { fmtDist } from '../components/RangeSlider'
import { areaM2, centerOf, radiusCircle, siteBoundary } from '../lib/geo'
import { sunPathFeatures } from '../lib/sun'
import { jimokName } from '../model/codes'
import { addPoint, emptySurvey, measured, rowNear, snapToEdge, surveyRows } from '../model/survey'
import type { Project } from '../model/types'
import { parcelAt, parcelsIn } from '../sources/parcels'
import { effectiveDomain, errorHint, VWorldError, type BaseMap, type GeoFeature, type VWorldConfig } from '../sources/vworld'

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
  config: VWorldConfig
  baseMap: BaseMap
  onBaseMap: (b: BaseMap) => void
  onNext: () => void
}

type Tool = 'select' | 'draw' | 'modify'

/** 주변 조사 반경 (2026-11-18 사용자 요청: 1km보다 여유 있게, 슬라이더로 — 250m~3km, 50m 단위) */
const R_MIN = 250
const R_MAX = 3000
const R_TICKS = [250, 500, 1000, 2000, 3000]

function fmt(n: number): string {
  return Math.round(n).toLocaleString('ko-KR')
}

function errMessage(e: unknown): string {
  if (e instanceof VWorldError) return `${e.code} — ${e.message} ${errorHint(e.code)}`
  return e instanceof Error ? e.message : String(e)
}

export default function SiteStep({ project, update, config, baseMap, onBaseMap, onNext }: Props) {
  const site = project.site
  const [tool, setTool] = useState<Tool>('select')
  const [wms, setWms] = useState<string[]>(['lp_pa_cbnd_bubun'])
  const [showSun, setShowSun] = useState(false)
  const [focus, setFocus] = useState<MapFocus | null>(null)
  const [fit, setFit] = useState<MapFit | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)

  const boundary = useMemo(() => siteBoundary(site), [site])
  const center = useMemo(() => (boundary ? centerOf(boundary) : null), [boundary])
  const radius = useMemo(() => (center ? radiusCircle(center, site.radiusM) : null), [center, site.radiusM])
  const sun = useMemo<GeoFeature[]>(
    () => (showSun && center ? (sunPathFeatures(center[0], center[1], Math.min(site.radiusM * 0.6, 220)) as GeoFeature[]) : []),
    [showSun, center, site.radiusM],
  )
  const parcelFeatures = useMemo<GeoFeature[]>(
    () => site.parcels.map((p) => ({ type: 'Feature', geometry: p.geometry, properties: { pnu: p.pnu } })),
    [site.parcels],
  )
  const boundaryArea = boundary ? areaM2(boundary) : 0

  // ── 실측 높이 (2026-12-23): 판이 열려 있는 동안은 지도를 누르면 필지 대신 잰 점이 더해짐
  const [side, setSide] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const surveying = side === 'heights' && !!boundary && tool === 'select'
  const rows = useMemo(() => (boundary ? surveyRows(project.survey, boundary) : []), [project.survey, boundary])
  const nMeasured = measured(project.survey).length
  const marks = useMemo<MapObservation[]>(() => {
    const has = new Set(measured(project.survey).map((p) => p.id))
    const base = project.survey?.mode === 'diff' ? project.survey.base : null
    return rows
      .filter((r) => side === 'heights' || (r.point && has.has(r.point.id)))
      .map((r) => ({ id: r.name, lon: r.lon, lat: r.lat, label: r.name, kind: r.point && (r.point.v !== null || r.point.id === base) ? 'normal' : 'todo', selected: side === 'heights' && r.name === picked }))
  }, [rows, project.survey, side, picked])
  const addSurveyAt = (lon: number, lat: number) => {
    if (!boundary) return
    const near = rowNear(rows, lon, lat)
    if (near) return setPicked(near.name)
    const [x, y] = snapToEdge(boundary, lon, lat)
    let id = ''
    let next: Project['survey']
    update((d) => {
      d.survey ??= emptySurvey()
      id = addPoint(d.survey, x, y).id
      next = d.survey
    })
    setPicked(surveyRows(next, boundary).find((r) => r.point?.id === id)?.name ?? null)
  }

  // 처음 열 때 대지가 있으면 대지에 맞춰 보여 준다
  const fitted = useRef(false)
  useEffect(() => {
    if (fitted.current || !boundary) return
    fitted.current = true
    setFit({ geometry: boundary, seq: Date.now() })
  }, [boundary])

  const toggleParcelAt = async (lon: number, lat: number, addOnly = false) => {
    if (site.boundaryMode === 'drawn' && site.drawn) {
      const ok = window.confirm('직접 그린 경계를 지우고 필지 선택으로 바꿀까요?')
      if (!ok) return
    }
    setBusy('필지를 찾는 중…')
    setMsg(null)
    try {
      const p = await parcelAt(config, lon, lat)
      if (!p) {
        setMsg({ kind: 'info', text: '이 지점에서 필지를 찾지 못했습니다. (도로·하천일 수 있습니다)' })
        return
      }
      const exists = site.boundaryMode === 'parcels' && site.parcels.some((x) => x.pnu === p.pnu)
      update((d) => {
        if (d.site.boundaryMode === 'drawn') {
          d.site.boundaryMode = 'parcels'
          d.site.drawn = null
          d.site.parcels = []
        }
        const i = d.site.parcels.findIndex((x) => x.pnu === p.pnu)
        if (i >= 0) {
          if (!addOnly) d.site.parcels.splice(i, 1)
        } else d.site.parcels.push(p)
      })
      setMsg({ kind: 'info', text: exists && !addOnly ? `${p.addr}을(를) 대지에서 뺐습니다.` : `${p.addr}을(를) 대지에 넣었습니다.` })
    } catch (e) {
      setMsg({ kind: 'error', text: errMessage(e) })
    } finally {
      setBusy(null)
    }
  }

  const findParcelsIn = async (poly: Polygon) => {
    setBusy('경계에 걸친 필지를 찾는 중…')
    try {
      const r = await parcelsIn(config, poly)
      update((d) => {
        d.site.parcels = r.parcels
      })
      setMsg({
        kind: 'info',
        text: `경계에 걸친 필지 ${r.parcels.length}개를 찾았습니다.${r.truncated ? ` (전체 ${r.total}개 중 일부)` : ''}`,
      })
    } catch (e) {
      setMsg({ kind: 'error', text: errMessage(e) })
    } finally {
      setBusy(null)
    }
  }

  const onDrawEnd = (poly: Polygon) => {
    update((d) => {
      d.site.drawn = poly
      d.site.boundaryMode = 'drawn'
    })
    setTool('modify')
    void findParcelsIn(poly)
  }

  const startModify = () => {
    if (site.boundaryMode === 'parcels') {
      if (!boundary) return
      if (boundary.type !== 'Polygon') {
        setMsg({ kind: 'error', text: '떨어져 있는 필지가 있어 하나의 경계로 바꿀 수 없습니다. [직접 그리기]를 쓰세요.' })
        return
      }
      update((d) => {
        d.site.drawn = boundary
        d.site.boundaryMode = 'drawn'
      })
    }
    setTool('modify')
  }

  const clearSite = () => {
    if (!window.confirm('지정한 대지를 모두 지울까요?')) return
    update((d) => {
      d.site.parcels = []
      d.site.drawn = null
      d.site.boundaryMode = 'parcels'
    })
    setTool('select')
    setMsg(null)
  }

  const mapMode: MapMode = tool === 'select' ? 'click' : tool === 'draw' ? 'draw' : 'modify'
  const views: SideView[] = !boundary
    ? []
    : [
        {
          id: 'heights',
          label: '실측 높이',
          badge: nMeasured || null,
          changed: nMeasured > 0,
          tip: '직접 잰 땅 높이를 넣어 도판·단면·3D 모형·환경 계산에 쓰기',
          body: () => (
            <SurveyPanel
              project={project}
              update={update}
              boundary={boundary}
              selected={picked}
              onSelect={(r) => {
                setPicked(r.name)
                setFocus({ lon: r.lon, lat: r.lat, zoom: 20, seq: Date.now() })
              }}
            />
          ),
        },
      ]
  const editable = tool === 'modify' && site.boundaryMode === 'drawn' ? site.drawn : null

  return (
    <StepPage
      num="03 대지"
      title="대지 경계 정하기"
      className="site-step"
      views={views}
      onSide={(id) => {
        setSide(id)
        // 잰 점은 '필지 선택'처럼 지도를 눌러 더하므로, 그리거나 고치던 것은 마침
        if (id === 'heights') setTool('select')
        else setPicked(null)
      }}
      help={
        <>
          <p>주소를 찾거나 지도를 눌러 대지를 정합니다.</p>
          <p>
            <strong>필지 선택</strong> — 지도에서 필지를 누르면 대지에 넣고, 다시 누르면 뺍니다. 여러 필지를 이어서 고를 수 있습니다.
          </p>
          <p>
            <strong>직접 그리기</strong> — 지도를 눌러 꼭짓점을 찍고, 마지막 점을 두 번 눌러 마칩니다. 경계에 걸친 필지는 자동으로 찾습니다.
          </p>
          <p>
            <strong>경계 수정</strong> — 경계선의 꼭짓점을 끌어 옮기거나, 선 위를 끌어 새 꼭짓점을 만듭니다.
          </p>
          <p>
            <strong>실측 높이</strong> — 직접 잰 땅 높이를 넣습니다. 한 점을 기준으로 한 높이 차나 해발 높이로 적고, 경계 안팎의 높이가 다르면 '단 있음'으로 바깥 높이도 적습니다. 잰 점의 땅은 적은 값 그대로, 이웃한 모서리 사이는 직선으로 이어지고, 대지 밖은 20m에 걸쳐 지도 높이로 돌아갑니다.
          </p>
          <p>
            <strong>주변 조사 반경</strong> — 대지 중심에서 이 거리 안의 건물·도로·시설을 모읍니다. 사각 틀 도판 모서리까지 차도록 반경을 감싼 정사각형(지금은 가로·세로 {(site.radiusM * 2).toLocaleString('ko-KR')}m)으로 받고, '반경 안' 숫자는 원 기준입니다. {R_MIN}m~{R_MAX / 1000}km를 50m 단위로 고를 수 있고, 3D 모형 범위도 이 반경까지 고를 수 있습니다.
          </p>
        </>
      }
      map={
        <MapView
          vworldKey={config.key}
          vworldDomain={effectiveDomain(config)}
          baseMap={baseMap}
          wms={wms}
          data={{
            boundary: tool === 'modify' ? null : boundary,
            radius,
            parcels: parcelFeatures,
            sun,
            observations: marks,
          }}
          focus={focus}
          fit={fit}
          mode={mapMode}
          editable={editable}
          onMapClick={(lon, lat) => (surveying ? addSurveyAt(lon, lat) : void toggleParcelAt(lon, lat))}
          onObservationClick={surveying ? setPicked : undefined}
          onDrawEnd={onDrawEnd}
          onModifyEnd={(poly) =>
            update((d) => {
              d.site.drawn = poly
            })
          }
        >
          <MapToolbar
            baseMap={baseMap}
            onBaseMap={onBaseMap}
            wms={wms}
            onWms={setWms}
            extra={[{ id: 'sun', label: '태양 궤적 (하지·춘추분·동지)', on: showSun, onToggle: () => setShowSun((v) => !v), disabled: !center }]}
          />
          {showSun && center && (
            <div className="map-legend">
              <SunLegend />
            </div>
          )}
        </MapView>
      }
    >
      <SearchPanel
        config={config}
        hint={tool === 'select' && !surveying ? '결과를 누르면 그 위치로 이동하고 해당 필지를 대지에 넣습니다.' : '결과를 누르면 그 위치로 이동합니다.'}
        onPick={(hit) => {
          setFocus({ lon: hit.lon, lat: hit.lat, zoom: 18, seq: Date.now() })
          if (tool === 'select' && !surveying) void toggleParcelAt(hit.lon, hit.lat, true)
        }}
      />

      <section className="block">
        <h3>경계 지정 방법</h3>
        <div className="segmented" role="radiogroup" aria-label="경계 지정 방법">
          <button type="button" role="radio" aria-checked={tool === 'select'} className={tool === 'select' ? 'on' : ''} onClick={() => setTool('select')}>
            필지 선택
          </button>
          <button type="button" role="radio" aria-checked={tool === 'draw'} className={tool === 'draw' ? 'on' : ''} onClick={() => setTool('draw')}>
            직접 그리기
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={tool === 'modify'}
            className={tool === 'modify' ? 'on' : ''}
            onClick={startModify}
            disabled={!boundary}
          >
            경계 수정
          </button>
        </div>
        <p className="help">
          {surveying && '실측 높이 판이 열려 있어 지도를 누르면 잰 점이 더해집니다. 필지를 고르려면 판을 닫으세요.'}
          {tool === 'select' && !surveying && '지도에서 필지를 누르면 대지에 넣고, 다시 누르면 뺍니다. 여러 필지를 이어서 고를 수 있습니다.'}
          {tool === 'draw' && '지도를 눌러 꼭짓점을 찍고, 마지막 점을 두 번 눌러 마칩니다. 경계에 걸친 필지는 자동으로 찾습니다.'}
          {tool === 'modify' && '경계선의 꼭짓점을 끌어 옮기거나, 선 위를 끌어 새 꼭짓점을 만듭니다.'}
        </p>
        {tool === 'modify' && site.drawn && (
          <button type="button" className="btn small" onClick={() => site.drawn && void findParcelsIn(site.drawn)}>
            경계에 걸친 필지 다시 찾기
          </button>
        )}
      </section>

      {busy && <p className="loading">{busy}</p>}
      {msg && <p className={`notice ${msg.kind === 'error' ? 'error' : ''}`}>{msg.text}</p>}

      <section className="block">
        <h3>
          {site.boundaryMode === 'drawn' ? '경계에 걸친 필지' : '선택한 필지'}{' '}
          <span className="count">{site.parcels.length}</span>
        </h3>
        {boundary && (
          <p className="stat-line">
            대지 면적 약 <strong>{fmt(boundaryArea)}㎡</strong> ({fmt(boundaryArea / 3.3058)}평)
            <span className="muted"> · {site.boundaryMode === 'drawn' ? '직접 그린 경계' : '필지 합계'} 기준 계산값</span>
          </p>
        )}
        {site.parcels.length === 0 ? (
          <p className="muted">아직 없습니다.</p>
        ) : (
          <ul className="parcel-list">
            {site.parcels.map((p) => (
              <li key={p.pnu}>
                <div>
                  <p className="parcel-addr">{p.addr}</p>
                  <p className="muted small">
                    {jimokName(p.jimok)} · {fmt(p.areaM2)}㎡{p.jiga ? ` · 공시지가 ${p.jiga.toLocaleString('ko-KR')}원/㎡` : ''}
                  </p>
                </div>
                {site.boundaryMode === 'parcels' && (
                  <button
                    type="button"
                    className="btn ghost small"
                    aria-label={`${p.addr} 빼기`}
                    onClick={() =>
                      update((d) => {
                        d.site.parcels = d.site.parcels.filter((x) => x.pnu !== p.pnu)
                      })
                    }
                  >
                    빼기
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="block">
        <h3>주변 조사 반경</h3>
        <RangeSlider
          label="반경"
          value={site.radiusM}
          min={R_MIN}
          max={R_MAX}
          step={50}
          ticks={R_TICKS}
          format={fmtDist}
          sub={(r) => `걸어서 약 ${Math.round(r / 67)}분`}
          onCommit={(r) =>
            update((d) => {
              d.site.radiusM = r
            })
          }
        />
        {site.radiusM > 1000 && (
          <p className="help">
            1km보다 넓으면 자료 모으기·도판 그리기가 느려집니다(넓이 {Math.round((site.radiusM / 1000) ** 2 * 10) / 10}배).
          </p>
        )}
      </section>

      <div className="panel-foot">
        <button type="button" className="btn ghost danger" onClick={clearSite} disabled={!boundary}>
          대지 지우기
        </button>
        <span className="spacer" />
        <button type="button" className="btn primary" onClick={onNext} disabled={!boundary}>
          다음: 공간정보
        </button>
      </div>
    </StepPage>
  )
}

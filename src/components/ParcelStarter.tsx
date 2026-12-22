// 필지 바닥 파일 받기 (2026-12-19 사용자 요청·결정): ⑩ 설계안 칸의 지적도에서 주변 필지를 골라(내 대지는 늘 들어감)
// 필지마다 바닥(평평한 판 + 땅 모양)과 둘레 50m 건물·땅(잠긴 참고)이 든 .3dm을 받는다. 그 위에 모델링해 아래 '올리기'에 다시 올리면 제자리.
// 높이는 ⑩ 렌더링 모델과 같은 방식으로 만든 땅에서 잼 (대지 중심 지면 = 0).

import { booleanPointInPolygon, feature, point } from '@turf/turf'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DiagramData } from '../diagrams/data'
import { centroidOf } from '../diagrams/frame'
import { buildModelFor, halfRangeFor } from '../export/modelBuild'
import { isCancelled } from '../export/modelJob'
import { STARTER_MARGIN, starterPlan, starterTo3dm } from '../export/starter3dm'
import type { Areal } from '../lib/geo'
import { wgs84ToUtmk } from '../lib/proj'
import { downloadBlob } from '../model/project'

interface Props {
  data: DiagramData
  modelDims?: Partial<Record<string, number>>
  title: string
  baseName: string
}

const arealRings = (g: Areal): number[][][] => (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat())
const VIEW = 360
const fmt = (n: number, d = 0) => n.toLocaleString('ko-KR', { maximumFractionDigits: d })

interface MapParcel {
  pnu: string
  jibun: string
  onSite: boolean
  d: string
  box: [number, number, number, number]
  c: [number, number]
}

export default function ParcelStarter({ data, modelDims, title, baseName }: Props) {
  const [picks, setPicks] = useState<string[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const ac = useRef<AbortController | null>(null)
  useEffect(() => () => ac.current?.abort(), [])

  // 지적도 (대지 좌표 m, 위 = 북)
  const map = useMemo(() => {
    const [cx, cy] = wgs84ToUtmk(data.center[0], data.center[1])
    const toL = ([lon, lat]: number[]): [number, number] => {
      const [x, y] = wgs84ToUtmk(lon, lat)
      return [x - cx, y - cy]
    }
    const pathOf = (rings: number[][][], box?: number[]) =>
      rings
        .map(
          (r) =>
            `M${r
              .map((p) => {
                const [x, y] = toL(p)
                if (box) {
                  box[0] = Math.min(box[0], x)
                  box[1] = Math.min(box[1], y)
                  box[2] = Math.max(box[2], x)
                  box[3] = Math.max(box[3], y)
                }
                return `${x.toFixed(1)} ${(-y).toFixed(1)}`
              })
              .join('L')}Z`,
        )
        .join('')
    const siteF = feature(data.boundary)
    const parcels: MapParcel[] = data.parcels.map((p) => {
      const box = [Infinity, Infinity, -Infinity, -Infinity]
      const d = pathOf(arealRings(p.geom), box)
      // 직접 그린 대지면 가운데가 대지 안인 필지도 내 대지로 (따로 고르지 않음)
      const ct = centroidOf(p.geom)
      const onSite = p.onSite || (!!ct && booleanPointInPolygon(point(ct), siteF))
      return { pnu: p.pnu, jibun: p.jibun, onSite, d, box: box as MapParcel['box'], c: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] }
    })
    const bld = data.buildings
      .filter((b) => b.src !== 'design')
      .slice(0, 4000)
      .map((b) => pathOf(arealRings(b.geom)))
      .join('')
    let far = 0
    for (const r of arealRings(data.boundary)) for (const p of r) far = Math.max(far, ...toL(p).map(Math.abs))
    return { parcels, bld, site: pathOf(arealRings(data.boundary)), far }
  }, [data])

  // 보는 범위: 가운데·반쪽 (끌어 옮기기·확대)
  const [view, setView] = useState<{ x: number; y: number; h: number }>(() => ({ x: 0, y: 0, h: Math.max(60, map.far * 2.5) }))
  const svgRef = useRef<SVGSVGElement | null>(null)
  const drag = useRef<{ sx: number; sy: number; x: number; y: number; moved: boolean } | null>(null)
  const maxH = Math.max(100, data.R * 1.5)
  const zoom = (k: number) => setView((v) => ({ ...v, h: Math.min(maxH, Math.max(20, v.h * k)) }))
  // 휠 확대 (페이지가 함께 굴러가지 않게 passive가 아닌 듣기)
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const k = e.deltaY > 0 ? 1.25 : 0.8
      setView((v) => ({ ...v, h: Math.min(maxH, Math.max(20, v.h * k)) }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [maxH])
  const visible = map.parcels.filter((p) => p.box[2] >= view.x - view.h && p.box[0] <= view.x + view.h && p.box[3] >= view.y - view.h && p.box[1] <= view.y + view.h).slice(0, 3000)
  const picked = new Set(picks)
  const toggle = (p: MapParcel) => {
    if (p.onSite) return
    setMsg(null)
    setPicks((l) => (l.includes(p.pnu) ? l.filter((x) => x !== p.pnu) : [...l, p.pnu]))
  }
  const pxPerM = VIEW / (2 * view.h)

  const download = async () => {
    if (busy) return
    setMsg(null)
    const ctl = new AbortController()
    ac.current = ctl
    try {
      // 고른 필지가 다 들어가는 모형 범위 (참고 둘레 포함, ⑩ 범위 규칙 안에서)
      let far = 0
      for (const pnu of picks) {
        const p = map.parcels.find((q) => q.pnu === pnu)
        if (p) far = Math.max(far, ...p.box.map(Math.abs))
      }
      const range = halfRangeFor(data)
      const half = Math.min(Math.max(range.min, Math.ceil((far + STARTER_MARGIN + 10) / 50) * 50), Math.max(range.min, data.R))
      setBusy('땅·건물 준비 중…')
      const m = await buildModelFor(data, half, { dims: modelDims, signal: ctl.signal, onStep: (s) => setBusy(`${s}…`) })
      if (ctl.signal.aborted) return
      setBusy('라이노 파일 쓰는 중…')
      const plan = starterPlan(m, picks)
      const bytes = await starterTo3dm(m, plan, { title })
      downloadBlob(`${baseName}_필지바닥.3dm`, new Blob([bytes as BlobPart], { type: 'application/octet-stream' }))
      const missing = picks.length + 1 - plan.floors.length
      const steep = plan.floors.filter((f) => f.zMax - f.zMin > 1.5)
      setMsg({
        kind: 'ok',
        text:
          `받았습니다: ${plan.floors.map((f) => `${f.label} 바닥 ${fmt(f.z, 1)}m`).join(' · ')} (${fmt(bytes.length / 1024)}KB).` +
          (steep.length ? ` 땅 높낮이 차가 1.5m 넘는 필지: ${steep.map((f) => `${f.label} ${fmt(f.zMax - f.zMin, 1)}m`).join(', ')} — '땅 모양' 바닥을 켜서 보세요.` : '') +
          (missing > 0 ? ` 모형 범위 밖이라 빠진 필지 ${missing}개.` : ''),
      })
    } catch (e) {
      if (isCancelled(e)) setMsg({ kind: 'ok', text: '멈췄습니다.' })
      else setMsg({ kind: 'error', text: `바닥 파일을 만들지 못했습니다: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      setBusy(null)
      if (ac.current === ctl) ac.current = null
    }
  }

  const h = view.h
  return (
    <div className="parcel-starter">
      <p className="small">
        고른 필지의 바닥이 제 위치·높이에 놓인 .3dm을 받아 그 위에 모델링하세요. 내 대지는 늘 들어가고, 최근에 바뀌었는데 자료에 없는 주변 건물이 있으면 그 필지를 눌러 함께 고르세요.
      </p>
      <div className="placement">
        <svg
          ref={svgRef}
          className="placement-map parcel-map"
          viewBox={`${view.x - h} ${-view.y - h} ${2 * h} ${2 * h}`}
          width={VIEW}
          height={VIEW}
          role="img"
          aria-label="지적도 — 필지를 눌러 고르기, 끌어 옮기기"
          onPointerDown={(e) => {
            drag.current = { sx: e.clientX, sy: e.clientY, x: view.x, y: view.y, moved: false }
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d) return
            const dx = e.clientX - d.sx
            const dy = e.clientY - d.sy
            if (!d.moved && Math.hypot(dx, dy) < 4) return
            if (!d.moved) (e.currentTarget as Element).setPointerCapture?.(e.pointerId)
            d.moved = true
            // 좁은 판에서는 지도가 줄어들어 보이므로 지금 보이는 크기로
            const px = (e.currentTarget.clientWidth || VIEW) / (2 * view.h)
            setView((v) => ({ ...v, x: d.x - dx / px, y: d.y + dy / px }))
          }}
          onPointerUp={(e) => {
            const d = drag.current
            drag.current = null
            if (d?.moved) return
            // 누른 필지
            const pnu = (e.target as Element).getAttribute?.('data-pnu')
            const p = pnu ? map.parcels.find((q) => q.pnu === pnu) : null
            if (p) toggle(p)
          }}
        >
          <path d={map.bld} className="placement-bld" />
          {visible.map((p) => (
            <path key={p.pnu} d={p.d} data-pnu={p.pnu} className={`parcel${p.onSite ? ' on-site' : ''}${picked.has(p.pnu) ? ' picked' : ''}`}>
              <title>{p.onSite ? `${p.jibun} (내 대지)` : `${p.jibun}${picked.has(p.pnu) ? ' — 고름' : ''}`}</title>
            </path>
          ))}
          <path d={map.site} className="placement-site parcel-site" />
          {visible
            .filter((p) => picked.has(p.pnu) || (2 * Math.min(p.box[2] - p.box[0], p.box[3] - p.box[1]) * pxPerM > 34 && h < 200))
            .map((p) => (
              <text key={`t${p.pnu}`} x={p.c[0]} y={-p.c[1]} className={`parcel-label${picked.has(p.pnu) ? ' picked' : ''}`} fontSize={11 / pxPerM}>
                {p.jibun}
              </text>
            ))}
          <path d={`M${view.x} ${-view.y - h * 0.92}l-${h * 0.03} ${h * 0.07}h${h * 0.06}z`} className="placement-north" />
        </svg>
        <div className="placement-fields">
          <p className="muted small">필지를 눌러 고르기·빼기, 끌어 옮기기, 휠·단추로 확대. 빨강 = 내 대지, 주황 = 고른 주변 필지. 보이는 폭 약 {fmt(2 * h)}m.</p>
          <div className="row">
            <button type="button" className="btn small ghost" onClick={() => zoom(0.7)} aria-label="확대">
              확대 +
            </button>
            <button type="button" className="btn small ghost" onClick={() => zoom(1.4)} aria-label="축소">
              축소 −
            </button>
            <button type="button" className="btn small ghost" onClick={() => setView({ x: 0, y: 0, h: Math.max(60, map.far * 2.5) })}>
              대지로
            </button>
          </div>
          <ul className="small parcel-picks">
            <li>
              <strong>내 대지</strong> — 설계 매스 레이어 (A안·B안 …으로 올라감)
            </li>
            {picks.map((pnu) => {
              const p = map.parcels.find((q) => q.pnu === pnu)
              return (
                <li key={pnu}>
                  <strong>{p?.jibun || pnu}</strong> — 주변 변경 레이어 (그린 건물이 이 필지의 자료 건물을 대신함){' '}
                  <button type="button" className="link-btn" onClick={() => setPicks((l) => l.filter((x) => x !== pnu))}>
                    빼기
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="muted small">
            파일에 든 것: 필지마다 <strong>평평한 바닥</strong>(필지 둘레 땅 높이의 가운뎃값)과 <strong>땅 모양 바닥</strong>, 둘레 {STARTER_MARGIN}m 건물·땅(잠김 — 바뀔 옛 건물은 꺼 둠). 각 필지의 '여기에 모델링' 레이어에 그려 저장하세요.
          </p>
          <div className="row">
            <button type="button" className="btn primary" disabled={!!busy} onClick={() => void download()}>
              {busy ?? `바닥 파일 받기 (.3dm, 필지 ${picks.length + 1}개)`}
            </button>
            {busy && (
              <button type="button" className="btn small ghost" onClick={() => ac.current?.abort()}>
                멈추기
              </button>
            )}
          </div>
          {msg && <p className={`notice small${msg.kind === 'error' ? ' error' : ''}`}>{msg.text}</p>}
        </div>
      </div>
    </div>
  )
}

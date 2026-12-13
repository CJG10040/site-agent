// ⑨ 리포트 › 보드: '리포트에 넣기' 도판을 용지 한 장(넘치면 여러 장)에 조판한다.

import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { boardOrder, boardPngWidth, boardSettingsOf, buildBoard, paperSize, PAPER_MM } from '../diagrams/board'
import type { DiagramData } from '../diagrams/data'
import { svgBlob, svgToPng, zipBlob } from '../diagrams/export'
import { siteOverview } from '../diagrams/overview'
import { panelNumber, type PanelDef } from '../diagrams/panels'
import { DEFAULT_SETTINGS } from '../diagrams/render'
import type { CachedPanel } from '../diagrams/useDiagrams'
import type { TerrainAnalysis } from '../lib/terrainSite'
import { downloadBlob } from '../model/project'
import type { BoardPaper, BoardSettings, Project } from '../model/types'

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
  /** 넣을 도판 (기본 순서) */
  defs: PanelDef[]
  panels: Record<string, CachedPanel>
  busy: boolean
  data: DiagramData | null
  terrain: TerrainAnalysis | null
}

const PAPERS = Object.keys(PAPER_MM) as BoardPaper[]

/** 그림 → data: 주소 (보드 SVG 안에는 blob: 주소를 못 넣음) */
const dataUrlOf = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(r.error)
    r.readAsDataURL(b)
  })

export default function BoardView({ project, update, defs, panels, busy, data, terrain }: Props) {
  const s = boardSettingsOf(project.diagrams?.board)
  const [working, setWorking] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const setBoard = (patch: Partial<BoardSettings>) =>
    update((d) => {
      const cur = d.diagrams ?? { settings: { ...DEFAULT_SETTINGS }, panels: {} }
      cur.board = { ...boardSettingsOf(cur.board), ...patch }
      d.diagrams = cur
    })

  const defById = new Map(defs.map((d) => [d.id, d]))
  const order = boardOrder(s.order, defs.map((d) => d.id))
  const title = s.title.trim() || project.brief.projectName || '대지해석'
  const addr = project.site.address?.road || project.site.address?.parcel || project.site.parcels[0]?.addr || ''

  const overview = useMemo(() => (data ? siteOverview(project, data, terrain).site.map((o) => ({ label: o.label, value: o.value })) : []), [data, project, terrain])
  const conclusionOf = (id: string) => project.diagrams?.panels[id]?.conclusion ?? ''
  const sig = JSON.stringify([s, title, addr, overview, order.map((id) => [id, panels[id]?.key, conclusionOf(id)])])

  /** 보드 쪽 SVG들. preview면 도판 자리에 작은 그림(있는 것만), 아니면 도판 SVG 그대로 (인쇄 단추·내려받기) */
  const makePages = (hrefs: Record<string, string> | null) => {
    const head = {
      title,
      subtitle: [addr, data ? `조사 반경 ${data.R.toLocaleString('ko-KR')}m` : '', project.collectedAt ? `${project.collectedAt.slice(0, 10)} 수집` : ''].filter(Boolean).join(' · '),
      overview,
      footer: `대지해석 에이전트 · 도판마다 아래에 출처·한계 표기 · ${new Date().toLocaleDateString('ko-KR')} 작성`,
    }
    return buildBoard(
      order.filter((id) => panels[id]).map((id) => ({ id, svg: panels[id].svg, conclusion: conclusionOf(id), href: hrefs?.[id] })),
      s,
      head,
    )
  }

  // 화면 미리보기는 작은 그림으로 (2026-12-13 — 도판 SVG를 모두 넣은 보드는 만들고 읽는 데 약 3초 멈췄음)
  const thumbSig = order.map((id) => `${id}:${panels[id]?.thumbBlob ? panels[id].key : '-'}`).join('|')
  const [thumbHref, setThumbHref] = useState<{ sig: string; map: Record<string, string> } | null>(null)
  useEffect(() => {
    let alive = true
    const ids = order.filter((id) => panels[id]?.thumbBlob)
    void Promise.all(ids.map((id) => dataUrlOf(panels[id].thumbBlob!).then((u) => [id, u] as const))).then((list) => {
      if (alive) setThumbHref({ sig: thumbSig, map: Object.fromEntries(list) })
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thumbSig])
  // 작은 그림이 있는데 아직 글로 바꾸는 중이면 기다림 (큰 그림으로 한 번 만들었다가 버리지 않게)
  const hasThumbs = order.some((id) => panels[id]?.thumbBlob)
  const previewMap = thumbHref?.map ?? null
  const waitThumbs = hasThumbs && !previewMap
  const pages = useMemo(
    () => (waitThumbs ? null : makePages(previewMap)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sig, previewMap, waitThumbs],
  )

  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    if (!pages) return
    const u = pages.map((p) => URL.createObjectURL(svgBlob(p)))
    setUrls(u)
    return () => u.forEach((x) => URL.revokeObjectURL(x))
  }, [pages])

  // 인쇄 단추: 도판 SVG 그대로 만든 쪽으로 바꿔 다 읽은 뒤 인쇄 (Ctrl+P로 바로 인쇄하면 화면의 작은 그림이 들어감)
  const [printUrls, setPrintUrls] = useState<string[] | null>(null)
  const pagesRef = useRef<HTMLDivElement>(null)
  const printBoard = () => {
    if (working) return
    setWorking('print')
    window.setTimeout(() => {
      const full = makePages(null).map((p) => URL.createObjectURL(svgBlob(p)))
      flushSync(() => setPrintUrls(full))
      const imgs = [...(pagesRef.current?.querySelectorAll('img') ?? [])]
      void Promise.all(imgs.map((i) => i.decode().catch(() => undefined))).then(() => {
        window.print()
        setPrintUrls(null)
        full.forEach((x) => URL.revokeObjectURL(x))
        setWorking(null)
      })
    }, 0)
  }

  const move = (id: string, dir: -1 | 1) => {
    const i = order.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= order.length) return
    const next = [...order]
    ;[next[i], next[j]] = [next[j], next[i]]
    setBoard({ order: next })
  }

  const baseName = `${(project.brief.projectName || '대지').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30)}_보드_${s.paper}${s.landscape ? '가로' : '세로'}`
  const download = async (kind: 'png' | 'svg') => {
    setWorking(kind)
    setMsg(null)
    try {
      const files: { name: string; data: Blob | string }[] = []
      // 내려받기는 도판 SVG 그대로
      const pages = makePages(null)
      for (let i = 0; i < pages.length; i++) {
        const name = `${baseName}${pages.length > 1 ? `_${i + 1}` : ''}.${kind}`
        files.push({ name, data: kind === 'svg' ? svgBlob(pages[i]) : await svgToPng(pages[i], boardPngWidth(s), '#ffffff') })
      }
      if (files.length === 1) downloadBlob(files[0].name, files[0].data as Blob)
      else downloadBlob(`${baseName}_${kind.toUpperCase()}.zip`, await zipBlob(files))
      setMsg({ kind: 'ok', text: kind === 'png' ? `PNG ${pages.length}장 (가로 ${boardPngWidth(s).toLocaleString('ko-KR')}px, 300dpi)을 내려받았습니다.` : `SVG ${pages.length}장을 내려받았습니다.` })
    } catch (e) {
      setMsg({ kind: 'error', text: `만들지 못했습니다: ${e instanceof Error ? e.message : String(e)} (용지가 크면 PNG가 실패할 수 있습니다 — A2 이하나 SVG를 써 보세요)` })
    } finally {
      setWorking(null)
    }
  }

  const { w, h } = paperSize(s)

  return (
    <div className="board-view">
      <div className="report-toolbar no-print board-toolbar">
        <div className="row">
          <span className="label">용지</span>
          <div className="segmented small">
            {PAPERS.map((p) => (
              <button key={p} type="button" className={s.paper === p ? 'on' : ''} onClick={() => setBoard({ paper: p })}>
                {p}
              </button>
            ))}
          </div>
          <div className="segmented small">
            <button type="button" className={s.landscape ? 'on' : ''} onClick={() => setBoard({ landscape: true })}>
              가로
            </button>
            <button type="button" className={!s.landscape ? 'on' : ''} onClick={() => setBoard({ landscape: false })}>
              세로
            </button>
          </div>
          <span className="label">열</span>
          <div className="segmented small">
            {[2, 3, 4, 5, 6].map((c) => (
              <button key={c} type="button" className={s.cols === c ? 'on' : ''} onClick={() => setBoard({ cols: c })}>
                {c}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <label className="board-title-field">
            <span className="label">제목</span>
            <input type="text" value={s.title} placeholder={project.brief.projectName || '대지해석'} onChange={(e) => setBoard({ title: e.target.value })} />
          </label>
          <label className="check-row small">
            <input type="checkbox" checked={s.overview} onChange={(e) => setBoard({ overview: e.target.checked })} />
            대지 개요
          </label>
          <label className="check-row small">
            <input type="checkbox" checked={s.conclusions} onChange={(e) => setBoard({ conclusions: e.target.checked })} />
            도판별 결론
          </label>
        </div>
        <div className="row">
          <button type="button" className="btn primary" onClick={printBoard} disabled={busy || !!working || !defs.length}>
            {working === 'print' ? '인쇄 준비 중…' : '인쇄 / PDF로 저장'}
          </button>
          <button type="button" className="btn" onClick={() => void download('png')} disabled={busy || !!working || !defs.length}>
            {working === 'png' ? '만드는 중…' : 'PNG (300dpi)'}
          </button>
          <button type="button" className="btn" onClick={() => void download('svg')} disabled={busy || !!working || !defs.length}>
            {working === 'svg' ? '만드는 중…' : 'SVG'}
          </button>
          <span className="muted small">
            {s.paper} {s.landscape ? '가로' : '세로'} ({w}×{h}mm) · 도판 {order.length}장 · {pages ? `${pages.length}쪽` : '보드를 만드는 중…'}
          </span>
        </div>
        <p className="help">
          인쇄 창에서 대상을 <strong>'PDF로 저장'</strong>, 여백 <strong>'없음'</strong>, <strong>'배경 그래픽'</strong>을 켜세요. 도판은 ⑥ 도판 단계에서 '리포트에
          넣기'로 고르고, 결론 문장도 거기서 씁니다. 한 쪽에 다 들어가지 않으면 다음 쪽으로 넘어갑니다.
        </p>
        {msg && <p className={`notice ${msg.kind === 'error' ? 'error' : 'ok'}`}>{msg.text}</p>}
        <details className="board-order-box">
          <summary>도판 순서 바꾸기 ({order.length})</summary>
          <ol className="board-order">
            {order.map((id, i) => {
              const def = defById.get(id)
              if (!def) return null
              return (
                <li key={id}>
                  <span className="num">{panelNumber(id) > 0 ? String(panelNumber(id)).padStart(2, '0') : '·'}</span>
                  <span className="t" title={def.title}>
                    {def.title}
                  </span>
                  <button type="button" className="btn small ghost icon-only" disabled={i === 0} onClick={() => move(id, -1)} aria-label={`${def.title} 앞으로`}>
                    <ArrowUp aria-hidden="true" />
                  </button>
                  <button type="button" className="btn small ghost icon-only" disabled={i === order.length - 1} onClick={() => move(id, 1)} aria-label={`${def.title} 뒤로`}>
                    <ArrowDown aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ol>
          {s.order.length > 0 && (
            <button type="button" className="link-btn small" onClick={() => setBoard({ order: [] })}>
              기본 순서로
            </button>
          )}
        </details>
      </div>

      {busy && <p className="muted no-print">도판을 그리는 중…</p>}
      {!busy && !defs.length && <p className="muted">넣을 도판이 없습니다 — 위의 '도판 생성'으로 그리거나, ⑥ 도판 단계에서 '리포트에 넣기'를 고르세요.</p>}
      <div className="board-pages" ref={pagesRef} style={{ ['--board-w' as string]: `${w}mm`, ['--board-h' as string]: `${h}mm`, ['--board-ratio' as string]: String(w / h) }}>
        {(printUrls ?? urls).map((u, i) => (
          <img key={u} className="board-page" src={u} alt={`보드 ${i + 1}쪽`} />
        ))}
      </div>
    </div>
  )
}

// ⑨ 리포트 › 보드 설정: 용지·열·제목·넣을 것·도판 순서 — 오른쪽 판에 열림 (2026-12-22 화면 정리).

import { ArrowDown, ArrowUp } from 'lucide-react'
import { boardOrder, boardSettingsOf, DEFAULT_BOARD, PAPER_MM } from '../diagrams/board'
import { panelNumber, type PanelDef } from '../diagrams/panels'
import { DEFAULT_SETTINGS } from '../diagrams/render'
import type { BoardPaper, BoardSettings as Settings, Project } from '../model/types'

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
  /** 넣을 도판 (기본 순서) */
  defs: PanelDef[]
}

const PAPERS = Object.keys(PAPER_MM) as BoardPaper[]

/** 기본과 다르게 바꾼 보드 설정 이름 (판 단추 표시) */
export function boardChanged(b: Partial<Settings> | undefined): string[] {
  const s = boardSettingsOf(b)
  const out: string[] = []
  if (s.paper !== DEFAULT_BOARD.paper || s.landscape !== DEFAULT_BOARD.landscape) out.push('용지')
  if (s.cols !== DEFAULT_BOARD.cols) out.push('열')
  if (s.title.trim()) out.push('제목')
  if (s.overview !== DEFAULT_BOARD.overview) out.push('대지 개요')
  if (s.conclusions !== DEFAULT_BOARD.conclusions) out.push('결론')
  if (s.order.length) out.push('순서')
  return out
}

export default function BoardSettings({ project, update, defs }: Props) {
  const s = boardSettingsOf(project.diagrams?.board)
  const order = boardOrder(s.order, defs.map((d) => d.id))
  const defById = new Map(defs.map((d) => [d.id, d]))

  const setBoard = (patch: Partial<Settings>) =>
    update((d) => {
      const cur = d.diagrams ?? { settings: { ...DEFAULT_SETTINGS }, panels: {} }
      cur.board = { ...boardSettingsOf(cur.board), ...patch }
      d.diagrams = cur
    })

  const move = (id: string, dir: -1 | 1) => {
    const i = order.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= order.length) return
    const next = [...order]
    ;[next[i], next[j]] = [next[j], next[i]]
    setBoard({ order: next })
  }

  return (
    <div className="board-settings">
      <div className="set-row">
        <span className="label">용지</span>
        <div className="segmented small">
          {PAPERS.map((p) => (
            <button key={p} type="button" className={s.paper === p ? 'on' : ''} aria-pressed={s.paper === p} onClick={() => setBoard({ paper: p })}>
              {p}
            </button>
          ))}
        </div>
      </div>
      <div className="set-row">
        <span className="label">방향</span>
        <div className="segmented small">
          <button type="button" className={s.landscape ? 'on' : ''} aria-pressed={s.landscape} onClick={() => setBoard({ landscape: true })}>
            가로
          </button>
          <button type="button" className={!s.landscape ? 'on' : ''} aria-pressed={!s.landscape} onClick={() => setBoard({ landscape: false })}>
            세로
          </button>
        </div>
      </div>
      <div className="set-row">
        <span className="label">한 줄에 도판</span>
        <div className="segmented small">
          {[2, 3, 4, 5, 6].map((c) => (
            <button key={c} type="button" className={s.cols === c ? 'on' : ''} aria-pressed={s.cols === c} onClick={() => setBoard({ cols: c })}>
              {c}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span className="label">제목</span>
        <input type="text" value={s.title} placeholder={project.brief.projectName || '대지해석'} onChange={(e) => setBoard({ title: e.target.value })} />
      </label>
      <label className="check-row">
        <input type="checkbox" checked={s.overview} onChange={(e) => setBoard({ overview: e.target.checked })} />
        대지 개요 넣기
      </label>
      <label className="check-row">
        <input type="checkbox" checked={s.conclusions} onChange={(e) => setBoard({ conclusions: e.target.checked })} />
        도판별 결론 넣기
      </label>
      <h4>
        도판 순서 <span className="muted small">({order.length}장)</span>
      </h4>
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
      <p className="help">도판은 ⑥ 도판 단계에서 '리포트에 넣기'로 고르고, 결론 문장도 거기서 씁니다. 한 쪽에 다 들어가지 않으면 다음 쪽으로 넘어갑니다.</p>
    </div>
  )
}

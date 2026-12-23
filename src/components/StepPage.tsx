// 단계 화면 공통 틀 (2026-12-22 화면 정리 묶음, 사용자 결정: 가끔 쓰는 것은 '옆에서 열리는 판'에 숨김).
// 어느 단계든 위에서부터 같은 순서 — 제목 줄 → 안내 → 따라다니는 작업 막대(지금 할 일·주요 단추, 오른쪽 끝에 판 단추) → 본문.
// 가끔 쓰는 설정·기능은 views로 넘기면 작업 막대 오른쪽 끝에 단추가 생기고, 누르면 오른쪽 판에 열린다.
// 규칙: 오류·'다시 계산'·'그려야 합니다' 같은 해야 할 일은 판에 넣지 않는다. 기본값과 다르게 바꾼 것은 단추(badge)와 묶음(SideGroup changed)에 표시한다.

import { CircleHelp, X } from 'lucide-react'
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { readSetting, writeSetting } from '../lib/storage'

export interface SideView {
  id: string
  /** 작업 막대 단추 글 */
  label: string
  /** 판 머리 글 (없으면 단추 글) */
  title?: string
  /** 단추 옆 숫자·글 (예: 바꾼 설정 수). 비면 안 보임 */
  badge?: string | number | null
  /** badge가 '기본값과 다르게 바꾼 것'이면 강조색 */
  changed?: boolean
  /** 마우스를 올리면 보이는 설명 */
  tip?: string
  /** 처음 열 때부터 그림 (닫아도 붙여 둬 쓰던 글이 남음) */
  body: () => ReactNode
  /** 열지 않아도 처음부터 붙여 둠 — 안에서 스스로 하는 일이 있을 때만 (④ 자료 폴더에서 도엽 넣기) */
  eager?: boolean
}

export interface StepPageProps {
  /** 단계 번호 '06' */
  num: string
  title: string
  className?: string
  /** 이 단계 설명 — 제목 옆 물음표를 누르면 판에 열림 */
  help?: ReactNode
  /** 제목 줄 오른쪽 (보는 안 고르기 등) */
  aside?: ReactNode
  /** 제목 아래 안내·요약 (늘 보임) */
  notices?: ReactNode
  /** 작업 막대 왼쪽: 지금 할 일 + 주요 단추 */
  bar?: ReactNode
  /** 해야 할 일이 있으면 막대를 레드라인으로 */
  barDirty?: boolean
  /** 작업 막대 아래 함께 따라다니는 줄 (묶음 탭) */
  under?: ReactNode
  views?: SideView[]
  /** 본문이 구르는 칸 (탭을 바꿀 때 위로 올리기) */
  scrollRef?: RefObject<HTMLDivElement | null>
  /** 판이 열리고 닫힐 때 알림 (열린 판 id, 닫히면 null) — 판이 열려 있을 때 지도를 다르게 쓰는 단계용 */
  onSide?: (id: string | null) => void
  /** 지도가 주인공인 단계(③④⑦): 본문은 왼쪽 좁은 칸, 가운데 지도, 판은 오른쪽 */
  map?: ReactNode
  children: ReactNode
}

const HELP = 'help'

const SideContext = createContext<(id: string, el: HTMLElement) => void>(() => undefined)

/** 본문·안내 안에서 판을 여는 글 단추 (예: '값 넣기') — 단추가 있는 판의 id를 넘김 ('help' = 이 단계 설명) */
export function OpenSide({ id, children }: { id: string; children: ReactNode }) {
  const open = useContext(SideContext)
  return (
    <button type="button" className="link-btn" onClick={(e) => open(id, e.currentTarget)}>
      {children}
    </button>
  )
}

export default function StepPage({ num, title, className = '', help, aside, notices, bar, barDirty, under, views = [], scrollRef, onSide, map, children }: StepPageProps) {
  const all: SideView[] = help ? [...views, { id: HELP, label: '이 단계 설명', body: () => <div className="side-help">{help}</div> }] : views
  const [open, setOpen] = useState<string | null>(null)
  /** 한 번 연 판은 닫아도 붙여 둠 */
  const [visited, setVisited] = useState<string[]>([])
  const panelId = useId()
  const opener = useRef<HTMLElement | null>(null)
  const cur = all.find((v) => v.id === open) ?? null
  // 열어 둔 판이 없어지면(예: 고친 것을 모두 되돌림) 닫음
  useEffect(() => {
    if (open && !cur) setOpen(null)
  }, [open, cur])
  const told = useRef(onSide)
  told.current = onSide
  const curId = cur?.id ?? null
  useEffect(() => told.current?.(curId), [curId])

  const show = (id: string, el: HTMLElement) => {
    opener.current = el
    setOpen(id)
    setVisited((v) => (v.includes(id) ? v : [...v, id]))
  }
  const toggle = (id: string, el: HTMLElement) => (open === id ? setOpen(null) : show(id, el))
  const close = () => {
    setOpen(null)
    opener.current?.focus()
  }

  return (
    <div className={`step-page${map ? ' with-map' : ''}${cur ? ' side-open' : ''} ${className}`}>
      <div className="step-main" ref={scrollRef}>
        <header className="step-head">
          <span className="eyebrow">{num}</span>
          <h2>{title}</h2>
          {help && (
            <button type="button" className="btn ghost small icon-only" aria-expanded={open === HELP} aria-controls={panelId} aria-label="이 단계 설명" title="이 단계 설명" onClick={(e) => toggle(HELP, e.currentTarget)}>
              <CircleHelp aria-hidden="true" />
            </button>
          )}
          {aside && <div className="step-aside">{aside}</div>}
        </header>
        <SideContext.Provider value={show}>{notices}</SideContext.Provider>
        {(bar || views.length > 0 || under) && (
          <div className="step-sticky">
            {(bar || views.length > 0) && (
              <div className={`step-bar${barDirty ? ' dirty' : ''}`}>
                {bar && <div className="step-bar-main">{bar}</div>}
                {views.length > 0 && (
                  <div className="step-bar-views">
                    {views.map((v) => (
                      <button key={v.id} type="button" className={`btn small${open === v.id ? ' on' : ''}`} aria-expanded={open === v.id} aria-controls={panelId} title={v.tip} onClick={(e) => toggle(v.id, e.currentTarget)}>
                        {v.label}
                        {v.badge !== undefined && v.badge !== null && v.badge !== '' && <span className={`view-badge${v.changed ? ' changed' : ''}`}>{v.badge}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {under}
          </div>
        )}
        <SideContext.Provider value={show}>{children}</SideContext.Provider>
      </div>
      {map && <section className="split-map">{map}</section>}
      <aside
        id={panelId}
        className="side-panel"
        hidden={!cur}
        aria-label={cur?.title ?? cur?.label}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
        }}
      >
        <header className="side-head">
          <h3>{cur?.title ?? cur?.label}</h3>
          <button type="button" className="btn ghost small icon-only" aria-label="판 닫기" title="닫기 (Esc)" onClick={close}>
            <X aria-hidden="true" />
          </button>
        </header>
        {all
          .filter((v) => v.eager || visited.includes(v.id))
          .map((v) => (
            <div key={v.id} className="side-body" hidden={v.id !== open}>
              {v.body()}
            </div>
          ))}
      </aside>
    </div>
  )
}

const GROUPS_KEY = 'site-agent:side-groups'

/** 펴 둔 묶음 (이 브라우저에 기억 — 자주 쓰는 묶음은 다음에 바로 보이게) */
function openGroups(): string[] {
  try {
    const v: unknown = JSON.parse(readSetting(GROUPS_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

interface GroupProps {
  /** 단계까지 넣은 이름 ('diagrams:color') */
  id: string
  title: string
  /** 기본값과 다르게 바꾼 칸 이름들 — 접혀 있어도 머리에 보임 */
  changed?: string[]
  /** 바꾼 것이 없을 때 머리 오른쪽 글 */
  note?: string
  children: () => ReactNode
}

/** 접는 묶음: 안쪽은 처음 펼 때부터 그리고, 다시 접어도 붙여 둠 (고르던 것이 남게) */
export function SideGroup({ id, title, changed = [], note, children }: GroupProps) {
  const [open, setOpen] = useState(() => openGroups().includes(id))
  const [seen, setSeen] = useState(open)
  return (
    <details
      className="side-group"
      open={open}
      onToggle={(e) => {
        if (e.target !== e.currentTarget) return
        const v = e.currentTarget.open
        if (v === open) return
        setOpen(v)
        if (v) setSeen(true)
        const rest = openGroups().filter((x) => x !== id)
        writeSetting(GROUPS_KEY, JSON.stringify(v ? [...rest, id] : rest))
      }}
    >
      <summary>
        <span className="side-group-title">{title}</span>
        {changed.length > 0 ? (
          <span className="side-group-note changed" title={`바꾼 것: ${changed.join(', ')}`}>
            바꿈 · {changed.join(', ')}
          </span>
        ) : (
          note && <span className="side-group-note">{note}</span>
        )}
      </summary>
      {seen && <div className="side-group-body">{children()}</div>}
    </details>
  )
}

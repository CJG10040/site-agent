// ③ 대지 '실측 높이' 판 (2026-12-23 사용자: "대지 경계의 고도를 실측해서 입력할 수 있게 … 3d모델링과 도판 분석등에도 적용").
// 대지 모서리는 칸이 저절로 나오고, 다른 자리는 지도를 눌러 더함. 비운 칸은 지도 높이 그대로.

import { useEffect, useMemo, useRef, useState } from 'react'
import { diagramDataOf } from '../diagrams/dataCache'
import { centerOf, type Areal } from '../lib/geo'
import { wgs84ToUtmk } from '../lib/proj'
import { bearingOf } from '../lib/xy'
import { mapFineAsync, siteFineAsync } from '../lib/siteFine'
import type { TerrainGrid } from '../lib/terrain'
import { dir8 } from '../lib/terrainSite'
import { BIG_DIFF, baseOf, canBase, emptySurvey, mapAt, measured, removePoint, ringsOf, setBase, setMode, setOut, setValue, surveyActive, surveyRows, wallsNear, zeroOf, type SurveyRow } from '../model/survey'
import type { Project, SurveyState } from '../model/types'

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
  boundary: Areal
  /** 지도에서 고른 점 이름 (그 줄로 데려감) */
  selected: string | null
  onSelect: (row: SurveyRow) => void
}

const f2 = (v: number) => v.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const signed = (v: number) => `${v > 0.004 ? '+' : v < -0.004 ? '−' : ''}${f2(Math.abs(v))}`

/** 높이 칸: 비울 수 있음. 칸을 벗어나거나 Enter일 때 반영 (숫자가 아니면 되돌림) */
function HeightField({ value, placeholder, label, disabled, onCommit }: { value: number | null; placeholder: string; label: string; disabled?: boolean; onCommit: (v: number | null) => void }) {
  const text = value === null ? '' : String(value)
  const [draft, setDraft] = useState(text)
  useEffect(() => setDraft(text), [text])
  const commit = () => {
    const s = draft.trim().replace(/[−–]/g, '-').replace(',', '.').replace(/m$/i, '')
    const v = s === '' ? null : Number(s)
    if (v !== null && !Number.isFinite(v)) return setDraft(text)
    if (v !== value) onCommit(v)
    else setDraft(text)
  }
  return (
    <input
      type="text"
      inputMode="text"
      className="survey-input"
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={`${label} (m)`}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

const KIND = { corner: '모서리', edge: '경계 위', in: '대지 안', out: '대지 밖' } as const

export default function SurveyPanel({ project, update, boundary, selected, onSelect }: Props) {
  const s: SurveyState = project.survey ?? emptySurvey()
  const data = useMemo(() => diagramDataOf(project), [project])
  const rows = useMemo(() => surveyRows(project.survey, boundary), [project.survey, boundary])
  const rings = useMemo(() => ringsOf(boundary), [boundary])
  const side = useMemo(() => {
    const [cx, cy] = wgs84ToUtmk(...centerOf(boundary))
    return (lon: number, lat: number) => {
      const [x, y] = wgs84ToUtmk(lon, lat)
      return dir8(bearingOf([x - cx, y - cy]))
    }
  }, [boundary])

  // 지도 높이 (잰 값을 넣기 전의 지형) — 잰 값을 고쳐도 같은 지형이라 다시 만들지 않음
  const [grid, setGrid] = useState<TerrainGrid | null>(null)
  const [fitted, setFitted] = useState<TerrainGrid | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'none'>('loading')
  useEffect(() => {
    if (!data) return
    let off = false
    void (async () => {
      try {
        const g = await mapFineAsync(data)
        if (off) return
        setGrid(g)
        setState(g ? 'ready' : 'none')
        const f = data.survey ? await siteFineAsync(data) : null
        if (!off) setFitted(f)
      } catch {
        if (!off) setState('none')
      }
    })()
    return () => {
      off = true
    }
  }, [data])

  const walls = useMemo(() => wallsNear(data?.ngii, rings), [data?.ngii, rings])
  const zero = useMemo(() => zeroOf(s, grid, rings, walls), [s, grid, rings, walls])
  const base = baseOf(s)
  const diff = s.mode === 'diff'
  const active = surveyActive(project.survey)
  /** 적은 값이 있는데 0의 해발을 아직 모름 — 방식을 바꾸면 같은 높이로 옮길 수 없음 */
  const stuck = zero === null && s.points.some((p) => p.v !== null)
  const done = active ? (fitted?.survey ?? null) : null
  /** 잰 점마다 남은 차이 (점끼리 어긋날 때만 생김) */
  const left = useMemo(() => {
    const m = new Map<string, number>()
    if (done) measured(project.survey).forEach((p, i) => m.set(p.id, done.left[i] ?? 0))
    return m
  }, [done, project.survey])
  const own = done ? done.inp.pts.filter((_, i) => rows.find((r) => r.point?.id === measured(project.survey)[i]?.id)?.kind !== 'out').map((p) => p.z) : []
  const steps = done ? done.inp.pts.filter((p) => p.out !== null && Math.abs(p.out - p.z) > 0.005).length : 0

  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (!selected) return
    const li = [...(list.current?.children ?? [])].find((e) => (e as HTMLElement).dataset.name === selected) as HTMLElement | undefined
    li?.scrollIntoView({ block: 'nearest' })
    li?.querySelector('input')?.focus({ preventScroll: true })
  }, [selected])

  const edit = (fn: (s: SurveyState) => void) =>
    update((d) => {
      const next = d.survey ?? emptySurvey()
      fn(next)
      // 아무것도 없으면 칸째 지움 (안 넣은 프로젝트와 똑같게)
      if (!next.points.length && next.mode === 'diff') delete d.survey
      else d.survey = next
    })

  const note = (v: number, map: number | undefined) => {
    if (map === undefined || zero === null) return null
    const d = zero + v - map
    if (Math.abs(d) > BIG_DIFF) return <span className="survey-far">지도와 {f2(Math.abs(d))}m 차이 — 다시 확인</span>
    return <span>{Math.abs(d) < 0.005 ? '지도와 같음' : `지도와 ${signed(d)}m`}</span>
  }

  return (
    <div className="survey">
      <p className="small muted">대지 모서리는 칸이 나와 있고, 다른 자리는 지도를 누르면 더해집니다. 비운 칸은 지도 높이를 그대로 씁니다.</p>

      <div className="segmented" role="radiogroup" aria-label="적는 방식">
        <button type="button" role="radio" aria-checked={diff} className={diff ? 'on' : ''} disabled={!diff && stuck} onClick={() => edit((x) => setMode(x, 'diff', zero))}>
          기준점과의 높이 차
        </button>
        <button type="button" role="radio" aria-checked={!diff} className={diff ? '' : 'on'} disabled={diff && stuck} onClick={() => edit((x) => setMode(x, 'abs', zero))}>
          해발 높이
        </button>
      </div>

      {diff &&
        (base ? (
          <div className="set-row small">
            <span>
              기준점 <strong>{rows.find((r) => r.point?.id === base.id)?.name}</strong>의 해발 <span className="muted">(모르면 비움)</span>
            </span>
            <span className="survey-cell">
              <HeightField
                value={s.baseElev}
                placeholder={grid ? f2(mapAt(grid, rings, walls, base.lon, base.lat, typeof base.out === 'number')?.z ?? NaN).replace('NaN', '') : ''}
                label="기준점 해발"
                onCommit={(v) =>
                  edit((x) => {
                    x.baseElev = v
                  })
                }
              />
              m
            </span>
          </div>
        ) : (
          <p className="notice small">
            <span>먼저 높이를 0으로 둘 점에서 <strong>기준점으로</strong>를 누르세요. 나머지는 그 점보다 높으면 +, 낮으면 −로 적습니다.</span>
          </p>
        ))}

      {state === 'none' && <p className="notice small">이 자리의 지도 높이를 읽지 못했습니다. {diff ? '기준점 해발을 적으면 넣을 수 있습니다.' : ''}</p>}

      {done && own.length > 0 && (
        <p className="survey-sum small">
          잰 {done.inp.pts.length}곳에 땅을 맞춤
          {own.length > 1 && (
            <>
              {' '}
              · 대지에서 잰 높이 <strong>{f2(Math.min(...own))} ~ {f2(Math.max(...own))}m</strong> (차 {f2(Math.max(...own) - Math.min(...own))}m)
            </>
          )}
          {steps > 0 && ` · 단 ${steps}곳`}
        </p>
      )}

      <ul className="survey-list" ref={list}>
        {rows.map((r) => {
          const p = r.point
          const isBase = !!base && p?.id === base.id
          const stepped = p?.out !== undefined
          const map = grid ? mapAt(grid, rings, walls, r.lon, r.lat, typeof p?.out === 'number') : null
          const hint = (z: number | null | undefined) => (z === null || z === undefined || zero === null ? '' : diff ? signed(z - zero) : f2(z))
          const v = isBase ? 0 : (p?.v ?? null)
          const off = p ? (left.get(p.id) ?? 0) : 0
          const onEdge = r.kind === 'corner' || r.kind === 'edge'
          const where = r.kind === 'corner' ? `${side(r.lon, r.lat)}쪽 모서리` : KIND[r.kind]
          return (
            <li key={p?.id ?? `c${r.name}`} data-name={r.name} className={selected === r.name ? 'on' : ''}>
              <button type="button" className={`survey-mark${v === null ? ' todo' : ''}`} title="지도에서 보기" aria-label={`${r.name}번 점 지도에서 보기`} onClick={() => onSelect(r)}>
                {r.name}
              </button>
              <div className="survey-body">
                <div className="survey-line">
                  <span className="survey-where">{stepped ? `${where} 안쪽` : where}</span>
                  <span className="survey-cell">
                    {isBase ? (
                      <span className="survey-base">0 (기준점)</span>
                    ) : (
                      <>
                        <HeightField value={p?.v ?? null} placeholder={hint(map?.z)} label={`${r.name} ${where} ${stepped ? '안쪽 ' : ''}높이`} disabled={diff && !base} onCommit={(x) => edit((q) => setValue(q, r, x))} />
                        m
                      </>
                    )}
                  </span>
                </div>
                {stepped && (
                  <div className="survey-line">
                    <span className="survey-where">바깥</span>
                    <span className="survey-cell">
                      <HeightField value={p?.out ?? null} placeholder={hint(map?.out)} label={`${r.name} ${where} 바깥 높이`} disabled={diff && !base} onCommit={(x) => edit((q) => setOut(q, r, x))} />
                      m
                    </span>
                  </div>
                )}
                <div className="survey-foot small">
                  <span className="muted">
                    {v !== null ? note(v, map?.z) : r.kind === 'corner' ? '지도 그대로' : '아직 안 잼'}
                    {v !== null && map?.wall && typeof p?.out !== 'number' && ` · 옹벽 옆이라 바깥은 지도 높이(${hint(map.out)}m)`}
                    {off > 0.02 && <span className="survey-far"> · 옆 점과 어긋나 {f2(off)}m 덜 맞음</span>}
                    {stepped && !onEdge && <span className="survey-far"> · 경계를 벗어나 바깥 높이는 쓰지 않음</span>}
                  </span>
                  <span className="spacer" />
                  {diff && !isBase && canBase(s, r) && (
                    <button type="button" className="link-btn" onClick={() => edit((q) => setBase(q, r))}>
                      기준점으로
                    </button>
                  )}
                  {(onEdge || stepped) && (
                    <button type="button" className="link-btn" title="경계 안팎의 높이가 다른 자리 (옹벽·축대)" onClick={() => edit((q) => setOut(q, r, stepped ? undefined : null))}>
                      {stepped ? '단 없애기' : '단 있음'}
                    </button>
                  )}
                  {p && r.kind !== 'corner' && (
                    <button type="button" className="link-btn" onClick={() => edit((q) => removePoint(q, p.id))}>
                      지우기
                    </button>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ul>

      {project.survey && (
        <div className="side-buttons">
          <button
            type="button"
            className="btn ghost danger small"
            onClick={() => {
              if (!window.confirm('적어 둔 실측 높이를 모두 지울까요?')) return
              update((d) => {
                delete d.survey
              })
            }}
          >
            모두 지우기
          </button>
        </div>
      )}
    </div>
  )
}

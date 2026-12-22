import { useCallback, useEffect, useRef, useState } from 'react'
import { dropRemovedPast, getProject, putProject } from './db'
import { refreshBuildingFacts } from './buildingFacts'
import { surveySig } from './survey'
import { refreshTerrainFact } from './terrainFacts'
import { buildingEditSig } from './edits'
import { nowIso } from './project'
import type { Project } from './types'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

/** 같은 내용인지 (JSON으로 같게 보이는지) — 고치지 않은 항목은 예전 물건을 그대로 쓰려고. 다른 곳을 찾으면 바로 멈춤 */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
    // JSON에서 NaN·무한대는 null로 같음
    return typeof a === 'number' && typeof b === 'number' && !Number.isFinite(a) && !Number.isFinite(b)
  }
  const pa = Object.getPrototypeOf(a)
  const pb = Object.getPrototypeOf(b)
  if (pa !== pb) return false
  if (Array.isArray(a)) {
    const bb = b as unknown[]
    if (a.length !== bb.length) return false
    for (let i = 0; i < a.length; i++) if (!sameJson(a[i], bb[i])) return false
    return true
  }
  // 보통 물건만 속을 비교 (Blob·날짜 같은 것은 같은 물건일 때만 같음)
  if (pa !== Object.prototype && pa !== null) return false
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  // 값이 undefined인 칸은 JSON에서 없는 칸과 같음
  let na = 0
  for (const k in ra) {
    if (ra[k] === undefined) continue
    na++
    if (!sameJson(ra[k], rb[k])) return false
  }
  let nb = 0
  for (const k in rb) if (rb[k] !== undefined) nb++
  return na === nb
}

/**
 * 고치기 함수(fn)에 넘길 복사본: 맨 윗 항목을 **읽을 때 그 항목만** 깊게 복사한다 (2026-12-12 최적화).
 * 예전에는 글자 하나 칠 때마다 프로젝트 전체(설계안 매스 포함)를 복사하고 JSON으로 비교해, 큰 프로젝트에서 한 글자에 약 50ms 걸렸음.
 * 복사본은 보통 물건(읽으면 그때 복사하는 칸을 단 것)이라 fn 밖으로 들고 나가도(after = d) 그대로 쓰고 보낼 수 있음 — fn이 끝나면 칸을 모두 보통 값으로 바꿈.
 * 수집 원자료(collected)는 크고 갈래째 바꾸기만 하므로 겉만 복사한다 (갈래를 넣고 빼도 저장·다시 계산이 알아채게).
 */
export function applyUpdate(current: Project, fn: (draft: Project) => void): Project {
  const cur = current as unknown as Record<string, unknown>
  const draft: Record<string, unknown> = {}
  const copied = new Set<string>()
  const lazy = new Set<string>()
  for (const k of Object.keys(cur)) {
    const v = cur[k]
    if (!v || typeof v !== 'object') {
      draft[k] = v
      continue
    }
    lazy.add(k)
    Object.defineProperty(draft, k, {
      configurable: true,
      enumerable: true,
      get() {
        const c = k === 'collected' ? { ...(v as object) } : structuredClone(v)
        Object.defineProperty(draft, k, { value: c, writable: true, configurable: true, enumerable: true })
        lazy.delete(k)
        copied.add(k)
        return c
      },
      set(x: unknown) {
        Object.defineProperty(draft, k, { value: x, writable: true, configurable: true, enumerable: true })
        lazy.delete(k)
        copied.add(k)
      },
    })
  }
  fn(draft as unknown as Project)
  // 읽지도 고치지도 않은 칸은 예전 물건 그대로
  for (const k of lazy) {
    if (Object.prototype.hasOwnProperty.call(draft, k)) Object.defineProperty(draft, k, { value: cur[k], writable: true, configurable: true, enumerable: true })
  }
  // 고치지 않은 항목은 예전 것을 그대로 (2026-11-17): 복사본은 내용이 같아도 새 물건이라, 그 항목을 보는 화면이 매번 다시 계산했음 —
  // 모형 작업대는 내려받기·항목 켜고 끄기마다 대지 자료가 바뀐 줄 알고 모형을 처음부터 다시 만들어 2km에서 약 4초 멈췄음
  for (const k of Object.keys(draft)) {
    const a = draft[k]
    const b = cur[k]
    if (a === b || !a || !b || typeof a !== 'object' || typeof b !== 'object') continue
    if (k === 'collected') {
      // 갈래 하나하나가 같은 물건이면 같은 것 (속까지 비교하지 않음 — 원자료는 통째로만 바뀜)
      const ka = Object.keys(a)
      const rb = b as Record<string, unknown>
      if (ka.length === Object.keys(rb).length && ka.every((x) => (a as Record<string, unknown>)[x] === rb[x])) draft[k] = b
    } else if (copied.has(k) && sameJson(a, b)) draft[k] = b
  }
  const next = draft as unknown as Project
  // 학생이 건물을 더하거나 뺐으면 ⑤ 주변 건물 카드도 다시 셈 (2026-12-19 — 어느 화면에서 고쳐도)
  const before = current as Project
  if (next.edits !== before.edits && buildingEditSig(next) !== buildingEditSig(before)) refreshBuildingFacts(next)
  // 잰 높이를 넣거나 고쳤으면(또는 잰 높이가 있는데 경계가 바뀌었으면) ⑤ 대지 높낮이 카드도 (2026-12-23)
  if ((next.survey !== before.survey && surveySig(next.survey) !== surveySig(before.survey)) || (next.site !== before.site && surveySig(next.survey))) refreshTerrainFact(next)
  next.updatedAt = nowIso()
  return next
}

/**
 * 프로젝트 하나를 불러오고, 바뀔 때마다 잠시 뒤 브라우저 저장소에 저장한다.
 * update(fn)에 넘기는 fn은 복사본(draft)을 직접 고치면 된다.
 */
export function useProject(id: string | null) {
  const [project, setProject] = useState<Project | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const timer = useRef<number | null>(null)
  const latest = useRef<Project | null>(null)

  useEffect(() => {
    let cancelled = false
    setProject(null)
    setLoadError(null)
    latest.current = null
    if (!id) return
    getProject(id)
      // 없앤 '과거와 현재' 단계의 옛 자료가 남아 있으면 정리 (2026-12-12)
      .then((p) => (p ? dropRemovedPast(p).catch(() => p) : p))
      .then((p) => {
        if (cancelled) return
        if (!p) setLoadError('프로젝트를 찾을 수 없습니다.')
        else {
          latest.current = p
          setProject(p)
        }
      })
      .catch(() => !cancelled && setLoadError('브라우저 저장소를 열 수 없습니다. (사생활 보호 모드 등)'))
    return () => {
      cancelled = true
    }
  }, [id])

  const flush = useCallback(async () => {
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    const p = latest.current
    if (!p) return
    setSaveState('saving')
    try {
      await putProject(p)
      setSaveState('saved')
    } catch {
      setSaveState('error')
    }
  }, [])

  const update = useCallback(
    (fn: (draft: Project) => void) => {
      const current = latest.current
      if (!current) return
      const draft = applyUpdate(current, fn)
      latest.current = draft
      setProject(draft)
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void flush(), 400)
    },
    [flush],
  )

  // 페이지를 떠나기 전 남은 저장을 처리
  useEffect(() => {
    const onHide = () => void flush()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      void flush()
    }
  }, [flush])

  return { project, loadError, saveState, update, flush }
}

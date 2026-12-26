import { useCallback, useEffect, useRef, useState } from 'react'
import { dropRemovedPast, getProject, onProjectSaved, pullProject, putProject } from './db'
import { refreshBuildingFacts } from './buildingFacts'
import { surveySig } from './survey'
import { fixOldTerrainNote, refreshTerrainFact } from './terrainFacts'
import { buildingEditSig } from './edits'
import { mergeProject } from './mergeProject'
import { nowIso } from './project'
import { sameJson } from './sameJson'
import type { Project } from './types'

export type SaveState = 'idle' | 'saving' | 'saved' | 'synced' | 'error'

export { sameJson }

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
  // 바뀐 것이 없으면 예전 프로젝트 그대로 — '고친 때'를 올리지 않아 저장·다른 창 알림·백업 알림이 헛돌지 않게 (2026-12-23)
  const keys = Object.keys(draft)
  if (keys.length === Object.keys(cur).length && keys.every((k) => k in cur && draft[k] === cur[k])) return current
  const next = draft as unknown as Project
  // 학생이 건물을 더하거나 뺐으면 ⑤ 주변 건물 카드도 다시 셈 (2026-12-19 — 어느 화면에서 고쳐도)
  const before = current as Project
  if (next.edits !== before.edits && buildingEditSig(next) !== buildingEditSig(before)) refreshBuildingFacts(next)
  // 잰 높이를 넣거나 고쳤으면(또는 잰 높이가 있는데 경계가 바뀌었으면) ⑤ 대지 높낮이 카드도 (2026-12-23)
  if ((next.survey !== before.survey && surveySig(next.survey) !== surveySig(before.survey)) || (next.site !== before.site && surveySig(next.survey))) refreshTerrainFact(next)
  next.updatedAt = nowIso()
  return next
}

/** 열어 둔 프로젝트 하나의 저장 상태 */
interface Doc {
  id: string
  latest: Project | null
  /** 저장소에 있는 것과 같은 판 — 고친 것이 없으면 다시 저장하지 않음 */
  stored: Project | null
  timer: number | null
  /** 저장과 가져오기를 한 줄로 — 겹치면 방금 가져온 다른 창의 글을 빼고 저장할 수 있음 */
  chain: Promise<void>
}

/**
 * 프로젝트 하나를 불러오고, 바뀔 때마다 잠시 뒤 브라우저 저장소에 저장한다.
 * update(fn)에 넘기는 fn은 복사본(draft)을 직접 고치면 된다.
 * 같은 프로젝트를 다른 창에서도 열어 고치면 저장될 때마다 서로 맞춘다 (2026-12-23, db.ts·mergeProject.ts).
 */
export function useProject(id: string | null) {
  const [project, setProject] = useState<Project | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const doc = useRef<Doc | null>(null)
  /** 앞서 열었던 프로젝트의 마지막 저장 — 바로 다시 열어도 저장된 뒤의 것을 읽게 */
  const leaving = useRef<Promise<void>>(Promise.resolve())

  /** 다른 창에서 지움: 여기서 다시 저장해 되살리지 않게 멈춤 */
  const stopGone = useCallback((d: Doc) => {
    if (d.timer) window.clearTimeout(d.timer)
    d.timer = null
    d.latest = null
    d.stored = null
    if (doc.current !== d) return
    setProject(null)
    setLoadError('다른 창에서 이 프로젝트를 삭제했습니다.')
  }, [])

  const save = useCallback(
    (d: Doc): Promise<void> => {
      if (d.timer) window.clearTimeout(d.timer)
      d.timer = null
      if (!d.latest || d.latest === d.stored) return d.chain
      d.chain = d.chain.then(async () => {
        const p = d.latest
        if (!p || p === d.stored) return
        const show = (s: SaveState) => doc.current === d && setSaveState(s)
        show('saving')
        try {
          const r = await putProject(p)
          if (r.gone) return stopGone(d)
          if (!d.latest) return
          d.stored = r.project
          if (r.project !== p) {
            // 다른 창에서 고친 것이 합쳐짐 — 저장하는 사이 이 창에서 더 고쳤으면 그것도 함께 (그 저장은 곧 따로 됨)
            d.latest = d.latest === p ? r.project : mergeProject(p, d.latest, r.project)
            if (doc.current === d) setProject(d.latest)
          }
          show('saved')
        } catch {
          show('error')
        }
      })
      return d.chain
    },
    [stopGone],
  )

  /** 다른 창이 저장한 것을 가져옴 (이 창에서 아직 저장 전인 것은 그대로 두고 합침) */
  const pull = useCallback((d: Doc): void => {
    d.chain = d.chain.then(async () => {
      const r = await pullProject(d.id, () => d.latest).catch(() => null)
      if (!r || !d.latest) return
      const pending = d.latest !== d.stored
      d.latest = r
      d.stored = pending ? null : r
      if (doc.current !== d) return
      setProject(r)
      if (!pending) setSaveState('synced')
    })
  }, [])

  useEffect(() => {
    setProject(null)
    setLoadError(null)
    setSaveState('idle')
    if (!id) return
    const d: Doc = { id, latest: null, stored: null, timer: null, chain: Promise.resolve() }
    doc.current = d
    void leaving.current
      .then(() => getProject(id))
      // 없앤 '과거와 현재' 단계의 옛 자료가 남아 있으면 정리 (2026-12-12)
      .then((p) => (p ? dropRemovedPast(p).catch(() => p) : p))
      // '지형 격자 밖'이라고 잘못 적힌 카드 바로잡기 (2026-12-27)
      .then(async (p) => {
        const q = p && fixOldTerrainNote(p)
        if (q && q !== p) await putProject(q).catch(() => undefined)
        return q
      })
      .then((p) => {
        if (doc.current !== d) return
        if (!p) return setLoadError('프로젝트를 찾을 수 없습니다.')
        d.latest = p
        d.stored = p
        setProject(p)
        // 읽는 사이 다른 창이 저장했을 수 있음
        pull(d)
      })
      .catch(() => doc.current === d && setLoadError('브라우저 저장소를 열 수 없습니다. (사생활 보호 모드 등)'))
    const off = onProjectSaved((m) => {
      if (m.id !== id) return
      if (m.type === 'deleted') stopGone(d)
      else pull(d)
    })
    // 페이지를 떠나거나 다른 창으로 옮기기 전 남은 저장을 처리. 돌아오면 (잠들어 있던 사이) 다른 창이 고친 것을 가져옴
    const onHide = () => void save(d)
    const onVisible = () => (document.visibilityState === 'hidden' ? void save(d) : pull(d))
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      off()
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onVisible)
      // 고치고 바로(0.4초 안에) 목록으로 나가도 마지막 글이 남게
      leaving.current = save(d)
      doc.current = null
    }
  }, [id, save, pull, stopGone])

  const update = useCallback(
    (fn: (draft: Project) => void) => {
      const d = doc.current
      if (!d?.latest) return
      const next = applyUpdate(d.latest, fn)
      if (next === d.latest) return
      d.latest = next
      setProject(next)
      if (d.timer) window.clearTimeout(d.timer)
      d.timer = window.setTimeout(() => void save(d), 400)
    },
    [save],
  )

  return { project, loadError, saveState, update }
}

// 단계 화면들이 같이 쓰는 도판 자료 (2026-12-13 단계 옮길 때 버벅임 없애기).
// 예전에는 ⑥·⑨·⑩·⑪ 화면에 들어갈 때마다 buildDiagramData를 처음부터 다시 해(반경 1.5km 건물 2만여 동에서 약 0.1초)
// 단계를 옮길 때마다 화면이 멈췄음. 프로젝트를 고치면 고친 맨 윗 칸만 새 물건이 되므로(useProject applyUpdate),
// 계산이 읽은 맨 윗 칸이 모두 같은 물건이면 결과도 같다 — 그때는 앞의 결과를 그대로 돌려준다.

import { surveySig } from '../model/survey'
import type { Project } from '../model/types'
import { buildDiagramData, type DiagramData } from './data'

interface Entry {
  /** 계산이 읽은 맨 윗 칸과 그때의 값 (all = 칸 목록을 통째로 훑음 → 모든 칸을 비교) */
  reads: Map<PropertyKey, unknown>
  all: boolean
  keys: PropertyKey[]
  data: DiagramData | null
}

/** 최근 결과 몇 개 (프로젝트를 오가거나 설계안 비교처럼 다른 판을 잠깐 만들어도 앞 것이 남게) */
const MAX = 4
const recent: Entry[] = []

/** 잰 높이는 땅을 바꾸는 값이 같으면 같은 것 — 빈 점을 더하거나 방식만 바꿔도 모형을 '다시 생성'하라고 하지 않게 */
const sameHeights = (a: unknown, b: unknown) => surveySig(a as Project['survey']) === surveySig(b as Project['survey'])

function sameAs(e: Entry, project: Project): boolean {
  const rec = project as unknown as Record<PropertyKey, unknown>
  if (e.all) {
    const keys = Reflect.ownKeys(rec)
    if (keys.length !== e.keys.length || keys.some((k, i) => k !== e.keys[i])) return false
    return keys.every((k) => e.reads.get(k) === rec[k] || (k === 'survey' && sameHeights(e.reads.get(k), rec[k])))
  }
  for (const [k, v] of e.reads) if (rec[k] !== v && !(k === 'survey' && sameHeights(v, rec[k]))) return false
  return true
}

/**
 * buildDiagramData와 같은 결과 — 계산이 읽은 프로젝트 칸이 앞과 모두 같은 물건이면 앞의 결과를 그대로 돌려준다.
 * (결과 물건을 고치지 않는다는 약속은 화면들이 원래 지키던 것과 같음: 같은 화면 안에서도 useMemo로 돌려 썼음)
 */
export function diagramDataOf(project: Project): DiagramData | null {
  for (let i = 0; i < recent.length; i++) {
    const e = recent[i]
    if (!sameAs(e, project)) continue
    if (i) {
      recent.splice(i, 1)
      recent.unshift(e)
    }
    return e.data
  }
  const rec = project as unknown as Record<PropertyKey, unknown>
  const reads = new Map<PropertyKey, unknown>()
  let all = false
  // 계산이 끝난 뒤 누가 이 물건을 들고 있다가 읽어도 열쇠가 바뀌지 않게
  let recording = true
  const watched = new Proxy(rec, {
    get(t, k) {
      const v = t[k]
      if (recording) reads.set(k, v)
      return v
    },
    has(t, k) {
      if (recording) reads.set(k, t[k])
      return k in t
    },
    ownKeys(t) {
      if (recording) all = true
      return Reflect.ownKeys(t)
    },
  })
  let data: DiagramData | null
  try {
    data = buildDiagramData(watched as unknown as Project)
  } finally {
    recording = false
  }
  const keys = Reflect.ownKeys(rec)
  if (all) for (const k of keys) reads.set(k, rec[k])
  recent.unshift({ reads, all, keys, data })
  if (recent.length > MAX) recent.length = MAX
  return data
}

/** 시험용: 기억해 둔 결과를 비움 */
export function clearDiagramDataCache(): void {
  recent.length = 0
}

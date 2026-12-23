// 같은 프로젝트를 창 두 개에서 고쳤을 때 합치기 (2026-12-23 자료 보호).
// 예전엔 창마다 프로젝트 전체를 저장해서, 나중에 저장한 창이 다른 창에서 쓴 글을 알림 없이 지웠음.
//
// 마지막으로 맞췄을 때(base)와 비교해 각자 바꾼 칸만 가져온다. 카드·관찰처럼 번호가 있는 목록은 하나씩 비교하므로
// 서로 다른 카드를 고치면 둘 다 남는다. 같은 칸을 둘 다 고쳤으면 지금 저장하는 쪽(ours)이 남는다 (사용자 결정).
// 바뀌지 않은 칸은 ours의 물건을 그대로 돌려줘, 도판 자료 같은 무거운 계산을 다시 하지 않게 한다.

import { sameJson } from './sameJson'
import type { Project } from './types'

type Rec = Record<string, unknown>

const isPlain = (v: unknown): v is Rec => {
  if (!v || typeof v !== 'object') return false
  const p = Object.getPrototypeOf(v) as unknown
  return p === Object.prototype || p === null
}

/** 번호가 있는 목록이면 그 번호들 (카드·관찰·설계안 id, 출처 source_id, 필지 pnu). 하나라도 없거나 겹치면 null */
function idsOf(list: unknown[]): string[] | null {
  for (const key of ['id', 'source_id', 'pnu']) {
    const ids = list.map((x) => (isPlain(x) ? x[key] : undefined))
    if (ids.every((x): x is string => typeof x === 'string' && x !== '') && new Set(ids).size === ids.length) return ids
  }
  return null
}

function mergeList(base: unknown[], ours: unknown[], theirs: unknown[]): unknown[] | null {
  const ib = idsOf(base)
  const io = idsOf(ours)
  const it = idsOf(theirs)
  if (!ib || !io || !it) return null
  const B = new Map(ib.map((id, i) => [id, base[i]]))
  const O = new Map(io.map((id, i) => [id, ours[i]]))
  const T = new Map(it.map((id, i) => [id, theirs[i]]))
  // 순서: 우리가 순서를 바꾸지 않았으면 저쪽 순서, 바꿨으면 우리 순서. 한쪽에만 있는 것은 그쪽에서의 앞 이웃 바로 뒤에
  const moved = io.filter((id) => B.has(id)).join('\n') !== ib.filter((id) => O.has(id)).join('\n')
  const order = moved ? [...io] : [...it]
  const other = moved ? it : io
  const at = new Set(order)
  other.forEach((id, i) => {
    if (at.has(id)) return
    let k = i - 1
    while (k >= 0 && !at.has(other[k])) k--
    order.splice(k < 0 ? 0 : order.indexOf(other[k]) + 1, 0, id)
    at.add(id)
  })
  const out: unknown[] = []
  for (const id of order) {
    const b = B.get(id)
    const o = O.get(id)
    const t = T.get(id)
    if (o !== undefined && t !== undefined) out.push(merge3(b, o, t))
    // 한쪽이 지운 것: 다른 쪽이 그 사이 고쳤으면 고친 것을 남김 (글을 잃지 않게), 새로 더한 것이면 남김
    else {
      const left = o ?? t
      if (b === undefined || !sameJson(left, b)) out.push(left)
    }
  }
  return out.length === ours.length && out.every((x, i) => x === ours[i]) ? ours : out
}

/** 세 갈래 합치기: base에서 ours·theirs가 각자 바꾼 것을 모음. undefined는 없는 칸 */
export function merge3(base: unknown, ours: unknown, theirs: unknown): unknown {
  if (ours === theirs || sameJson(ours, theirs)) return ours
  if (sameJson(theirs, base)) return ours
  if (Array.isArray(ours) && Array.isArray(theirs)) {
    const m = mergeList(Array.isArray(base) ? base : [], ours, theirs)
    if (m) return m
  } else if (isPlain(ours) && isPlain(theirs)) {
    const b = isPlain(base) ? base : {}
    const out: Rec = {}
    let same = true
    for (const k of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
      const v = merge3(b[k], ours[k], theirs[k])
      if (v !== undefined) out[k] = v
      if (v !== ours[k]) same = false
    }
    return same ? ours : out
  }
  return sameJson(ours, base) ? theirs : ours
}

/** 카드 번호 세기: 둘 다 올렸으면 큰 쪽 (한 번 쓴 번호를 다시 쓰지 않게) */
function mergeCounters(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out = { ...a }
  for (const [k, n] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, n)
  return sameJson(out, a) ? a : out
}

/** 수집 원자료: 커서 속을 비교하지 않고 갈래마다 같은 물건인지로만 */
function mergeCollected(base: Rec, ours: Rec, theirs: Rec): Rec {
  const out: Rec = {}
  let same = true
  for (const k of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const v = theirs[k] === base[k] ? ours[k] : ours[k] === base[k] ? theirs[k] : ours[k]
    if (v !== undefined) out[k] = v
    if (v !== ours[k]) same = false
  }
  return same ? ours : out
}

/** 다른 창이 저장한 것(theirs)과 이 창의 것(ours)을 합침. 달라질 것이 없으면 ours 그대로 */
export function mergeProject(base: Project, ours: Project, theirs: Project): Project {
  const b = base as unknown as Rec
  const o = ours as unknown as Rec
  const t = theirs as unknown as Rec
  const out: Rec = {}
  let same = true
  for (const k of new Set([...Object.keys(o), ...Object.keys(t)])) {
    const v =
      k === 'collected'
        ? mergeCollected((b[k] as Rec) ?? {}, (o[k] as Rec) ?? {}, (t[k] as Rec) ?? {})
        : k === 'counters'
          ? mergeCounters(ours.counters ?? {}, theirs.counters ?? {})
          : k === 'updatedAt'
            ? ours.updatedAt > theirs.updatedAt
              ? ours.updatedAt
              : theirs.updatedAt
            : merge3(b[k], o[k], t[k])
    if (v !== undefined) out[k] = v
    if (v !== o[k]) same = false
  }
  return same ? ours : (out as unknown as Project)
}

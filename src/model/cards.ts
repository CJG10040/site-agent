// 카드 보드에서 쓰는 도우미: 반응(F-12), 근거 추적, MVP 진행

import { isAiCard, isRelation } from './prompts'
import { nowIso } from './project'
import type { Card, Project, Reaction } from './types'

/** 반응에 따른 상태: 동의 계열은 확인, '중요하지 않음'은 제외, 나머지는 검토 중 */
export function setReaction(card: Card, reaction: Reaction | null): void {
  card.reaction = reaction
  card.status = reaction === 'unimportant' ? 'rejected' : reaction === 'agree' || reaction === 'partial' || reaction === 'develop' ? 'confirmed' : 'draft'
  card.updated_at = nowIso()
}

export function patchCard(project: Project, id: string, fn: (c: Card) => void): void {
  const c = project.cards.find((x) => x.id === id)
  if (!c) return
  fn(c)
  c.updated_at = nowIso()
}

/** 카드 → 그 카드를 근거로 쓴 카드들 */
export function dependents(project: Project): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const c of project.cards) for (const r of c.related_card_ids) m.set(r, [...(m.get(r) ?? []), c.id])
  return m
}

/** 선택한 카드의 위(근거)·아래(파생) 줄기 전체 */
export function lineage(project: Project, id: string): Set<string> {
  const byId = new Map(project.cards.map((c) => [c.id, c]))
  const deps = dependents(project)
  const seen = new Set<string>([id])
  const up = [id]
  while (up.length) {
    const cur = byId.get(up.pop()!)
    for (const r of cur?.related_card_ids ?? []) if (!seen.has(r)) seen.add(r), up.push(r)
  }
  const down = [id]
  const seenDown = new Set<string>([id])
  while (down.length) {
    for (const d of deps.get(down.pop()!) ?? []) if (!seenDown.has(d)) seenDown.add(d), seen.add(d), down.push(d)
  }
  return seen
}

export interface MvpProgress {
  label: string
  value: number
  target: number
}

/** 요청서 12장 MVP 성공 기준 */
export function mvpProgress(project: Project): MvpProgress[] {
  const live = project.cards.filter((c) => c.status !== 'rejected')
  return [
    { label: '확인한 사실', value: live.filter((c) => c.type === 'FACT' && c.status === 'confirmed').length, target: 5 },
    { label: '현장 관찰', value: live.filter((c) => c.type === 'OBSERVATION' && c.text.trim()).length, target: 5 },
    { label: '관계', value: live.filter(isRelation).length, target: 5 },
    { label: '긴장', value: live.filter((c) => c.type === 'TENSION').length, target: 3 },
    { label: '설계 질문', value: live.filter((c) => c.type === 'QUESTION').length, target: 3 },
    { label: '설계 가설', value: live.filter((c) => c.type === 'HYPOTHESIS').length, target: 3 },
  ]
}

export function aiCards(project: Project): Card[] {
  return project.cards.filter(isAiCard)
}

/**
 * 학생 카드(⑦ 관찰·⑧ 해석·가설)가 기대는 카드 중 그 카드를 마지막으로 손본 뒤에 글이 바뀐 것 (2026-12-19 사용자 결정: 표시만, 글은 그대로).
 * 사실 카드는 다시 수집·환경 계산·더하거나 뺀 건물로 글이 바뀌면 history에 예전 글이 쌓인다. 학생 카드를 손보거나 '확인함'을 누르면 표시가 사라진다.
 */
export function changedDeps(project: Pick<Project, 'cards'>, card: Card): Card[] {
  if (card.origin === 'data') return []
  const ids = new Set([...card.related_card_ids, ...(card.observation?.links ?? []).map((l) => l.cardId)])
  if (!ids.size) return []
  const out: Card[] = []
  for (const c of project.cards) {
    if (!ids.has(c.id) || c.status === 'rejected') continue
    const last = c.history[c.history.length - 1]
    if (last && last.at > card.updated_at) out.push(c)
  }
  return out
}

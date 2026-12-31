// 기본 도판 (2026-12-31 사용자 결정): 57장 가운데 설계 수업에서 늘 쓰는 것만 한 묶음으로.
// 처음 값은 13장, 학생이 넣고 뺄 수 있음 (이 브라우저에 기억 — 모든 프로젝트에 같음). 다른 도판은 원래 묶음에 그대로.

import { readSetting, writeSetting } from '../lib/storage'
import { ORDERED_PANELS } from './panels'

export const CORE_DEFAULT = ['aerial', 'law', 'envelope', 'terrain', 'sectionA', 'sectionB', 'figure', 'use', 'green', 'roads', 'sun', 'synth', 'synthSite']

const CORE_KEY = 'site-agent:diagram-core'

/** 도판 차례로, 없는 id는 버림. 비었거나 읽을 수 없으면 처음 값 */
export function parseCore(raw: string | null): string[] {
  let ids: unknown = null
  try {
    ids = raw ? JSON.parse(raw) : null
  } catch {
    ids = null
  }
  const want = new Set(Array.isArray(ids) ? ids : [])
  const list = ORDERED_PANELS.filter((p) => want.has(p.id)).map((p) => p.id)
  return list.length ? list : [...CORE_DEFAULT]
}

export const readCore = (): string[] => parseCore(readSetting(CORE_KEY))

export function writeCore(ids: string[]): string[] {
  const list = parseCore(JSON.stringify(ids))
  writeSetting(CORE_KEY, JSON.stringify(list))
  return list
}

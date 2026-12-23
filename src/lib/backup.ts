// 파일로 백업했는지 (2026-12-23 자료 보호).
// 프로젝트는 이 브라우저에만 있어 방문 기록을 지우거나 저장 공간이 모자라면 사라질 수 있음 — 고친 것이 있는데 며칠째 파일로 받지 않았으면 알림.

import type { Project } from '../model/types'
import { readSetting, writeSetting } from './storage'

const DAY = 24 * 60 * 60 * 1000
/** 이만큼 지나면 알림 */
export const BACKUP_DAYS = 3
/** '나중에'를 누르면 이만큼 숨김 */
const LATER_MS = DAY
const LATER_KEY = 'site-agent:backup-later'

export interface BackupState {
  /** 파일로 내보낸 적이 없음 */
  never: boolean
  /** 마지막으로 내보낸 뒤(없으면 만든 뒤) 지난 날 수 */
  days: number
  /** 그 뒤로 고친 것이 있음 */
  changed: boolean
  /** 알릴 때가 됨 */
  due: boolean
}

export function backupState(p: Pick<Project, 'createdAt' | 'updatedAt' | 'lastExportedAt'>, now = Date.now()): BackupState {
  const from = Date.parse(p.lastExportedAt ?? p.createdAt)
  // 내보낸 날을 적는 것도 '고친 때'를 올리므로 몇 초는 봐줌
  const changed = Date.parse(p.updatedAt) - from > 5000
  const days = Math.max(0, Math.floor((now - from) / DAY))
  return { never: !p.lastExportedAt, days, changed, due: changed && days >= BACKUP_DAYS }
}

function laters(): Record<string, number> {
  try {
    const v = JSON.parse(readSetting(LATER_KEY) ?? '{}') as unknown
    return v && typeof v === 'object' ? (v as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/** '나중에'를 눌러 아직 숨기는 중인지 */
export function backupHidden(id: string, now = Date.now()): boolean {
  return now < (laters()[id] ?? 0)
}

export function hideBackup(id: string, now = Date.now()): void {
  // 지난 것은 함께 치움
  const rest = Object.entries(laters()).filter(([, t]) => t > now)
  writeSetting(LATER_KEY, JSON.stringify({ ...Object.fromEntries(rest), [id]: now + LATER_MS }))
}

/** 저장 공간이 모자랄 때 브라우저가 스스로 지우지 않게 부탁함. 이미 허락됐으면 그대로 true, 모르면 null */
export async function askKeepStorage(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null
    return (await navigator.storage.persisted()) || (await navigator.storage.persist())
  } catch {
    return null
  }
}

/** 지금 상태만 봄 (부탁하지 않음) */
export async function storageKept(): Promise<boolean | null> {
  try {
    return navigator.storage?.persisted ? await navigator.storage.persisted() : null
  } catch {
    return null
  }
}

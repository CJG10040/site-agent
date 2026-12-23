// 파일로 백업하라는 알림이 뜰 때 (2026-12-23 자료 보호)
import { describe, expect, test } from 'vitest'
import { backupState } from '../src/lib/backup'
import { applyUpdate } from '../src/model/useProject'
import { fakeProject } from './fixtures/fakeProject'

const NOW = Date.parse('2026-12-23T09:00:00Z')
const at = (days: number, plusMs = 0) => new Date(NOW - days * 86_400_000 + plusMs).toISOString()

describe('백업 알림', () => {
  test('내보낸 뒤 고친 것이 있고 사흘이 지나야 알림', () => {
    expect(backupState({ createdAt: at(30), lastExportedAt: at(5), updatedAt: at(1) }, NOW)).toEqual({ never: false, days: 5, changed: true, due: true })
    expect(backupState({ createdAt: at(30), lastExportedAt: at(2), updatedAt: at(1) }, NOW).due).toBe(false)
    // 내보내면서 날짜를 적느라 '고친 때'가 조금 뒤인 것은 고친 것이 아님
    expect(backupState({ createdAt: at(30), lastExportedAt: at(5), updatedAt: at(5, 40) }, NOW).due).toBe(false)
  })

  test('한 번도 내보내지 않았으면 만든 날부터 셈, 만들기만 하고 손대지 않았으면 알리지 않음', () => {
    expect(backupState({ createdAt: at(4), lastExportedAt: null, updatedAt: at(0) }, NOW)).toMatchObject({ never: true, days: 4, due: true })
    expect(backupState({ createdAt: at(4), lastExportedAt: null, updatedAt: at(4) }, NOW).due).toBe(false)
    expect(backupState({ createdAt: at(1), lastExportedAt: null, updatedAt: at(0) }, NOW).due).toBe(false)
  })

  test('바뀐 것이 없는 고치기는 프로젝트를 새로 만들지 않음 (고친 때가 헛되이 오르지 않게)', () => {
    const p = fakeProject('[시험] 백업')
    expect(applyUpdate(p, (d) => void (d.brief.program = p.brief.program))).toBe(p)
    expect(applyUpdate(p, (d) => void (d.brief.program = '새 글'))).not.toBe(p)
    const q = applyUpdate(p, (d) => void (d.panelSummary = '요약'))
    expect(applyUpdate(q, (d) => void delete d.panelSummary)).not.toBe(q)
  })
})

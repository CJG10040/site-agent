// ⑤ 사실 카드: 출처 칩의 짧은 이름, 틀린 지형 글 바로잡기 (2026-12-27)
import { expect, test } from 'vitest'
import { shortSourceName } from '../src/model/sourceName'
import { fixOldTerrainNote, PUBLIC_TERRAIN_NOTE } from '../src/model/terrainFacts'
import type { Project } from '../src/model/types'
import { fakeProject } from './fixtures/fakeProject'

test('도엽 번호 목록은 장수로, 저작권 표기는 뺌. 짧은 이름은 그대로', () => {
  const codes = Array.from({ length: 28 }, (_, i) => String(900000000 + i)).join(', ')
  expect(shortSourceName(`1:5,000·1:1,000 수치지도 2.0 — 도엽 ${codes} (2024·2025년)`)).toBe('1:5,000·1:1,000 수치지도 2.0 — 도엽 28장 (2024·2025년)')
  expect(shortSourceName('1:5,000 수치지도 2.0 — 도엽 90000000 (2025년)')).toBe('1:5,000 수치지도 2.0 — 도엽 90000000 (2025년)')
  expect(shortSourceName('Copernicus DEM GLO-30 30m (© DLR e.V., © Airbus, Copernicus·ESA)')).toBe('Copernicus DEM GLO-30 30m')
  expect(shortSourceName('GIS건물통합정보')).toBe('GIS건물통합정보')
})

test("'지형 격자 밖'이라고 저장된 카드만 바로잡고, 학생이 고친 글은 그대로", () => {
  const p = fakeProject('[시험] 지형 글') as Project
  const old = '이 대지는 국토지리정보원 지형 격자(광주·전남·전북) 밖이라 오차가 큰 대체 자료를 썼다. 도심의 높낮이는 지형도나 현장에서 다시 확인해야 한다.'
  const card = { ...(p.cards[0] ?? {}), id: 'U-90', auto_key: 'terrain-fallback', text: old, edited: false } as Project['cards'][number]
  expect(fixOldTerrainNote(p)).toBe(p)
  expect(fixOldTerrainNote({ ...p, cards: [card] }).cards[0].text).toBe(PUBLIC_TERRAIN_NOTE)
  const mine = { ...p, cards: [{ ...card, edited: true }] }
  expect(fixOldTerrainNote(mine)).toBe(mine)
})

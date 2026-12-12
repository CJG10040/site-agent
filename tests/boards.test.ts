// 도판 그림 비교 (스냅숏) — 디자인·색을 고칠 때 뜻하지 않게 바뀐 도판을 바로 앎 (작업-방식 §2.7).
// 가짜 대지(tests/fixtures/fakeSite.ts — 브이월드 응답 모양으로 지어낸 동네)로 도판을 모두 그려
// 그려지는 도판은 SVG를 tests/__snapshots__/boards/<도판 id>.svg 와 글자 하나까지 비교한다.
//  - 일부러 바꿨으면: npx vitest run -u 로 저장본을 새로 쓰고, 바뀐 SVG를 커밋 차이(diff)로 확인
//  - 그림판(canvas)이 필요한 도판(브라우저에서만)과 가짜 대지에 자료가 없어 빈 도판은 목록(_목록.txt)에서 상태만 비교
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { ORDERED_PANELS, panelNumber } from '../src/diagrams/panels'
import { DEFAULT_SETTINGS, renderPanel, type RenderedPanel } from '../src/diagrams/render'
import { fakeSiteProject } from './fixtures/fakeSite'

const DIR = './__snapshots__/boards'
const rendered = new Map<string, RenderedPanel>()

const stateOf = (r: RenderedPanel) => {
  const e = r.out.empty
  if (!e) return '그림'
  if (e.startsWith('그리는 중 오류')) return `오류 — ${e.replace('그리는 중 오류: ', '')}`
  return '빈 도판'
}

beforeAll(async () => {
  // 도판에 '올해 − 30년' 같은 글이 있어 날짜를 고정 (해가 바뀌어도 그림이 같게)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T00:00:00+09:00'))
  const d = buildDiagramData(fakeSiteProject()) as DiagramData
  for (const def of ORDERED_PANELS) rendered.set(def.id, await renderPanel(def, d, DEFAULT_SETTINGS, '', '2026-12-01', null))
  vi.useRealTimers()
})

test('도판 목록과 상태 (그림 / 빈 도판 / 오류)', async () => {
  const lines = ORDERED_PANELS.map((def) => `${String(panelNumber(def.id)).padStart(2, '0')} ${def.id} ${def.title} — ${stateOf(rendered.get(def.id)!)}`)
  await expect(lines.join('\n') + '\n').toMatchFileSnapshot(`${DIR}/_목록.txt`)
  // 브라우저 밖에서 그려지는 도판이 줄면(오류가 늘면) 알아챔
  expect(ORDERED_PANELS.filter((d) => stateOf(rendered.get(d.id)!) === '그림').length).toBeGreaterThanOrEqual(27)
})

describe('그려지는 도판 SVG', () => {
  for (const def of ORDERED_PANELS)
    test(`${panelNumber(def.id)} ${def.title}`, async ({ skip }) => {
      const r = rendered.get(def.id)!
      if (r.out.empty) skip()
      await expect(r.svg).toMatchFileSnapshot(`${DIR}/${def.id}.svg`)
    })
})

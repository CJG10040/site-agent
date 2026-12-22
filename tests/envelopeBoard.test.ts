// 10 건축 가능 영역 도판 (2026-12-23 사용자 신고: 안 그려짐): ⑪ 화면은 아무것도 안 넣어도 조례 값으로 덩어리를 그리는데
// 도판만 '⑪에서 정하면 그립니다'로 비어 있었음 → 같은 값으로 그리고 가정을 밝히는지. ⑩ 모형 레이어 조건은 예전 그대로인지.
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { ORDERED_PANELS } from '../src/diagrams/panels'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { envelopeOf, lawCtxAlways, lawCtxOf } from '../src/law/envelopeData'
import { loadOrdinances } from '../src/law/ordinances'
import type { Project } from '../src/model/types'
import { fakeSiteProject } from './fixtures/fakeSite'

// 조례 표는 배포할 때 만들어져 저장소에 없음 → 표가 없을 때로 (띄울 거리 0m로 보고 그렇게 밝힘)
beforeAll(() => void vi.stubGlobal('fetch', async () => new Response('', { status: 404 })))
afterAll(() => void vi.unstubAllGlobals())

const draw = (p: Project) => renderPanel(ORDERED_PANELS.find((x) => x.id === 'envelope')!, buildDiagramData(p) as DiagramData, DEFAULT_SETTINGS, '', '2026-12-01', null, { law: lawCtxAlways(p) })

test('⑪에서 아무것도 안 넣어도 그려지고 가정을 밝힘', async () => {
  const p = fakeSiteProject()
  expect(p.law).toBeUndefined()
  const r = await draw(p)
  expect(r.out.empty).toBeUndefined()
  expect(r.svg).toContain('건축 가능 영역')
  const said = r.out.summary.find((s) => s.startsWith('가정:'))
  expect(said).toContain('주용도를 고르지 않음')
  expect(said).toContain('조례 표가 없어')
  expect(r.out.summary.join('\n')).not.toContain('m(조례)')
  // ⑪ 화면과 같은 띄울 거리
  const run = envelopeOf(buildDiagramData(p) as DiagramData, lawCtxAlways(p), await loadOrdinances())
  expect(r.out.summary.join('\n')).toContain(`건축선에서 ${run.used.road}m`)
})

test('띄울 거리를 넣으면 그 값으로', async () => {
  const p = fakeSiteProject()
  p.law = { envelope: { setbackRoad: 2, setbackSide: 1 } }
  expect((await draw(p)).out.summary.join('\n')).toContain('건축선에서 2m(넣은 값) · 인접 대지에서 1m(넣은 값)')
})

test('⑩ 모형 레이어는 예전처럼 ⑪에서 정했을 때만', () => {
  const p = fakeSiteProject()
  expect(lawCtxOf(p)).toBeNull()
  p.law = { envelope: { setbackRoad: 2 } }
  expect(lawCtxOf(p)).toEqual(lawCtxAlways(p))
})

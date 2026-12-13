// 단계 화면들이 같이 쓰는 도판 자료 (diagrams/dataCache, 2026-12-13): 계산이 읽은 칸이 그대로면 앞 결과를 돌려주고,
// 고치면 다시 만들어 buildDiagramData와 같은 값을 내는지.
import { describe, expect, test } from 'vitest'
import { buildDiagramData } from '../src/diagrams/data'
import { clearDiagramDataCache, diagramDataOf } from '../src/diagrams/dataCache'
import { applyUpdate } from '../src/model/useProject'
import { fakeSiteProject } from './fixtures/fakeSite'

describe('같이 쓰는 도판 자료', () => {
  test('자료와 상관없는 칸(결론 글 등)만 고치면 앞 결과를 그대로', () => {
    clearDiagramDataCache()
    const p = fakeSiteProject()
    const a = diagramDataOf(p)
    expect(a).not.toBeNull()
    expect(diagramDataOf(p)).toBe(a)
    const q = applyUpdate(p, (d) => {
      d.brief.projectName = '이름만 바꿈'
    })
    expect(diagramDataOf(q)).toBe(a)
  })

  test('자료가 바뀌면 다시 만들고, 값은 buildDiagramData와 같음', () => {
    clearDiagramDataCache()
    const p = fakeSiteProject()
    const a = diagramDataOf(p)
    const q = applyUpdate(p, (d) => {
      d.site.radiusM = 250
      d.collectedRadiusM = 250
    })
    const b = diagramDataOf(q)
    expect(b).not.toBe(a)
    expect(JSON.stringify(b)).toBe(JSON.stringify(buildDiagramData(q)))
    // 예전 판으로 돌아가면 기억해 둔 앞 결과
    expect(diagramDataOf(p)).toBe(a)
  })

  test('갈래 하나를 바꾼 수집 원자료도 알아챔', () => {
    clearDiagramDataCache()
    const p = fakeSiteProject()
    const a = diagramDataOf(p)!
    const q = applyUpdate(p, (d) => {
      const bl = d.collected.LT_C_BLDGINFO
      d.collected.LT_C_BLDGINFO = { ...bl, features: bl.features.slice(1) }
    })
    const b = diagramDataOf(q)!
    expect(b).not.toBe(a)
    expect(b.buildings.length).toBe(a.buildings.length - 1)
  })
})

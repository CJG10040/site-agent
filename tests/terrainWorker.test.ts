// 지형 분석 일꾼 (2026-12-12 화면 멈춤 줄이기): 평활·경사·대지 안 높낮이 계산은 일꾼에서 하고 격자는 화면의 것을 다시 붙인다.
// 일꾼에 넘기고 받는 길(복사)을 거쳐도 화면에서 바로 계산한 것과 같은지 (수치지도 있을 때·없을 때).
import { describe, expect, test } from 'vitest'
import { analyzeFrom, analyzeJob, attachGrids, type AnalyzeJob } from '../src/lib/terrainAnalyze'
import { fineTerrain } from '../src/lib/terrainFine'
import { CENTER, circle, fakeNgii, ll, type XY } from './fixtures/fakeTerrain'

const hill = fakeNgii({ contours: [10, 20, 30, 40].map((z, i) => ({ pts: circle(260 - i * 60).map(([x, y]): XY => [x + 40, y - 30]), z })) })
const base = fineTerrain(hill, CENTER, 420)!
const fine = fineTerrain(hill, CENTER, 160)!
const site = { type: 'Polygon' as const, coordinates: [[ll(-20, -15), ll(20, -15), ll(20, 15), ll(-20, 15), ll(-20, -15)]] }

describe('지형 분석 일꾼', () => {
  for (const [name, f] of [
    ['수치지도 없음 (공개 지형만)', null],
    ['수치지도 있음 (2m 섞음)', fine],
  ] as const)
    test(name, () => {
      const direct = analyzeFrom(base, f, CENTER, site, 300)
      expect(direct).not.toBeNull()
      const job: AnalyzeJob = { base, fine: f, center: CENTER, boundary: site, radiusM: 300 }
      const sent = structuredClone(analyzeJob(structuredClone(job)).t)
      const back = attachGrids(sent, base, f)
      expect(back).toEqual(direct)
      expect(Object.keys(back!)).toEqual(Object.keys(direct!))
      // 격자는 화면의 그 객체 그대로
      if (!f) expect(back!.grid).toBe(base)
      expect(back!.fine).toBe(f)
    })
})

// 잰 높이가 모형·도판 지형까지 그대로 가는지 (2026-12-23 실측 높이). 땅·대지·옹벽·잰 값은 모두 지어낸 것.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData, type NgiiData } from '../src/diagrams/data'
import type { XY } from '../src/export/deckLevels'
import { packModel, unpackModel } from '../src/export/modelTransfer'
import { previewSpec } from '../src/export/previewScene'
import { buildSiteModel, modelDataOf, modelNotes, type SiteModel } from '../src/export/siteModel'
import { siteModelTo3dm } from '../src/export/to3dm'
import { siteModelToDxf } from '../src/export/toDxf'
import { wgs84ToUtmk } from '../src/lib/proj'
import { heightAt, withSurvey } from '../src/lib/surveyFit'
import type { TerrainGrid } from '../src/lib/terrain'
import { analyzeFrom } from '../src/lib/terrainAnalyze'
import { compositeGrid, fineTerrain } from '../src/lib/terrainFine'
import { relAt } from '../src/lib/terrainSite'
import { surveyInput } from '../src/model/survey'
import type { SurveyState } from '../src/model/types'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll } from './fixtures/fakeTerrain'

const [CX, CY] = wgs84ToUtmk(CENTER[0], CENTER[1])
const point = (id: string, x: number, y: number, v: number, out?: number) => {
  const [lon, lat] = ll(x, y)
  return { id, lon, lat, v, ...(out === undefined ? {} : { out }) }
}
/** 대지(40 × 30m) 네 모서리 */
const CORNERS: XY[] = [[-20, -15], [20, -15], [20, 15], [-20, 15]]
const abs = (points: SurveyState['points']): SurveyState => ({ mode: 'abs', base: null, baseElev: null, points })

/** 비스듬한 언덕 + (고르면) 남쪽 경계를 따라가는 옹벽 */
function land(wall = false): NgiiData {
  const n = fakeNgii({ contours: [10, 12, 15, 18, 21].map((z, i) => ({ pts: circle(260 - i * 45).map(([x, y]): XY => [x + 40, y + 30]), z })) })
  if (wall) n.walls = [{ geom: { type: 'LineString', coordinates: [ll(40, -15.6), ll(-40, -15.6)] }, kind: '옹벽', top: true, h: 2 }] as NgiiData['walls']
  return n
}

const d0 = buildDiagramData(fakeSiteProject()) as DiagramData
/** siteFineAsync가 하는 일을 화면·일꾼 없이 */
function fineWith(n: NgiiData, s: SurveyState): TerrainGrid {
  const raw = fineTerrain(n, CENTER, 460)!
  return withSurvey({ ...raw, surveyIn: surveyInput(s, d0.boundary, n, raw)! })
}
async function modelOf(n: NgiiData, s: SurveyState | null, cell: number, siteFlat = false): Promise<SiteModel> {
  const fine = s ? fineWith(n, s) : fineTerrain(n, CENTER, 460)!
  return buildSiteModel(modelDataOf({ ...d0, ngii: n } as DiagramData), 250, { grid: compositeGrid(null, fine, CENTER, 270, cell), siteFlat })
}
const elevAt = (m: SiteModel, x: number, y: number) => m.zAt(x, y) + m.origin.elev!
const area = (t: number[]) => {
  let s = 0
  for (let i = 0; i < t.length; i += 9) s += Math.abs((t[i + 3] - t[i]) * (t[i + 7] - t[i + 1]) - (t[i + 6] - t[i]) * (t[i + 4] - t[i + 1])) / 2
  return s
}
function openEdges(t: number[]): number {
  const n = new Map<string, number>()
  const key = (i: number) => [0, 1, 2].map((k) => Math.round(t[i + k] * 1e3)).join()
  for (let i = 0; i < t.length; i += 9) {
    const v = [key(i), key(i + 3), key(i + 6)]
    for (let e = 0; e < 3; e++) {
      const [a, b] = [v[e], v[(e + 1) % 3]]
      if (a === b) continue
      n.set(`${a}|${b}`, (n.get(`${a}|${b}`) ?? 0) + 1)
      n.set(`${b}|${a}`, (n.get(`${b}|${a}`) ?? 0) - 1)
    }
  }
  return [...n.values()].filter((v) => v !== 0).length
}

const ZS = [17.2, 18.1, 19.4, 18.6]
/** 네 모서리 + 앞 도로 + 대지 안 */
const PLAIN = abs([...CORNERS.map(([x, y], i) => point(`c${i}`, x, y, ZS[i])), point('road', 5, 25, 19.9), point('in', 3, 2, 18.8)])
const STEP = abs([point('c0', -20, -15, 18, 16.2), point('c1', 20, -15, 18.4, 16), point('c2', 20, 15, 18.5), point('c3', -20, 15, 18.3, 19.4)])

describe('도판·분석 지형', () => {
  const n = land()
  const fine = fineWith(n, PLAIN)
  const t = analyzeFrom(null, fine, CENTER, d0.boundary, 300)!
  test('2m 지형과 5m 도판 격자 모두 잰 점에서 1cm 안', () => {
    for (const p of PLAIN.points) {
      const [x, y] = wgs84ToUtmk(p.lon, p.lat)
      expect(Math.abs(relAt(t, x, y) + t.z0 - p.v!)).toBeLessThan(0.01)
      expect(Math.abs(heightAt(t.grid, x, y) - p.v!)).toBeLessThan(0.01)
    }
    // 대지 안 높낮이 차도 잰 값으로
    expect(t.site.range).toBeCloseTo(19.4 - 17.2, 1)
  })
  test('잰 곳에서 먼 땅은 그대로', () => {
    const raw = analyzeFrom(null, fineTerrain(n, CENTER, 460), CENTER, d0.boundary, 300)!
    for (const [x, y] of [[120, 80], [-90, -60], [60, -70]]) expect(relAt(t, CX + x, CY + y) + t.z0).toBeCloseTo(relAt(raw, CX + x, CY + y) + raw.z0, 4)
  })
})

describe('3D 모형', () => {
  for (const cell of [2, 4, 5, 10])
    test(`${cell}m 칸: 잰 점에서 모형 땅 = 잰 값, 변 가운데는 직선`, async () => {
      const m = await modelOf(land(), PLAIN, cell)
      const err = PLAIN.points.map((p) => {
        const [x, y] = wgs84ToUtmk(p.lon, p.lat)
        return Math.abs(elevAt(m, x - CX, y - CY) - p.v!)
      })
      const side = CORNERS.map(([x, y], i) => {
        const [a, b] = CORNERS[(i + 1) % 4]
        return Math.abs(elevAt(m, (x + a) / 2, (y + b) / 2) - (ZS[i] + ZS[(i + 1) % 4]) / 2)
      })
      expect(Math.max(...err)).toBeLessThan(0.01)
      expect(m.surveyInfo).toMatchObject({ n: 6, steps: 0 })
      expect(m.surveyInfo!.left).toBeLessThan(0.01)
      expect(Math.max(...side)).toBeLessThan(cell <= 5 ? 0.05 : 0.2)
    })

  let step: SiteModel
  let was: SiteModel
  beforeAll(async () => {
    step = await modelOf(land(true), STEP, 2)
    was = await modelOf(land(true), null, 2)
  })
  test('단: 경계 안쪽은 안쪽 높이, 바깥은 바깥 높이 — 경계에서 수직', () => {
    expect(elevAt(step, 0, -14.97)).toBeCloseTo(18.2, 1)
    expect(elevAt(step, 0, -15.03)).toBeCloseTo(16.1, 1)
    expect(elevAt(step, -19.97, -14.97)).toBeCloseTo(18, 1)
    expect(elevAt(step, -20.03, -15.03)).toBeCloseTo(16.2, 1)
    // 단이 없는 모서리
    expect(elevAt(step, 19.97, 14.97)).toBeCloseTo(18.5, 1)
    expect(elevAt(step, 20.03, 15.03)).toBeCloseTo(18.5, 1)
    expect(step.surveyInfo!.left).toBeLessThan(0.01)
  })
  test('단: 대지 덩어리는 빈틈없이 막히고 바깥 땅보다 아래까지, 더 높은 바깥 땅에는 벽', () => {
    const s = step.siteGround!
    expect(openEdges([...s.top, ...s.side])).toBe(0)
    expect(area(s.top)).toBeCloseTo(1200, 0)
    expect(s.bottom + step.origin.elev!).toBeLessThan(15.1)
    expect(s.wall.length).toBeGreaterThan(0)
    let hi = -Infinity
    for (let i = 2; i < s.wall.length; i += 3) hi = Math.max(hi, s.wall[i])
    expect(hi + step.origin.elev!).toBeCloseTo(19.4, 1)
    // 벽은 바깥이 더 높은 서쪽 위에만
    for (let i = 0; i < s.wall.length; i += 3) expect(s.wall[i] < -19.9 || s.wall[i + 1] > 14.9).toBe(true)
  })
  test('단: 지도에 있던 옹벽은 단이 선 자리에서 또 세우지 않음', () => {
    const near = (m: SiteModel) => m.wallFaces.reduce((k, w) => {
      for (let i = 0; i < w.tris.length; i += 3) if (Math.abs(w.tris[i]) < 18 && Math.abs(w.tris[i + 1] + 15) < 4) k++
      return k
    }, 0)
    expect(near(was)).toBeGreaterThan(0)
    expect(near(step)).toBe(0)
  })
  test('옹벽 옆: 한 값만 넣은 경계의 바깥은 지도 높이, 옹벽 뒤에서 잰 점은 벽 윗면이 덮지 않음', async () => {
    const n = land(true)
    // 남쪽 옹벽(y = −15.6) 옆 두 모서리는 한 값만. 북쪽에는 대지에서 떨어진 옹벽(y = 40), 그 위쪽 2.5m에서 잰 점
    n.walls = [...n.walls, { geom: { type: 'LineString', coordinates: [ll(-40, 40), ll(40, 40)] }, kind: '옹벽', top: true, h: 2 }] as NgiiData['walls']
    const one = abs([point('c0', -20, -15, 18), point('c1', 20, -15, 18.4), point('up', 3, 42.5, 24), point('low', 3, 34, 18.5)])
    for (const cell of [2, 5, 10]) {
      const m = await modelOf(n, one, cell)
      expect(elevAt(m, -19.98, -14.98)).toBeCloseTo(18, 1)
      expect(elevAt(m, 3, 42.5)).toBeCloseTo(24, 1)
      expect(elevAt(m, 3, 34)).toBeCloseTo(18.5, 1)
      expect(m.surveyInfo!.left).toBeLessThan(0.05)
    }
    const m = await modelOf(n, one, 2)
    const map = await modelOf(n, null, 2)
    expect(Math.abs(elevAt(m, 0, -17) - elevAt(map, 0, -17))).toBeLessThan(0.3)
  })
  test('평평하게: 안쪽에서 잰 낮은 값이 아니라 경계 높이가 0', async () => {
    const all = CORNERS.map(([x, y], i) => point(`c${i}`, x, y, 18 + i * 0.3))
    const m = await modelOf(land(), abs([...all, point('pit', 0, 0, 14)]), 2, true)
    expect(m.origin.elev).toBeCloseTo(18, 5)
    // 안쪽만 쟀으면 거기에 맞춘 땅의 경계
    const one = abs([point('pit', 0, 0, 14)])
    const [was, flat] = [await modelOf(land(), one, 2), await modelOf(land(), one, 2, true)]
    const edge = Math.min(...CORNERS.flatMap(([x, y], i) => Array.from({ length: 41 }, (_, k) => elevAt(was, x + ((CORNERS[(i + 1) % 4][0] - x) * k) / 40, y + ((CORNERS[(i + 1) % 4][1] - y) * k) / 40))))
    expect(edge).toBeGreaterThan(14.3)
    expect(flat.origin.elev).toBeCloseTo(edge, 1)
  })
  test('평평하게: 경계에서 잰 값 가운데 가장 낮은 높이가 0', async () => {
    const m = await modelOf(land(), PLAIN, 2, true)
    expect(m.origin.elev).toBeCloseTo(17.2, 5)
    expect(m.zAt(0, 0)).toBe(0)
    expect(elevAt(m, 5, 25)).toBeCloseTo(19.9, 2)
    const s = await modelOf(land(true), STEP, 2, true)
    expect(s.origin.elev).toBeCloseTo(18, 5)
    // 바깥이 더 낮은 남쪽: 덩어리 옆면이 바깥 땅 아래까지
    expect(s.siteGround!.bottom).toBeLessThan(16 - 18 - 0.9)
    expect(openEdges([...s.siteGround!.top, ...s.siteGround!.side])).toBe(0)
    expect(elevAt(s, 0, -15.05)).toBeCloseTo(16.1, 1)
  })
  test('파일: 잰 점이 표고점으로, 일꾼에 넘겨도 같은 땅, 설명에 한 줄', async () => {
    const own = step.spots.filter((s) => s.own)
    expect(own).toHaveLength(7)
    const back = unpackModel(structuredClone(packModel(step)))
    for (const [x, y] of [[0, -14.97], [0, -15.03], [7, 3]]) expect(back.zAt(x, y)).toBe(step.zAt(x, y))
    expect(modelNotes(step, { title: '', address: '', collected: '' }).find(([k]) => k === '실측 높이')?.[1]).toContain('4곳')
    expect(modelNotes(was, { title: '', address: '', collected: '' }).some(([k]) => k === '실측 높이')).toBe(false)
    expect(previewSpec(step)).toBeTruthy()
    const dxf = siteModelToDxf(step, { title: 't', address: 'a', collected: 'c' })
    expect(typeof dxf === 'string' ? dxf : '').toContain('16.20 (measured)')
    const file = await siteModelTo3dm(step, { title: 't', address: 'a', collected: 'c' } as Parameters<typeof siteModelTo3dm>[1])
    expect(file).toBeTruthy()
  }, 60000)
})

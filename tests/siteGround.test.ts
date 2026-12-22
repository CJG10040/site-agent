// ⑩ 내 대지 떼어 내기·평평하게 (2026-12-23): 지형 구멍과 대지 덩어리가 꼭 맞물리는지, 덩어리가 빈틈없이 막혔는지,
// 평평하게 하면 대지에서 가장 낮은 땅이 높이 0이 되고 주변 땅은 그대로인지. 지형·대지는 모두 지어낸 것.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import type { Poly, XY } from '../src/export/deckLevels'
import { filterModel, itemsOfLevel } from '../src/export/modelItems'
import { modelStats } from '../src/export/modelBuild'
import { packModel, unpackModel } from '../src/export/modelTransfer'
import { previewSpec } from '../src/export/previewScene'
import { groundZ } from '../src/export/samplers'
import { cutSite, insetPoly, lineOutside, lowestIn } from '../src/export/siteGround'
import { buildSiteModel, modelDataOf, type SiteModel } from '../src/export/siteModel'
import { siteModelTo3dm } from '../src/export/to3dm'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii } from './fixtures/fakeTerrain'

/** 삼각형 목록을 위에서 본 넓이 */
const area = (t: number[]) => {
  let s = 0
  for (let i = 0; i < t.length; i += 9) s += Math.abs((t[i + 3] - t[i]) * (t[i + 7] - t[i + 1]) - (t[i + 6] - t[i]) * (t[i + 4] - t[i + 1])) / 2
  return s
}
const ringArea = (r: XY[]) => Math.abs(r.reduce((s, q, k) => s + q[0] * r[(k + 1) % r.length][1] - q[1] * r[(k + 1) % r.length][0], 0)) / 2
const polyArea = (p: Poly) => ringArea(p.outer) - p.holes.reduce((s, h) => s + ringArea(h), 0)

/** 짝이 맞지 않는 변의 수 (막힌 덩어리면 0 — 변마다 서로 반대 방향으로 꼭 두 번) */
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

// 울퉁불퉁한 땅 2m 칸
const T = (() => {
  const [cols, rows, cell] = [61, 61, 2]
  const z = new Float32Array(cols * rows)
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) z[r * cols + c] = 3 * Math.sin(c / 5) + 2 * Math.cos(r / 7) + ((c * 7 + r * 13) % 5) * 0.1
  return { cols, rows, x0: -60, y0: 60, cell, z }
})()
const g = { nx: T.cols, ny: T.rows, x0: -61, y0: 61, cell: 2, z: T.z } as Parameters<typeof groundZ>[0] extends infer D ? (D extends { g: infer G } ? G : never) : never
const zAt = groundZ({ g, X0: 0, Y0: 0, z0: 0 })
const SITES: Record<string, Poly[]> = {
  'ㄱ자 땅': [{ outer: [[-23.3, -31.7], [18.9, -22.4], [15.2, 3.6], [36.7, 9.1], [31.4, 28.8], [-27.6, 17.3]], holes: [] }],
  '가운데가 빈 땅': [{ outer: [[-30.5, -28.1], [33.3, -25.7], [29.9, 31.2], [-34.4, 27.9]], holes: [[[-6.3, -7.7], [-4.9, 8.6], [9.7, 6.1], [7.3, -9.2]]] }],
  '칸 선에 꼭 맞는 땅': [{ outer: [[-20, -20], [20, -20], [20, 20], [-20, 20]], holes: [] }],
  '두 덩이': [{ outer: [[-40.3, -40.9], [-11.1, -38.2], [-13.7, -9.4], [-42.6, -12.5]], holes: [] }, { outer: [[5.7, 6.2], [38.4, 3.3], [41.2, 33.9], [9.1, 37.7]], holes: [] }],
}

describe('대지를 지형에서 자르기', () => {
  for (const [name, site] of Object.entries(SITES)) {
    const want = site.reduce((s, p) => s + polyArea(p), 0)
    test(`${name}: 지형 구멍 = 대지 넓이, 윗면은 원래 땅 높이, 덩어리는 빈틈없이 막힘`, () => {
      const s = cutSite(T, site, zAt, false)!
      expect(area(s.top)).toBeCloseTo(want, 1)
      let gone = 0
      for (const v of s.skip) gone += ((v & 1) + ((v >> 1) & 1)) * 2
      expect(gone - area(s.rim)).toBeCloseTo(want, 1)
      for (let i = 0; i < s.top.length; i += 3) expect(Math.abs(s.top[i + 2] - zAt(s.top[i], s.top[i + 1]))).toBeLessThan(1e-3)
      expect(openEdges([...s.top, ...s.side])).toBe(0)
      expect(s.wall).toEqual([])
    })
    test(`${name}: 평평하게 — 바닥은 높이 0, 막힌 덩어리, 벽은 잘린 땅까지`, () => {
      const low = lowestIn(site, zAt)!
      const z = (x: number, y: number) => zAt(x, y) - low
      const s = cutSite({ ...T, z: T.z.map((v) => v - low) }, site, z, true)!
      expect(area(s.top)).toBeCloseTo(want, 1)
      expect(s.top.filter((_, i) => i % 3 === 2).every((v) => v === 0)).toBe(true)
      expect(openEdges([...s.top, ...s.side])).toBe(0)
      let high = 0
      for (let i = 0; i < s.wall.length; i += 3) {
        const [x, y, h] = [s.wall[i], s.wall[i + 1], s.wall[i + 2]]
        expect(h === 0 || Math.abs(h - z(x, y)) < 1e-6).toBe(true)
        high = Math.max(high, h)
      }
      expect(high).toBeGreaterThan(1)
    })
  }

  test('대지 안 등고선은 빼고 밖은 경계까지 남김', () => {
    const [p] = SITES['칸 선에 꼭 맞는 땅']
    expect(lineOutside([[-30, 1], [30, 1]], [p])).toEqual([[[-30, 1], [-20, 1]], [[20, 1], [30, 1]]])
    expect(lineOutside([[-30, 25], [30, 25]], [p])).toEqual([[[-30, 25], [30, 25]]])
  })

  test('아주 조금 안쪽 고리', () => {
    const q = insetPoly(SITES['칸 선에 꼭 맞는 땅'][0], 0.02)
    expect(q.outer.map((v) => v.map((n) => Math.round(n * 100) / 100))).toEqual([[-19.98, -19.98], [19.98, -19.98], [19.98, 19.98], [-19.98, 19.98]])
  })
})

describe('모형 전체', () => {
  let was: SiteModel
  let flat: SiteModel
  beforeAll(async () => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const n = fakeNgii({ contours: [10, 12, 15, 18, 21].map((z, i) => ({ pts: circle(260 - i * 45).map(([x, y]): XY => [x + 40, y + 30]), z })) })
    const data = modelDataOf({ ...d, ngii: n } as DiagramData)
    const grid = fineTerrain(n, CENTER, 270)
    was = await buildSiteModel(data, 250, { grid })
    flat = await buildSiteModel(data, 250, { grid, siteFlat: true })
  })

  test('끄면 높이는 예전 그대로, 대지 땅만 따로', () => {
    expect(was.siteGround?.flat).toBe(false)
    expect(was.siteGround!.top.length).toBeGreaterThan(0)
    expect(was.zAt(0, 0)).toBeCloseTo(0, 5)
  })

  test('켜면 대지 안은 모두 높이 0, 밖은 옮긴 만큼만 다름', () => {
    const s = flat.siteGround!
    expect(s.flat).toBe(true)
    const shift = was.origin.elev! - flat.origin.elev!
    expect(shift).toBeGreaterThan(0)
    const [p] = flat.site
    const c: XY = [p.outer.reduce((a, q) => a + q[0], 0) / p.outer.length, p.outer.reduce((a, q) => a + q[1], 0) / p.outer.length]
    for (const k of [0, 0.5, 0.9]) for (const q of p.outer) expect(flat.zAt(c[0] + (q[0] - c[0]) * k, c[1] + (q[1] - c[1]) * k)).toBe(0)
    for (const [x, y] of [[180, 150], [-190, 60], [60, -200]]) expect(flat.zAt(x, y)).toBeCloseTo(was.zAt(x, y) + shift, 3)
    // 가장 낮은 땅에 맞춤 = 둘레 땅이 바닥보다 낮은 곳이 없음
    for (const q of p.outer) expect(was.zAt(q[0], q[1]) + shift).toBeGreaterThan(-1e-3)
  })

  test('일꾼을 거쳐도 같고, 미리보기에 대지 땅과 둘레 벽이 따로 나옴', () => {
    const m = unpackModel(structuredClone(packModel(flat)))
    expect(m.zAt(1, 1)).toBe(0)
    expect(m.siteGround).toEqual(flat.siteGround)
    const names = previewSpec(m).items.map((i) => i.name)
    expect(names).toEqual(expect.arrayContaining(['지형 면', '대지 땅', '대지 둘레 벽']))
    expect(previewSpec(was).items.map((i) => i.name)).not.toContain('대지 둘레 벽')
    expect(previewSpec(filterModel(flat, [])).items.map((i) => i.name)).not.toContain('대지 땅')
  })

  test('.3dm: 대지 땅이 제 레이어의 막힌 덩어리 하나, 예상 크기도 맞음', async () => {
    const rhino = await (await import('rhino3dm')).default()
    for (const m of [was, flat]) {
      const f = filterModel(m, itemsOfLevel('normal'))
      const bytes = await siteModelTo3dm(f, { title: '[시험]', address: '시험로 1', collected: '2026-12-01' })
      const doc = rhino.File3dm.fromByteArray(bytes)
      const layers = Array.from({ length: doc.layers().count }, (_, i) => doc.layers().get(i).name as string)
      const li = layers.findIndex((n) => n.startsWith('내 대지 땅'))
      expect(li).toBeGreaterThanOrEqual(0)
      const mine: { type: string; closed: boolean }[] = []
      for (let i = 0; i < doc.objects().count; i++) {
        const o = doc.objects().get(i)
        if (o.attributes().layerIndex !== li) continue
        const geo = o.geometry() as unknown as { constructor: { name: string }; isClosed?: boolean; isSolid?: boolean }
        mine.push({ type: geo.constructor.name, closed: !!(geo.isClosed ?? geo.isSolid) })
      }
      expect(mine).toEqual([{ type: m === flat ? 'Extrusion' : 'Mesh', closed: true }])
      expect(layers.some((n) => n.startsWith('대지 둘레 벽'))).toBe(m === flat)
      const r = modelStats(f, 'none').mb / (bytes.length / 1e6)
      expect(r).toBeGreaterThan(0.9)
      expect(r).toBeLessThan(1.4)
    }
  }, 60_000)
})

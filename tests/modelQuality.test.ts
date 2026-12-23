// ⑩ 면 품질 고르기 (2026-12-23 사용자: "품질이 떨어질 때도 있어 품질의 정도를 내가 고르게"). 자료는 모두 지어낸 가짜 동네.
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { DECK_OPTS, deckOpts, groundOpts, lightMesh } from '../src/export/lightMesh'
import { modelStats } from '../src/export/modelBuild'
import { groundCell, qualityOf, withPart, type Quality } from '../src/export/modelQuality'
import { runModelJob } from '../src/export/modelWork'
import { unpackModel } from '../src/export/modelTransfer'
import { previewSpec } from '../src/export/previewScene'
import { modelDataOf, type Poly, type SiteModel } from '../src/export/siteModel'
import { gridNormals, slopeNormal, soften } from '../src/export/softNormals'
import { siteModelTo3dm } from '../src/export/to3dm'
import { compositeGrid, fineTerrain } from '../src/lib/terrainFine'
import type { MeshQuality, RenderModelSettings } from '../src/model/types'
import { CENTER } from './fixtures/fakeTerrain'
import { fakeTown } from './fixtures/fakeTown'

vi.mock('../src/export/textures', async (orig) => ({ ...(await orig<typeof import('../src/export/textures')>()), textureJpeg: async () => new Uint8Array(2000) }))

const LEVELS: MeshQuality[] = ['normal', 'high', 'max']
const all = (q: MeshQuality): Quality => ({ ground: q, road: q, tree: q })

describe('품질 설정', () => {
  test('예전 프로젝트(빈 칸)는 보통, 부분은 단계를 따르다가 따로 고르면 그것만 다름', () => {
    expect(qualityOf(undefined)).toEqual(all('normal'))
    const r: RenderModelSettings = { level: 'detail', items: [], quality: 'high' }
    expect(qualityOf(r)).toEqual(all('high'))
    const a = withPart(r, 'ground', 'max')
    expect(qualityOf(a)).toEqual({ ground: 'max', road: 'high', tree: 'high' })
    // 단계와 같게 되돌리면 '따로 고른 것'이 없어짐
    expect(withPart(a, 'ground', 'high').qualityBy).toBeUndefined()
  })

  test('보통의 땅 칸은 예전과 같고, 올리면 어느 범위에서나 더 잘게 — 하천을 다듬을 수 있는 5m 안, 150만 칸 안', () => {
    expect([150, 300, 600, 1000, 1500, 3000].map((h) => groundCell(h))).toEqual([2, 2, 4, 5, 10, 10])
    for (let h = 150; h <= 3000; h += 50) {
      const [n, hi, mx] = LEVELS.map((q) => groundCell(h, q))
      expect(hi, `${h}m`).toBeLessThan(n)
      expect(mx, `${h}m`).toBeLessThanOrEqual(hi)
      expect(hi).toBeLessThanOrEqual(5)
      expect(((2 * h) / mx) ** 2, `${h}m 칸 수`).toBeLessThan(1.5e6)
    }
  })

  test('도로 면: 보통은 예전 잣대 그대로, 올릴수록 실제 높이에 더 붙고 삼각형이 늘어남', () => {
    const m = (q?: MeshQuality) => ({ samp: { ground: null }, quality: q && all(q) }) as unknown as SiteModel
    expect(deckOpts(m())).toEqual(DECK_OPTS)
    expect(groundOpts(m('normal'))).toEqual(groundOpts(m()))
    // 울퉁불퉁한 200×60m 교차로
    const road: Poly = { outer: [[0, 0], [200, 0], [200, 60], [0, 60]], holes: [] }
    const z = (x: number, y: number) => 0.6 * Math.sin(x / 18) * Math.cos(y / 14)
    const got = LEVELS.map((q) => {
      const f = lightMesh(road, z, deckOpts(m(q)))
      const err: number[] = []
      for (let i = 0; i < f.tris.length; i += 3)
        for (const [u, v, w] of [[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]) {
          const at = (g: (k: number) => number) => g(f.tris[i]) * u + g(f.tris[i + 1]) * v + g(f.tris[i + 2]) * w
          err.push(Math.abs(at((k) => f.zs[k]) - z(at((k) => f.pts[k][0]), at((k) => f.pts[k][1]))))
        }
      return { n: f.tris.length / 3, worst: Math.max(...err) }
    })
    expect(got[1].n).toBeGreaterThan(got[0].n * 1.5)
    expect(got[2].n).toBeGreaterThan(got[1].n * 1.5)
    // 화면에 적는 '높이 오차 2 · 1 · 0.5cm 안' (재어 보는 자리 사이에서 조금 더 벗어날 수 있음)
    got.forEach((g, i) => expect(g.worst, LEVELS[i]).toBeLessThan([0.02, 0.01, 0.005][i] * 1.35))
  })
})

describe('미리보기의 부드러운 명암', () => {
  test('고른 비탈은 그 기울기 방향, 벽 바로 옆 평지는 평평한 그대로', () => {
    const [nx, ny, nz] = slopeNormal((x) => 0.5 * x, 3, 4, 2)
    expect(nx / nz).toBeCloseTo(-0.5)
    expect(ny).toBeCloseTo(0)
    // x = 0에서 3m 벽: 1m 떨어진 평지
    expect(slopeNormal((x) => (x < 0 ? 3 : 0), 1, 0, 2).map((v) => v + 0)).toEqual([0, 0, 1])
  })

  test('격자로 센 방향 = 높이 함수로 센 방향, 자료 없는 칸은 그대로 둠', () => {
    const z = Float32Array.from({ length: 25 }, (_, i) => 0.3 * (i % 5) * 2 - 0.1 * Math.floor(i / 5) * 2)
    z[24] = NaN
    const n = gridNormals({ cols: 5, rows: 5, cell: 2, z })
    // 줄은 북쪽부터라 남쪽으로 갈수록 낮아짐 = 북쪽(+y)으로 오르막
    const want = slopeNormal((x, y) => 0.3 * x + 0.1 * y, 0, 0, 2)
    for (let k = 0; k < 3; k++) expect(n[12 * 3 + k]).toBeCloseTo(want[k], 5)
    expect([...n.slice(72)]).toEqual([0, 0, 0])
  })

  test('크게 꺾인 면(옆면·벽)과 빈 방향은 삼각형 방향 그대로', () => {
    const face = Float32Array.from([0, 0, 1, 1, 0, 0, 0, 0, 1])
    soften(face, [0.1, 0, 0.995, 0, 0, 1, 0, 0, 0])
    expect(face[0]).toBeCloseTo(0.1)
    expect([...face.slice(3)]).toEqual([1, 0, 0, 0, 0, 1])
  })
})

describe('가짜 동네를 품질마다', () => {
  const R = 200
  const made = {} as Record<MeshQuality, SiteModel>
  beforeAll(async () => {
    const d = fakeTown(R, 100)
    const fine = fineTerrain(d.ngii!, CENTER, R + 20)
    for (const q of LEVELS) {
      const { reply } = await runModelJob({ type: 'build', data: modelDataOf(d), half: R, grid: compositeGrid(null, fine, CENTER, R + 20, groundCell(R, q)), quality: q === 'normal' ? undefined : all(q), sizes: true })
      if (reply.type !== 'built') throw new Error('모형을 못 만듦')
      made[q] = unpackModel(structuredClone(reply.model))
    }
  }, 120_000)

  test('일꾼을 거쳐도 품질이 남고, 물체 종류는 같고 땅·면만 촘촘해짐', () => {
    expect(made.max.quality).toEqual(all('max'))
    const spec = LEVELS.map((q) => previewSpec(made[q]))
    const names = spec.map((s) => s.items.map((i) => i.name).sort())
    expect(names[1]).toEqual(names[0])
    expect(names[2]).toEqual(names[0])
    const n = (k: number, name: string) => spec[k].items.find((i) => i.name === name)!.position.length / 9
    expect(n(1, '지형 면')).toBeGreaterThan(n(0, '지형 면') * 1.5)
    expect(n(2, '지형 면')).toBeGreaterThan(n(1, '지형 면') * 1.5)
    for (const k of ['buildings', 'trees', 'lanes', 'decks'] as const) expect(made.max[k].length, k).toBe(made.normal[k].length)
  })

  test('최고에서도 예상 파일 크기가 실제와 가까움', async () => {
    const est = modelStats(made.max, 'none').mb
    const act = (await siteModelTo3dm(made.max, { title: '[시험]', address: '시험로 1', collected: '2026-12-01' }, undefined, { materials: 'none' })).length / 1e6
    expect(est / act).toBeGreaterThan(0.95)
    expect(est / act).toBeLessThan(1.3)
  }, 120_000)
})

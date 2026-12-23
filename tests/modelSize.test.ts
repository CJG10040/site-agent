// ⑩ 3D 예상 파일 크기 (2026-12-18): 화면의 '예상 파일 약 n MB'가 실제로 쓴 .3dm 크기와 가까운지 가짜 동네로 본다.
// 예전 어림은 반경 1km에서 실제의 절반쯤이었음(이 동네 1.2km에서 0.62~0.66배). 틀리면 조금 크게(실제보다 작게 말하면 학생이 놀람).
// 광주 실제 자료에선 +3~10%. 가짜 동네는 반듯해서 라이노가 더 잘 줄여(압축) +5~23%로 나옴 → 실제의 0.95~1.3배면 통과.
// 자료는 모두 지어낸 가짜 동네(tests/fixtures/fakeTown) — 국토지리정보원·유스퀘어 자료 아님.
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { modelStats } from '../src/export/modelBuild'
import { filterModel, itemsOfLevel } from '../src/export/modelItems'
import { drapeCountsOf, sizeCountsOf } from '../src/export/modelSize'
import { packModel, unpackModel } from '../src/export/modelTransfer'
import { runModelJob } from '../src/export/modelWork'
import { buildSiteModel, modelDataOf, type SiteModel } from '../src/export/siteModel'
import { siteModelTo3dm } from '../src/export/to3dm'
import { compositeGrid, fineTerrain } from '../src/lib/terrainFine'
import { CENTER } from './fixtures/fakeTerrain'
import { fakeTown } from './fixtures/fakeTown'

// 무늬 이미지는 캔버스로 그려서 Node에 없음 — 작은 가짜로 (화면에선 '+ 무늬 이미지 약 1MB'로 따로 알림)
vi.mock('../src/export/textures', async (orig) => ({ ...(await orig<typeof import('../src/export/textures')>()), textureJpeg: async () => new Uint8Array(2000) }))

const META = { title: '[시험]', address: '시험로 1', collected: '2026-12-01' }
const actualMb = async (m: SiteModel, materials: 'none' | 'tex') => (await siteModelTo3dm(m, META, undefined, { materials })).length / 1e6

/** 반경 R 가짜 동네 모형 (수치지도 2m 지형을 그 칸 크기로 — 앱과 같은 칸 규칙) */
async function townModel(R: number, block = 100): Promise<SiteModel> {
  const d = fakeTown(R, block)
  // 앱(modelBuild.buildModelFor)과 같은 칸: 300m까지 2m · 600m까지 4m · 1km까지 5m · 그 밖 10m (바탕 지형 없이 세밀 지형만)
  const fine = fineTerrain(d.ngii!, CENTER, R + 20)
  const grid = compositeGrid(null, fine, CENTER, R + 20, R <= 300 ? 2 : R <= 600 ? 4 : R <= 1000 ? 5 : 10)
  return buildSiteModel(modelDataOf(d), R, { grid })
}

const near = (est: number, act: number) => {
  const r = est / act
  return { r: Math.round(r * 100) / 100, ok: r >= 0.95 && r <= 1.3 }
}

describe('3D 예상 파일 크기 ≈ 실제 .3dm', () => {
  // 1km 넘는 범위(10m 지형 칸)는 길 간격을 넓혀 시험이 너무 오래 걸리지 않게
  const CASES: { R: number; block: number; combos: ['light' | 'normal' | 'detail', 'none' | 'tex'][] }[] = [
    { R: 300, block: 100, combos: [['light', 'none'], ['normal', 'none'], ['detail', 'none'], ['detail', 'tex']] },
    { R: 1200, block: 300, combos: [['light', 'none'], ['detail', 'none'], ['detail', 'tex']] },
  ]
  for (const { R, block, combos } of CASES) {
    describe(`가짜 동네 반경 ${R}m`, () => {
      let m: SiteModel
      beforeAll(async () => {
        m = await townModel(R, block)
        m.drapeCounts = drapeCountsOf(m)
      }, 120_000)

      test('동네가 제대로 만들어짐 (건물·도로·인도·하천·다리·나무·횡단보도)', () => {
        expect(m.buildings.length).toBeGreaterThan(50)
        for (const k of ['roads', 'walks', 'rivers', 'decks', 'trees', 'crosswalks', 'lamps', 'fences'] as const) expect(m[k].length, k).toBeGreaterThan(0)
      })

      for (const [level, mat] of combos)
        test(`${level} · 재질 ${mat}`, async () => {
          const f = filterModel(m, itemsOfLevel(level))
          const est = modelStats(f, mat).mb
          const act = await actualMb(f, mat)
          expect(near(est, act), `예상 ${est.toFixed(2)}MB / 실제 ${act.toFixed(2)}MB`).toMatchObject({ ok: true })
        }, 120_000)
    })
  }
})

describe('세는 방법', () => {
  test('모형 일꾼이 센 삼각형 수 = 화면에서 센 것 (일꾼을 거쳐도 같음)', async () => {
    const d = fakeTown(300)
    const grid = fineTerrain(d.ngii!, CENTER, 320)
    const { reply } = await runModelJob(structuredClone({ type: 'build' as const, data: modelDataOf(d), half: 300, grid, sizes: true }))
    if (reply.type !== 'built') throw new Error(reply.type)
    const fromWorker = unpackModel(structuredClone(reply.model))
    expect(fromWorker.drapeCounts).toBeTruthy()
    const here = await buildSiteModel(modelDataOf(d), 300, { grid })
    expect(fromWorker.drapeCounts).toEqual(drapeCountsOf(here))
    // 일꾼에 다시 보내도(packModel) 남음
    expect(packModel(fromWorker).drapeCounts).toEqual(fromWorker.drapeCounts)
  })

  test('항목을 끄면 그 몫이 빠짐 (도로 면·인도를 끄면 얹은 면 꼭짓점이 줄고, 다 끄면 지형만)', async () => {
    const m = await townModel(300)
    const all = sizeCountsOf(m)
    const noRoads = sizeCountsOf(filterModel(m, itemsOfLevel('detail').filter((i) => i !== 'roads' && i !== 'walks')))
    expect(noRoads.drapeV).toBeLessThan(all.drapeV)
    // 대지 땅 덩어리(2026-12-23)는 지형 항목을 따라가고 따로 셈 → 빼고 보면 지형 면만 남음
    const ground = filterModel(m, ['terrain'])
    expect(ground.siteGround).toBeTruthy()
    expect(sizeCountsOf(ground).soupV).toBeGreaterThan(0)
    const terrainOnly = sizeCountsOf({ ...ground, siteGround: null, terrain: { ...ground.terrain!, cut: undefined } })
    expect(terrainOnly.drapeV + terrainOnly.stripV + terrainOnly.soupV + terrainOnly.extr + terrainOnly.trees).toBe(0)
    expect(terrainOnly.gridV).toBeGreaterThan(0)
  })
})

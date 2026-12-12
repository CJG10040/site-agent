// ⑩ 모형 일꾼 (2026-12-12 화면 멈춤 줄이기): 모형 계산·3D 미리보기 자료는 일꾼에서 만들어 화면으로 옮긴다.
// 일꾼에 넘기고 받는 길(structuredClone — postMessage와 같은 복사)을 거쳐도 화면에서 바로 만든 것과 같은지 본다.
// 넘길 수 없는 값(함수 등)이 섞이면 structuredClone이 DataCloneError를 던져 여기서 잡힘 (예전 다리 상판 참조 문제).
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { filterModel, itemsOfLevel } from '../src/export/modelItems'
import { packModel, unpackModel } from '../src/export/modelTransfer'
import { runModelJob, type ModelJob, type ModelReply } from '../src/export/modelWork'
import { sceneFromSpec, type PreviewSpec } from '../src/export/previewMesh'
import { previewSpec } from '../src/export/previewScene'
import { buildSiteModel, MODEL_DATA_KEYS, modelDataOf, type SiteModel } from '../src/export/siteModel'
import type { TerrainGrid } from '../src/lib/terrain'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll, type XY } from './fixtures/fakeTerrain'

const HALF = 250
const rect = (x0: number, y0: number, x1: number, y1: number) => ({ type: 'Polygon' as const, coordinates: [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]] })

/** 가짜 대지 + 가짜 수치지도(언덕 등고선, 남북 도로 면, 동서 하천, 하천 위 다리) */
function fakeData(): DiagramData {
  const d = buildDiagramData(fakeSiteProject()) as DiagramData
  const n = fakeNgii({ contours: [10, 20, 30, 40].map((z, i) => ({ pts: circle(220 - i * 50).map(([x, y]): XY => [x + 60, y + 80]), z })) })
  n.roads = [rect(24, -300, 36, 300)]
  n.water = [
    { geom: rect(-300, -60, 300, -40), kind: 'water' },
    { geom: rect(-300, -75, 300, -25), kind: 'bank' },
  ]
  n.bridges = [{ geom: rect(24, -80, 36, -20), name: '시험교', kind: '도로교', length: 60, width: 12, height: null, deck: 'bridge', river: '시험천' }]
  return { ...d, ngii: n }
}

/** 일꾼에 넘기고 받기 (postMessage처럼 복사) */
async function viaWorker(job: ModelJob): Promise<ModelReply> {
  const { reply } = await runModelJob(structuredClone(job))
  return structuredClone(reply)
}

let d: DiagramData
let grid: TerrainGrid | null
let direct: SiteModel
let fromWorker: SiteModel

beforeAll(async () => {
  d = fakeData()
  grid = fineTerrain(d.ngii!, CENTER, HALF + 20)
  direct = await buildSiteModel(modelDataOf(d), HALF, { grid })
  const r = await viaWorker({ type: 'build', data: modelDataOf(d), half: HALF, grid, dims: { floorApt: 3 } })
  if (r.type !== 'built') throw new Error(r.type === 'error' ? r.message : r.type)
  fromWorker = unpackModel(r.model)
})

describe('모형 일꾼', () => {
  test('가짜 대지로 건물·지형·다리가 있는 모형이 만들어짐', () => {
    expect(grid).not.toBeNull()
    expect(direct.buildings.length).toBeGreaterThan(5)
    expect(direct.terrain).not.toBeNull()
    expect(direct.decks.length).toBeGreaterThan(0)
  })

  test('넘기는 자료는 모형 계산에 쓰는 칸만', () => {
    expect(Object.keys(modelDataOf(d)).sort()).toEqual([...MODEL_DATA_KEYS].sort())
  })

  test('일꾼에서 만든 모형 = 화면에서 만든 모형 (어림 치수 포함)', async () => {
    const withDims = await buildSiteModel(modelDataOf(d), HALF, { grid, dims: { floorApt: 3 } })
    expect(packModel(fromWorker)).toEqual(packModel(withDims))
    // 높이 재기 함수(땅·도로·물·상판)도 같은 값
    for (let x = -HALF; x <= HALF; x += 25)
      for (let y = -HALF; y <= HALF; y += 25) {
        expect(fromWorker.zAt(x, y)).toBe(withDims.zAt(x, y))
        expect(fromWorker.roadAt(x, y)).toBe(withDims.roadAt(x, y))
        expect(fromWorker.waterAt(x, y)).toBe(withDims.waterAt(x, y))
      }
    for (const [i, dk] of fromWorker.decks.entries()) expect(dk.zTop(dk.polys[0].outer[0][0], dk.polys[0].outer[0][1])).toBe(withDims.decks[i].zTop(dk.polys[0].outer[0][0], dk.polys[0].outer[0][1]))
  })

  test('3D 미리보기 자료: 일꾼을 거쳐도 같음', async () => {
    const items = itemsOfLevel('detail')
    const here = previewSpec(filterModel(direct, items))
    const r = await viaWorker({ type: 'preview', model: packModel(filterModel(direct, items)) })
    if (r.type !== 'preview') throw new Error(r.type)
    expect(r.spec).toEqual(here)
    expect(here.triangles).toBeGreaterThan(1000)
  })

  test('미리보기 자료 → three.js 장면: 순서·이름·그림자·삼각형 수 그대로', () => {
    const spec: PreviewSpec = previewSpec(filterModel(direct, itemsOfLevel('detail')))
    const parts = sceneFromSpec(spec)
    expect(parts.group.children.length).toBe(spec.items.length)
    expect(parts.triangles).toBe(spec.triangles)
    spec.items.forEach((it, i) => {
      const o = parts.group.children[i] as unknown as { name: string; castShadow: boolean; geometry: { getAttribute: (n: string) => { array: Float32Array } } }
      expect(o.name).toBe(it.name)
      expect(o.geometry.getAttribute('position').array).toBe(it.position)
      if (it.kind !== 'lines') expect(o.castShadow).toBe(it.cast)
    })
    const names = spec.items.map((it) => it.name)
    expect(names).toContain('지형 면')
    expect(names).toContain('주변 건물')
    expect(names).toContain('다리·고가 상판·교각')
    parts.dispose()
  })
})

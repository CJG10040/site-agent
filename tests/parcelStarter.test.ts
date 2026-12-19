// 필지 바닥 파일 왕복 (2026-12-19): ⑩ 설계안 칸에서 필지를 골라 바닥 .3dm을 받고 → 라이노에서 그 위에 그려 → 다시 올리면 제자리.
//  - 만든 파일을 앱의 읽기로 다시 읽으면 바닥이 같은 위치·높이 (옮기지 않아도 됨: 지구 기준점 = 대지 중심)
//  - 주변 필지 레이어에 그린 건물은 '학생이 더한 건물'이 되고, 그 필지의 자료 건물은 모두 빠짐 (3D·도판·일조가 같은 기록을 씀)
// 자료는 모두 지어낸 가짜 대지·언덕 — 국토지리정보원·유스퀘어 자료 아님. 라이노 대신 rhino3dm으로 바닥 파일에 상자를 그려 넣어 흉내.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { read3dm, type Read3dmResult } from '../src/export/read3dm'
import { buildSiteModel, modelDataOf, type SiteModel } from '../src/export/siteModel'
import { DESIGN_LAYER, FLOOR_ROOT, isStarterRef, neighborLayer, parseStarter, REF_ROOT, starterFromLayers, starterPlan, starterTo3dm, type StarterPlan } from '../src/export/starter3dm'
import { free, loadRhino } from '../src/export/to3dm'
import { fineTerrain } from '../src/lib/terrainFine'
import { wgs84ToUtmk } from '../src/lib/proj'
import { editsOf } from '../src/model/edits'
import { applyNeighborChanges, neighborChanges } from '../src/model/starterApply'
import type { Project } from '../src/model/types'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, type XY } from './fixtures/fakeTerrain'

const HALF = 200
/** 가짜 대지의 필지 '2 대' (서쪽 위, 건물1·건물2가 들어 있음) · '5 대' (동쪽 아래, 건물8·건물9) */
const P2 = '0000000000100020000'
const P5 = '0000000000100050000'

let project: Project
let data: DiagramData
let model: SiteModel
let plan: StarterPlan
let bytes: Uint8Array
let res: Read3dmResult

beforeAll(async () => {
  project = fakeSiteProject()
  // 남서쪽이 낮은 비탈 언덕 (필지마다 바닥 높이가 다르게)
  const n = fakeNgii({ contours: [10, 20, 30, 40].map((z, i) => ({ pts: circle(260 - i * 60).map(([x, y]): XY => [x + 60, y + 80]), z })) })
  data = { ...(buildDiagramData(project) as DiagramData), ngii: n }
  model = await buildSiteModel(modelDataOf(data), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
  // '1 대'는 직접 그린 대지 바로 밑 필지 — 내 대지에 이미 들어가 따로 넣지 않음
  plan = starterPlan(model, [P2, P5, 'no-such-parcel', '0000000000100010000'])
  bytes = await starterTo3dm(model, plan, { title: '[시험]' })
  res = await read3dm(bytes)
}, 120_000)

describe('바닥 정하기', () => {
  test('내 대지 + 고른 주변 필지, 없는 필지·대지 밑 필지는 뺌', () => {
    expect(plan.floors.map((f) => f.key)).toEqual(['site', P2, P5])
    expect(plan.floors[0].layer).toBe(DESIGN_LAYER)
    expect(plan.floors[1].layer).toBe(neighborLayer('2 대'))
  })

  test('평평한 판 높이 = 필지 둘레 땅 높이의 가운뎃값, 비탈이라 필지마다 다름', () => {
    for (const f of plan.floors) {
      expect(f.z).toBeGreaterThanOrEqual(f.zMin - 1e-6)
      expect(f.z).toBeLessThanOrEqual(f.zMax + 1e-6)
    }
    // 대지 중심 지면 = 0 이니 내 대지 판은 0 근처
    expect(Math.abs(plan.floors[0].z)).toBeLessThan(3)
    expect(new Set(plan.floors.map((f) => f.z.toFixed(1))).size).toBeGreaterThan(1)
  })
})

describe('만든 파일 → 앱이 다시 읽기', () => {
  test('끝까지 쓴 작은 파일, 미터, 지구 기준점 = 대지 중심 (올릴 때 옮기지 않음)', () => {
    expect(bytes.length).toBeLessThan(3_000_000)
    expect(res.scale).toBe(1)
    expect(res.anchor).not.toBeNull()
    const [ax, ay] = wgs84ToUtmk(res.anchor!.lon, res.anchor!.lat)
    const [cx, cy] = wgs84ToUtmk(data.center[0], data.center[1])
    expect(Math.hypot(ax - cx, ay - cy)).toBeLessThan(0.01)
  })

  test('어느 레이어가 어느 필지인지 적혀 있고, 바닥·참고 레이어는 매스로 읽지 않음', () => {
    const info = parseStarter(res.strings)!
    expect(info.design).toBe(DESIGN_LAYER)
    expect(info.parcels.map((p) => p.pnu)).toEqual([P2, P5])
    expect(info.parcels[0].layer).toBe(neighborLayer('2 대'))
    const paths = res.layers.map((l) => l.path)
    expect(paths.some((p) => p.startsWith(`${FLOOR_ROOT}::`))).toBe(true)
    expect(paths.some((p) => p.startsWith(`${REF_ROOT}::둘레 건물`))).toBe(true)
    expect(paths.some((p) => p.startsWith(`${REF_ROOT}::땅`))).toBe(true)
    // 삼각형이 있는 레이어는 모두 앱이 넣은 것 (모델링할 레이어는 비어 있음)
    for (const l of res.layers.filter((x) => x.triangles > 0)) expect(isStarterRef(info, l.path), l.path).toBe(true)
  })

  test('평평한 바닥: 같은 위치(1mm 안)·같은 높이', () => {
    for (const f of plan.floors) {
      const path = res.layers.find((l) => l.path.startsWith(`${FLOOR_ROOT}::${f.label} 바닥 평평`))!.path
      const P = res.meshes[path].positions
      let b = [Infinity, Infinity, -Infinity, -Infinity]
      for (let i = 0; i < P.length; i += 3) {
        expect(P[i + 2]).toBeCloseTo(f.z, 6)
        b = [Math.min(b[0], P[i]), Math.min(b[1], P[i + 1]), Math.max(b[2], P[i]), Math.max(b[3], P[i + 1])]
      }
      let w = [Infinity, Infinity, -Infinity, -Infinity]
      for (const p of f.polys) for (const [x, y] of p.outer) w = [Math.min(w[0], x), Math.min(w[1], y), Math.max(w[2], x), Math.max(w[3], y)]
      for (let k = 0; k < 4; k++) expect(Math.abs(b[k] - w[k])).toBeLessThan(0.001)
    }
  })

  test('땅 모양 바닥: 점마다 모형의 땅 높이', () => {
    const f = plan.floors[1]
    const P = res.meshes[`${FLOOR_ROOT}::${f.label} 바닥 땅 모양`].positions
    expect(P.length).toBeGreaterThan(9)
    for (let i = 0; i < P.length; i += 3) expect(P[i + 2]).toBeCloseTo(model.zAt(P[i], P[i + 1]), 3)
  })

  test('고른 주변 필지의 옛 건물은 꺼 둔 참고 레이어로', () => {
    const old = res.layers.find((l) => l.path.includes('바뀔 옛 건물'))!
    const around = res.layers.find((l) => l.path.includes('둘레 건물'))!
    // 필지 2에 건물1·2, 필지 5에 건물8·9
    expect(old.objects).toBe(4)
    expect(around.objects).toBeGreaterThan(0)
  })
})

describe('그려서 다시 올리기', () => {
  /** 바닥 파일을 열어 레이어에 상자를 그려 넣고 저장 (라이노에서 모델링한 것 흉내) */
  async function drawOn(boxes: { layer: string; x: number; y: number; w: number; z: number; h: number }[]): Promise<Read3dmResult> {
    const rhino = await loadRhino()
    const doc = rhino.File3dm.fromByteArray(bytes)!
    const layers = doc.layers()
    const idx = new Map<string, number>()
    for (let i = 0; i < layers.count; i++) {
      const L = layers.get(i)
      idx.set(L.fullPath, L.index)
      free(L)
    }
    for (const b of boxes) {
      const mesh = new rhino.Mesh()
      const vs = mesh.vertices()
      const fs = mesh.faces()
      const [x0, y0, x1, y1] = [b.x - b.w / 2, b.y - b.w / 2, b.x + b.w / 2, b.y + b.w / 2]
      for (const z of [b.z, b.z + b.h]) for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) vs.add(x, y, z)
      for (const q of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) fs.addQuadFace(q[0], q[1], q[2], q[3])
      const at = new rhino.ObjectAttributes()
      at.layerIndex = idx.get(b.layer)!
      doc.objects().addMesh(mesh, at)
      free(mesh)
      free(at)
    }
    const out = doc.toByteArray()
    free(doc)
    return read3dm(out)
  }

  test('내 대지 매스는 그 자리·높이 그대로, 주변 필지 건물은 옛 건물을 빼고 들어감', async () => {
    const site = plan.floors[0]
    const p2 = plan.floors[1]
    const back = await drawOn([
      { layer: DESIGN_LAYER, x: 0, y: 0, w: 20, z: site.z, h: 15 },
      { layer: p2.layer, x: -90, y: 60, w: 30, z: p2.z, h: 24 },
    ])
    const info = parseStarter(back.strings)!
    // 매스: 파일 좌표 그대로 (상자 아래가 평평한 바닥 높이)
    const m = back.meshes[DESIGN_LAYER]
    expect(Math.min(...m.positions.filter((_, i) => i % 3 === 2))).toBeCloseTo(site.z, 6)
    expect(Math.min(...m.positions.filter((_, i) => i % 3 === 0))).toBeCloseTo(-10, 6)

    // 주변 필지 2: 더한 건물 1동(높이 24m, 필지 번호), 자료 건물1·건물2를 뺌. 필지 5는 그린 게 없어 그대로
    const changes = neighborChanges(data, info, back.meshes, [p2.layer, plan.floors[2].layer], { dx: 0, dy: 0, dz: 0, rot: 0 }, '[시험] 바닥.3dm', '2026-12-19T00:00:00Z')
    expect(changes).toHaveLength(1)
    const c = changes[0]
    expect(c.found).toBe(true)
    expect(c.adds).toHaveLength(1)
    expect(c.adds[0].pnu).toBe(P2)
    expect(c.adds[0].heightM).toBeCloseTo(24, 0)
    expect(c.hides.map((h) => h.name).sort()).toEqual(['건물1', '건물2'])

    // 프로젝트에 반영 → 도판·3D가 쓰는 자료에서 옛 건물이 빠지고 새 건물이 그 자리에
    const p = { ...project, edits: applyNeighborChanges(editsOf(project), changes) }
    const d2 = buildDiagramData(p) as DiagramData
    const names = d2.buildings.map((b) => b.name)
    expect(names).not.toContain('건물1')
    expect(names).not.toContain('건물2')
    expect(names).toContain('건물3')
    const added = d2.buildings.find((b) => b.src === 'user')!
    expect(added.heightM).toBeCloseTo(24, 0)
    const ring = (added.geom.type === 'Polygon' ? added.geom.coordinates[0] : added.geom.coordinates[0][0]).map(([lo, la]) => wgs84ToUtmk(lo, la))
    const [cx, cy] = wgs84ToUtmk(data.center[0], data.center[1])
    const xs = ring.map(([x]) => x - cx)
    const ys = ring.map(([, y]) => y - cy)
    // 칸 경계로 바꾼 발자국이라 칸 크기(1.5m 안) 만큼만 어긋남
    expect(Math.min(...xs)).toBeCloseTo(-105, -0.5)
    expect(Math.max(...xs)).toBeCloseTo(-75, -0.5)
    expect(Math.min(...ys)).toBeCloseTo(45, -0.5)
    expect(Math.max(...ys)).toBeCloseTo(75, -0.5)
  })

  test('같은 필지를 다시 올리면 전에 더한 건물을 바꿈 (쌓이지 않음)', async () => {
    const p2 = plan.floors[1]
    const once = await drawOn([{ layer: p2.layer, x: -90, y: 60, w: 30, z: p2.z, h: 24 }])
    const twice = await drawOn([{ layer: p2.layer, x: -100, y: 50, w: 20, z: p2.z, h: 9 }])
    const info = parseStarter(once.strings)!
    const place = { dx: 0, dy: 0, dz: 0, rot: 0 }
    const e1 = applyNeighborChanges(editsOf(project), neighborChanges(data, info, once.meshes, [p2.layer], place, 'a.3dm', 't1'))
    const p1 = { ...project, edits: e1 }
    const d1 = buildDiagramData(p1) as DiagramData
    const e2 = applyNeighborChanges(editsOf(p1), neighborChanges(d1, info, twice.meshes, [p2.layer], place, 'b.3dm', 't2'))
    expect(e2.adds).toHaveLength(1)
    expect(e2.adds[0].heightM).toBeCloseTo(9, 0)
    // 두 번째에는 이미 뺀 건물이 자료에 없어 빼기가 늘지 않음
    expect(e2.hides).toHaveLength(2)
  })
})

describe('파일 안 표가 지워졌을 때', () => {
  test('레이어 이름으로 바닥·참고 레이어는 여전히 매스로 읽지 않음', () => {
    const info = parseStarter({}) ?? starterFromLayers(res.layers.map((l) => l.path))
    expect(info).not.toBeNull()
    expect(info!.parcels).toEqual([])
    for (const l of res.layers.filter((x) => x.triangles > 0)) expect(isStarterRef(info, l.path), l.path).toBe(true)
    // 보통 파일(⑩ 렌더링 모델 등)은 바닥 파일로 보지 않음
    expect(starterFromLayers(['건물', '지형 면 (2m 칸)', '설계 매스'])).toBeNull()
  })
})

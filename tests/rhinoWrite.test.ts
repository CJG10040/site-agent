// ⑩ 3D 라이노 .3dm 쓰기 (2026-12-18): 큰 모형에서 라이노 모듈(wasm) 메모리가 모자라면 toByteArray가 쓰다 만 앞부분을
// 알림 없이 돌려줬음 (1.5km '자세히'에서 128MB에 잘린 파일). 이제는
//  - 끝까지 쓴 파일인지(맨 끝 '파일 끝' 표시와 길이) 보고, 덜 써졌으면 내려받기로 넘기지 않고 알아듣게 멈춤
//  - 브라우저가 되면 메모리 16GB까지 쓰는 64비트판 라이노 모듈을 씀 (32비트판은 2GB)
// 실제로 2GB를 넘기는 모형은 시험에서 몇 분·수 GB가 들어, 잘린 파일은 라이노가 돌려준 바이트를 잘라 흉내 낸다.
// 자료는 모두 지어낸 가짜 대지 — 국토지리정보원·유스퀘어 자료 아님.
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { buildSiteModel, modelDataOf, type SiteModel } from '../src/export/siteModel'
import { hasWasm64, is3dmComplete, loadRhino, rhinoMemoryBits, RhinoTooBigError, siteModelTo3dm, write3dm } from '../src/export/to3dm'
import { read3dm, type Read3dmResult } from '../src/export/read3dm'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll, type XY } from './fixtures/fakeTerrain'

// 무늬 이미지는 캔버스로 그려서 Node에 없음 — 작은 가짜로
vi.mock('../src/export/textures', async (orig) => ({ ...(await orig<typeof import('../src/export/textures')>()), textureJpeg: async () => new Uint8Array(2000) }))

const HALF = 200
const META = { title: '[시험]', address: '시험로 1', collected: '2026-12-01' }
const rect = (x0: number, y0: number, x1: number, y1: number) => ({ type: 'Polygon' as const, coordinates: [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]] })

/** 가짜 대지 + 가짜 수치지도(언덕 등고선, 남북 도로 면, 동서 하천, 하천 위 다리) */
function fakeData(): DiagramData {
  const d = buildDiagramData(fakeSiteProject()) as DiagramData
  const n = fakeNgii({ contours: [10, 20, 30].map((z, i) => ({ pts: circle(180 - i * 50).map(([x, y]): XY => [x + 40, y + 60]), z })) })
  n.roads = [rect(24, -220, 36, 220)]
  n.water = [
    { geom: rect(-220, -60, 220, -40), kind: 'water' },
    { geom: rect(-220, -75, 220, -25), kind: 'bank' },
  ]
  n.bridges = [{ geom: rect(24, -80, 36, -20), name: '시험교', kind: '도로교', length: 60, width: 12, height: null, deck: 'bridge', river: '시험천' }]
  return { ...d, ngii: n }
}

let model: SiteModel
let whole: Uint8Array

beforeAll(async () => {
  const d = fakeData()
  model = await buildSiteModel(modelDataOf(d), HALF, { grid: fineTerrain(d.ngii!, CENTER, HALF + 20) })
  whole = await siteModelTo3dm(model, META, undefined, { materials: 'tex' })
}, 120_000)

afterEach(() => {
  vi.restoreAllMocks()
})

describe('끝까지 쓴 .3dm인지 알아봄', () => {
  test('가짜 대지 모형을 다 쓴 파일은 통과', () => {
    expect(whole.length).toBeGreaterThan(100_000)
    expect(is3dmComplete(whole)).toBe(true)
  })

  test('중간에 끊긴 파일은 잡음 (반, 끝 1바이트 모자람, 2의 거듭제곱 길이 — 실제로 잘린 모양)', () => {
    const pow2 = 2 ** Math.floor(Math.log2(whole.length))
    for (const n of [Math.floor(whole.length / 2), whole.length - 1, whole.length - 20, pow2, 31, 0]) expect(is3dmComplete(whole.slice(0, n)), `길이 ${n}`).toBe(false)
    // 뒤에 찌꺼기가 붙어도 (적힌 길이와 다름)
    const longer = new Uint8Array(whole.length + 8)
    longer.set(whole)
    expect(is3dmComplete(longer)).toBe(false)
  })

  test('잘린 바이트를 받으면 내려받기로 넘기지 않고 알아듣게 멈춤', () => {
    const cut = whole.slice(0, 2 ** 16)
    expect(() => write3dm({ toByteArray: () => cut })).toThrow(RhinoTooBigError)
    expect(() => write3dm({ toByteArray: () => cut })).toThrow(/끝까지 쓰지 못했습니다.*범위를 줄이거나 디테일 단계를 낮추거나/)
    expect(write3dm({ toByteArray: () => whole })).toBe(whole)
  })

  test('라이노 모듈이 잘린 파일을 돌려줘도 모형 내려받기는 실패로 알림 (예전엔 잘린 파일을 그대로 내려받음)', async () => {
    const rhino = await loadRhino()
    const real = rhino.File3dm.prototype.toByteArray
    vi.spyOn(rhino.File3dm.prototype, 'toByteArray').mockImplementation(function (this: InstanceType<typeof rhino.File3dm>) {
      const b = real.call(this)
      return b.slice(0, 2 ** Math.floor(Math.log2(b.length)))
    })
    await expect(siteModelTo3dm(model, META, undefined, { materials: 'none' })).rejects.toThrow(RhinoTooBigError)
  })
})

describe('라이노 모듈 64비트판', () => {
  test('브라우저(여기선 Node)가 되면 64비트판을 씀', async () => {
    await loadRhino()
    expect(rhinoMemoryBits()).toBe(hasWasm64() ? 64 : 32)
    // 시험 돌리는 Node 24는 됨 — 안 되면 이 시험이 64비트판을 실제로 시험하지 못한 것
    expect(hasWasm64()).toBe(true)
  })

  test('64비트판을 못 쓰는 브라우저에선 32비트판으로 같은 파일을 만듦', async () => {
    vi.resetModules()
    vi.spyOn(WebAssembly, 'validate').mockReturnValue(false)
    const fresh = await import('../src/export/to3dm')
    const b = await fresh.siteModelTo3dm(model, META, undefined, { materials: 'tex' })
    expect(fresh.rhinoMemoryBits()).toBe(32)
    expect(fresh.is3dmComplete(b)).toBe(true)
    // 64비트판으로 만든 것과 같은 크기 (두 판이 같은 라이노 코드)
    expect(b.length).toBe(whole.length)
  }, 60_000)

  test('.3dm 올리기(⑩ 설계안)도 두 판이 같게 읽음', async () => {
    const sum = (r: Read3dmResult) => ({ units: r.units, anchor: r.anchor, layers: r.layers, kinds: r.objects.map((o) => `${o.kind}/${o.status}/${o.triangles}`), bbox: r.bbox })
    const r64 = await read3dm(whole)
    expect(rhinoMemoryBits()).toBe(64)
    expect(r64.objects.length).toBeGreaterThan(20)
    vi.resetModules()
    vi.spyOn(WebAssembly, 'validate').mockReturnValue(false)
    const fresh = await import('../src/export/read3dm')
    const r32 = await fresh.read3dm(whole)
    expect((await import('../src/export/to3dm')).rhinoMemoryBits()).toBe(32)
    expect(sum(r32)).toEqual(sum(r64))
  }, 60_000)

  test('32비트판에서 메모리가 모자라면 2GB 한도와 다른 브라우저를 알려 줌', async () => {
    vi.resetModules()
    vi.spyOn(WebAssembly, 'validate').mockReturnValue(false)
    const fresh = await import('../src/export/to3dm')
    await fresh.loadRhino()
    expect(() => fresh.write3dm({ toByteArray: () => whole.slice(0, 1000) })).toThrow(/2GB까지만.*최신 크롬·엣지·파이어폭스/)
  })
})

describe('석축·옹벽 (2026-12-23)', () => {
  test('석축은 돌 무늬 재질과 무늬 자리로, 옹벽은 콘크리트로 — 땅 면은 격자 점을 같이 씀', async () => {
    const d = fakeData()
    const n = d.ngii!
    const line = (y: number) => ({ type: 'LineString' as const, coordinates: [ll(-90, y), ll(-10, y)] })
    n.walls = [
      { geom: line(100), kind: '석축', h: 3, top: true },
      { geom: line(60), kind: '옹벽', h: 2, top: true },
    ] as typeof n.walls
    const m = await buildSiteModel(modelDataOf(d), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
    expect(m.wallFaces.filter((w) => w.kind !== '교대').map((w) => w.sort).sort()).toEqual(['concrete', 'stone'])
    const rhino = await loadRhino()
    const doc = rhino.File3dm.fromByteArray(await siteModelTo3dm(m, META, undefined, { materials: 'tex' }))
    const mats = doc.materials()
    const found: Record<string, { mat: string; uv: number; v: number }> = {}
    let ground = 0
    let abut = 0
    for (let i = 0; i < doc.objects().count; i++) {
      const o = doc.objects().get(i)
      const a = o.attributes()
      const g = o.geometry() as InstanceType<typeof rhino.Mesh>
      // 다리 끝의 교대는 상판·교각 레이어에 (2026-12-23)
      if (a.name === '교대 벽면') {
        abut++
        expect(doc.layers().get(a.layerIndex).name).toBe('상판·교각')
      } else if (/벽면|윗머리/.test(a.name)) found[a.name] = { mat: a.materialIndex >= 0 ? (mats.get(a.materialIndex)?.name ?? '') : '', uv: g.textureCoordinates().count, v: g.vertices().count }
      if (a.name === '지형') ground = g.vertices().count
    }
    expect(Object.keys(found).sort()).toEqual(['석축 높이 3m 벽면', '석축 높이 3m 윗머리', '옹벽 높이 2m 벽면', '옹벽 높이 2m 윗머리'])
    expect(abut).toBe(m.wallFaces.filter((w) => w.kind === '교대').length)
    const face = found['석축 높이 3m 벽면']
    expect(face.mat).toContain('석축 돌면')
    expect(face.uv).toBe(face.v)
    expect(found['옹벽 높이 2m 벽면'].mat).not.toContain('돌면')
    if (ground) expect(ground).toBeLessThan(m.terrain!.cols * m.terrain!.rows * 1.2)
  }, 60_000)
})

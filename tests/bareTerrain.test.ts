// 공개 지형에서 건물 높이 거르기 (2027-01-02, lib/bareTerrain.ts) — 식으로 만든 가짜 땅과 지어낸 건물만.
import { describe, expect, test } from 'vitest'
import { analyzeFrom } from '../src/lib/terrainAnalyze'
import { bareGround, bareGroundAsync, footprintsOf } from '../src/lib/bareTerrain'
import { utmkToWgs84 } from '../src/lib/proj'
import type { TerrainGrid } from '../src/lib/terrain'

const X0 = 942000
const Y0 = 1685000
const N = 90 // 900m
const rect = (x0: number, y0: number, x1: number, y1: number) => ({
  type: 'Polygon' as const,
  coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => utmkToWgs84(X0 + x, Y0 - y) as number[])],
})

/** x: 동쪽, y: 남쪽 (m) */
function grid(f: (x: number, y: number) => number, source: TerrainGrid['source'] = 'mapterhorn'): TerrainGrid {
  const z = new Float32Array(N * N)
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) z[r * N + c] = f((c + 0.5) * 10, (r + 0.5) * 10)
  return { x0: X0, y0: Y0, cell: 10, nx: N, ny: N, z, source, version: null }
}
/** 참값과의 가장 큰 차 (pad: 건물 벽에서 안으로 이만큼 들어온 곳만, 없으면 전체) */
const worst = (g: TerrainGrid, f: (x: number, y: number) => number, pad?: number) => {
  let m = 0
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const x = (c + 0.5) * 10
      const y = (r + 0.5) * 10
      if (pad !== undefined && (x < 360 + pad || x > 540 - pad || y < 360 + pad || y > 480 - pad)) continue
      m = Math.max(m, Math.abs(g.z[r * N + c] - f(x, y)))
    }
  return m
}
const big = rect(360, 360, 540, 480)
/** 건물 20m, 위성 영상처럼 가장자리가 30m에 걸쳐 번짐 */
const bump = (x: number, y: number) => {
  const d = Math.hypot(Math.max(360 - x, 0, x - 540), Math.max(360 - y, 0, y - 480))
  return 20 * Math.max(0, 1 - d / 30)
}

describe('공개 지형의 건물 높이', () => {
  test('평지의 큰 건물: 20m 솟은 땅이 건물 안쪽은 2m 안으로, 30m 간격이라 뭉개진 가장자리는 덜 깎임(12m 안)', () => {
    const g = grid((x, y) => 30 + bump(x, y))
    const b = bareGround(g, [big])
    expect(worst(g, () => 30)).toBe(20)
    expect(worst(b, () => 30, 30)).toBeLessThan(2)
    expect(worst(b, () => 30)).toBeLessThan(12)
    expect(b.bare).toBe(true)
  })

  test('비탈의 큰 건물: 비탈은 지키고 건물만 깎음', () => {
    const slope = (x: number) => 30 + x * 0.1
    const b = bareGround(grid((x, y) => slope(x) + bump(x, y)), [big])
    expect(worst(b, slope, 30)).toBeLessThan(2.5)
    expect(worst(b, slope)).toBeLessThan(11)
  })

  test('건물이 있어도 솟지 않은 비탈은 그대로 (30cm 안)', () => {
    const slope = (x: number) => 30 + x * 0.1
    const homes = Array.from({ length: 60 }, (_, i) => rect(300 + (i % 10) * 25, 300 + Math.floor(i / 10) * 25, 312 + (i % 10) * 25, 312 + Math.floor(i / 10) * 25))
    const b = bareGround(grid(slope), homes)
    let m = 0
    for (let r = 25; r < 50; r++) for (let c = 25; c < 60; c++) m = Math.max(m, Math.abs(b.z[r * N + c] - slope((c + 0.5) * 10)))
    expect(m).toBeLessThan(0.3)
  })

  test('집·아파트가 한쪽에 빽빽한 비탈, 숲 옆 평지, 골짜기, 능선: 솟지 않았으면 깎지도 들어 올리지도 않음', () => {
    const row = (dx: number, dy: number, w: number, h: number) => {
      const l: ReturnType<typeof rect>[] = []
      for (let x = 450; x < 800; x += dx) for (let y = 200; y < 700; y += dy) l.push(rect(x, y, x + w, y + h))
      return l
    }
    const homes = row(20, 20, 12, 12)
    const flats = row(60, 40, 50, 22)
    const lands: ((x: number) => number)[] = [(x) => 30 + x * 0.0875, (x) => 30 + x * 0.18, (x) => (x < 440 ? 40 : 30), (x) => 30 + (x - 450) ** 2 / 1200, (x) => 60 - Math.abs(x - 620) * 0.15]
    for (const f of lands) for (const b of [homes, flats]) expect(worst(bareGround(grid(f), b), f)).toBeLessThan(0.1)
  })

  test('범위 밖 건물만 있으면 거르지 않은 것으로', () => {
    const g = grid(() => 30)
    expect(bareGround(g, [rect(5000, 5000, 5100, 5100)])).toBe(g)
  })

  test('국토지리정보원·수치지도 지형, 건물이 없는 곳은 받은 격자 그대로', () => {
    for (const s of ['ngii', 'map'] as const) {
      const g = grid((x, y) => 30 + bump(x, y), s)
      expect(bareGround(g, [big])).toBe(g)
    }
    const g = grid(() => 30)
    expect(bareGround(g, [])).toBe(g)
  })

  test('빈 칸(NaN)은 빈 칸으로, 받은 격자는 고치지 않음', () => {
    const g = grid((x, y) => (x < 100 ? NaN : 30 + bump(x, y)))
    const z = g.z.slice()
    const b = bareGround(g, [big])
    expect(g.z).toEqual(z)
    for (let k = 0; k < z.length; k++) expect(Number.isNaN(b.z[k])).toBe(Number.isNaN(z[k]))
  })

  test('나눠 계산해도 같고, 같은 격자·건물이면 같은 물건', async () => {
    const g = grid((x, y) => 30 + bump(x, y))
    const l = [big]
    const a = await bareGroundAsync(g, l)
    expect(a.z).toEqual(bareGround(g, l).z)
    expect(await bareGroundAsync(g, l)).toBe(a)
  })

  test('건물 도형 모으기: 같은 자료면 같은 배열, 자료가 바뀌면 새로', () => {
    const a = { features: [{ geometry: big }] }
    const b = { features: [{ geometry: big }, { geometry: null }] }
    expect(footprintsOf(a, b)).toHaveLength(2)
    expect(footprintsOf(a, b)).toBe(footprintsOf(a, b))
    expect(footprintsOf(a, undefined)).toHaveLength(1)
    expect(footprintsOf(undefined, undefined)).toHaveLength(0)
  })
})

describe('공개 지형의 구멍', () => {
  /** 가운데가 deep만큼 꺼진 반지름 r인 웅덩이 */
  const hole = (x: number, y: number, r: number, deep: number) => deep * Math.max(0, Math.min(1, (r - Math.hypot(x - 450, y - 450)) / 30))
  const at = (g: TerrainGrid, x: number, y: number) => g.z[Math.floor(y / 10) * N + Math.floor(x / 10)]

  test('평지·비탈 도로의 100m 구멍은 건물 자료가 없어도 메움 (8m → 가운데 1.5m 안, 벽처럼 꺾인 가장자리는 반 안쪽)', () => {
    for (const f of [() => 28, (x: number) => 28 + x * 0.03]) {
      const b = bareGround(grid((x, y) => f(x) - hole(x, y, 55, 8)), [])
      expect(Math.abs(at(b, 455, 455) - f(455))).toBeLessThan(1.5)
      expect(worst(b, f)).toBeLessThan(4.5)
      expect(b.bare).toBeUndefined()
    }
  })

  test('하천·골짜기·넓은 웅덩이·얕은 웅덩이는 그대로', () => {
    const lands: ((x: number, y: number) => number)[] = [
      (x) => (Math.abs(x - 450) < 40 ? 20 : 30),
      (x, y) => (Math.abs(x - y) < 50 ? 20 : 30),
      (x) => 30 + (x - 450) ** 2 / 1200,
      (x, y) => 30 - hole(x, y, 200, 15),
      (x, y) => 30 - hole(x, y, 55, 3),
    ]
    for (const f of lands) {
      const g = grid(f)
      expect(bareGround(g, [])).toBe(g)
    }
  })
})

describe('대지 안 높낮이 차', () => {
  const at = utmkToWgs84(X0 + 450, Y0 - 450) as [number, number]
  // 평지에 한 칸만 9m 튐
  const spike = (x: number, y: number) => (Math.abs(x - 455) < 5 && Math.abs(y - 455) < 5 ? 39 : 30)
  const diff = (g: TerrainGrid, s: ReturnType<typeof rect>) => {
    const t = analyzeFrom(g, null, at, s, 300)!
    return t.site.range
  }
  test('거른 공개 지형의 큰 대지는 튀는 칸을 빼고 잼, 작은 대지와 다른 지형은 최저~최고 그대로', () => {
    const wide = rect(380, 380, 520, 520)
    const small = rect(430, 430, 480, 480)
    expect(diff({ ...grid(spike), bare: true }, wide)).toBeLessThan(0.1)
    expect(diff({ ...grid(spike), bare: true }, small)).toBe(9)
    expect(diff(grid(spike, 'ngii'), wide)).toBe(9)
  })
})

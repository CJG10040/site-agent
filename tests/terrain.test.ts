// 지형 (등고선 → 땅) — 가장 자주 고쳤고, 고친 것이 다른 데를 깨 온 곳 (작업-방식 §2.7).
// 식으로 만든 작은 가짜 땅(고른 비탈·표고점만 있는 평지·포물면 언덕·V자 골짜기)에서 '이 자리 높이가 이 범위'를 본다.
// 파일 머리 설명의 각 단계(lib/terrainFine.ts)마다 하나씩: 평평한 삼각형 보정·곡면 보간·성긴 곳 부드럽게·골짜기 잇기·꼭대기 올리기.
import { afterEach, describe, expect, test } from 'vitest'
import { shapeGround, type ShapeInput } from '../src/export/groundShape'
import { sampleAt, type TerrainGrid } from '../src/lib/terrain'
import { CURVE, fineTerrain, SKEL } from '../src/lib/terrainFine'
import { abs, CENTER, circle, fakeNgii, type FakeMap, type XY } from './fixtures/fakeTerrain'

function build(m: FakeMap, half: number): TerrainGrid {
  const g = fineTerrain(fakeNgii(m), CENTER, half)
  if (!g) throw new Error('지형을 만들지 못함')
  return g
}

/** 대지 중심 기준 m 자리의 높이 */
function at(g: TerrainGrid, x: number, y: number): number {
  const [X, Y] = abs(x, y)
  return sampleAt(g, g.z, X, Y)
}

/** 둘레 r m 고리 36점 평균 */
function ringMean(f: (x: number, y: number) => number, cx: number, cy: number, r: number): number {
  let s = 0
  for (let k = 0; k < 36; k++) s += f(cx + r * Math.cos((k * Math.PI) / 18), cy + r * Math.sin((k * Math.PI) / 18))
  return s / 36
}

afterEach(() => {
  // 스위치를 바꾼 시험이 있어도 다음 시험은 앱 그대로
  CURVE.on = true
  SKEL.on = true
})

describe('고른 비탈 (평행한 등고선)', () => {
  // 북쪽으로 20m마다 5m 오름 (25% 비탈)
  const slope = (y: number) => 50 + (y / 20) * 5
  const contours: { pts: XY[]; z: number }[] = []
  for (let y = -400; y <= 400; y += 20) contours.push({ pts: [[-500, y], [500, y]], z: slope(y) })

  test('평면은 평면 그대로 — 곡면 보간·평평한 삼각형 보정이 휘지 않음 (오차 5cm 안)', () => {
    const g = build({ contours }, 200)
    let worst = 0
    for (let x = -150; x <= 150; x += 7) for (let y = -150; y <= 150; y += 7) worst = Math.max(worst, Math.abs(at(g, x, y) - slope(y)))
    expect(worst).toBeLessThan(0.05)
  })

  test('비탈 위 표고점 둘레에 고깔이 생기지 않음 (4·10·20m 고리 평균이 표고점 높이와 5cm 안)', () => {
    const g = build({ contours, spots: [{ x: 3, y: 10, z: slope(10) }] }, 200)
    for (const r of [4, 10, 20]) expect(Math.abs(ringMean((x, y) => at(g, x, y), 3, 10, r) - slope(10))).toBeLessThan(0.05)
  })
})

describe('등고선 없는 평지, 표고점만 (300m 간격)', () => {
  const grid = (f: (x: number, y: number) => number) => {
    const spots: { x: number; y: number; z: number }[] = []
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) {
        const x = i * 300 + (j % 2) * 37
        const y = j * 300 + (i % 2) * 23
        spots.push({ x, y, z: f(x, y) })
      }
    return build({ contours: [], spots }, 400)
  }

  test('가짜 언덕 없음 — 평면 위 표고점을 이으면 평면 (안쪽 ±250m 오차 10cm 안)', () => {
    // 2026-12-03 '성긴 삼각형 메우기'가 표고점마다 둘레가 절벽인 평평한 판을 만들었음 — 그러면 여기서 수십 cm~1m 어긋남
    const plane = (x: number) => 20 + x / 100
    const g = grid(plane)
    let worst = 0
    for (let x = -250; x <= 250; x += 5) for (let y = -250; y <= 250; y += 5) worst = Math.max(worst, Math.abs(at(g, x, y) - plane(x)))
    expect(worst).toBeLessThan(0.1)
  })

  test('외딴 표고점 둘레 고깔이 0.25m 아래 (휘어진 땅에서 4·10·20m 고리 평균을 참 땅과 비교)', () => {
    // 2026-12-10 광천동에서 잰 값 0.01~0.16m — '0.2m 아래라 닫음'. 성긴 곳 부드럽게(자연 이웃 보간)의 성질
    const bowl = (x: number, y: number) => 20 + (x * x + y * y) / 40000 + x / 200
    const g = grid(bowl)
    for (const r of [4, 10, 20]) {
      const diff = ringMean((x, y) => at(g, x, y), 0, 0, r) - ringMean(bowl, 0, 0, r)
      expect(Math.abs(diff)).toBeLessThan(0.25)
    }
  })
})

describe('포물면 언덕 (둥근 꼭대기·능선)', () => {
  // z = 90 − r²/2000, 5m 등고선 15~85m
  const hill = (r: number) => 90 - (r * r) / 2000
  const contours: { pts: XY[]; z: number }[] = []
  for (let z = 15; z <= 85; z += 5) contours.push({ pts: circle(Math.sqrt((90 - z) * 2000), 144), z })
  const meanErr = (g: TerrainGrid) => {
    let s = 0
    let n = 0
    for (let x = -250; x <= 250; x += 9)
      for (let y = -250; y <= 250; y += 9) {
        const r = Math.hypot(x, y)
        if (r > 250) continue
        s += Math.abs(at(g, x, y) - hill(r))
        n++
      }
    return s / n
  }

  test('등고선 사이 높이는 두 등고선 사이', () => {
    const g = build({ contours, spots: [{ x: 0, y: 0, z: 90 }] }, 300)
    // r 200(70m)과 r ≈ 223.6(65m) 사이, r 141.4(80m)와 173.2(75m) 사이
    for (const [r, lo, hi] of [
      [212, 65, 70],
      [160, 75, 80],
    ] as const)
      for (let k = 0; k < 8; k++) {
        const v = at(g, r * Math.cos((k * Math.PI) / 4), r * Math.sin((k * Math.PI) / 4))
        expect(v).toBeGreaterThanOrEqual(lo - 0.01)
        expect(v).toBeLessThanOrEqual(hi + 0.01)
      }
  })

  test('곡면 보간이 둥근 땅을 덜 깎음 — 평균 오차 0.12m 아래, 평면 삼각형의 60% 아래', () => {
    // 2026-12-10 '능선 곡면 보간': 평면 삼각형은 둥근 등성이를 깎음 (무등산 자락 능선 1.34 → 0.96m)
    const curved = meanErr(build({ contours, spots: [{ x: 0, y: 0, z: 90 }] }, 300))
    CURVE.on = false
    const flat = meanErr(build({ contours, spots: [{ x: 0, y: 0, z: 90 }] }, 300))
    expect(curved).toBeLessThan(0.12)
    expect(curved).toBeLessThan(flat * 0.6)
  })

})

describe('한 높이 등고선에만 둘러싸인 곳 (꼭대기·움푹한 곳)', () => {
  // 위가 넓고 옆이 가파른 땅: 맨 안 등고선 r 100m, 바깥으로 8m마다 5m씩 (contourFill은 이웃 등고선이 가까워야 위아래를 가림)
  const mesa = (top: number, dir: 1 | -1) => {
    const cs: { pts: XY[]; z: number }[] = []
    for (let k = 0; k <= 12; k++) cs.push({ pts: circle(100 + k * 8, 144), z: top - dir * k * 5 })
    return cs
  }

  test('꼭대기 표고점이 없으면 맨 위 등고선 안을 올림 — 간격의 45%(2.25m)까지만', () => {
    // 너무 올리면 자료가 받치지 않는 가짜 언덕, 안 올리면 산꼭대기가 판처럼 평평
    const top = at(build({ contours: mesa(85, 1) }, 300), 0, 0)
    expect(top).toBeGreaterThan(85.5)
    expect(top).toBeLessThanOrEqual(85 + 2.25 + 0.05)
  })

  test('움푹한 곳은 내림 (바깥이 높으면) — 간격의 45%까지만', () => {
    const bottom = at(build({ contours: mesa(15, -1) }, 300), 0, 0)
    expect(bottom).toBeLessThan(14.5)
    expect(bottom).toBeGreaterThanOrEqual(15 - 2.25 - 0.05)
  })
})

describe('V자 골짜기 (골짜기 잇기)', () => {
  // 바닥은 북쪽으로 60m마다 5m 오름, 양옆 ±150m에서는 같은 높이가 100m 남쪽 — 등고선이 위쪽을 가리키는 V
  const contours: { pts: XY[]; z: number }[] = []
  for (let k = -6; k <= 6; k++) {
    const y = k * 60
    contours.push({ pts: [[-450, y - 300], [-150, y - 100], [0, y], [150, y - 100], [450, y - 300]], z: 50 + k * 5 })
  }
  const floor = (y: number) => 50 + (y / 60) * 5

  test('골짜기 바닥이 두 등고선 사이를 곧게 내려감 (±0.3m)', () => {
    const g = build({ contours }, 250)
    for (const y of [15, 30, 45]) expect(Math.abs(at(g, 0, y) - floor(y))).toBeLessThan(0.3)
  })

  test('골짜기 잇기를 끄면 바닥이 위 등고선 쪽으로 메워짐 — 이 시험이 골짜기 잇기를 잡는지 확인', () => {
    SKEL.on = false
    const g = build({ contours }, 250)
    expect(at(g, 0, 45) - floor(45)).toBeGreaterThan(0.6)
  })
})

test('올린 도엽 밖은 비움 (높이 없음)', () => {
  const slope = (y: number) => 50 + (y / 20) * 5
  const contours: { pts: XY[]; z: number }[] = []
  for (let y = -400; y <= 400; y += 20) contours.push({ pts: [[-500, y], [500, y]], z: slope(y) })
  const g = build({ contours, sheetHalf: 100 }, 200)
  expect(at(g, 0, 0)).toBeCloseTo(slope(0), 1)
  expect(at(g, 160, 0)).toBeNaN()
  expect(at(g, 0, -160)).toBeNaN()
})

describe('건물 자리 평평하게 (3D 모형 땅 사본만)', () => {
  // 따로 만든 2m 격자 (EPSG:5179 숫자만 빌림 — 실제 장소 아님). 모형 원점 (1100, 1900)
  const grid = (k: number): TerrainGrid => {
    const nx = 100
    const ny = 100
    const z = new Float32Array(nx * ny)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[j * nx + i] = 30 + k * (1000 + (i + 0.5) * 2 - 1100)
    return { x0: 1000, y0: 2000, cell: 2, nx, ny, z, source: 'map', version: null }
  }
  const square = (h: number): XY[] => [[-h, -h], [h, -h], [h, h], [-h, h], [-h, -h]]
  const input = (pads: ShapeInput['pads']): ShapeInput => ({ X0: 1100, Y0: 1900, half: 80, roads: [], noRoad: [], water: [], hd: [], pads })
  /** 모형 좌표 (x, y)가 든 칸의 높이 */
  const cellAt = (g: TerrainGrid, x: number, y: number) => g.z[Math.floor((g.y0 - (1900 + y)) / g.cell) * g.nx + Math.floor((1100 + x - g.x0) / g.cell)]

  test('완만한 땅(20m 건물에 0.4m 차): 발자국 안은 둘레 가운뎃값 한 높이, 원래 지형은 그대로', () => {
    const g = grid(0.02)
    const before = g.z.slice()
    const r = shapeGround(g, input([[{ outer: square(10), holes: [] }]]))
    expect(r.stats.pads).toBe(1)
    expect(r.stats.padsSkipped).toBe(0)
    const inside: number[] = []
    for (let x = -8; x <= 8; x += 2) for (let y = -8; y <= 8; y += 2) inside.push(cellAt(r.grid, x, y))
    const level = inside[0]
    for (const v of inside) expect(v).toBeCloseTo(level, 5)
    expect(level).toBeCloseTo(30, 1)
    // 판에서 3m 넘게 떨어진 곳은 원래 땅
    expect(cellAt(r.grid, 20, 0)).toBeCloseTo(cellAt(g, 20, 0), 5)
    // 도판·환경 계산이 쓰는 원래 격자는 안 바뀜 (사본만 고침)
    expect(Array.from(g.z)).toEqual(Array.from(before))
    expect(r.grid.z).not.toBe(g.z)
  })

  test('가파른 땅(20m 건물에 4m 차, 반 층 1.5m 넘음)은 반지하·단진 건물로 보고 그대로', () => {
    const g = grid(0.2)
    const r = shapeGround(g, input([[{ outer: square(10), holes: [] }]]))
    expect(r.stats.pads).toBe(0)
    expect(r.stats.padsSkipped).toBe(1)
    expect(Array.from(r.grid.z)).toEqual(Array.from(g.z))
  })
})

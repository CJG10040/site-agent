// 잰 높이(실측)를 지형 격자에 맞추는 계산 (lib/surveyFit) — 지어낸 땅으로만.
import { describe, expect, it } from 'vitest'
import { cornersOf, FADE, fitSurvey, insideRings, mapHeightAt, stepRead, type FitGrid, type FitResult, type P2, type ReadBy, type SurveyInput, type SurveyPt } from '../src/lib/surveyFit'

/** 식으로 만든 격자 (가운데가 0,0) */
function grid(f: (x: number, y: number) => number, cell = 2, half = 100): FitGrid {
  const n = Math.round((2 * half) / cell)
  const g: FitGrid = { x0: -half, y0: half, nx: n, ny: n, cell, z: new Float32Array(n * n) }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) g.z[r * n + c] = f(g.x0 + (c + 0.5) * cell, g.y0 - (r + 0.5) * cell)
  return g
}

function read(g: FitGrid, z: Float32Array, x: number, y: number, by: ReadBy = 'bilinear'): number {
  const fc = (x - g.x0) / g.cell - 0.5
  const fr = (g.y0 - y) / g.cell - 0.5
  const [c, r] = [Math.floor(fc), Math.floor(fr)]
  const [u, v] = [fc - c, fr - r]
  const k = r * g.nx + c
  const [a, b, d, e] = [z[k], z[k + 1], z[k + g.nx], z[k + g.nx + 1]]
  if (by === 'bilinear') return a * (1 - u) * (1 - v) + b * u * (1 - v) + d * (1 - u) * v + e * u * v
  return v >= u ? a * (1 - v) + d * (v - u) + e * u : a * (1 - u) + b * (u - v) + e * v
}

/** 비스듬히 놓인 네모 대지 (40 × 30m, 23° 돌림) */
const turn = (x: number, y: number, a = 0.4): P2 => [x * Math.cos(a) - y * Math.sin(a) + 1.3, x * Math.sin(a) + y * Math.cos(a) - 0.7]
const SITE: P2[] = [turn(-20, -15), turn(20, -15), turn(20, 15), turn(-20, 15)]
const slope = (x: number, y: number) => 50 + 0.05 * x + 0.02 * y
const inp = (pts: SurveyPt[], walls: P2[][] = [], ring = SITE): SurveyInput => ({ pts, rings: [ring], corners: [cornersOf(ring)], walls })
const at = (p: P2, z: number, out: number | null = null): SurveyPt => ({ x: p[0], y: p[1], z, out })
const mid = (a: P2, b: P2, t = 0.5): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const segDist = (a: P2, b: P2, x: number, y: number) => {
  const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / (sx * sx + sy * sy)))
  return Math.hypot(a[0] + sx * t - x, a[1] + sy * t - y)
}
const siteDist = (x: number, y: number) => (insideRings([SITE], x, y) ? 0 : Math.min(...SITE.map((a, i) => segDist(a, SITE[(i + 1) % 4], x, y))))
const sidesOf = (g: FitGrid, r: FitResult, p: P2, by: ReadBy = 'bilinear') => [read(g, r.step!.inner, p[0], p[1], by), read(g, r.step!.outer, p[0], p[1], by)]

describe('모서리 고르기', () => {
  it('곧은 변 위의 점과 붙은 점은 모서리로 치지 않음', () => {
    const r: P2[] = [[0, 0], [10, 0], [20, 0.1], [20, 10], [20, 10.2], [0, 10]]
    expect(cornersOf(r)).toEqual([0, 2, 3, 5])
  })
})

describe('네 모서리를 다 잰 대지', () => {
  for (const by of ['bilinear', 'tri'] as ReadBy[])
    for (const cell of [2, 5]) {
      it(`${by} ${cell}m: 잰 점은 잰 값 그대로, 변은 직선`, () => {
        const g = grid(slope, cell)
        const zs = [51.2, 50.4, 52.1, 49.8]
        const r = fitSurvey(g, inp(SITE.map((p, i) => at(p, zs[i]))), by)!
        expect(r.step).toBeNull()
        for (let i = 0; i < 4; i++) {
          expect(Math.abs(read(g, r.z, SITE[i][0], SITE[i][1], by) - zs[i])).toBeLessThan(0.005)
          for (const t of [0.13, 0.31, 0.5, 0.77]) {
            const q = mid(SITE[i], SITE[(i + 1) % 4], t)
            expect(Math.abs(read(g, r.z, q[0], q[1], by) - (zs[i] + (zs[(i + 1) % 4] - zs[i]) * t))).toBeLessThan(cell === 2 ? 0.02 : 0.06)
          }
        }
      })
    }

  it('대지 밖은 20m에 걸쳐 지도로 돌아가고 그 밖은 하나도 안 바뀜', () => {
    const g = grid(slope)
    const r = fitSurvey(g, inp(SITE.map((p) => at(p, slope(p[0], p[1]) + 1))))!
    let near = 0
    for (let k = 0; k < g.z.length; k++) {
      const [x, y] = [g.x0 + ((k % g.nx) + 0.5) * g.cell, g.y0 - (Math.floor(k / g.nx) + 0.5) * g.cell]
      const d = siteDist(x, y)
      const e = r.z[k] - g.z[k]
      if (d > FADE + g.cell * 2) expect(e).toBe(0)
      expect(e).toBeGreaterThan(-0.02)
      expect(e).toBeLessThan(1.03)
      if (d > 9 && d < 11) near = Math.max(near, e)
    }
    expect(near).toBeGreaterThan(0.25)
    expect(near).toBeLessThan(0.75)
    // 안쪽은 잰 경계끼리 이어 함께 1m 올라감
    expect(read(g, r.z, 1.3, -0.7) - slope(1.3, -0.7)).toBeCloseTo(1, 2)
  })
})

describe('안 잰 모서리', () => {
  it('한 모서리만 재면 둘레 20m만 바뀌고 다른 모서리는 지도 그대로', () => {
    const g = grid(slope)
    const p = SITE[0]
    const r = fitSurvey(g, inp([at(p, slope(...p) + 2)]))!
    expect(read(g, r.z, p[0], p[1])).toBeCloseTo(slope(...p) + 2, 3)
    for (const q of SITE.slice(1)) expect(read(g, r.z, q[0], q[1])).toBeCloseTo(slope(...q), 5)
    for (let k = 0; k < g.z.length; k++) {
      const [x, y] = [g.x0 + ((k % g.nx) + 0.5) * g.cell, g.y0 - (Math.floor(k / g.nx) + 0.5) * g.cell]
      const d = Math.hypot(x - p[0], y - p[1])
      if (d > FADE + 8) expect(r.z[k]).toBe(g.z[k])
      expect(r.z[k] - g.z[k]).toBeLessThan(2.05)
    }
  })

  it('두 잰 점 사이에 안 잰 모서리가 있으면 직선으로 잇지 않음', () => {
    const g = grid(() => 50)
    const r = fitSurvey(g, inp([at(SITE[0], 52), at(SITE[2], 52)]))!
    expect(read(g, r.z, SITE[1][0], SITE[1][1])).toBeCloseTo(50, 5)
    // 이웃한 두 모서리는 이음
    const r2 = fitSurvey(g, inp([at(SITE[0], 52), at(SITE[1], 53)]))!
    const q = mid(SITE[0], SITE[1])
    expect(read(g, r2.z, q[0], q[1])).toBeCloseTo(52.5, 1)
    expect(read(g, r2.z, SITE[2][0], SITE[2][1])).toBeCloseTo(50, 5)
  })

  it('변 중간을 재면 그 점에서 꺾임', () => {
    const g = grid(() => 50)
    const m = mid(SITE[0], SITE[1])
    const r = fitSurvey(g, inp([at(SITE[0], 50), at(m, 51), at(SITE[1], 50)]))!
    expect(read(g, r.z, m[0], m[1])).toBeCloseTo(51, 2)
    const q = mid(SITE[0], SITE[1], 0.25)
    expect(Math.abs(read(g, r.z, q[0], q[1]) - 50.5)).toBeLessThan(0.02)
  })
})

describe('대지 밖·안의 찍은 점', () => {
  it('앞 도로와 대지 안의 점도 잰 값 그대로', () => {
    const g = grid(slope)
    const pts = [at(turn(3, 2), 53), at(turn(0, -22), 48), at(turn(6, -22), 48.4), ...SITE.map((p) => at(p, slope(...p) + 0.5))]
    const r = fitSurvey(g, inp(pts))!
    for (const p of pts) expect(Math.abs(read(g, r.z, p.x, p.y) - p.z)).toBeLessThan(0.005)
    expect(Math.max(...r.left)).toBeLessThan(0.005)
  })
})

describe('옹벽은 넘지 않음', () => {
  it('대지 밖 옹벽 너머는 지도 그대로', () => {
    // 동쪽 32m에 남북으로 긴 옹벽 (3m)
    const f = (x: number) => (x < 32 ? 50 : 53)
    const g = grid(f)
    const ring: P2[] = [[0, -15], [25, -15], [25, 15], [0, 15]]
    const wall: P2[] = [[32, -100], [32, 100]]
    const r = fitSurvey(g, inp(ring.map((p) => at(p, 51)), [wall], ring))!
    expect(read(g, r.z, 29, 1) - 50).toBeGreaterThan(0.4)
    expect(read(g, r.z, 35, 1)).toBeCloseTo(53, 5)
    expect(r.step).toBeNull()
  })
})

describe('단이 있는 경계', () => {
  const ring: P2[] = [[-20, -15], [20, -15], [20, 15], [-20, 15]]
  it('안·밖 두 높이를 넣으면 경계에서 수직으로 갈라짐', () => {
    const g = grid(() => 50)
    const pts = [at(ring[0], 52, 50), at(ring[1], 52, 50.5), at(ring[2], 52), at(ring[3], 52)]
    for (const by of ['bilinear', 'tri'] as ReadBy[]) {
      const r = fitSurvey(g, inp(pts, [], ring), by)!
      expect(r.step).not.toBeNull()
      const m: P2 = [0, -15]
      const [a, b] = sidesOf(g, r, m, by)
      expect(Math.abs(a - 52)).toBeLessThan(0.01)
      expect(Math.abs(b - 50.25)).toBeLessThan(0.01)
      // 단이 없는 변은 안·밖이 같음
      const [c, d] = sidesOf(g, r, [0, 15], by)
      expect(Math.abs(c - 52)).toBeLessThan(0.02)
      expect(Math.abs(d - 52)).toBeLessThan(0.02)
      // 5cm 안팎으로 갈려 읽힘
      expect(read(g, stepRead(r.step, r.z, 0, -14.95), 0, -14.95, by)).toBeGreaterThan(51.9)
      expect(read(g, stepRead(r.step, r.z, 0, -15.05), 0, -15.05, by)).toBeLessThan(50.4)
    }
  })

  it('단이 없는 경계에는 틈이 생기지 않음 — 가까운 바깥·안쪽 점을 재도', () => {
    for (const cell of [2, 5, 10]) {
      const g = grid(slope, cell)
      // 남쪽 두 모서리만 단, 북서 모서리는 안 잼, 북쪽 변 바로 밖과 안에 잰 점
      const r = fitSurvey(g, inp([at(SITE[0], 52, 50.2), at(SITE[1], 52.4, 50.5), at(SITE[2], 53.6), at(turn(0, 23), 54.9), at(turn(-4, 9), 51.8)]), 'bilinear')!
      expect(Math.max(...r.left)).toBeLessThan(0.01)
      const gap = (x: number, y: number) => {
        const [i, o] = sidesOf(g, r, turn(x, y))
        return Math.abs(i - o)
      }
      for (let x = -20; x <= 20; x += 0.5) expect(gap(x, 15)).toBeLessThan(cell === 10 ? 0.1 : 0.02)
      // 단은 남쪽 두 모서리 사이에서 그대로, 안 잰 서쪽으로는 줄어서 사라짐
      expect(gap(0, -15)).toBeCloseTo(1.85, 1)
      expect(gap(-20, 0)).toBeLessThan(0.7)
      expect(gap(-20, 8)).toBeLessThan(cell === 10 ? 0.1 : 0.02)
    }
  })

  it('지도에 옹벽이 있는 경계: 한 값만 넣으면 바깥은 지도 높이 — 비탈이 두 번 들어가지 않음', () => {
    // 지도: 대지 쪽 53, 바깥 50. 옹벽이 경계보다 1m 안쪽에 비스듬히 번져 있음
    const f = (_x: number, y: number) => 50 + 3 * Math.max(0, Math.min(1, (y + 16) / 4))
    const g = grid(f)
    const wall: P2[] = [[-60, -14], [60, -14]]
    const m = mapHeightAt(g, { rings: [ring], walls: [wall] }, ring[0][0], ring[0][1])
    expect(m.wall).toBe(true)
    expect(m.z).toBeCloseTo(53, 2)
    expect(m.out).toBeCloseTo(50, 2)
    const r = fitSurvey(g, inp(ring.map((p) => at(p, 53.4)), [wall], ring))!
    for (const y of [-14.9, -14, -13, -12, -10, -5, 0]) expect(Math.abs(read(g, stepRead(r.step, r.z, 0, y), 0, y) - 53.4)).toBeLessThan(0.06)
    for (const y of [-15.1, -16, -18, -21, -30]) expect(Math.abs(read(g, stepRead(r.step, r.z, 0, y), 0, y) - 50)).toBeLessThan(0.06)
  })
})

describe('칸보다 작은 대지', () => {
  it('10m 칸에서 10 × 8m 대지의 단도 잰 값 그대로', () => {
    const ring: P2[] = [[1, 2], [11, 2], [11, 10], [1, 10]]
    const g = grid(slope, 10)
    const r = fitSurvey(g, inp([at(ring[0], 52, 50), at(ring[1], 52.3, 50.2), at(ring[2], 52.4), at(ring[3], 52.1)], [], ring), 'tri')!
    expect(Math.max(...r.left)).toBeLessThan(0.01)
  })
})

describe('넣은 것이 없을 때', () => {
  it('잰 점이 없으면 null', () => {
    expect(fitSurvey(grid(slope), inp([]))).toBeNull()
  })
  it('지형 범위 밖 점은 건너뜀', () => {
    expect(fitSurvey(grid(slope), inp([at([900, 900], 10)]))).toBeNull()
  })
})

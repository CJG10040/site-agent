// ⑩ 가벼운 면 (2026-12-23 사용자: "쓸모 없는 점이 많다 — 퀄리티를 유지하면서 가볍게"): 넓이·테두리는 그대로, 높이는 허용치 안, 평평한 데는 삼각형 몇 개만.
import { describe, expect, test } from 'vitest'
import { lightLine, lightMesh, rimOf, trimRing, type LightMesh } from '../src/export/lightMesh'
import type { Poly, XY } from '../src/export/siteModel'

const O = { tol: 0.02, step: 1, min: 0.8 }
const area = (r: XY[]) => r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - p[1] * r[(i + 1) % r.length][0], 0) / 2
/** 5m마다 점이 찍힌 200×12m 도로, 가운데 교통섬 구멍 */
const road: Poly = {
  outer: [...Array.from({ length: 41 }, (_, i): XY => [i * 5, 0]), ...Array.from({ length: 41 }, (_, i): XY => [200 - i * 5, 12])],
  holes: [[[90, 4], [90, 8], [110, 8], [110, 4]]],
}
const WANT = 200 * 12 - 20 * 4
function check(m: LightMesh, z: (x: number, y: number) => number) {
  let sum = 0
  let worst = 0
  for (let i = 0; i < m.tris.length; i += 3) {
    const [a, b, c] = [m.tris[i], m.tris[i + 1], m.tris[i + 2]]
    const w = area([m.pts[a], m.pts[b], m.pts[c]])
    expect(w).toBeGreaterThan(0)
    sum += w
    for (const [p, q, r] of [[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]) {
      const [x, y] = [0, 1].map((k) => m.pts[a][k] * p + m.pts[b][k] * q + m.pts[c][k] * r)
      worst = Math.max(worst, Math.abs(m.zs[a] * p + m.zs[b] * q + m.zs[c] * r - z(x, y)))
    }
  }
  return { sum, worst, n: m.tris.length / 3 }
}

describe('가벼운 면', () => {
  test('평평하거나 고르게 기운 도로는 모서리만으로 (넓이 그대로)', () => {
    for (const z of [() => 3, (x: number, y: number) => 0.05 * x - 0.02 * y]) {
      const c = check(lightMesh(road, z, O), z)
      expect(c.sum).toBeCloseTo(WANT, 1)
      expect(c.worst).toBeLessThan(0.005)
      expect(c.n).toBeLessThan(14)
    }
  })

  test('굽은 땅에서는 필요한 데만 점을 더해 높이를 따름', () => {
    // 서쪽 절반은 평지, 동쪽은 볼록한 언덕길
    const z = (x: number) => (x < 100 ? 0 : 3 * Math.sin(((x - 100) / 100) * Math.PI) ** 2)
    const m = lightMesh(road, z, O)
    const c = check(m, z)
    expect(c.sum).toBeCloseTo(WANT, 1)
    expect(c.worst).toBeLessThan(0.05)
    expect(c.n).toBeLessThan(400)
    expect(m.pts.filter((p) => p[0] > 100).length).toBeGreaterThan(3 * m.pts.filter((p) => p[0] < 88).length)
  })

  test('단차가 있어도 끝없이 나뉘지 않음 (점 사이 간격을 지킴)', () => {
    const m = lightMesh(road, (x) => (x > 60.3 ? 4 : 0), O)
    expect(m.tris.length / 3).toBeLessThan(1500)
    expect(m.tris.every((i) => i < m.pts.length)).toBe(true)
  })

  test('테두리는 구멍까지 한 바퀴씩 닫혀 옆면을 세울 수 있음', () => {
    const m = lightMesh(road, (x) => 0.0008 * x * x, O)
    const rim = rimOf(m)
    const deg = new Map<number, number>()
    let len = 0
    for (const [a, b] of rim) {
      deg.set(a, (deg.get(a) ?? 0) + 1)
      deg.set(b, (deg.get(b) ?? 0) - 1)
      len += Math.hypot(m.pts[a][0] - m.pts[b][0], m.pts[a][1] - m.pts[b][1])
    }
    expect([...deg.values()].every((v) => v === 0)).toBe(true)
    expect(len).toBeCloseTo(424 + 48, 1)
  })

  test('곧은 테두리의 점만 빼고 모서리는 남김, 선도 필요한 데만 나눔', () => {
    expect(trimRing(road.outer).length).toBe(4)
    expect(lightLine([[0, 0], [50, 0], [100, 0]], (x) => x * 0.05, O).length).toBe(2)
    const bend = lightLine([[0, 0], [100, 0]], (x) => 0.001 * x * x, O)
    expect(bend.length).toBeGreaterThan(4)
    expect(bend.length).toBeLessThan(40)
  })
})

describe('땅이 면 위로 뚫고 나오지 않게', () => {
  // 5m 칸에서도 벽 옆에는 1m 남짓한 봉우리가 있음 (2026-12-27: 도로 위에 흙 조각이 비쳤음)
  const bump = (x: number, y: number) => 0.4 * Math.max(0, 1 - Math.hypot(x - 7.3, y - 4.1) / 1.4)
  const road = { outer: [[0, 0], [30, 0], [30, 9], [0, 9]] as [number, number][], holes: [] }
  const worst = (poke?: number) => {
    const m = lightMesh(road, bump, { tol: 0.02, step: 2.5, min: 2, ...(poke ? { poke } : {}) })
    let most = 0
    for (let x = 6; x < 9; x += 0.2)
      for (let y = 2.8; y < 5.6; y += 0.2)
        for (let t = 0; t < m.tris.length; t += 3) {
          const [a, b, c] = [m.tris[t], m.tris[t + 1], m.tris[t + 2]]
          const [A, B, C] = [m.pts[a], m.pts[b], m.pts[c]]
          const D = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])
          const u = ((x - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y - A[1])) / D
          const w = ((B[0] - A[0]) * (y - A[1]) - (x - A[0]) * (B[1] - A[1])) / D
          if (u < 0 || w < 0 || u + w > 1) continue
          most = Math.max(most, bump(x, y) - (m.zs[a] * (1 - u - w) + m.zs[b] * u + m.zs[c] * w))
          break
        }
    return most
  }
  test('작은 봉우리도 8cm(도로가 땅보다 뜬 높이) 안으로', () => {
    expect(worst()).toBeGreaterThan(0.15)
    expect(worst(0.04)).toBeLessThan(0.08)
  })
})

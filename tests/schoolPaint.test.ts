// 어린이보호구역 붉은 포장: 구역 전체가 아니라 횡단보도 앞(다가가는 차로)과 큰길 입구만
import { describe, expect, it } from 'vitest'
import { PAINT, schoolPaint } from '../src/export/schoolPaint'
import type { Poly, XY } from '../src/export/deckLevels'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const area = (p: Poly) => Math.abs(p.outer.reduce((s, a, i) => s + a[0] * p.outer[(i + 1) % p.outer.length][1] - a[1] * p.outer[(i + 1) % p.outer.length][0], 0)) / 2
const range = (p: Poly) => {
  const [xs, ys] = [p.outer.map((q) => q[0]), p.outer.map((q) => q[1])]
  return { x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] }
}
/** 동서로 뻗은 길 (구역은 -100~100m) */
const road = (width: number, lanes: number, y = 0) => ({ pts: [[-200, y], [200, y]] as XY[], width, lanes })
const zone = (w: number) => box(-100, -w / 2, 100, w / 2)
const cross = (w: number) => box(-2, -w / 2, 2, w / 2)
const mid = (ps: Poly[]) => ps.filter((p) => Math.abs((range(p).x[0] + range(p).x[1]) / 2) < 60)

describe('붉은 포장 자리', () => {
  it('횡단보도 양쪽에서 다가가는 차로(우측통행)만 30m', () => {
    const out = mid(schoolPaint({ zones: [zone(9)], crosswalks: [cross(9)], roads: [road(9, 2)], half: 300 }))
    expect(out).toHaveLength(2)
    const [west, east] = out.map(range).sort((a, b) => a.x[0] - b.x[0])
    // 서쪽에서 동으로 오는 차는 남쪽 차로, 동쪽에서 서로 오는 차는 북쪽 차로
    expect(west.y[0]).toBeCloseTo(-4.5, 0)
    expect(west.y[1]).toBeCloseTo(0, 1)
    expect(east.y[0]).toBeCloseTo(0, 1)
    expect(east.y[1]).toBeCloseTo(4.5, 0)
    expect(west.x[1]).toBeLessThan(-4)
    expect(west.x[1]).toBeGreaterThan(-7)
    for (const r of [west, east]) expect(Math.abs(r.x[1] - r.x[0] - PAINT.cross)).toBeLessThan(2)
  })

  it('정지선을 알면 정지선부터', () => {
    const out = mid(schoolPaint({ zones: [zone(9)], crosswalks: [cross(9)], roads: [road(9, 2)], stopLines: [[[-10, -4.4], [-10, -0.2]]], half: 300 }))
    const west = out.map(range).sort((a, b) => a.x[0] - b.x[0])[0]
    expect(west.x[1]).toBeLessThanOrEqual(-10)
    expect(west.x[1]).toBeGreaterThan(-12)
  })

  it('한 차로 길은 폭 전체, 인도는 칠하지 않음', () => {
    const [a] = mid(schoolPaint({ zones: [zone(8)], crosswalks: [cross(8)], roads: [road(5, 1)], walks: [box(-100, 2.5, 100, 4)], half: 300 }))
    expect(range(a).y[0]).toBeCloseTo(-4, 0)
    expect(range(a).y[1]).toBeLessThan(2.6)
    expect(range(a).y[1]).toBeGreaterThan(2)
  })

  it('구역이 도로 밖까지 넘어 그려져도 도로 면 안만', () => {
    const [a] = mid(schoolPaint({ zones: [zone(20)], crosswalks: [cross(9)], roads: [road(5, 1)], paved: (_, y) => Math.abs(y) < 3, half: 300 }))
    expect(Math.max(...range(a).y.map(Math.abs))).toBeLessThan(3.1)
  })

  it('횡단보도 바로 앞이 교차로면 교차로를 건너 그 앞부터', () => {
    const roads = [
      { pts: [[-200, 0], [10, 0]] as XY[], width: 9, lanes: 2 },
      { pts: [[10, 0], [200, 0]] as XY[], width: 9, lanes: 2 },
      { pts: [[10, 0], [10, 80]] as XY[], width: 8, lanes: 2 },
    ]
    const east = mid(schoolPaint({ zones: [zone(9)], crosswalks: [cross(9)], roads, half: 300 })).map(range).sort((a, b) => b.x[0] - a.x[0])[0]
    expect(east.x[0]).toBeGreaterThanOrEqual(15)
  })

  it('구역 입구는 큰길만, 10m 들어간 자리에 양쪽 차로 모두', () => {
    const wide = schoolPaint({ zones: [zone(14)], crosswalks: [], roads: [road(14, 4)], half: 300 }).map(range).sort((a, b) => a.x[0] - b.x[0])
    expect(wide).toHaveLength(2)
    expect(wide[0].x[0]).toBeCloseTo(-100 + PAINT.entryAt, -0.5)
    expect(wide[0].x[1] - wide[0].x[0]).toBeLessThanOrEqual(PAINT.entry + 0.1)
    expect(wide[0].y[1] - wide[0].y[0]).toBeGreaterThan(13.5)
    // 골목 입구, 고가 위 길 끝, 모형 가장자리에서 잘린 구역은 칠하지 않음
    expect(schoolPaint({ zones: [zone(6)], crosswalks: [], roads: [road(6, 1)], half: 300 })).toHaveLength(0)
    expect(schoolPaint({ zones: [zone(14)], crosswalks: [], roads: [road(14, 4)], over: () => true, half: 300 })).toHaveLength(0)
    expect(schoolPaint({ zones: [zone(14)], crosswalks: [], roads: [road(14, 4)], half: 100 })).toHaveLength(0)
  })

  it('칠한 넓이는 구역의 일부', () => {
    const z = zone(14)
    const out = schoolPaint({ zones: [z], crosswalks: [cross(14)], roads: [road(14, 4)], half: 300 })
    expect(out.reduce((s, p) => s + area(p), 0) / area(z)).toBeLessThan(0.3)
    for (const p of out) for (const [x, y] of p.outer) expect(Math.abs(x) <= 100.01 && Math.abs(y) <= 7.01).toBe(true)
  })
})

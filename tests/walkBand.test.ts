// ⑩ 인도 (2026-12-23 사용자: "인도가 차도를 넘어버린 경우가 꽤 있어"): 지어낸 길로 봄.
//  - 1:1,000 보도 선은 연석선 → 인도는 바깥으로만 폭만큼
//  - 1:5,000 인도는 차도 쪽 변을 연석선에 맞춤 (2.5m까지, 더 멀면 도로가 넓어진 곳이라 그대로)
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { inPoly } from '../src/export/bridges'
import { buildSiteModel, modelDataOf, type Poly, type SiteModel, type XY } from '../src/export/siteModel'
import { deckGaps, deckTrim, insideOf, joinKerbs, kerbFix, kerbsOfHd, missingBands, readWalkLines, restKerbs, walkBand, walkSide } from '../src/export/walkBand'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll } from './fixtures/fakeTerrain'

const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] })
const has = (ps: Poly[], x: number, y: number) => ps.some((p) => inPoly([x, y], p))
/** 동서로 뻗은 도로 면(인도까지 담음): 차도 y -7~7, 인도 3m씩 → 면은 -10~10 */
const road = [box(-100, -10, 100, 10)]
const on = insideOf(road)

describe('연석선에서 인도 폭만큼', () => {
  test('면 안인지 재는 것이 하나씩 훑는 것과 같음 (구멍·여러 면)', () => {
    const ps: Poly[] = [{ outer: [[0, 0], [40, 5], [30, 33], [-7, 21]], holes: [[[10, 10], [20, 10], [15, 20]]] }, box(28, 18, 60, 41)]
    const f = insideOf(ps)
    for (let x = -10; x < 65; x += 1.3) for (let y = -4; y < 45; y += 1.1) expect(f(x, y), `${x},${y}`).toBe(has(ps, x, y))
  })

  test('도로경계까지 거리가 적힌 폭과 같은 쪽이 인도 (그린 방향과 상관없이)', () => {
    const north: XY[] = [[-80, 7], [80, 7]]
    expect(walkSide(north, 3, on)).toBe(1)
    expect(walkSide([...north].reverse(), 3, on)).toBe(-1)
    // 도로 밖의 선은 알 수 없음
    expect(walkSide([[-80, 40], [80, 40]], 3, on)).toBe(0)
  })

  test('띠는 연석에서 바깥으로만 — 차도로 넘지 않고 도로경계까지', () => {
    const { kerbs, loose, centre } = readWalkLines([{ pts: [[80, 7], [-80, 7]], width: 2.6 }], on)
    expect(kerbs.length).toBe(1)
    expect(loose).toEqual([])
    const p = walkBand(kerbs[0], on)!
    const ys = p.outer.map((q) => q[1])
    expect(Math.min(...ys)).toBeCloseTo(7, 6)
    // 적힌 폭 2.6m 대신 도로경계(3m)까지
    expect(Math.max(...ys)).toBeGreaterThan(9.9)
    expect(Math.max(...ys)).toBeLessThan(10.1)
    // 가로수 줄 등에 쓰는 가운데 선은 폭의 절반만큼 바깥
    expect(centre[0].pts.every((q) => Math.abs(q[1] - 8.3) < 1e-6)).toBe(true)
  })

  test('폭이 빈 선: 인도 안의 구분선은 버리고, 따로 있는 길은 2m 띠로', () => {
    const { kerbs, loose } = readWalkLines([{ pts: [[-80, 7], [80, 7]], width: 3 }, { pts: [[-60, 8.5], [60, 8.5]], width: null }, { pts: [[-60, 60], [60, 60]], width: null }], on)
    expect(kerbs.length).toBe(1)
    expect(loose.map((l) => [l.pts[0][1], l.w])).toEqual([[60, 2]])
  })

  test('진입로로 꺾여 들어간 꼬리에는 인도를 두르지 않음', () => {
    const p = walkBand({ pts: [[-40, 7], [0, 7], [1.5, 7.6], [2, 9.5]], w: 3 }, on)!
    // 꼬리 왼쪽(진입로 바깥)으로 3m 삐져나오지 않음
    expect(Math.max(...p.outer.map((q) => q[1]))).toBeLessThan(10.2)
    expect(Math.max(...p.outer.map((q) => q[0]))).toBeLessThan(2.1)
  })
})

describe('인도 차도 쪽 변을 연석에 맞춤', () => {
  /** 인도 하나의 차도 쪽 변이 y0일 때 연석(y 7)에 맞춘 결과로 (x, y)가 인도인지 */
  const fit = (y0: number, y1: number) => {
    const { cut, fill } = kerbFix([box(-80, y0, 80, y1)], [{ pts: [[-70, 7], [70, 7]], w: 3 }])
    return (x: number, y: number) => (has([box(-80, y0, 80, y1)], x, y) && !has(cut, x, y)) || has(fill, x, y)
  }
  test('차도로 2m 넘은 인도는 연석에서 자르고, 바깥으로 폭만큼 되돌려 줌', () => {
    const at = fit(5, 8)
    expect(at(0, 6.5)).toBe(false)
    expect(at(0, 7.5)).toBe(true)
    expect(at(0, 9.5)).toBe(true)
    expect(at(0, 10.3)).toBe(false)
  })
  test('연석까지 1.5m 모자란 인도는 메우고, 3m 넘게 떨어진 것(도로가 넓어짐)은 그대로', () => {
    expect(fit(8.5, 11)(0, 7.2)).toBe(true)
    expect(fit(10.2, 13)(0, 7.5)).toBe(false)
    expect(fit(10.2, 13)(0, 9.5)).toBe(false)
  })
  test('연석선이 끝나는 데서는 턱이 지지 않게 서서히', () => {
    const { cut } = kerbFix([box(-80, 5, 80, 8)], [{ pts: [[-30, 7], [30, 7]], w: 3 }])
    const edge = (x: number) => { let y = 7; while (y > 4.7 && has(cut, x, y - 0.05)) y -= 0.05; let top = 7; while (top > 4.7 && !has(cut, x, top - 0.05)) top -= 0.05; return top }
    // 잘린 윗변이 1m 가는 동안 0.6m 넘게 튀지 않음
    for (let x = 28; x < 37; x += 1) expect(Math.abs(edge(x + 1) - edge(x)), `x ${x}`).toBeLessThan(0.6)
    expect(has(cut, 40, 5.5)).toBe(false)
  })
})

describe('빠진 인도와 다리', () => {
  test('1:5,000에 없는 인도만 1:1,000에서 — 이미 있거나 도로가 넓어진 곳은 넣지 않음', () => {
    const north = { pts: [[70, 7], [-70, 7]].reverse() as XY[], w: 3 }
    const no = () => false
    expect(has(missingBands([], [north], on, no), 0, 8.5)).toBe(true)
    expect(has(missingBands([box(-80, 7, 80, 10)], [north], on, no), 0, 8.5)).toBe(false)
    const wide = insideOf([box(-100, -10, 100, 16)])
    expect(has(missingBands([], [north], wide, no), 0, 8.5)).toBe(false)
  })
  test('다리에서는 난간까지 메우고, 상판 밖으로 나간 실 조각은 자름', () => {
    // 상판 y -10~10, 북쪽 난간(반시계라 동→서)
    const rail: [XY, XY][] = [[[40, 10], [-40, 10]]]
    const gap = deckGaps([box(-60, 6, 60, 8)], rail)
    expect(has(gap, 0, 9)).toBe(true)
    // 5cm 삐져나온 조각은 잘릴 자리에, 2m 이어지는 땅 인도는 그대로
    expect(has(deckTrim([box(-40, 10, 40, 10.05)], rail).outer, 0, 10.03)).toBe(true)
    expect(has(deckTrim([box(-40, 10, 40, 12)], rail).outer, 0, 10.03)).toBe(false)
  })
})

describe('연석선 만들기', () => {
  test('정밀도로지도: 길가 차선의 바깥 난간 자리, 난간이 끊긴 데도 이어짐', () => {
    const lanes = [
      { pts: [[-50, 0], [50, 0]] as XY[], kind: '5011' },
      { pts: [[-50, 3], [50, 3]] as XY[], kind: '503' },
      { pts: [[-50, 6], [50, 6]] as XY[], kind: '505' },
    ]
    const ks = kerbsOfHd(lanes, [[[-50, 6.8], [-10, 6.8]], [[10, 6.8], [50, 6.8]]])
    expect(ks.length).toBe(1)
    for (const q of ks[0].pts) expect(q[1]).toBeCloseTo(6.8, 2)
    // 인도는 왼쪽 → 동쪽으로 감
    expect(ks[0].pts[ks[0].pts.length - 1][0]).toBeGreaterThan(ks[0].pts[0][0])
  })
  test('횡단보도에서 끊긴 연석은 잇고, 더 믿는 연석과 나란한 자리는 뺌', () => {
    const j = joinKerbs([{ pts: [[0, 0], [20, 0]] }, { pts: [[28, 0.3], [60, 0.3]] }, { pts: [[90, 0], [120, 0]] }])
    expect(j.length).toBe(2)
    const r = restKerbs([{ pts: [[0, 0], [30, 0]] }], [{ pts: [[-40, 1], [80, 1]], w: 3 }])
    expect(r.length).toBe(2)
    expect(r.every((k) => k.pts.every((q) => q[0] < 0.1 || q[0] > 29.9))).toBe(true)
  })
})

describe('모형에서', () => {
  const HALF = 200
  const ring = (pts: XY[]) => ({ type: 'Polygon' as const, coordinates: [[...pts, pts[0]].map(([x, y]) => ll(x, y))] })
  const rect = (x0: number, y0: number, x1: number, y1: number) => ring([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
  const line = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
  const model = async (set: (n: ReturnType<typeof fakeNgii>) => void) => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const n = fakeNgii({ contours: [10, 11].map((z, i) => ({ pts: circle(400 - i * 150), z })), scale: 1000 })
    n.roads = [rect(-300, 40, 300, 60)]
    n.centers = [{ geom: line([[-300, 50], [300, 50]]), width: 14, lanes: 4, name: '' }]
    set(n)
    return buildSiteModel(modelDataOf({ ...d, ngii: n } as DiagramData), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
  }
  let line1000: SiteModel
  let area5000: SiteModel
  beforeAll(async () => {
    ;[line1000, area5000] = await Promise.all([
      model((n) => {
        n.walkLines = [{ geom: line([[-300, 57], [300, 57]]), width: 3 }, { geom: line([[-300, 43], [300, 43]]), width: 3 }]
      }),
      model((n) => {
        // 1:5,000 인도가 차도로 2m 넘어온 것(북)과 남쪽 인도가 빠진 것
        n.walks = [rect(-300, 55, 300, 58)]
        n.kerbLines = [{ geom: line([[-300, 57], [300, 57]]), width: 3 }, { geom: line([[-300, 43], [300, 43]]), width: 3 }]
      }),
    ])
  })
  test('어느 지도를 골라도 인도는 연석 바깥에만, 양쪽 모두', () => {
    for (const [name, m] of [['1:1,000', line1000], ['1:5,000', area5000]] as const)
      for (let x = -150; x <= 150; x += 25) {
        for (let y = 43.3; y < 56.8; y += 0.5) expect(has(m.walks, x, y), `${name} 차도 ${x},${y}`).toBe(false)
        for (const y of [41.5, 58.5]) expect(has(m.walks, x, y), `${name} 인도 ${x},${y}`).toBe(true)
      }
  })
})

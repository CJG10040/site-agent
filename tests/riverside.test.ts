// ⑩ 하천 둘레 (2026-12-23 사용자 사진 세 장: "제방 처리를 해주고, 진짜 물 부분과 산책로·잔디를 구분"): 지어낸 하천 단면으로 봄.
//   남 ← 제방 도로 | 옹벽 3m | 천변 도로 · 둔치 잔디 · 산책로 | 물 | 둔치 잔디 | 풀 제방 3.5m | 제방 도로 → 북
// 등고선은 둔치 높이(10m) 한 줄과 멀리 있는 15m뿐 — 단의 높이는 벽 선의 높이(h)에서만 나와야 함.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { inPoly } from '../src/export/bridges'
import { gridTris } from '../src/export/drape'
import { filterModel, itemCounts, itemsOfLevel, upgradeItems } from '../src/export/modelItems'
import { packModel, unpackModel } from '../src/export/modelTransfer'
import { previewSpec } from '../src/export/previewScene'
import { buildSiteModel, modelDataOf, type Poly, type SiteModel, type XY } from '../src/export/siteModel'
import { riverCells } from '../src/export/riverGround'
import { wallFaces } from '../src/export/wallFaces'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, fakeNgii, ll } from './fixtures/fakeTerrain'

const HALF = 250
const E = 320
/** 대지(원점)는 북쪽 제방 도로 너머 시가지에 — 아래 y는 모두 물 가운데가 -25인 단면 좌표 */
const S = -90
const ring = (pts: XY[]) => ({ type: 'Polygon' as const, coordinates: [[...pts, pts[0]].map(([x, y]) => ll(x, y + S))] })
const rect = (x0: number, y0: number, x1: number, y1: number) => ring([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
const line = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y + S)) })
const ew = (y: number): XY[] => [[-E, y], [E, y]]
/** 서쪽으로 그린 선: 옹벽은 오른쪽(북), 제방은 왼쪽(남)이 낮은 수치지도 버릇 */
const we = (y: number): XY[] => [[E, y], [-E, y]]
const area = (ps: Poly[]) => {
  const a = (r: XY[]) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - p[1] * r[(i + 1) % r.length][0], 0)) / 2
  return ps.reduce((s, p) => s + a(p.outer) - p.holes.reduce((q, h) => q + a(h), 0), 0)
}

describe('하천 둘레를 단으로', () => {
  let m: SiteModel
  const at = (x: number, y: number) => m.zAt(x, y + S)
  const z = (x: number, y: number) => at(x, y) + (m.origin.elev ?? 0)
  const XS = [-150, -90, 0, 70, 160]
  const kind = (k?: string) => m.banks.filter((b) => b.kind === k).flatMap((b) => b.polys)
  const on = (ps: Poly[], x: number, y: number) => ps.some((p) => inPoly([x, y + S], p))
  beforeAll(async () => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const n = fakeNgii({
      contours: [
        { pts: ew(-88 + S), z: 10 },
        { pts: ew(28 + S), z: 10 },
        { pts: ew(-155 + S), z: 15 },
        { pts: ew(150 + S), z: 15 },
      ],
      spots: [-200, -100, 0, 100, 200].flatMap((x) => [
        { x, y: -76 + S, z: 10 },
        { x, y: 12 + S, z: 10 },
      ]),
      scale: 1000,
    })
    n.roads = [rect(-E, -106, E, -98), rect(-E, -84, E, -77), rect(-E, 42, E, 50)]
    n.centers = [-102, -80.5, 46].map((y) => ({ geom: line(ew(y)), width: 7, lanes: 2, name: '' }))
    n.walkLines = [{ geom: line(ew(-60)), width: 3 }] as typeof n.walkLines
    n.water = [
      { geom: rect(-E, -40, E, -10), kind: 'water' },
      { geom: rect(-E, -46, E, -4), kind: 'bank' },
    ]
    n.walls = [
      { geom: line(we(-90)), kind: '옹벽', h: 3, top: true },
      { geom: line(we(38)), kind: '제방', h: 3.5, top: true },
      { geom: line(we(30)), kind: '제방', h: null, top: false },
    ] as typeof n.walls
    m = await buildSiteModel(modelDataOf({ ...d, buildings: [], parks: [], ngii: n } as DiagramData), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
  })

  test('둔치와 천변 도로는 같은 높이로 평평함', () => {
    for (const x of XS) for (const y of [-81, -70, -60, -52, 4, 14, 22]) expect(z(x, y), `${x},${y}`).toBeCloseTo(10, 0)
    for (const x of XS) expect(Math.abs(z(x, -80) - z(x, -66)), `x ${x}`).toBeLessThan(0.3)
  })

  test('제방 도로는 옹벽·제방에 적힌 높이만큼 위에 (등고선 사이를 비스듬히 메우지 않음)', () => {
    for (const x of XS) {
      expect(z(x, -102) - z(x, -80), `남 ${x}`).toBeGreaterThan(2.5)
      expect(z(x, -102) - z(x, -80), `남 ${x}`).toBeLessThan(4)
      expect(z(x, 46) - z(x, 16), `북 ${x}`).toBeGreaterThan(2.9)
      expect(z(x, 46) - z(x, 16), `북 ${x}`).toBeLessThan(4)
    }
  })

  test('물은 둔치보다 낮고 평평하며, 물가 선이 곧음 (물 안은 땅이 물 밑, 물 밖은 물 위)', () => {
    const water = (x: number, y: number) => m.waterAt(x, y + S)!
    const lv = water(0, -25)
    expect(lv).toBeLessThan(at(0, -60) - 0.8)
    // (가짜 동네 도로가 물을 건너는 x 24~36은 다리 밑이라 뺌)
    for (let x = -200; x <= 200; x += 7) {
      if (x > 20 && x < 40) continue
      expect(at(x, -36), `물 안 ${x}`).toBeLessThan(water(x, -36))
      expect(at(x, -42.5), `물 밖 ${x}`).toBeGreaterThan(lv - 0.1)
    }
  })

  test('물 · 고수부지 잔디 · 제방 비탈 · 산책로를 따로 나눔', () => {
    for (const x of XS) {
      expect(on(kind('berm'), x, -70), `남쪽 둔치 ${x}`).toBe(true)
      expect(on(kind('berm'), x, 14), `북쪽 둔치 ${x}`).toBe(true)
      expect(on(kind('levee'), x, 34), `제방 ${x}`).toBe(true)
      expect(on(m.trails, x, -60), `산책로 ${x}`).toBe(true)
      expect(on(m.walks, x, -60), `산책로는 인도가 아님 ${x}`).toBe(false)
      // 제방 위 도로 너머 시가지와 물에는 잔디가 없음
      for (const y of [-125, 70, -25]) expect(on(kind('berm'), x, y), `${x},${y}`).toBe(false)
    }
  })

  test('옹벽은 곧은 벽 앞면으로 (제방은 벽을 세우지 않음)', () => {
    expect(m.wallFaces.map((w) => w.kind)).toEqual(['옹벽'])
    const t = m.wallFaces[0].tris
    const zs = t.filter((_, i) => i % 3 === 2)
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(2.8)
    // 벽 뒤 가장자리도 벽 위 높이
    for (const x of XS) expect(z(x, -91) - z(x, -102), `벽 뒤 ${x}`).toBeGreaterThan(-0.4)
  })

  test('미리보기에 갈래마다 따로, 항목을 끄면 그 갈래만 빠짐', () => {
    const names = (items: string[]) => previewSpec(filterModel(m, items)).items.map((i) => i.name)
    const all = itemsOfLevel('normal')
    for (const k of ['하천 물', '고수부지 잔디', '제방 비탈', '천변 산책로', '옹벽·석축 벽체']) expect(names(all)).toContain(k)
    const c = itemCounts(m)
    for (const k of ['rivers', 'banks', 'trails', 'walls'] as const) expect(c[k], k).toBeGreaterThan(0)
    const less = names(all.filter((i) => i !== 'banks'))
    expect(less).toContain('하천 물')
    expect(less).toContain('천변 산책로')
    expect(less).not.toContain('고수부지 잔디')
    expect(names(all.filter((i) => i !== 'trails'))).not.toContain('천변 산책로')
    expect(names(all.filter((i) => i !== 'walls'))).not.toContain('옹벽·석축 벽체')
  })

  test('일꾼을 거쳐도 땅 높이(벽 뒤 포함)가 같음', () => {
    const back = unpackModel(structuredClone(packModel(m)))
    for (const y of [-102, -91, -90.5, -89, -60, -41, -25, 34]) expect(back.zAt(33, y + S), `y ${y}`).toBeCloseTo(at(33, y), 6)
  })
})

describe('땅에 꼭 맞게 얹기', () => {
  const t = { cols: 11, rows: 11, x0: -10, y0: 10, cell: 2 }
  const p: Poly = { outer: [[-7.3, -6.1], [6.2, -7.7], [8.4, 5.5], [-3.1, 7.9]], holes: [[[-1, -1], [-1, 2.5], [2.5, 2.5], [2.5, -1]]] }
  test('넓이가 그대로이고 삼각형이 지형 칸을 넘지 않음', () => {
    const { pts, tris } = gridTris(p, t)
    let s = 0
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [pts[tris[i]], pts[tris[i + 1]], pts[tris[i + 2]]]
      const w = ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2
      expect(w).toBeGreaterThan(0)
      s += w
      const g: XY = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3]
      const [cx, cy] = [Math.floor((g[0] - t.x0) / t.cell), Math.floor((t.y0 - g[1]) / t.cell)]
      for (const q of [a, b, c]) {
        expect(q[0]).toBeGreaterThan(t.x0 + cx * t.cell - 1e-3)
        expect(q[0]).toBeLessThan(t.x0 + (cx + 1) * t.cell + 1e-3)
        expect(q[1]).toBeLessThan(t.y0 - cy * t.cell + 1e-3)
        expect(q[1]).toBeGreaterThan(t.y0 - (cy + 1) * t.cell - 1e-3)
      }
    }
    expect(s).toBeCloseTo(area([p]), 1)
  })
})

describe('벽체', () => {
  const step = (_: number, y: number) => (y > 0 ? 3 : 0)
  test('단차가 있는 상단 선만 세우고, 겹쳐 그린 선은 한 번만', () => {
    const w = (y: number, kind = '옹벽', top = true) => ({ pts: [[-20, y], [20, y]] as XY[], kind, h: 3, top })
    expect(wallFaces([w(0), w(0.5)], step, 2, () => false).faces.length).toBe(1)
    expect(wallFaces([w(0, '제방'), w(0, '옹벽', false), w(30)], step, 2, () => false).faces).toEqual([])
  })

  test('직접 잰 자리(2026-12-23): 벽 윗면이 잰 값을 덮지 않고, 20m 밖과 벽 앞 점은 그대로', () => {
    // 벽을 따라 땅이 물결쳐 고르게 다듬은 윗면과 실제 땅이 다름
    const wavy = (x: number, y: number) => (y > 0 ? 3 + 0.4 * Math.sin(x) : 0)
    const w = [{ pts: [[-40, 0], [40, 0]] as XY[], kind: '옹벽', h: 3, top: true }]
    const top = (caps: { a: [number, number]; b: [number, number]; za: number; zb: number }[], x: number) => {
      const c = caps.find((q) => q.a[0] <= x && x <= q.b[0])!
      return c.za + ((c.zb - c.za) * (x - c.a[0])) / (c.b[0] - c.a[0])
    }
    const was = wallFaces(w, wavy, 2, () => false).caps
    const now = wallFaces(w, wavy, 2, () => false, [{ x: 0.7, y: 0.8, z: 2.5 }, { x: 7.3, y: 0, z: 3.4 }]).caps
    expect(top(now, 0.7)).toBeCloseTo(2.5, 3)
    expect(top(now, 7.3)).toBeCloseTo(3.4, 3)
    expect(top(now, -30)).toBeCloseTo(top(was, -30), 6)
    expect(wallFaces(w, wavy, 2, () => false, [{ x: 0.7, y: -1, z: 0.4 }, { x: 0, y: 9, z: 9 }]).caps).toEqual(was)
  })
})

describe('비탈에 선 벽 (2026-12-23 사용자: "이렇게 큰 제방이 도시 안에도 많다")', () => {
  /** 60% 비탈 위의 단차 s (북쪽이 높음) */
  const slope = (s: number) => (_: number, y: number) => y * 0.6 + (y > 0 ? s : 0)
  const wall = (h: number | null) => [{ pts: [[-20, 0], [20, 0]] as XY[], kind: '옹벽', h, top: true }]
  /** 가운데 단면에서 보이는 벽 높이: 앞 땅에서 벽 윗면까지 */
  const seen = (h: number | null, z: (x: number, y: number) => number, cell: number) => {
    const f = wallFaces(wall(h), z, cell, () => false).faces
    if (!f.length) return 0
    const t = f[0].tris
    let [top, y] = [-Infinity, 0]
    for (let i = 0; i < t.length; i += 3) if (Math.abs(t[i]) < 1.5 && t[i + 2] > top) [top, y] = [t[i + 2], t[i + 1]]
    return top - z(0, y - 0.5)
  }
  test('양옆 땅의 높이 차를 다 벽으로 세우지 않고 지도에 적힌 높이쯤으로 (칸이 커도)', () => {
    for (const cell of [2, 5, 10]) {
      expect(seen(1, slope(1), cell), `칸 ${cell}`).toBeGreaterThan(0.6)
      expect(seen(1, slope(1), cell), `칸 ${cell}`).toBeLessThan(2.4)
    }
  })
  test('적힌 높이가 없으면 비탈을 뺀 단차만큼, 단차 없는 비탈에는 세우지 않음', () => {
    expect(seen(null, slope(2), 5)).toBeGreaterThan(1.4)
    expect(seen(null, slope(2), 5)).toBeLessThan(3)
    expect(seen(null, slope(0), 5)).toBe(0)
  })
  test('평평한 땅의 단차는 적힌 높이 그대로, 벽 뒤 땅은 따로', () => {
    const f = wallFaces(wall(3), (_, y) => (y > 0 ? 3 : 0), 2, () => false).faces[0]
    const zs = f.tris.filter((_, i) => i % 3 === 2)
    expect(Math.max(...zs)).toBeCloseTo(3.1, 1)
    expect(f.back.length).toBeGreaterThan(0)
  })
})

describe('하천인 물만 둔치·제방을 나눔', () => {
  const [W, H, cell] = [100, 60, 2]
  const box = (c0: number, r0: number, c1: number, r1: number) => {
    const a = new Uint8Array(W * H)
    for (let r = r0; r < r1; r++) a.fill(1, r * W + c0, r * W + c1)
    return a
  }
  const none = new Uint8Array(W * H)
  const edge = (i: number) => i % W === 0 || i % W === W - 1 || i < W || i >= W * (H - 1)
  const count = (a: Uint8Array) => a.reduce((s, v) => s + v, 0)
  test('저수지·연못과 짧은 외딴 물은 빼고, 가장자리에서 잘린 물과 긴 하천은 남김', () => {
    const pond = box(10, 10, 60, 40)
    expect(count(riverCells({ W, H, cell, water: pond, banks: none, ponds: pond, edge }))).toBe(0)
    expect(count(riverCells({ W, H, cell, water: box(20, 20, 40, 28), banks: none, ponds: none, edge }))).toBe(0)
    expect(count(riverCells({ W, H, cell, water: box(0, 20, 15, 28), banks: none, ponds: none, edge }))).toBe(120)
    expect(count(riverCells({ W, H, cell, water: box(10, 20, 80, 28), banks: none, ponds: none, edge }))).toBe(560)
  })
})

describe('예전 항목 설정', () => {
  test('하천을 켜 둔 예전 설정은 둔치 잔디도, 인도를 켜 둔 설정은 산책로도 켜짐 — 한 번만', () => {
    const up = upgradeItems({ level: 'normal', items: ['terrain', 'rivers', 'walks'] })
    expect(up.items).toEqual(['terrain', 'rivers', 'walks', 'banks', 'trails'])
    const off = { ...up, items: ['terrain', 'rivers', 'walks'] }
    expect(upgradeItems(off).items).toEqual(off.items)
    expect(upgradeItems({ level: 'light', items: ['terrain'] }).items).toEqual(['terrain'])
  })
})

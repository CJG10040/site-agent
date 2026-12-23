// 석축·옹벽·제방 (2026-12-23 사용자: "석축, 제방이 무조건 같은 두께에 그냥 선 모양으로 나열해둔 것 같다").
// 땅 면을 벽의 윗선·아랫선에서 꺾는 계산을 지어낸 땅으로 봄.
import { describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { inPoly } from '../src/export/bridges'
import { gridTris } from '../src/export/drape'
import { filterModel, itemsOfLevel } from '../src/export/modelItems'
import { previewSpec } from '../src/export/previewScene'
import { buildSiteModel, modelDataOf, type ModelTerrain, type SiteModel, type XY } from '../src/export/siteModel'
import { bandPoly, batterWidth, bendGround, copingTris, faceUv, patchZ, settleGround, sortOfWall, splitCell, splitRunAt, terrainZ, wallRuns, type WallLine, type WallRun } from '../src/export/wallGround'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, fakeNgii, ll } from './fixtures/fakeTerrain'

const free = () => false
const wall = (kind: string, h: number | null, pts: XY[] = [[-20, 0], [20, 0]], top = true): WallLine => ({ pts, kind, h, top })
/** 북쪽(y > 0)이 s만큼 높은 땅 */
const step = (s: number) => (_: number, y: number) => (y > 0 ? s : 0)
const grid = (zAt: (x: number, y: number) => number, cell = 2, half = 40): ModelTerrain => {
  const n = (half * 2) / cell + 1
  const z = new Float32Array(n * n)
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) z[r * n + c] = zAt(-half + c * cell, half - r * cell)
  return { cols: n, rows: n, x0: -half, y0: half, cell, z } as unknown as ModelTerrain
}
/** 벽대로 꺾은 땅의 높이 함수 */
const bent = (walls: WallLine[], zAt: (x: number, y: number) => number, cell = 2, pins: { x: number; y: number; z: number }[] = []) => {
  const t = grid(zAt, cell)
  const runs = wallRuns(walls, zAt, cell, free, pins)
  const patch = bendGround(t, runs, settleGround(t, runs), pins)
  const pz = patch && patchZ(patch)
  return { t, runs, patch, z: (x: number, y: number) => pz?.(x, y) ?? terrainZ(t, x, y) }
}
const width = (r: WallRun) => {
  const i = r.top.length >> 1
  return Math.hypot(r.top[i][0] - r.foot[i][0], r.top[i][1] - r.foot[i][1])
}

describe('벽면의 폭', () => {
  test('갈래마다 다름: 옹벽은 거의 수직, 석축은 비스듬히(높을수록 눕고), 제방은 1:2 비탈', () => {
    expect(['옹벽', '콘크리트옹벽', '석축', '돌담장', '제방', '제방(콘크리트)'].map(sortOfWall)).toEqual(['concrete', 'concrete', 'stone', 'stone', 'levee', 'levee'])
    expect(batterWidth('concrete', 3)).toBeCloseTo(0.15, 5)
    expect(batterWidth('stone', 1.5) / 1.5).toBeCloseTo(0.3, 5)
    expect(batterWidth('stone', 6) / 6).toBeCloseTo(0.5, 5)
    expect(batterWidth('levee', 3)).toBe(6)
    const w = (k: string) => width(wallRuns([wall(k, 3)], step(3), 2, free)[0])
    expect(w('옹벽')).toBeLessThan(0.3)
    expect(w('석축')).toBeGreaterThan(0.9)
    expect(w('석축')).toBeLessThan(1.6)
    expect(w('제방')).toBeGreaterThan(5)
  })

  test('지도에 아랫선이 그려져 있으면 그 폭대로 (다른 갈래의 아랫선은 안 봄)', () => {
    const low = (kind: string, y: number) => wall(kind, null, [[-20, y], [20, y]], false)
    expect(width(wallRuns([wall('석축', 3), low('석축', -2.2)], step(3), 2, free)[0])).toBeCloseTo(2.2, 1)
    expect(width(wallRuns([wall('제방', 3), low('제방', -4)], step(3), 2, free)[0])).toBeCloseTo(4, 1)
    expect(width(wallRuns([wall('석축', 3), low('제방', -4)], step(3), 2, free)[0])).toBeLessThan(1.6)
    // 높은 쪽에 있는 아랫선은 이 벽의 것이 아님
    expect(width(wallRuns([wall('석축', 3), low('석축', 2.2)], step(3), 2, free)[0])).toBeLessThan(1.6)
  })

  test('벽면이 아래 차도를 침범하지 않음', () => {
    const r = wallRuns([wall('제방', 3)], step(3), 2, (_, y) => y < -2 && y > -9)[0]
    expect(width(r)).toBeLessThan(2.1)
    expect(width(r)).toBeGreaterThan(1.5)
  })
})

describe('세울 벽 고르기', () => {
  test('비탈은 지도의 물가를 넘지 않고, 물 바닥이 아니라 물 높이에서 끝남', () => {
    const z = (_: number, y: number) => (y > 0 ? 3 : -1)
    const pond = { on: (_: number, y: number) => y < -2.5, at: () => 0.4 }
    const r = wallRuns([wall('제방', 3)], z, 2, free, [], [], pond)[0]
    expect(width(r)).toBeLessThan(2.6)
    expect(width(r)).toBeGreaterThan(2)
    expect(r.lo[r.lo.length >> 1]).toBeCloseTo(0.35, 1)
    expect(width(wallRuns([wall('제방', 3)], z, 2, free)[0])).toBeGreaterThan(5)
  })

  test('단차가 있는 상단 선만, 겹쳐 그린 선은 한 번만', () => {
    const at = (y: number, kind = '옹벽', top = true) => wall(kind, 3, [[-20, y], [20, y]], top)
    expect(wallRuns([at(0), at(0.5)], step(3), 2, free).length).toBe(1)
    expect(wallRuns([at(0, '옹벽', false), at(30)], step(3), 2, free)).toEqual([])
  })

  test('옹벽에 붙은 제방: 둘 다 세움 (옹벽 아래로 비탈)', () => {
    // 위 땅 3m → 옹벽 1m → 제방 2m
    const z = (_: number, y: number) => (y > 0 ? 3 : y > -1 ? 2 : Math.max(0, 2 + (y + 1) / 2))
    const at = (y: number, kind: string, h: number) => wall(kind, h, [[-20, y], [20, y]])
    for (const order of [[at(0, '옹벽', 1), at(-1, '제방', 2)], [at(-1, '제방', 2), at(0, '옹벽', 1)]]) expect(wallRuns(order, z, 2, free).map((r) => r.sort).sort()).toEqual(['concrete', 'levee'])
  })

  test('벽 옆 표고점: 비탈 폭을 점에 맞춰 세우고, 윗선·아랫선 높이도 점의 높이로 (직접 잰 자리 둘레에서는 안 씀)', () => {
    const w = [wall('제방', 3)]
    const zAt = (_: number, y: number) => Math.max(0, Math.min(3, 1.5 + y / 2))
    const on = (spots: { x: number; y: number; z: number }[], fixed: typeof spots = []) => {
      const r = wallRuns(w, zAt, 2, free, fixed, spots)[0]
      const i = r.top.reduce((b, p, k) => (Math.abs(p[0]) < Math.abs(r.top[b][0]) ? k : b), 0)
      return { w: Math.hypot(r.top[i][0] - r.foot[i][0], r.top[i][1] - r.foot[i][1]), hi: r.hi[i], lo: r.lo[i] }
    }
    const was = on([])
    expect(was.w).toBeGreaterThan(5)
    // 윗선에서 3m 내려온 점이 이미 바닥 높이 → 비탈은 3m 안에서 끝남
    const low = on([{ x: 0, y: -3, z: was.lo }])
    expect(low.w).toBeLessThan(3.1)
    expect(low.w).toBeGreaterThan(2.5)
    // 윗선 뒤 1m의 점 → 윗선 높이
    expect(on([{ x: 0, y: 1, z: was.hi - 0.6 }]).hi).toBeCloseTo(was.hi - 0.6, 1)
    // 직접 잰 자리가 가까우면 지도의 점은 안 봄
    expect(on([{ x: 0, y: -3, z: was.lo }], [{ x: 4, y: 12, z: 3 }]).w).toBeCloseTo(was.w, 1)
  })

  // 2026-12-23 사용자: "이렇게 큰 제방이 도시 안에도 많다"
  test('비탈에 선 벽: 양옆 높이 차를 다 벽으로 세우지 않고 적힌 높이쯤으로 (칸이 커도)', () => {
    const slope = (s: number) => (_: number, y: number) => y * 0.6 + (y > 0 ? s : 0)
    const tall = (h: number | null, s: number, cell: number) => {
      const r = wallRuns([wall('옹벽', h)], slope(s), cell, free)[0]
      return r ? r.hi[r.hi.length >> 1] - r.lo[r.lo.length >> 1] : 0
    }
    for (const cell of [2, 5, 10]) {
      expect(tall(1, 1, cell), `칸 ${cell}`).toBeGreaterThan(0.6)
      expect(tall(1, 1, cell), `칸 ${cell}`).toBeLessThan(1.6)
    }
    expect(tall(null, 2, 5)).toBeGreaterThan(1.4)
    expect(tall(null, 2, 5)).toBeLessThan(3)
    expect(tall(null, 0, 5)).toBe(0)
  })

  test('직접 잰 자리: 윗선이 잰 높이를 지나고, 20m 밖과 벽 앞 점은 그대로', () => {
    const wavy = (x: number, y: number) => (y > 0 ? 3 + 0.4 * Math.sin(x) : 0)
    const w = [wall('옹벽', 3, [[-40, 0], [40, 0]])]
    const top = (pins: { x: number; y: number; z: number }[], x: number) => {
      const r = wallRuns(w, wavy, 2, free, pins)[0]
      const i = r.top.findIndex((p, k) => k + 1 < r.top.length && Math.min(p[0], r.top[k + 1][0]) <= x && x <= Math.max(p[0], r.top[k + 1][0]))
      const t = (x - r.top[i][0]) / (r.top[i + 1][0] - r.top[i][0])
      return r.hi[i] + (r.hi[i + 1] - r.hi[i]) * t
    }
    const pins = [{ x: 0.7, y: 0.8, z: 2.5 }, { x: 7.3, y: 0, z: 3.4 }]
    expect(Math.abs(top(pins, 0.7) - 2.5)).toBeLessThan(0.04)
    expect(Math.abs(top(pins, 7.3) - 3.4)).toBeLessThan(0.04)
    expect(Math.abs(top(pins, -30) - top([], -30))).toBeLessThan(0.04)
    expect(top([{ x: 0.7, y: -1, z: 0.4 }, { x: 0, y: 9, z: 9 }], 0.7)).toBeCloseTo(top([], 0.7), 6)
  })
})

describe('땅을 벽 선에서 꺾음', () => {
  // 격자에 비스듬한 석축: 예전에는 지형 칸의 톱니가 그대로 보였음
  const dir: XY = [Math.cos(0.4), Math.sin(0.4)]
  const line: XY[] = [[-25 * dir[0], -25 * dir[1]], [25 * dir[0], 25 * dir[1]]]
  const side = (x: number, y: number) => -x * dir[1] + y * dir[0]
  const zAt = (x: number, y: number) => (side(x, y) > 0 ? 3 : 0)
  const at = (along: number, off: number): XY => [along * dir[0] - off * dir[1], along * dir[1] + off * dir[0]]

  test('윗선 위는 벽 위 높이, 아랫선 아래는 벽 아래 높이, 사이는 고른 돌면 — 선을 따라 톱니가 없음', () => {
    const g = bent([wall('석축', 3, line)], zAt)
    const w = width(g.runs[0])
    for (let s = -18; s <= 18; s += 0.7) {
      expect(g.z(...at(s, 0.15)), `위 ${s}`).toBeCloseTo(3, 1)
      expect(g.z(...at(s, -w - 0.15)), `아래 ${s}`).toBeCloseTo(0, 1)
      expect(g.z(...at(s, -w / 2)), `가운데 ${s}`).toBeCloseTo(1.5, 1)
    }
  })

  test('다시 나눈 칸은 빈틈·겹침이 없고 옆 칸과 테두리 높이가 같음', () => {
    const { t, patch } = bent([wall('석축', 3, line), wall('옹벽', 2, [[-30, 12], [-5, 14], [4, 30]])], (x, y) => zAt(x, y) + (y > 13 ? 2 : 0))
    const p = patch!
    expect(p.keys.length).toBeGreaterThan(20)
    for (let i = 0; i < p.keys.length; i++) {
      let s = 0
      for (let k = p.at[i] * 9; k < p.at[i + 1] * 9; k += 9) {
        const a = ((p.xyz[k + 3] - p.xyz[k]) * (p.xyz[k + 7] - p.xyz[k + 1]) - (p.xyz[k + 6] - p.xyz[k]) * (p.xyz[k + 4] - p.xyz[k + 1])) / 2
        expect(a).toBeGreaterThan(0)
        s += a
      }
      expect(s).toBeCloseTo(t.cell * t.cell, 3)
    }
    // 이음매: 칸 경계 양쪽에서 재면 같은 높이
    const z = patchZ(p)
    let seams = 0
    for (const key of p.keys) {
      const [c, r] = [key % p.cols, Math.floor(key / p.cols)]
      const x = p.x0 + (c + 1) * p.cell
      for (const f of [0.13, 0.41, 0.77]) {
        const y = p.y0 - (r + f) * p.cell
        const [a, b] = [z(x - 1e-6, y), z(x + 1e-6, y) ?? terrainZ(t, x + 1e-6, y)]
        expect(Math.abs(a! - b), `${x},${y}`).toBeLessThan(0.02)
        seams++
      }
    }
    expect(seams).toBeGreaterThan(60)
  })

  test('칸을 나눌 때 그은 선이 꼭 변으로 남음 · 겹치거나 엇갈린 선도 칸을 다 덮음', () => {
    const box = [[0, 2, 0], [0, 0, 0], [2, 0, 0], [2, 2, 0]] as [number, number, number][]
    const sum = (ts: [number, number, number][][]) => ts.reduce((s, [a, b, c]) => s + ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2, 0)
    const one = splitCell(box, [[[0, 0.5, 3], [2, 1.2, 3]]])
    expect(sum(one)).toBeCloseTo(4, 6)
    for (const t of one) expect(Math.max(...t.map((q) => q[0] * -0.7 + q[1] * 2 - 1)) <= 1e-6 || Math.min(...t.map((q) => q[0] * -0.7 + q[1] * 2 - 1)) >= -1e-6).toBe(true)
    expect(sum(splitCell(box, [[[0, 0.5, 3], [2, 1.2, 3]], [[0, 1.5, 1], [2, 0.3, 1]], [[1, 0, 2], [1, 2, 2]]], [[0.4, 0.4, 5]]))).toBeCloseTo(4, 6)
  })

  test('지도의 표고점·직접 잰 점은 다시 나눈 칸에서도 그 높이 그대로', () => {
    const [a, b] = [at(3.3, 1.1), at(-7.7, 2.4)]
    const g = bent([wall('석축', 3, line)], zAt, 2, [{ x: a[0], y: a[1], z: 3.2 }, { x: b[0], y: b[1], z: 2.9 }])
    expect(g.z(...a)).toBeCloseTo(3.2, 6)
    expect(g.z(...b)).toBeCloseTo(2.9, 6)
  })

  test('얹는 면(도로·잔디)도 꺾인 칸의 삼각형대로 나뉨: 넓이 그대로, 모든 꼭짓점이 땅에 붙음', () => {
    const g = bent([wall('석축', 3, line)], zAt)
    const { pts, tris } = gridTris({ outer: [[-9, -7], [9, -7], [9, 8], [-9, 8]], holes: [] }, { ...g.t, patch: g.patch! })
    let s = 0
    let worst = 0
    for (let i = 0; i < tris.length; i += 3) {
      const q = [0, 1, 2].map((k) => pts[tris[i + k]])
      s += ((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1])) / 2
      // 삼각형 한가운데도 땅 면 위에 있어야 벽을 뚫고 지나가지 않음
      const mid = g.z((q[0][0] + q[1][0] + q[2][0]) / 3, (q[0][1] + q[1][1] + q[2][1]) / 3)
      worst = Math.max(worst, Math.abs(mid - q.reduce((k, v) => k + g.z(v[0], v[1]), 0) / 3))
    }
    expect(s).toBeCloseTo(18 * 15, 1)
    expect(worst).toBeLessThan(0.05)
  })
})

describe('돌 무늬와 윗머리', () => {
  test('무늬 자리: 가로는 선을 따라간 거리, 세로는 벽면을 타고 내려온 거리 (꺾인 벽에서도 이어짐)', () => {
    const run = { top: [[0, 0], [4, 0], [4, 3]], foot: [[0, -1], [5, -1], [5, 3]], hi: [2, 2, 2], lo: [0, 0, 0] } as unknown as WallRun
    const uv = faceUv(run, [0, 0, 2, 4, 0, 2, 0, -1, 0, 4, 3, 2])
    expect(uv.slice(0, 4).map((v) => v + 0)).toEqual([0, 0, 4, 0])
    expect(uv[5]).toBeCloseTo(-Math.hypot(1, 2), 6)
    expect(uv[6]).toBeCloseTo(7, 6)
  })
  test('제방에는 윗머리가 없고, 석축·옹벽에는 있음', () => {
    const cap = (k: string) => copingTris(wallRuns([wall(k, 3)], step(3), 2, free)[0], () => true, free).length
    expect(cap('제방')).toBe(0)
    expect(cap('석축')).toBeGreaterThan(0)
    expect(cap('옹벽')).toBeGreaterThan(0)
  })
  test('비운 대지를 지나는 벽의 윗머리는 대지 경계에서 꼭 맞게 끊김 (안으로 떠 있지 않게)', () => {
    const run: WallRun = { wall: 0, kind: '옹벽', h: 2, sort: 'concrete', top: [[-20, 0], [0, 0], [30, 0]], foot: [[-20, -0.1], [0, -0.1], [30, -0.1]], hi: [2, 2, 5], lo: [0, 0, 0], up: [[0, 1], [0, 1], [0, 1]] }
    const site: XY[] = [[-10, -10], [12, -10], [12, 10], [-10, 10]]
    const cut = splitRunAt(run, [site])
    expect(cut.top.map((q) => q[0])).toEqual([-20, -10, 0, 12, 30])
    expect(cut.hi[3]).toBeCloseTo(2 + 3 * 0.4, 6)
    const tris = copingTris(cut, (x, y) => !inPoly([x, y], { outer: site, holes: [] }), free)
    const xs = tris.filter((_, i) => i % 3 === 0)
    expect(xs.length).toBeGreaterThan(0)
    expect(xs.filter((x) => x > -9.99 && x < 11.99)).toEqual([])
    expect(Math.max(...xs.filter((x) => x < 0))).toBeCloseTo(-10, 6)
    expect(splitRunAt(run, [[[50, 50], [60, 50], [60, 60]]])).toBe(run)
  })
})

describe('모형에서', () => {
  // 잔디 둔치에 선 석축: 위 공원과 아래 둔치 사이
  const model = async (kind: string, bridge = false): Promise<SiteModel> => {
    const d = buildDiagramData(fakeSiteProject()) as DiagramData
    const line = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
    const n = fakeNgii({ contours: [{ pts: [[-300, 62], [300, 62]], z: 13 }, { pts: [[-300, 58], [300, 58]], z: 10 }], spots: [{ x: 0, y: 150, z: 13 }, { x: 0, y: -100, z: 10 }], scale: 1000 })
    n.walls = [{ geom: line([[-60, 60], [60, 60]]), kind, h: 3, top: true }] as typeof n.walls
    if (bridge) {
      const over = { type: 'Polygon' as const, coordinates: [[ll(-6, 30), ll(6, 30), ll(6, 95), ll(-6, 95), ll(-6, 30)]] }
      n.roads = [over]
      n.bridges = [{ geom: over, name: '시험고가', kind: '고가차도', length: 65, width: 12, height: null, deck: 'overpass', river: '' }] as unknown as typeof n.bridges
    }
    const parks = [{ name: '시험 공원', extra: {}, geom: { type: 'Polygon', coordinates: [[ll(-50, 40), ll(50, 40), ll(50, 80), ll(-50, 80), ll(-50, 40)]] } }]
    return buildSiteModel(modelDataOf({ ...d, buildings: [], parks, ngii: n } as unknown as DiagramData), 200, { grid: fineTerrain(n, CENTER, 220) })
  }

  test('석축은 돌면(무늬 자리 포함)과 윗머리로, 벽면을 뺀 지형과 합치면 빈틈없는 땅', async () => {
    const m = await model('석축')
    expect(m.wallFaces.map((w) => w.sort)).toEqual(['stone'])
    const [w] = m.wallFaces
    expect(w.uv!.length / 2).toBe(w.tris.length / 3)
    expect(w.cap.length).toBeGreaterThan(0)
    const spec = previewSpec(m).items
    const face = spec.find((i) => i.name === '석축 돌면')!
    expect(face.kind === 'mesh' && face.stone!.length / 2 === face.position.length / 3).toBe(true)
    expect(spec.some((i) => i.name === '옹벽 벽면')).toBe(false)
    // 벽 항목을 끄면 벽면 자리를 땅이 메움 (구멍이 나지 않게)
    const flat = (t: number[]) => { let s = 0; for (let i = 0; i < t.length; i += 9) s += Math.abs((t[i + 3] - t[i]) * (t[i + 7] - t[i + 1]) - (t[i + 6] - t[i]) * (t[i + 4] - t[i + 1])) / 2; return s }
    const off = filterModel(m, itemsOfLevel('normal').filter((i) => i !== 'walls'))
    expect(off.wallFaces).toEqual([])
    expect(flat(off.terrain!.cut!.tris) - flat(m.terrain!.cut!.tris)).toBeCloseTo(flat(w.tris), 2)
  })

  test('공원 잔디가 석축 벽면을 덮지 않음', async () => {
    const m = await model('석축')
    const t = m.wallFaces[0].tris
    let [on, all] = [0, 0]
    for (let i = 0; i < t.length; i += 9) {
      const c: XY = [(t[i] + t[i + 3] + t[i + 6]) / 3, (t[i + 1] + t[i + 4] + t[i + 7]) / 3]
      if (Math.abs(c[0]) > 45) continue
      all++
      if (m.parks.some((p) => p.polys.some((q) => inPoly(c, q)))) on++
    }
    expect(all).toBeGreaterThan(20)
    expect(on).toBe(0)
    // 벽 위와 아래 땅에는 잔디가 그대로
    for (const y of [70, 50]) expect(m.parks.some((p) => p.polys.some((q) => inPoly([0, y], q))), `y ${y}`).toBe(true)
  })

  test('머리 위로 다리가 지나가도 벽면 폭은 그대로 (다리 도로를 벽 아래 차도로 보지 않음)', async () => {
    const at = (m: SiteModel) => [-15, 0, 15].map((x) => m.zAt(x, 59.6))
    const [no, yes] = [at(await model('석축')), at(await model('석축', true))]
    // 벽면 한가운데쯤: 수직으로 좁아졌다면 이미 아래 땅 높이
    for (let i = 0; i < 3; i++) expect(Math.abs(yes[i] - no[i]), `${i}`).toBeLessThan(0.3)
  })

  test('강에서 먼 제방은 벽면도 잔디 비탈도 따로 만들지 않고 땅만 비탈로', async () => {
    const m = await model('제방')
    expect(m.wallFaces).toEqual([])
    expect(m.banks.filter((b) => b.kind === 'levee')).toEqual([])
    expect(m.zAt(0, 61) - m.zAt(0, 50)).toBeGreaterThan(2)
  })

  test('벽면 띠: 구간마다 네모 하나씩', () => {
    const r = wallRuns([wall('석축', 3, [[-20, 0], [0, 0], [15, 12]])], (x, y) => (y > Math.max(0, x * 0.8) ? 3 : 0), 2, free)[0]
    expect(bandPoly(r).length).toBe(r.top.length - 1)
  })
})

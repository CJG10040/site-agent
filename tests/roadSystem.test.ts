// ⑩ 3D 모형 도로 새 계산 (2026-12-22 리뉴얼): 길마다 층과 높이를 풀어 고가·지하차도가 겹쳐도 서로 들려 올라가지 않는지.
// 예전 방식에서 고가 밑 길·인도가 상판으로 솟고(PR #9 되돌림), 땅이 칸마다 급히 오르내리던 문제를 잡는 시험. 자료는 모두 지어낸 가짜 네거리.
import { beforeAll, describe, expect, test, vi } from 'vitest'
import type { DiagramData } from '../src/diagrams/data'
import type { Deck } from '../src/export/bridges'
import { DEFAULT_DIMS, DIM_DEFS } from '../src/export/modelDims'
import { dimItemGroup, filterModel, groupState, ITEM_GROUPS, itemCounts, itemsOfLevel, MODEL_ITEMS, toggleGroup, upgradeItems } from '../src/export/modelItems'
import { previewSpec } from '../src/export/previewScene'
import { roadGround } from '../src/export/roadGround'
import type { NetEdge, XY } from '../src/export/roadNet'
import { splitBranches } from '../src/export/roadStruct'
import { buildSiteModel, modelDataOf, type SiteModel } from '../src/export/siteModel'
import { siteModelTo3dm } from '../src/export/to3dm'
import type { TerrainGrid } from '../src/lib/terrain'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeJunction, J } from './fixtures/fakeJunction'
import { CENTER, ll } from './fixtures/fakeTerrain'

vi.mock('../src/export/textures', async (orig) => ({ ...(await orig<typeof import('../src/export/textures')>()), textureJpeg: async () => new Uint8Array(2000) }))

const HALF = 250
const ALL = itemsOfLevel('detail')
let d: DiagramData
let grid: TerrainGrid | null
let m: SiteModel
let over: Deck
let under: Deck
let bridge: Deck

beforeAll(async () => {
  d = fakeJunction()
  grid = fineTerrain(d.ngii!, CENTER, HALF + 20)
  m = await buildSiteModel(modelDataOf(d), HALF, { grid })
  over = m.decks.find((k) => k.kind === 'overpass')!
  under = m.samp.decks.find((k) => k.kind === 'under')!
  bridge = m.decks.find((k) => k.kind === 'bridge')!
}, 60_000)

const along = (f: (t: number) => number, a: number, b: number, step = 5) => {
  let grade = 0
  let bend = 0
  for (let t = a; t + 2 * step <= b; t += step) {
    grade = Math.max(grade, Math.abs(f(t + step) - f(t)) / step)
    bend = Math.max(bend, Math.abs(f(t) - 2 * f(t + step) + f(t + 2 * step)))
  }
  return { grade, bend }
}

describe('겹치는 길의 높이', () => {
  test('고가·지하차도·다리가 층으로 나뉨', () => {
    expect(m.method).toBe('net')
    expect(over).toBeTruthy()
    expect(under).toBeTruthy()
    expect(bridge).toBeTruthy()
  })

  test('고가 밑 길은 들려 올라가지 않고, 차가 지날 높이가 남음', () => {
    const under0 = over.zTop(J.over, J.low) - over.thick - m.zAt(J.over, J.low)
    expect(under0).toBeGreaterThan(4.4)
    expect(under0).toBeLessThan(9)
    // 넓은 길은 고가 밑을 곧게 지남
    const p = along((x) => m.zAt(x, J.low), -150, 200)
    expect(p.grade).toBeLessThan(0.03)
    expect(p.bend).toBeLessThan(0.1)
  })

  test('선로 위로는 더 높이, 선로는 고가 밑에서 솟지 않음', () => {
    const r = m.rails[0]
    const i = r.pts.reduce((b, p, k) => (Math.abs(p[0] - J.over) < Math.abs(r.pts[b][0] - J.over) ? k : b), 0)
    expect(over.zTop(J.over, J.rail) - over.thick - r.z[i]).toBeGreaterThan(6)
    for (let k = 1; k < r.pts.length; k++) expect(Math.abs(r.z[k] - r.z[k - 1])).toBeLessThan(0.1)
  })

  test('상판은 오르막 한도 안에서 앞뒤 길과 이어짐', () => {
    const p = along((y) => over.zTop(J.over, y), -90, 220)
    expect(p.grade).toBeLessThan(DEFAULT_DIMS.overGrade / 100 + 0.015)
    for (const y of [-90, 220]) expect(Math.abs(over.zTop(J.over, y) - m.zAt(J.over, y + Math.sign(y) * 4))).toBeLessThan(0.6)
  })

  test('지하차도는 위 길 밑으로 내려가고 위 길은 그대로', () => {
    expect(m.zAt(J.under, J.low) - under.zTop(J.under, J.low)).toBeGreaterThan(4.5)
    const p = along((x) => m.zAt(x, J.low), -240, -150)
    expect(p.grade).toBeLessThan(0.03)
  })

  test('다리 상판은 물 위로', () => {
    const w = m.waterAt(J.over, J.river)
    expect(w).not.toBeNull()
    expect(bridge.zTop(J.over, J.river) - bridge.thick).toBeGreaterThan(w!)
  })
})

describe('땅', () => {
  test('넓은 길은 폭 방향으로 평평', () => {
    for (let x = -150; x <= 200; x += 10) expect(Math.abs(m.zAt(x, J.low - 7) - m.zAt(x, J.low + 7))).toBeLessThan(0.15)
  })

  test('길 둘레 땅은 갑자기 오르내리지 않음 (2m에 1m 넘게 없음)', () => {
    for (let x = -150; x <= 200; x += 4) for (let y = 0; y <= 60; y += 4) if (Math.abs(x - J.over) > 10) expect(Math.abs(m.zAt(x + 2, y) - m.zAt(x, y))).toBeLessThan(1)
  })

  const flat = (z: (x: number, y: number) => number): TerrainGrid => {
    const nx = 60
    const g = { x0: -60, y0: 60, cell: 2, nx, ny: 60, z: new Float32Array(nx * 60) } as unknown as TerrainGrid
    for (let r = 0; r < 60; r++) for (let c = 0; c < nx; c++) g.z[r * nx + c] = z(g.x0 + (c + 0.5) * 2, g.y0 - (r + 0.5) * 2)
    return g
  }
  const at = (g: TerrainGrid, x: number, y: number) => g.z[Math.floor((g.y0 - y) / 2) * g.nx + Math.floor((x - g.x0) / 2)]
  const base = { X0: 0, Y0: 0, z0: 0, half: 55, roads: [], noRoad: [], water: [], banks: [], slope: 0.5, city: 9 }
  const edge = (pts: XY[], z: number[], hw: number, rail = false): NetEdge => ({ pts, z, lv: pts.map(() => -1), hw, lanes: null, rail, a: 0, b: 1, src: 0 }) as unknown as NetEdge

  test('옹벽이 있으면 단차를 남기고, 없으면 고름', () => {
    // 동서로 3m 단 (x = 0). 건물이 있어 시가지로 봄
    const g = flat((x) => (x < 0 ? 0 : 3))
    const buildings = [[{ outer: [[-20, -10], [-10, -10], [-10, 10], [-20, 10]] as XY[], holes: [] }]]
    const step = (h: TerrainGrid) => at(h, 3, 0) - at(h, -3, 0)
    const free = roadGround(g, { ...base, edges: [], buildings, walls: [] }).grid
    const kept = roadGround(g, { ...base, edges: [], buildings, walls: [{ pts: [[0, -60], [0, 60]], h: 3 }] }).grid
    expect(step(free)).toBeLessThan(2)
    expect(step(kept)).toBeGreaterThan(2.4)
  })

  test('넓은 길 끝이 옆 선로를 덮지 않음 (동운고가 밑 선로가 묻히던 문제)', () => {
    const g = flat(() => 0)
    const edges = [edge([[0, 8], [0, 12], [0, 40]], [2, 2, 2], 20), edge([[-50, 0], [0, 0], [50, 0]], [-1, -1, -1], 2.5, true)]
    const h = roadGround(g, { ...base, edges, buildings: [], walls: [] }).grid
    expect(at(h, 1, 1)).toBeCloseTo(-1, 1)
    expect(at(h, 1, 21)).toBeCloseTo(2, 1)
  })
})

describe('구조물', () => {
  test('기둥이 밑 길 차로와 선로에 서지 않음', () => {
    const t = m.struct.find((s) => s.item === 'piers' && s.cat === 'pier')!.tris
    let feet = 0
    for (let i = 0; i < t.length; i += 3) {
      const [x, y, z] = [t[i], t[i + 1], t[i + 2]]
      // 땅까지 내려온 점 = 기둥 밑동
      if (Math.abs(x - J.over) > 8 || y < -60 || z > m.zAt(x, y)) continue
      feet++
      expect(Math.abs(y - J.rail)).toBeGreaterThan(3)
      expect(Math.abs(y - J.low) < 9 && Math.abs(y - J.low) > 1.5, `기둥 밑동 y ${y.toFixed(1)}`).toBe(false)
    }
    expect(feet).toBeGreaterThan(0)
  })

  test('내려가는 램프와 본선을 갈라 냄 (한 면으로 이으면 사이가 찌그러짐)', () => {
    const ys = Array.from({ length: 26 }, (_, i) => i * 4)
    const main = { pts: ys.map((y): XY => [0, y]), z: ys.map(() => 6), hw: 7 }
    const ramp = { pts: ys.slice(0, 20).map((y): XY => [Math.min(11, y / 3), y]), z: ys.slice(0, 20).map((y) => 6 - Math.max(0, y - 20) * 0.06), hw: 3.5 }
    const { rest, bands } = splitBranches([ramp, main])
    expect(bands).toHaveLength(1)
    expect(rest[0].pts).toHaveLength(main.pts.length)
    // 띠는 본선 가운데를 넘지 않음
    expect(Math.min(...bands[0].band.outer.map((p) => p[0]))).toBeGreaterThan(0)
  })
})

describe('켜고 끄기', () => {
  const pierName = '다리·고가 기둥·교대'
  const names = (x: SiteModel) => previewSpec(x).items.map((i) => i.name)
  const rhinoNames = async (x: SiteModel) => {
    const rhino = await (await import('rhino3dm')).default()
    const doc = rhino.File3dm.fromByteArray(await siteModelTo3dm(x, { title: '[시험]', address: '', collected: '' }, undefined, { materials: 'none' }))!
    const out: string[] = []
    const obs = doc.objects()
    for (let i = 0; i < obs.count; i++) out.push(obs.get(i).attributes().name)
    return out
  }

  test('미리보기와 라이노 파일에 구조물이 똑같이 들어가고 빠짐', async () => {
    for (const off of [null, 'piers', 'underpass', 'bridges']) {
      const f = filterModel(m, off ? ALL.filter((i) => i !== off) : ALL)
      // 다리·고가를 끄면 밑기둥도 함께
      const want = new Set(m.struct.filter((s) => s.item !== off && !(off === 'bridges' && s.item === 'piers')).map((s) => s.name))
      const all = new Set(m.struct.map((s) => s.name))
      const a = new Set(names(f).filter((n) => all.has(n)))
      const b = new Set((await rhinoNames(f)).filter((n) => all.has(n)))
      expect([...a].sort(), `미리보기 (끔: ${off})`).toEqual([...want].sort())
      expect([...b].sort(), `라이노 (끔: ${off})`).toEqual([...want].sort())
    }
    expect(names(m)).toContain(pierName)
  }, 60_000)

  test('지하차도를 끄면 파낸 자리가 땅 높이 길로 덮임', () => {
    const f = filterModel(m, ALL.filter((i) => i !== 'underpass'))
    const cell = (t: NonNullable<SiteModel['terrain']>, x: number, y: number) => t.z[Math.round((t.y0 - y) / t.cell) * t.cols + Math.round((x - t.x0) / t.cell)]
    expect(cell(f.terrain!, J.under, 0) - cell(m.terrain!, J.under, 0)).toBeGreaterThan(2)
    expect(f.decks.some((k) => k.kind === 'under')).toBe(false)
    expect(f.roads.length).toBeGreaterThan(m.roads.length)
  })

  test('다리를 끄면 철교 위 선로 토막도 빠짐 (강 위에 떠 있지 않게)', () => {
    const r = m.rails.find((q) => q.pts.length > 20)!
    const onDeck = r.pts.map((_, i) => i >= 8 && i < 12)
    const f = filterModel({ ...m, rails: [{ ...r, onDeck }] }, ALL.filter((i) => i !== 'bridges'))
    expect(f.rails.map((q) => q.pts)).toEqual([r.pts.slice(0, 8), r.pts.slice(12)])
    for (const q of f.rails) for (const v of [q.z, q.bw, q.onDeck]) expect(v).toHaveLength(q.pts.length)
    // 철교가 없는 선로는 그대로
    expect(filterModel(m, ALL.filter((i) => i !== 'bridges')).rails).toEqual(m.rails.flatMap((q) => (q.onDeck.some(Boolean) ? [] : [q])))
  })

  test('예전 방식도 그대로 만들어짐 (콘타 모형·되돌아가기용)', async () => {
    const o = await buildSiteModel(modelDataOf(d), HALF, { grid, method: 'old' })
    expect(o.method).toBe('old')
    expect(o.struct).toHaveLength(0)
    expect(o.decks.some((k) => k.kind === 'overpass')).toBe(true)
    expect(names(o)).toContain('다리·고가 상판·교각')
  }, 30_000)

  test('묶음을 한 번에 켜고 끔', () => {
    const counts = itemCounts(m)
    const st = groupState('bridge', ALL, counts)
    expect(st.state).toBe('on')
    const off = toggleGroup('bridge', ALL, false)
    expect(groupState('bridge', off, counts).state).toBe('off')
    expect(groupState('bridge', [...off, 'piers'], counts).state).toBe('some')
    expect([...toggleGroup('bridge', off, true)].sort()).toEqual([...ALL].sort())
    // 묶음 밖은 그대로
    expect(off.filter((i) => !['bridges', 'piers', 'underpass'].includes(i))).toEqual(ALL.filter((i) => !['bridges', 'piers', 'underpass'].includes(i)))
  })

  test('항목과 치수가 빠짐없이 묶음에 들어감', () => {
    const ids = new Set(ITEM_GROUPS.map((g) => g.id))
    for (const it of MODEL_ITEMS) expect(ids.has(it.group), it.id).toBe(true)
    for (const def of DIM_DEFS) expect(ids.has(dimItemGroup(def)), def.key).toBe(true)
    for (const g of ITEM_GROUPS) expect(MODEL_ITEMS.some((it) => it.group === g.id), g.id).toBe(true)
  })

  test('예전에 저장한 항목: 다리를 켜 뒀으면 기둥·지하차도도 켜지고, 꺼 뒀으면 꺼진 채로', () => {
    expect(upgradeItems({ level: 'normal', items: ['terrain', 'bridges'] }).items).toEqual(['terrain', 'bridges', 'piers', 'underpass'])
    expect(upgradeItems({ level: 'normal', items: ['terrain'] }).items).toEqual(['terrain'])
    // 새로 저장한 것은 건드리지 않음 (기둥만 꺼 둔 것)
    expect(upgradeItems({ level: 'normal', items: ['bridges'], itemsV: 2 }).items).toEqual(['bridges'])
  })
})

describe('물건의 층', () => {
  test('네거리 회전 유도선은 고가에 얹히지 않고, 고가 차선은 상판 위에', async () => {
    const line = (...pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
    const lane = (geom: ReturnType<typeof line>) => ({ geom, color: 'white' as const, dashed: false, double: false, kind: '' })
    const hd: NonNullable<DiagramData['hd']> = { marks: [], crosswalks: [], glyphs: [], borders: [], paths: [], lights: [], signs: [], posts: [], barriers: [], bumps: [], ground: [], deck: [], lanes: [lane(line([J.over - 3, -60], [J.over - 3, 200])), lane(line([J.over - 4, 8], [J.over + 4, 24]))] }
    const x = await buildSiteModel({ ...modelDataOf(d), hd }, HALF, { grid })
    const at = (l: SiteModel['lanes'][number]) => (l.lv === undefined ? 'ground' : m.samp.decks[l.lv].kind)
    const deckLane = x.lanes.filter((l) => l.pts.every((p) => Math.abs(p[0] - (J.over - 3)) < 0.2))
    const turn = x.lanes.filter((l) => !deckLane.includes(l))
    expect(deckLane.length).toBeGreaterThan(0)
    expect(deckLane.every((l) => at(l) === 'overpass')).toBe(true)
    expect(turn.length).toBeGreaterThan(0)
    expect(turn.every((l) => at(l) === 'ground')).toBe(true)
    // 다리·고가를 끄면 상판 위 차선·도로 면은 빠지고, 밑 네거리의 선은 남음
    const off = filterModel(x, ALL.filter((i) => i !== 'bridges'))
    expect(off.lanes).toEqual(turn)
    expect(x.roadsOnDeck.some((o) => o.deck.kind === 'overpass')).toBe(true)
    expect(off.roadsOnDeck.some((o) => o.deck.kind !== 'under')).toBe(false)
  })
})

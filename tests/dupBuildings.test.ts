// 같은 건물이 두 번 든 공개 건물 자료 거르기 (2027-01-02, lib/dupBuildings.ts) — 지어낸 건물만.
import { describe, expect, test } from 'vitest'
import { buildDiagramData } from '../src/diagrams/data'
import { dedupeBuildings } from '../src/lib/dupBuildings'
import { fakeSiteProject } from './fixtures/fakeSite'
import { ll } from './fixtures/fakeTerrain'

const rect = (x0: number, y0: number, x1: number, y1: number) => ({ type: 'Polygon' as const, coordinates: [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]] })
type P = Record<string, unknown>
const bare = (floors: number): P => ({ grnd_flr: String(floors), archarea: '0', usability: '', useapr_day: '' })
const reg = (floors: number, arch: number, day = '20000101'): P => ({ grnd_flr: String(floors), archarea: String(arch), usability: '공동주택', useapr_day: day, height: '0' })
const f = (geometry: ReturnType<typeof rect>, properties: P) => ({ type: 'Feature' as const, geometry, properties })

describe('겹친 건물 도형', () => {
  test('대장이 붙은 도형을 남기고, 조금 어긋난 빈 도형은 뺌 (순서와 상관없이)', () => {
    const a = f(rect(0, 0, 20, 10), reg(3, 190))
    const b = f(rect(1, 1, 22, 11), bare(3))
    expect(dedupeBuildings([a, b]).keep).toEqual([a])
    expect(dedupeBuildings([b, a]).keep).toEqual([a])
  })

  test('맞닿거나 조금만 겹친 이웃 건물은 둘 다 남김', () => {
    const l = [f(rect(0, 0, 20, 10), bare(2)), f(rect(20, 0, 40, 10), bare(2)), f(rect(0, 8, 20, 18), bare(1))]
    expect(dedupeBuildings(l).keep).toBe(l)
  })

  test('대장이 서로 다른 건물은 겹쳐도 둘 다 남기고, 같은 대장이 두 번 든 것은 하나로', () => {
    const a = f(rect(0, 0, 20, 10), reg(3, 190, '19900101'))
    const b = f(rect(0, 0, 20, 10), reg(5, 180, '20100101'))
    expect(dedupeBuildings([a, b]).keep).toHaveLength(2)
    expect(dedupeBuildings([a, f(rect(0, 0, 20, 10), reg(3, 190, '19900101'))]).keep).toHaveLength(1)
  })

  test('여러 건물이 나눠 덮은 큰 도형도 뺌', () => {
    const l = [f(rect(0, 0, 20, 10), reg(3, 190)), f(rect(20, 0, 40, 10), reg(4, 190)), f(rect(0, 0, 40, 10), bare(4))]
    expect(dedupeBuildings(l).keep).toEqual(l.slice(0, 2))
  })

  test('남긴 도형에 층수가 없거나 엉뚱한 대장이면 뺀 도형의 층수를 물려받음 — 작은 조각의 층수는 물려받지 않음', () => {
    const floors = (p: P, other: ReturnType<typeof f>) => dedupeBuildings([f(rect(0, 0, 40, 20), p), other]).keep.map((x) => x.properties.grnd_flr)
    expect(floors(reg(0, 780), f(rect(0, 0, 40, 20), bare(6)))).toEqual(['6'])
    expect(floors(reg(1, 50), f(rect(0, 0, 40, 20), bare(6)))).toEqual(['6'])
    expect(floors(reg(4, 780), f(rect(0, 0, 40, 20), bare(6)))).toEqual(['4'])
    expect(floors(reg(0, 780), f(rect(0, 0, 8, 8), bare(1)))).toEqual(['0'])
  })

  test('지하상가는 그 위 건물을 덮지 않음', () => {
    const l = [f(rect(0, 0, 100, 50), { ...bare(0), bld_nm: '시험지하상가', ugrnd_flr: '2' }), f(rect(10, 10, 30, 30), bare(4)), f(rect(50, 10, 70, 30), bare(3))]
    expect(dedupeBuildings(l).keep).toHaveLength(3)
  })

  test('받은 자료는 고치지 않음', () => {
    const l = [f(rect(0, 0, 40, 20), reg(0, 780)), f(rect(0, 0, 40, 20), bare(6))]
    const before = structuredClone(l)
    dedupeBuildings(l)
    expect(l).toEqual(before)
  })
})

describe('도판 자료', () => {
  const withTwin = () => {
    const p = fakeSiteProject()
    const col = p.collected.LT_C_BLDGINFO
    p.collected.LT_C_BLDGINFO = { ...col, features: [...col.features, f(rect(41, 41, 81, 81), bare(12)) as (typeof col.features)[number]] }
    return p
  }

  test('겹친 도형은 한 건물로 셈', () => {
    expect(buildDiagramData(withTwin())!.buildings).toHaveLength(buildDiagramData(fakeSiteProject())!.buildings.length)
  })

  test('엉뚱한 대장이 붙은 건물도 겹친 도형의 층수를 도판에서 씀', () => {
    const p = fakeSiteProject()
    const col = p.collected.LT_C_BLDGINFO
    p.collected.LT_C_BLDGINFO = { ...col, features: [f(rect(-200, -200, -160, -180), { ...reg(1, 50), height: '4' }), f(rect(-200, -200, -160, -180), bare(6))] as typeof col.features }
    const [b, ...rest] = buildDiagramData(p)!.buildings
    expect(rest).toHaveLength(0)
    expect([b.floors, b.heightM]).toEqual([6, null])
  })

  test('예전에 겹친 둘 중 하나만 빼 두었으면 남긴 건물은 그대로, 둘 다 빼 두었으면 빠짐', () => {
    const all = buildDiagramData(fakeSiteProject())!.buildings.length
    const hide = (x: number, y: number) => ({ id: `h${x}`, layer: 'building' as const, lon: ll(x, y)[0], lat: ll(x, y)[1], name: '', at: '2026-12-01T00:00:00Z' })
    const count = (hides: ReturnType<typeof hide>[]) => {
      const p = withTwin()
      p.edits = { hides, adds: [] } as unknown as typeof p.edits
      const d = buildDiagramData(p)!
      expect(d.hidden.missing).toHaveLength(0)
      return d.buildings.length
    }
    expect(count([hide(61, 61)])).toBe(all)
    expect(count([hide(60, 60), hide(61, 61)])).toBe(all - 1)
  })

  test('도로명 건물: 가운데 점이 건물 밖(ㄱ자)이어도 덮였으면 더하지 않고, 정말 없는 건물만 더함', () => {
    const p = fakeSiteProject()
    const col = p.collected.LT_C_BLDGINFO
    const L = { type: 'Polygon' as const, coordinates: [[ll(-200, -200), ll(-140, -200), ll(-140, -190), ll(-190, -190), ll(-190, -140), ll(-200, -140), ll(-200, -200)]] }
    p.collected.LT_C_BLDGINFO = { ...col, features: [...col.features, { type: 'Feature', geometry: L, properties: reg(0, 1000) } as (typeof col.features)[number]] }
    p.collected.LT_C_SPBD = {
      ...col,
      dataset_id: 'LT_C_SPBD',
      features: [
        { type: 'Feature', geometry: L, properties: { gro_flo_co: 4, buld_nm: '' } },
        { type: 'Feature', geometry: rect(200, -200, 220, -180), properties: { gro_flo_co: 2, buld_nm: '' } },
      ] as typeof col.features,
    }
    const d = buildDiagramData(p)!
    expect(d.addedFromAddr).toBe(1)
    expect(d.buildings.filter((b) => b.floors === 4 && b.floorsFromAddr && b.src === 'bldg')).toHaveLength(1)
  })
})

// 지형 수집은 건물 도형을 받은 뒤 그 도형으로 거름 (2027-01-02) — 인터넷 없이, 지어낸 응답으로.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { siteBoundary, type Areal } from '../src/lib/geo'
import { fakeSiteProject } from './fixtures/fakeSite'

const seen: Areal[][] = []
vi.mock('../src/lib/terrain', async (o) => ({ ...(await o<typeof import('../src/lib/terrain')>()), terrainAround: async () => null }))
vi.mock('../src/lib/terrainSite', async (o) => ({
  ...(await o<typeof import('../src/lib/terrainSite')>()),
  analyzeTerrain: async (_c: unknown, _b: unknown, _r: unknown, _f: unknown, bldgs: Areal[]) => {
    seen.push(bldgs)
    return { grid: { source: 'mapterhorn', version: null, bare: bldgs.length > 0 }, coverage: 1, high: null, low: null, site: { range: 1, meanSlope: 1, aspect: null, cells: 4 }, slopeShare: [1, 0, 0, 0, 0] }
  },
}))
const fail = { id: '' }
const src = fakeSiteProject()
vi.mock('../src/sources/vworld', async (o) => {
  const got = async (_c: unknown, { layerId: id }: { layerId: string }) => {
    if (id === fail.id) throw new Error('시험 오류')
    await new Promise((ok) => setTimeout(ok, 20)) // 건물이 지형보다 늦게 옴
    const features = id === 'LT_C_BLDGINFO' ? src.collected.LT_C_BLDGINFO.features : []
    return { features, total: features.length, truncated: false, url: '' }
  }
  return { ...(await o<typeof import('../src/sources/vworld')>()), queryFeatures: got, queryFeaturesInArea: got, reverseGeocode: async () => ({}) }
})
const { collectSiteData } = await import('../src/sources/collect')

const run = (selection: string[], prior?: typeof src.collected) =>
  collectSiteData({ config: { key: 'x', domain: 'x' } as never, keys: {} as never, boundary: siteBoundary(src.site)!, parcels: [], radiusM: 300, selection: selection as never, prior }, () => {})

describe('지형 수집', () => {
  beforeEach(() => {
    seen.length = 0
    fail.id = ''
  })
  test('건물을 함께 받으면 방금 받은 도형으로', async () => {
    const o = await run(['terrain', 'buildings'])
    expect(seen[0]).toHaveLength(src.collected.LT_C_BLDGINFO.features.length)
    expect(o.terrain?.result?.bare).toBe(true)
  })
  test('지형만 다시 받으면 전에 받은 도형으로, 없으면 거르지 않음', async () => {
    await run(['terrain'], src.collected)
    expect(seen[0]).toHaveLength(src.collected.LT_C_BLDGINFO.features.length)
    await run(['terrain'])
    expect(seen[1]).toHaveLength(0)
  })
  test('건물 받기가 실패하면 전에 받은 도형으로', async () => {
    fail.id = 'LT_C_BLDGINFO'
    await run(['terrain', 'buildings'], src.collected)
    expect(seen[0]).toHaveLength(src.collected.LT_C_BLDGINFO.features.length)
  })
})

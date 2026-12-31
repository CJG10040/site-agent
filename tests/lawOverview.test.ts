// ⑥ 대지 개요·9 법규 개요의 건폐율·용적률이 ⑪과 같은 조례 값인지 (2026-12-31: ⑥만 법 최대치 80%·1,300%를 보였음). 조례 값은 지어낸 것.
import { expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { siteOverview } from '../src/diagrams/overview'
import { ORDERED_PANELS } from '../src/diagrams/panels'
import { siteZones } from '../src/diagrams/panelsLaw'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { setTestPngEncoder } from '../src/diagrams/rasterPng'
import { envelopeOf, lawCtxAlways } from '../src/law/envelopeData'
import { limitRegion, ordinanceStamp, regionOf, type OrdinanceTable, type RegionTable } from '../src/law/ordinances'
import { planOf } from '../src/law/plan'
import { fakeSiteProject } from './fixtures/fakeSite'

const v = (pct: number, article: string) => ({ pct, bound: '이하', article })
const region = (over: Record<string, unknown> = {}) =>
  ({
    id: 'gwangju', name: '시험시', province: '', org: '시험시', issues: [],
    urban: { name: '시험시 도시계획 조례', mst: '10', effective: '', url: '', bcr: { 일반상업지역: v(61, '제5조'), 제2종일반주거지역: v(41, '제5조') }, far: { 일반상업지역: v(990, '제6조'), 제2종일반주거지역: v(190, '제6조') }, ...over },
  }) as unknown as RegionTable
const tableOf = (r: RegionTable) => ({ version: 3, checkedAt: '2026-12-31', source: '', transition: null, regions: [r] }) as OrdinanceTable

function site(kind: '상업' | '주거' | '걸침') {
  const p = fakeSiteProject()
  p.site.address = { road: '광주광역시 서구 시험로 1' }
  const c = p.collected as Record<string, { features: { geometry: { coordinates: number[][][] } }[] }>
  const d0 = buildDiagramData(p) as DiagramData
  const [lon, lat] = d0.center
  const box = (w: number, e: number) => [[[w, lat - 0.01], [e, lat - 0.01], [e, lat + 0.01], [w, lat + 0.01], [w, lat - 0.01]]]
  const mid = kind === '상업' ? lon - 0.01 : kind === '주거' ? lon + 0.01 : lon
  c.LT_C_UQ111.features[0].geometry.coordinates = box(lon - 0.02, mid)
  c.LT_C_UQ112.features[0].geometry.coordinates = box(mid, lon + 0.02)
  return { p, d: buildDiagramData(p) as DiagramData }
}
const limitOfSite = (s: ReturnType<typeof siteOverview>) => s.site.find((x) => x.label === '건폐율·용적률 상한')!
const draw = (p: ReturnType<typeof site>['p'], d: DiagramData, r: RegionTable | null) => {
  setTestPngEncoder(() => 'data:,')
  return renderPanel(ORDERED_PANELS.find((x) => x.id === 'law')!, d, DEFAULT_SETTINGS, '', '2026-12-01', null, { law: lawCtxAlways(p), region: limitRegion(r) })
}

test.each(['상업', '주거', '걸침'] as const)('%s 대지: 개요·9번·⑪이 같은 상한과 넓이', async (kind) => {
  const { p, d } = site(kind)
  const t = tableOf(region())
  expect(regionOf(t, p)?.id).toBe('gwangju')
  const run = envelopeOf(d, lawCtxAlways(p), t)
  const plan = planOf({}, run.siteArea, siteZones(d), run.region)
  const n = (x: number, k = 0) => x.toLocaleString('ko-KR', { maximumFractionDigits: k })
  const o = siteOverview(p, d, null, t)
  expect(limitOfSite(o).value).toBe(`${n(plan.bcr!.pct, 1)}% · ${n(plan.far!.pct, 1)}%`)
  const [ba, gfa] = [n((run.siteArea * plan.bcr!.pct) / 100), n((run.siteArea * plan.far!.pct) / 100)]
  expect(o.site.find((x) => x.label.startsWith('최대 건축면적'))!.value).toBe(`${ba}㎡ · ${gfa}㎡`)
  const said = (await draw(p, d, region())).out.summary.join('\n')
  expect(said).toContain(`조례 상한으로 보면 최대 건축면적 약 ${ba}㎡, 최대 연면적(지상) 약 ${gfa}㎡`)
  if (kind !== '주거') expect(said).toMatch(/일반상업지역.*: 건폐율 61% 이하, 용적률 990% 이하 — 시험시 도시계획 조례 제5조·제6조/)
})

test('조례 표가 없으면 법 상한이라고 밝히고, 받는 중에는 틀릴 수 있는 숫자를 보이지 않음', async () => {
  const { p, d } = site('상업')
  expect(limitOfSite(siteOverview(p, d, null, null))).toMatchObject({ value: '80% · 1,300%', note: expect.stringContaining('시행령 상한') })
  expect(limitOfSite(siteOverview(p, d, null, undefined)).value).toBe('조례 불러오는 중')
  const said = (await draw(p, d, null)).out.summary.join('\n')
  expect(said).toContain('법 상한으로 보면')
  expect(said).toContain('조례로 정함')
})

test('한 용도지역만 조례에 있으면 섞였다고 밝힘', () => {
  const { p, d } = site('걸침')
  const r = region({ bcr: { 일반상업지역: v(61, '제5조') }, far: { 일반상업지역: v(990, '제6조') } })
  expect(limitOfSite(siteOverview(p, d, null, tableOf(r))).note).toContain('조례 표에 없는 용도지역은 법 상한')
})

test('조례가 개정되면 판이 달라짐', () => {
  expect(ordinanceStamp(region())).not.toBe(ordinanceStamp(region({ mst: '11' })))
  expect(ordinanceStamp(null)).toBe('')
})

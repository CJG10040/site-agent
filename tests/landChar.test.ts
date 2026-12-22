// 토지특성 (2026-12-23 사용자 신고: 7 토지이용 현황이 안 그려짐): 브이월드가 통합 행정구역 자료를 이름 없이 번호만 주는 것을 흉내 내어
// 번호로 이름을 채우는지, 필지가 5,000곳 넘는 동도 다 받는지, 올해 자료가 아직 없으면 지난해 것을 받는지.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const calls: Record<string, string>[] = []
let reply: (q: Record<string, string>) => { field: Record<string, unknown>[]; totalCount: number }
vi.mock('../src/lib/jsonp', async (orig) => ({
  ...(await orig<typeof import('../src/lib/jsonp')>()),
  jsonp: async (_url: string, q: Record<string, string>) => {
    calls.push(q)
    return { landCharacteristicss: reply(q) }
  },
}))

import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { ORDERED_PANELS } from '../src/diagrams/panels'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { fillLandCharNames } from '../src/sources/landCharCodes'
import { LAND_CHAR_PATH, nedByDong } from '../src/sources/vworldLand'
import type { VWorldConfig } from '../src/sources/vworld'
import { fakeSiteProject } from './fixtures/fakeSite'

const config = { key: 'test-key', domain: 'http://localhost' } as VWorldConfig
const NEW = '1230010900'
const ADDR = '전남광주통합특별시 북구 시험동 1'
const row = (prefix: string, i: number, more: Record<string, unknown> = {}) => ({
  pnu: `${prefix}1${String(i).padStart(4, '0')}0000`, stdrYear: '2026',
  ladUseSittn: '110', ladUseSittnNm: '', tpgrphHgCode: '02', tpgrphHgCodeNm: '', tpgrphFrmCode: '05', tpgrphFrmCodeNm: '', roadSideCode: '08', roadSideCodeNm: '', ...more,
})
/** 가짜 서버: rows를 쪽마다 numOfRows개씩 */
const serve = (rows: Record<string, unknown>[]) => (q: Record<string, string>) => {
  const mine = rows.filter((r) => String(r.pnu).startsWith(q.pnu) && (!q.stdrYear || r.stdrYear === q.stdrYear))
  const n = Number(q.numOfRows)
  return { field: mine.slice((Number(q.pageNo) - 1) * n, Number(q.pageNo) * n), totalCount: mine.length }
}
beforeEach(() => void (calls.length = 0))

describe('번호로 이름 채우기', () => {
  test('이름이 비면 번호로, 있으면 그대로', () => {
    expect(fillLandCharNames(row(NEW, 1))).toMatchObject({ ladUseSittnNm: '단독', tpgrphHgCodeNm: '평지', tpgrphFrmCodeNm: '부정형', roadSideCodeNm: '세로한면(가)' })
    expect(fillLandCharNames(row(NEW, 1, { tpgrphFrmCodeNm: '삼각형' }))).toMatchObject({ tpgrphFrmCodeNm: '삼각형' })
  })
  test('표에 없는 번호: 특수토지(8xx)만 이름을 주고 나머지는 빈칸', () => {
    expect(fillLandCharNames(row(NEW, 1, { ladUseSittn: '830' })).ladUseSittnNm).toBe('특수토지')
    expect(fillLandCharNames(row(NEW, 1, { ladUseSittn: '777' })).ladUseSittnNm).toBe('')
  })
})

describe('동 단위 조회', () => {
  test('5,000필지가 넘는 동도 끝까지 받고 이름이 참', async () => {
    reply = serve(Array.from({ length: 5555 }, (_, i) => row(NEW, i)))
    const r = await nedByDong(config, LAND_CHAR_PATH, NEW, ADDR, { years: ['2026', '2025'] })
    expect(new Set(r.items.map((x) => x.pnu)).size).toBe(5555)
    expect(r.cut).toBe(0)
    expect(r.items.every((x) => x.ladUseSittnNm === '단독')).toBe(true)
    expect(calls.length).toBe(6)
  })
  test('해마다 줄이 있으면 가장 최근 해만, 올해가 아직 없으면 지난해', async () => {
    reply = serve(['2024', '2025', '2026'].flatMap((y) => [row(NEW, 1, { stdrYear: y }), row(NEW, 2, { stdrYear: y })]))
    expect((await nedByDong(config, LAND_CHAR_PATH, NEW, ADDR, { years: ['2026', '2025'] })).items.map((x) => x.stdrYear)).toEqual(['2026', '2026'])
    expect((await nedByDong(config, LAND_CHAR_PATH, NEW, ADDR, { years: ['2027', '2026'] })).items.map((x) => x.stdrYear)).toEqual(['2026', '2026'])
  })
  test('새 코드에 없으면 옛 코드로 받아 새 필지번호로, 두 해 다 없으면 해를 정하지 않고', async () => {
    reply = serve([row('2917010900', 7, { stdrYear: '2023' })])
    const r = await nedByDong(config, LAND_CHAR_PATH, NEW, ADDR, { years: ['2026', '2025'] })
    expect(r.usedPrefix).toBe('2917010900')
    expect(r.items[0].pnu).toBe(`${NEW}100070000`)
  })
  test('줄 제한에 걸리면 못 받은 줄 수를 알림', async () => {
    reply = serve(Array.from({ length: 2500 }, (_, i) => row(NEW, i)))
    expect((await nedByDong(config, LAND_CHAR_PATH, NEW, ADDR, { maxRows: 2000 })).cut).toBe(500)
  })
})

test('이름 없이 온 자료로도 7 토지이용 현황이 그려짐', async () => {
  const p = fakeSiteProject()
  const codes = ['110', '210', '910', '150', '140']
  p.collected['ned:landCharArea'] = {
    dataset_id: 'ned:landCharArea',
    retrieved_at: '2026-12-01T00:00:00Z',
    features: p.collected['LP_PA_CBND_BUBUN'].features.map((f, i) => {
      const it = fillLandCharNames(row(NEW, i, { ladUseSittn: codes[i % codes.length] }))
      return { type: 'Feature' as const, geometry: null, properties: { pnu: f.properties.pnu, hg: it.tpgrphHgCodeNm, frm: it.tpgrphFrmCodeNm, road: it.roadSideCodeNm, use: it.ladUseSittnNm, year: '2026' } }
    }),
  }
  const def = ORDERED_PANELS.find((x) => x.id === 'landuse')!
  const r = await renderPanel(def, buildDiagramData(p) as DiagramData, DEFAULT_SETTINGS, '', '2026-12-01', null)
  expect(r.out.empty).toBeUndefined()
  expect(r.out.legend.map((l) => l.label)).toEqual(expect.arrayContaining(['단독주택', '상업·업무', '도로·철도', '빈 땅 (나지)', '공동주택']))
  expect(r.out.legend.some((l) => l.label === '미상')).toBe(false)
})

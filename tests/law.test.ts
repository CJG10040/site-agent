// 법규 판정 — 숫자가 틀리면 바로 설계에 영향 (작업-방식 §2.7). 대표 사례 몇 개.
// 조례·시행령 별표 글은 실제 글 모양을 줄여 직접 쓴 가짜 (지역 '시험시' — 실제 시·군 조례 값 아님).
import { describe, expect, test } from 'vitest'
import { zoneRule, sunlightHeight } from '../src/diagrams/panelsLaw'
import { buildReview, type ReviewCtx, type ReviewRow } from '../src/law/checklist'
import { computeEnvelope, type EnvelopeInput } from '../src/law/envelope'
import type { OrdinanceTable, RegionTable } from '../src/law/ordinances'
import { limitOf, planOf, type PlanInput } from '../src/law/plan'
import { judgeZoneUse, type ZoneUseQuery } from '../src/law/zoneUse'

// ───────── 가짜 표

/** 시행령 별표 모양의 허용 표 (제1종일반주거지역) */
const ALLOW_TABLE = `제1종일반주거지역안에서 건축할 수 있는 건축물(제71조제1항제3호 관련)
1. 건축할 수 있는 건축물[4층 이하의 건축물에 한정한다]
가. 「건축법 시행령」 별표 1 제1호의 단독주택
나. 「건축법 시행령」 별표 1 제2호의 공동주택(아파트는 제외한다)
다. 「건축법 시행령」 별표 1 제3호의 제1종 근린생활시설
2. 도시·군계획조례가 정하는 바에 따라 건축할 수 있는 건축물[4층 이하의 건축물에 한정한다]
가. 「건축법 시행령」 별표 1 제4호의 제2종 근린생활시설(단란주점 및 안마시술소는 제외한다)
나. 「건축법 시행령」 별표 1 제5호의 문화 및 집회시설
다. 「건축법 시행령」 별표 1 제14호의 업무시설 중 오피스텔로서 그 용도에 쓰이는 바닥면적의 합계가 3000제곱미터 미만인 것`

/** 시·군 조례 별표 (조례로 허용하는 것만 옮겨 적음) */
const ORD_TABLE = {
  title: '제1종일반주거지역안에서 건축할 수 있는 건축물(제27조 관련)',
  text: `제1종일반주거지역안에서 건축할 수 있는 건축물
1. 「건축법 시행령」 별표 1 제4호의 제2종 근린생활시설(단란주점 및 안마시술소는 제외한다)`,
}

/** 금지 표 (일반상업지역 모양) */
const BAN_TABLE = `일반상업지역안에서 건축할 수 없는 건축물(제71조제1항제9호 관련)
1. 건축할 수 없는 건축물
가. 「건축법 시행령」 별표 1 제17호의 공장
나. 「건축법 시행령」 별표 1 제26호의 묘지 관련 시설
2. 지역 여건 등을 고려하여 도시·군계획조례로 정하는 바에 따라 건축할 수 없는 건축물
가. 「건축법 시행령」 별표 1 제1호의 단독주택`

const q = (useNo: string, useName: string, sub?: string, floors = 0): ZoneUseQuery => ({ useNo, useName, sub, floors })

describe('용도지역에 지을 수 있는지 (시행령 별표 + 조례 별표)', () => {
  test('허용 표 1호에 든 용도 → 가능, 머리의 층수 조건을 함께 냄', () => {
    const a = judgeZoneUse(ALLOW_TABLE, '시행령 별표 4', [ORD_TABLE], q('1', '단독주택'))
    expect(a.verdict).toBe('yes')
    expect(a.conditions.some((c) => c.startsWith('4층 이하'))).toBe(true)
  })

  test('괄호 안 제외에 든 세부 용도(공동주택 중 아파트) → 불가', () => {
    expect(judgeZoneUse(ALLOW_TABLE, '시행령 별표 4', [ORD_TABLE], q('2', '공동주택', '아파트')).verdict).toBe('no')
    expect(judgeZoneUse(ALLOW_TABLE, '시행령 별표 4', [ORD_TABLE], q('2', '공동주택', '연립주택')).verdict).toBe('yes')
  })

  test('2호(조례로 정함): 조례 별표에 들면 가능(조례), 안 들면 불가(조례)', () => {
    expect(judgeZoneUse(ALLOW_TABLE, '시행령 별표 4', [ORD_TABLE], q('4', '제2종 근린생활시설', '일반음식점')).verdict).toBe('ordinance-yes')
    expect(judgeZoneUse(ALLOW_TABLE, '시행령 별표 4', [ORD_TABLE], q('5', '문화 및 집회시설', '전시장(미술관·박물관 등)')).verdict).toBe('ordinance-no')
  })

  test('어디에도 없는 용도(숙박시설) → 불가', () => {
    expect(judgeZoneUse(ALLOW_TABLE, '시행령 별표 4', [ORD_TABLE], q('15', '숙박시설', '일반숙박시설')).verdict).toBe('no')
  })

  test('금지 표: 1호에 든 공장 → 불가, 어디에도 없는 업무시설 → 가능', () => {
    expect(judgeZoneUse(BAN_TABLE, '시행령 별표 9', [], q('17', '공장')).verdict).toBe('no')
    expect(judgeZoneUse(BAN_TABLE, '시행령 별표 9', [], q('14', '업무시설', '일반업무시설(사무소)')).verdict).toBe('yes')
  })
})

// ───────── 건폐율·용적률

const zone = (name: string, share = 1) => ({ name, share, rule: zoneRule(name) })

/** 가짜 지역: 조례가 제2종일반주거 건폐율 60 → 55, 용적률 250 → 230으로 낮춤 */
const REGION: RegionTable = {
  id: 'test-si',
  name: '시험시',
  province: '시험도',
  org: '시험시',
  issues: [],
  urban: {
    name: '시험시 도시계획 조례',
    mst: '0',
    effective: '20260101',
    url: 'https://example.invalid/urban',
    bcr: { 제2종일반주거지역: { pct: 55, bound: '60% 이하', article: '제50조' } },
    far: { 제2종일반주거지역: { pct: 230, bound: '250% 이하', article: '제55조' } },
    from: [],
  },
}

describe('건폐율·용적률', () => {
  test('법 상한 (국토계획법 시행령 제84·85조)', () => {
    expect(zoneRule('제2종 일반주거지역')).toMatchObject({ bcr: 60, farMax: 250, sunlight: true })
    expect(zoneRule('일반상업지역')).toMatchObject({ bcr: 80, farMax: 1300, sunlight: false })
    expect(zoneRule('자연녹지지역')).toMatchObject({ bcr: 20, farMax: 100 })
  })

  test('조례 값이 있으면 조례, 없으면 법 상한 — 둘 이상이면 면적 비율 평균', () => {
    const one = limitOf('bcr', [zone('제2종일반주거지역')], REGION)!
    expect(one.pct).toBe(55)
    expect(one.zones[0].fromOrdinance).toBe(true)
    // 제2종일반주거(조례 230%) 60% + 일반상업(조례 없음 → 법 1300%) 40%
    const two = limitOf('far', [zone('제2종일반주거지역', 0.6), zone('일반상업지역', 0.4)], REGION)!
    expect(two.pct).toBeCloseTo(230 * 0.6 + 1300 * 0.4, 6)
    expect(two.zones.map((z) => z.fromOrdinance)).toEqual([true, false])
  })

  test('넣지 않은 연면적·층수는 가정하고 밝힘 (용적률 상한까지, 건폐율 상한 바닥에 쌓음)', () => {
    const p = planOf({ use: { no: '3' } }, 500, [zone('제2종일반주거지역')], REGION)
    expect(p.gfa).toMatchObject({ v: 1150 }) // 500㎡ × 230%
    expect(p.gfa?.assumed).toMatch(/용적률 상한/)
    expect(p.floors).toMatchObject({ v: 5 }) // 1150 ÷ (500 × 55%) = 4.2 → 5층
    expect(p.floors?.assumed).toBeTruthy()
  })
})

// ───────── 검토서 줄 (건폐율·용적률·주차·용도)

const LAW = '국토의 계획 및 이용에 관한 법률 시행령'
const TABLE: OrdinanceTable = {
  version: 3,
  checkedAt: '2026-12-01',
  source: 'test',
  transition: null,
  laws: null,
  lawTables: { [LAW]: { url: 'https://example.invalid/law', tables: { '4': { title: '제1종일반주거지역안에서 건축할 수 있는 건축물', text: ALLOW_TABLE } } } },
  regions: [],
}

function review(input: PlanInput, opts: { zone?: string; siteArea?: number; region?: RegionTable | null } = {}): ReviewRow[] {
  const zones = [zone(opts.zone ?? '제2종일반주거지역')]
  const siteArea = opts.siteArea ?? 500
  const region = opts.region === undefined ? REGION : opts.region
  const plan = planOf(input, siteArea, zones, region)
  const ctx: ReviewCtx = { zones, siteArea, overlays: [], plan, table: TABLE, region, env: null, floorH: 3.5 }
  return buildReview(ctx)
}
const row = (rows: ReviewRow[], id: string) => {
  const r = rows.find((x) => x.id === id)
  if (!r) throw new Error(`줄 없음: ${id}`)
  return r
}

describe('법규 검토서 판정', () => {
  test('용적률: 넣은 연면적이 한도 안이면 충족, 넘으면 초과', () => {
    // 500㎡ × 230% = 1,150㎡
    expect(row(review({ use: { no: '3' }, gfa: 1100, floors: 4 }), 'far').verdict).toEqual({ label: '충족', tone: 'ok' })
    expect(row(review({ use: { no: '3' }, gfa: 1200, floors: 4 }), 'far').verdict).toEqual({ label: '초과', tone: 'warn' })
    const bcr = row(review({ use: { no: '3' }, gfa: 1100, floors: 4 }), 'bcr')
    expect(bcr.result).toContain('275') // 건축면적 500 × 55%
  })

  test('주차 (주차장법 시행령 별표 1): 근린생활시설 200㎡당·업무시설 150㎡당·단독주택', () => {
    expect(row(review({ use: { no: '3' }, gfa: 1000, floors: 4 }), 'parking').verdict.label).toBe('5대 이상')
    expect(row(review({ use: { no: '14', sub: '일반업무시설(사무소)' }, gfa: 1500, floors: 4 }), 'parking').verdict.label).toBe('10대 이상')
    // 단독주택: 50~150㎡ 1대, 150㎡ 넘으면 100㎡마다 1대 더 → 220㎡ = 2대
    expect(row(review({ use: { no: '1', sub: '단독주택' }, gfa: 220, floors: 2 }), 'parking').verdict.label).toBe('2대 이상')
  })

  test('주차 (주택건설기준 제27조): 아파트 세대 기준과 면적 기준 중 큰 쪽', () => {
    // 광주(광역시): 전용 85㎡ 이하 85㎡당 1대. 연면적 6,600㎡ · 60세대 → 세대당 전용 82.5㎡
    //  세대 기준 60대, 면적 기준 4,950 ÷ 85 = 58.2 → 59대 → 60대
    const gj = { ...REGION, id: 'gwangju' }
    const r = row(review({ use: { no: '2', sub: '아파트' }, gfa: 6600, floors: 10, units: 60 }, { region: gj }), 'parking')
    expect(r.verdict.label).toBe('60대 이상')
    expect(r.result).toContain('면적 기준 59대')
  })

  test('용도지역 줄: 시행령 별표로 판정하고 근거 별표를 밝힘', () => {
    const r1 = row(review({ use: { no: '1', sub: '단독주택' }, gfa: 200, floors: 2 }, { zone: '제1종일반주거지역' }), 'zone-use')
    expect(r1.verdict).toEqual({ label: '가능', tone: 'ok' })
    expect(r1.refId).toBe('zone-use:4')
    // 4층 이하 조건인데 계획이 6층이면 경고
    const r2 = row(review({ use: { no: '1', sub: '단독주택' }, gfa: 600, floors: 6 }, { zone: '제1종일반주거지역' }), 'zone-use')
    expect(r2.verdict).toEqual({ label: '4층 이하만', tone: 'warn' })
    const r3 = row(review({ use: { no: '15', sub: '일반숙박시설' }, gfa: 600, floors: 3 }, { zone: '제1종일반주거지역' }), 'zone-use')
    expect(r3.verdict.label).toBe('불가')
  })
})

// ───────── 높이: 정북 일조 (건축법 제61조 ①, 2026-08-11 개정)

describe('정북 일조 높이', () => {
  test('띄운 거리 → 지을 수 있는 높이: 1.5m 미만 0 · 10m까지 1.5m · 17m까지 5m · 그 위는 높이의 1/2', () => {
    expect(sunlightHeight(1.4)).toBe(0)
    expect(sunlightHeight(1.5)).toBe(10)
    expect(sunlightHeight(4.9)).toBe(10)
    expect(sunlightHeight(5)).toBe(17)
    expect(sunlightHeight(8.5)).toBe(17)
    expect(sunlightHeight(10)).toBe(20)
    expect(sunlightHeight(20)).toBe(40)
  })

  test('주거지역 30×30m 대지: 북쪽 경계에서 멀어질수록 높아짐, 주거지역이 아니면 제한 없음', () => {
    const sq: [number, number][] = [[-15, -15], [15, -15], [15, 15], [-15, 15], [-15, -15]]
    const base: EnvelopeInput = { site: [sq], roads: [], zones: [], opens: [], siteResidentialFallback: true, setbackRoad: 0, setbackSide: 0, maxHeight: null, apartment: false, step: { kind: 'meter' }, displayCap: 60 }
    const r = computeEnvelope(base)!
    const hAt = (x: number, y: number) => r.grid.h[Math.floor((y - r.grid.y0) / r.cell) * r.grid.nx + Math.floor((x - r.grid.x0) / r.cell)]
    // 칸(0.5m) 가운데에서 북쪽 경계 y = 15 까지 0.75·2.75·6.75·12.25·24.75m — 1m 단위로 깎음
    expect(hAt(0, 14.25)).toBe(0)
    expect(hAt(0, 12.25)).toBe(10)
    expect(hAt(0, 8.25)).toBe(17)
    expect(hAt(0, 2.75)).toBe(24)
    expect(hAt(0, -9.75)).toBe(49)
    expect(r.sunCells).toBeGreaterThan(0)

    const free = computeEnvelope({ ...base, siteResidentialFallback: false })!
    expect(free.sunCells).toBe(0)
    expect(free.unlimited).toBe(true)
  })

  test('넣은 최고 높이와 정북 일조 중 낮은 쪽', () => {
    const sq: [number, number][] = [[-15, -15], [15, -15], [15, 15], [-15, 15], [-15, -15]]
    const r = computeEnvelope({ site: [sq], roads: [], zones: [], opens: [], siteResidentialFallback: true, setbackRoad: 0, setbackSide: 0, maxHeight: 21, apartment: false, step: { kind: 'floor', floorH: 3.5 }, displayCap: 60 })!
    expect(r.maxHeight).toBe(21)
    // 층고 3.5m 단위로 깎임: 21m → 6층(21m), 북쪽 1.5~5m 안은 10m → 2층(7m)
    const hAt = (x: number, y: number) => r.grid.h[Math.floor((y - r.grid.y0) / r.cell) * r.grid.nx + Math.floor((x - r.grid.x0) / r.cell)]
    expect(hAt(0, -9.75)).toBeCloseTo(21, 5)
    expect(hAt(0, 12.25)).toBeCloseTo(7, 5)
  })
})

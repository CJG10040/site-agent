// 다리·고가 위 것과 밑 것 가르기 (2026-12-13, 사용자 보고: 다리·고가 밑 산책로·차도·차선이 상판 위로 끌려 올라가 꼬임).
// 시험 자료는 모두 지어낸 가짜 고가·다리·길 — 국토지리정보원 자료 아님.
import { describe, expect, test } from 'vitest'
import { buildDecks, type DeckSrc } from '../src/export/bridges'
import { deckLevels } from '../src/export/deckLevels'
import { filterModel, MODEL_ITEMS } from '../src/export/modelItems'
import { allLevels, underView, type SiteModel } from '../src/export/siteModel'

type P = [number, number]
const poly = (pts: P[]) => ({ outer: pts, holes: [] })
const rect = (x0: number, y0: number, x1: number, y1: number) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
const flat = () => 0

// 가짜 고가: 동서로 300m, 가지 끝(±150)에서 6%로 올라 가운데는 땅 위 6.4m. 밑으로 남북 도로(폭 12m)와 그 옆 인도가 지남
const over: DeckSrc = { polys: [rect(-150, -5, 150, 5)], name: '가짜고가', kind: '고가차도', deck: 'overpass', length: null, height: null }
const [ov] = buildDecks([over], flat, {})
const underRoad = rect(-6, -60, 6, 60)
const underWalk = rect(7, -60, 10, 60)
const onGround = (x: number, y: number) => (Math.abs(x) <= 10 && Math.abs(y) <= 60) || (Math.abs(y) <= 5 && Math.abs(x) <= 160)
const lv = deckLevels([ov], flat, onGround)

describe('다리·고가 위·밑 가르기 — 고가', () => {
  test('가짜 고가는 가운데가 땅 위 6m 넘게 뜸', () => expect(ov.zTop(0, 0)).toBeGreaterThan(6))

  test('밑 도로를 따라 가로지르는 차선·중심선은 밑', () => {
    expect(lv.lineUnder([[2, -50], [2, 50]])).toBe(true)
    expect(lv.lineUnder([[-3, -50], [-3, 50]])).toBe(true)
  })

  test('비스듬히(45°) 밑을 지나는 길도 밑 — 높은 테두리를 넘나들기 때문 (방향만 보면 고가와 나란하다고 볼 수 있음)', () => {
    const diag = deckLevels([ov], flat, (x, y) => onGround(x, y) || Math.abs(y - (x + 10)) <= 3)
    expect(diag.lineUnder([[-60, -50], [40, 50]])).toBe(true)
  })

  test('고가를 따라 놓인 차선은 위', () => {
    expect(lv.lineUnder([[-140, 1], [140, 1]])).toBe(false)
    expect(lv.lineUnder([[-140, -2], [0, -2], [140, -2]])).toBe(false)
  })

  test('밑을 지나는 인도·밑 도로 면 조각은 밑', () => {
    expect(lv.polyUnder(underWalk, true)).toBe(true)
    expect(lv.polyUnder(underRoad, true)).toBe(true)
  })

  test('고가 면 안에만 있는 횡단보도·정류장·신호등(고가 위에는 없는 것)은 밑, 가로등은 위', () => {
    expect(lv.polyUnder(rect(-5, -3, 5, 3), true)).toBe(true)
    expect(lv.pointUnder(30, 0, true)).toBe(true)
    expect(lv.pointUnder(30, 0)).toBe(false)
  })

  test('상판이 땅과 거의 같은 가지 끝 가까이는 위 (밑에 지날 틈이 없음)', () => {
    expect(lv.pointUnder(-148, 0, true)).toBe(false)
  })

  test('정밀도로지도 노면 높이가 땅 쪽이면 밑, 상판 쪽이면 위', () => {
    const withHd = deckLevels([ov], flat, onGround, [{ x: 40, y: 0, z: 0.1 }], [{ x: -40, y: 0, z: 6.3 }])
    expect(withHd.pointUnder(40, 0)).toBe(true)
    expect(withHd.pointUnder(-40, 0)).toBe(false)
  })
})

describe('다리·고가 위·밑 가르기 — 다리', () => {
  // 가짜 다리: 골짜기(땅 2m) 위 상판, 양 끝 너머 도로 10m — 밑으로 둔치 산책로(남북)가 지남
  const zAt = (x: number) => (Math.abs(x) < 60 ? 2 : 10)
  const Z = (x: number, _y: number) => zAt(x)
  const br: DeckSrc = { polys: [rect(-100, -6, 100, 6)], name: '가짜교', kind: '도로교', deck: 'bridge', length: null, height: null }
  const roadOn = (x: number, y: number) => Math.abs(y) <= 6 && Math.abs(x) >= 100 && Math.abs(x) < 300
  const [dk] = buildDecks([br], Z, { onRoad: roadOn, spots: [{ x: 0, y: 0, z: 14 }] })
  const walkway = rect(18, -80, 21, 80)
  const ground = (x: number, y: number) => roadOn(x, y) || (x >= 18 && x <= 21 && Math.abs(y) <= 80)
  const lvb = deckLevels([dk], Z, ground)

  test('밑을 지나는 둔치 산책로는 밑 (길목 띠도 생김)', () => {
    expect(lvb.polyUnder(walkway, true)).toBe(true)
    expect(lvb.bands.length).toBeGreaterThan(0)
  })

  test('다리 위 인도(다리를 따라)·다리 끝 횡단보도는 위', () => {
    expect(lvb.polyUnder(rect(-110, 4, 110, 6), true)).toBe(false)
    // 다리 끝에 걸친 횡단보도 (끝 변을 넘음)
    expect(lvb.polyUnder(rect(92, -6, 106, 6), true)).toBe(false)
  })

  test('다리 위 차선은 길목 띠를 지나도 위', () => {
    expect(lvb.lineUnder([[-120, 0], [120, 0]])).toBe(false)
  })
})

describe('모형 목록', () => {
  const base = { under: undefined } as unknown as SiteModel
  test('예전에 저장한 모형(under 없음)은 밑 목록이 비어 같은 것을 두 번 그리지 않음', () => {
    const m = { ...base, lanes: [{ pts: [[0, 0], [1, 1]], color: 'white', dashed: false, double: false }], zAt: flat, roadAt: () => 5 } as unknown as SiteModel
    const u = underView(m)
    expect(u.lanes).toEqual([])
    expect(u.roadAt(0, 0)).toBe(0)
    expect(allLevels(m)).toBe(m)
  })

  test('항목을 끄면 밑 목록에서도 빠지고, 수를 셀 때는 위·밑을 합침', () => {
    const lane = { pts: [[0, 0], [1, 1]], color: 'white', dashed: false, double: false }
    const empty = Object.fromEntries(['roadCenters', 'hdPaths', 'safety', 'hatch', 'zebra', 'crosswalks', 'marks', 'arrows', 'yellowMarks', 'curbs', 'lanes', 'lamps', 'stops', 'poles', 'signals', 'signs', 'barriers', 'bumps'].map((k) => [k, []]))
    const m = { ...empty, under: { ...empty, lanes: [lane] }, lanes: [lane] } as unknown as SiteModel
    expect(allLevels(m).lanes.length).toBe(2)
    const all = MODEL_ITEMS.map((it) => it.id).filter((id) => id !== 'lanes')
    const off = filterModel({ ...m, buildings: [], site: [], contours: [], mapContours: [], spots: [], walls: [], cutfill: [], garages: [], minor: [], roads: [], roadsOnDeck: [], walks: [], walksOnDeck: [], parcels: [], parks: [], rivers: [], banks: [], decks: [], rails: [], platforms: [], platformRoofs: [], trees: [], fences: [], terrain: null } as unknown as SiteModel, all)
    expect(off.lanes).toEqual([])
    expect(off.under.lanes).toEqual([])
  })
})

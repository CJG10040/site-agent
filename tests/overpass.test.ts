// ⑩ 겹치는 도로 (2026-12-22 동운고가): 고가 상판이 매끈한지, 고가 밑의 인도·차선이 고가 위로 들려 올라가지 않는지.
// 지어낸 고가: 울퉁불퉁한 땅 위 남북 본선(두 조각) + 북쪽에서 갈라지는 가지 + 본선 옆에 붙어 내려가는 램프 + 밑을 가로지르는 동서 길.
import { beforeAll, describe, expect, test } from 'vitest'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { buildDecks, crossesUnder, deckAt, type Deck } from '../src/export/bridges'
import { packModel, unpackModel } from '../src/export/modelTransfer'
import { previewSpec } from '../src/export/previewScene'
import { buildSiteModel, modelDataOf, type SiteModel, type XY } from '../src/export/siteModel'
import { is3dmComplete, siteModelTo3dm } from '../src/export/to3dm'
import { fineTerrain } from '../src/lib/terrainFine'
import { fakeSiteProject } from './fixtures/fakeSite'
import { CENTER, circle, fakeNgii, ll } from './fixtures/fakeTerrain'

const HALF = 250
const ring = (pts: XY[]) => ({ type: 'Polygon' as const, coordinates: [[...pts, pts[0]].map(([x, y]) => ll(x, y))] })
const rect = (x0: number, y0: number, x1: number, y1: number) => ring([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
const line = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })

let m: SiteModel
let over: Deck[]

beforeAll(async () => {
  const d = buildDiagramData(fakeSiteProject()) as DiagramData
  const n = fakeNgii({ contours: [10, 12, 15, 16].map((z, i) => ({ pts: circle(420 - i * 100).map(([x, y]): XY => [x + 90, y + 40]), z })) })
  n.roads = [rect(-20, -300, 20, 300), rect(-300, 38, 300, 62)]
  // 고가 자리를 가로지르는 밑 길의 인도
  n.walks = [rect(-60, 62, 60, 66)]
  // 고가 남쪽 끝 양옆 옹벽 (높이 3m) → 옹벽 사이 접속 경사로
  n.walls = [-9, 9].map((x) => ({ geom: line([[x, -192], [x, -168]]), kind: '옹벽', h: 3, top: true }))
  const part = (geom: ReturnType<typeof rect>) => ({ geom, name: '시험고가', kind: '고가차도', length: null, width: null, height: null, deck: 'overpass' as const, river: '' })
  n.bridges = [
    part(rect(-8, -180, 8, 0)),
    part(rect(-8, 0, 14, 190)),
    part(ring([[14, 100], [14, 125], [70, 180], [78, 171]])),
    part(rect(8, -60, 14, 0)),
  ]
  const lane = (pts: XY[]) => ({ geom: line(pts), color: 'white' as const, dashed: false, double: false, kind: '' })
  const hd = {
    lanes: [lane([[0, -150], [0, 150]]), lane([[-200, 50], [200, 50]])],
    marks: [], crosswalks: [], glyphs: [], borders: [], paths: [], lights: [], signs: [], posts: [], barriers: [], bumps: [], ground: [], deck: [],
  }
  const data = { ...d, ngii: n, hd } as DiagramData
  m = await buildSiteModel(modelDataOf(data), HALF, { grid: fineTerrain(n, CENTER, HALF + 20) })
  over = m.decks.filter((k) => k.kind === 'overpass')
})

const side = () => over.find((k) => k.part && !k.solid)!

describe('고가와 밑 도로', () => {
  test('조각을 이어 하나로, 옆 램프는 따로', () => {
    expect(over.filter((k) => !k.part).length).toBe(1)
    expect(over.filter((k) => k.part && !k.solid).length).toBe(1)
    expect(over[0].polys.length).toBe(1)
  })

  test('상판이 물결치지 않음 (2m마다 기울기 바뀜이 작고, 밑 땅의 울퉁불퉁함이 찍히지 않음)', () => {
    const z = over[0].zTop
    let kink = 0
    let steep = 0
    for (let y = -170; y <= 180; y += 2) {
      kink = Math.max(kink, Math.abs(z(0, y - 2) - 2 * z(0, y) + z(0, y + 2)))
      steep = Math.max(steep, Math.abs(z(0, y + 2) - z(0, y)) / 2)
      // 폭 방향으로도
      kink = Math.max(kink, Math.abs(z(-5, y) - 2 * z(0, y) + z(5, y)) / 3)
    }
    expect(kink).toBeLessThan(0.1)
    // 오르막 6% + 땅 비탈 약 5%
    expect(steep).toBeLessThan(0.12)
    // 가운데는 길이 지날 만큼 떠 있고, 끝은 땅에 닿음, 어디서도 땅에 묻히지 않음
    expect(z(0, 50) - m.zAt(0, 50)).toBeGreaterThan(4.5)
    expect(Math.abs(z(0, 189) - m.zAt(0, 189))).toBeLessThan(0.3)
    for (let y = -178; y <= 188; y += 3) expect(z(0, y) - m.zAt(0, y)).toBeGreaterThan(-0.1)
  })

  test('본선 옆 램프: 머리는 본선 높이, 끝은 땅', () => {
    const r = side().zTop
    expect(Math.abs(r(11, -1) - over[0].zTop(7, -1))).toBeLessThan(0.3)
    expect(Math.abs(r(11, -59.5) - m.zAt(11, -59.5))).toBeLessThan(0.3)
  })

  test('접속 경사로: 옹벽 높이에서 땅까지 매끈하게, 땅이 도로를 뚫고 나오지 않음', () => {
    const ramp = over.find((k) => k.solid)!
    expect(ramp).toBeTruthy()
    const start = -181
    const end = Math.min(...ramp.polys[0].outer.map((p) => p[1]))
    // 앞은 옹벽 높이, 끝은 땅, 고가와 이어짐
    expect(ramp.zTop(0, start) - over[0].zTop(0, -179)).toBeCloseTo(0, 0)
    expect(over[0].zTop(0, -179) - m.zAt(0, -166)).toBeGreaterThan(2)
    expect(Math.abs(ramp.zTop(0, end) - m.zAt(0, end))).toBeLessThan(0.3)
    for (let y = end; y <= start; y += 1)
      for (let x = -9; x <= 9; x += 1) {
        const k = deckAt([ramp], x, y)
        if (k) expect(m.zAt(x, y), `${x},${y}`).toBeLessThan(ramp.zTop(x, y) + 0.08)
        // 경사로 밖(옹벽까지 1m쯤)의 땅은 경사로 윗면을 넘지 않고, 길 따라 톱니처럼 솟지 않음
        // (2026-12-26부터 옹벽 양쪽 길을 따로 고르게 해, 옹벽 안쪽 띠는 둑 높이로 남음)
        else {
          const side = [1, 2, 3].map((d) => x - Math.sign(x) * d).find((q) => deckAt([ramp], q, y))
          if (side !== undefined) expect(m.zAt(x, y), `${x},${y}`).toBeLessThan(ramp.zTop(side, y) + 0.1)
          expect(Math.abs(m.zAt(x, y) - (m.zAt(x, y - 2) + m.zAt(x, y + 2)) / 2), `톱니 ${x},${y}`).toBeLessThan(0.6)
        }
      }
  })

  test('밑 길의 인도·차선은 고가 위로 올라가지 않음', () => {
    expect(m.walksOnDeck.filter((o) => o.deck.kind === 'overpass')).toEqual([])
    expect(crossesUnder(m.decks, [[-200, 50], [200, 50]])).toBe(true)
    expect(crossesUnder(m.decks, [[0, -150], [0, 150]])).toBe(false)
    // 미리보기에서: 고가 자리(본선 가운데)의 인도 면은 모두 땅 가까이 (꼭짓점이 드물어 면 위 1m 간격 점으로 봄)
    const spec = previewSpec(m)
    const at = (name: string, pick: (x: number, y: number) => boolean) => {
      const out: number[] = []
      for (const it of spec.items) {
        if (it.name !== name) continue
        const p = it.position
        for (let i = 0; i < p.length; i += 9) {
          const v = [0, 3, 6].map((k) => [p[i + k], p[i + k + 1], p[i + k + 2]])
          const n = Math.max(1, Math.ceil(Math.max(...v.map((a, k) => Math.hypot(a[0] - v[(k + 1) % 3][0], a[1] - v[(k + 1) % 3][1])))))
          for (let a = 0; a <= n; a++)
            for (let b = 0; a + b <= n; b++) {
              const [x, y, z] = [0, 1, 2].map((k) => v[0][k] + ((v[1][k] - v[0][k]) * a) / n + ((v[2][k] - v[0][k]) * b) / n)
              if (pick(x, y)) out.push(z - m.zAt(x, y))
            }
        }
      }
      return out
    }
    const walk = at('인도', (x, y) => Math.abs(x) < 8 && y > 61 && y < 67)
    expect(walk.length).toBeGreaterThan(0)
    expect(Math.max(...walk)).toBeLessThan(0.5)
    const low = at('차선 (흰색)', (x, y) => Math.abs(x) > 1 && Math.abs(x) < 8 && Math.abs(y - 50) < 1)
    expect(low.length).toBeGreaterThan(0)
    expect(Math.max(...low)).toBeLessThan(0.5)
    // 고가를 따라가는 차선은 상판 위
    const high = at('차선 (흰색)', (x, y) => Math.abs(x) < 0.5 && y > 20 && y < 45)
    expect(high.length).toBeGreaterThan(0)
    expect(Math.min(...high)).toBeGreaterThan(4)
  })

  test('난간: 바깥 변에 서고, 램프가 갈라지는 자리는 막지 않음', () => {
    const near = (x: number, y: number) => over.some((k) => k.railSegs.some(([a, b]) => Math.min(a[1], b[1]) <= y && Math.max(a[1], b[1]) >= y && Math.abs((a[0] + b[0]) / 2 - x) < 1))
    expect(near(-8, 50)).toBe(true)
    expect(near(14, 50)).toBe(true)
    expect(near(14, 112)).toBe(false)
  })

  test('기둥: 높이 뜬 자리는 어디서나 기둥이 경간 안에 있음', () => {
    const piers = over.flatMap((k) => k.piers.map((p) => p.c))
    for (const [x, y] of [[0, -100], [0, -40], [0, 40], [0, 90], [40, 145]])
      expect(Math.min(...piers.map((p) => Math.hypot(p[0] - x, p[1] - y))), `${x},${y}`).toBeLessThan(32)
  })

  test('라이노 파일도 끝까지 써짐', async () => {
    const bytes = await siteModelTo3dm(m, { title: '[시험]', address: '시험로 1', collected: '2026-12-01' })
    expect(is3dmComplete(bytes)).toBe(true)
  }, 60_000)

  test('일꾼에 넘겨도 고가 높이가 같음', () => {
    const back = unpackModel(structuredClone(packModel(m)))
    for (let y = -170; y <= 180; y += 10) expect(back.roadAt(0, y)).toBe(m.roadAt(0, y))
    expect(deckAt(back.decks, 11, -30)?.zTop(11, -30)).toBe(side().zTop(11, -30))
  })
})

test('고리 모양 램프의 한가운데는 고가 끝이 아님 (땅까지 내려갔다 다시 올라가지 않음)', () => {
  // 남쪽 본선에서 두 갈래로 갈라졌다가 북쪽에서 서로 이어지는 고리, 동·서로 끝 하나씩
  const band = (a0: number, a1: number, n = 24): XY[] => {
    const at = (r: number, a: number): XY => [r * Math.cos(a), r * Math.sin(a)]
    const as = Array.from({ length: n + 1 }, (_, i) => a0 + ((a1 - a0) * i) / n)
    return [...as.map((a) => at(45, a)), ...as.reverse().map((a) => at(35, a))]
  }
  const poly = (outer: XY[]) => ({ outer, holes: [] })
  const src = [poly(band(0, Math.PI)), poly(band(Math.PI, 2 * Math.PI)), poly([[-6, -200], [6, -200], [6, -40], [-6, -40]])]
  const [dk] = buildDecks(
    src.map((p) => ({ polys: [p], name: '고리고가', kind: '고가차도', deck: 'overpass' as const, length: null, height: null })),
    () => 0,
  )
  // 끝은 남쪽 하나뿐 — 고리 북쪽 꼭대기는 높은 그대로
  expect(dk.zTop(0, 40)).toBeGreaterThan(5.5)
  expect(dk.zTop(0, -199)).toBeLessThan(0.3)
})

test('본선 옆 램프는 교차로 앞에서, 폭이 벌어지기 전에 땅에 닿음 (2026-12-23 동운고가: 교차로 한가운데서 시작했음)', () => {
  const poly = (outer: XY[]) => ({ polys: [{ outer, holes: [] }], name: '시험고가', kind: '고가차도', deck: 'overpass' as const, length: null, height: null })
  // 남북 본선 옆에 붙은 램프 60m — 남쪽 끝 12m는 옆길과 합쳐지며 벌어짐. 그 24m 앞에 폭 20m 길이 가로지름
  const main: XY[] = [[-8, -260], [8, -260], [8, 0], [-8, 0]]
  const wide: XY[] = [[-8, 0], [14, 0], [14, 200], [-8, 200]]
  const side: XY[] = [[8, 0], [8, -60], [19, -60], [14, -48], [14, 0]]
  const lines: XY[][] = [[[11, 60], [11, -84]], [[-150, -84], [11, -84]], [[11, -84], [150, -84]], [[11, -84], [11, -200]]]
  const decks = buildDecks([poly(main), poly(wide), poly(side)], () => 0, { lines, widths: new Map(lines.map((l, i) => [l, i === 1 || i === 2 ? 20 : 6])) })
  const ramp = decks.filter((k) => k.part && k.polys.every((p) => p.outer.every(([x]) => x > 7)))
  expect(ramp.length).toBeGreaterThan(0)
  const low = Math.min(...ramp.flatMap((k) => k.polys.flatMap((p) => p.outer.map((q) => q[1]))))
  // 가로지르는 길(-94 ~ -74) 앞, 벌어지는 자리(-48) 언저리에서 끝남
  expect(low).toBeGreaterThan(-60.5)
  const foot = deckAt(ramp, 11, low + 0.5)!
  expect(foot.zTop(11, low + 0.5)).toBeLessThan(0.2)
  // 경사는 차가 다닐 만큼 (평균 14% 안, 양 끝을 둥글려 가운데는 조금 더)
  const at = (y: number) => deckAt(ramp, 11, y)!.zTop(11, y)
  for (let y = low + 1; y < -4; y += 2) expect((at(y + 2) - at(y)) / 2, `y ${y}`).toBeLessThan(0.17)
})

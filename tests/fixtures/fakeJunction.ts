// 도로 새 계산 시험용 가짜 네거리 (2026-12-22): 고가 밑을 넓은 길·선로가 지나고, 옆 길은 지하차도로 지나고, 남쪽에 하천 다리.
// 땅은 1% 비탈 + 일부러 넣은 등고선 구김. 모두 지어낸 것 — 실제 장소·국토지리정보원 자료·유스퀘어 자료 아님.
import { buildDiagramData, type DiagramData } from '../../src/diagrams/data'
import { fakeSiteProject } from './fakeSite'
import { fakeNgii, ll, type XY } from './fakeTerrain'

const rect = (x0: number, y0: number, x1: number, y1: number) => ({ type: 'Polygon' as const, coordinates: [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]] })
const line = (...pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })

/** 넓은 길 y = 25 (폭 20) · 고가 x = 30 (폭 12, 남 -90 ~ 북 220) · 지하차도 x = -200 (폭 12, -80 ~ 130) · 선로 y = 70 · 하천 y = -200 ~ -180 */
export const J = { low: 25, over: 30, under: -200, rail: 70, river: -190 }

export function fakeJunction(): DiagramData {
  const d = buildDiagramData(fakeSiteProject()) as DiagramData
  const contours = [-400, -300, -200, -100, 0, 100, 200, 300, 400].map((y, i) => ({
    // 네거리 둘레 등고선은 8m씩 구불거리게 (실제 수치지도처럼 길 위에서 튐)
    pts: Array.from({ length: 81 }, (_, k): XY => [-400 + k * 10, y + (Math.abs(y) <= 100 ? 8 * Math.sin(k * 1.3 + i) : 0)]),
    z: 20 + i,
  }))
  const n = fakeNgii({ contours })
  n.roads = [rect(-300, 15, 300, 35), rect(24, -300, 36, 300), rect(-206, -300, -194, 300)]
  n.centers = [
    { geom: line([-300, J.low], [J.under, J.low]), width: 20, lanes: 6, name: '시험대로' },
    { geom: line([J.under, J.low], [300, J.low]), width: 20, lanes: 6, name: '시험대로' },
    { geom: line([J.over, -300], [J.over, -210]), width: 12, lanes: 4, name: '고가로' },
    { geom: line([J.over, -210], [J.over, -90]), width: 12, lanes: 4, name: '고가로' },
    { geom: line([J.over, -90], [J.over, 220]), width: 12, lanes: 4, name: '고가로' },
    { geom: line([J.over, 220], [J.over, 300]), width: 12, lanes: 4, name: '고가로' },
    { geom: line([J.under, -300], [J.under, -80]), width: 12, lanes: 4, name: '지하로' },
    { geom: line([J.under, -80], [J.under, 130]), width: 12, lanes: 4, name: '지하로' },
    { geom: line([J.under, 130], [J.under, 300]), width: 12, lanes: 4, name: '지하로' },
  ]
  const bridge = (geom: ReturnType<typeof rect>, name: string, kind: string, length: number, deck: 'bridge' | 'overpass' | 'underpass') => ({ geom, name, kind, length, width: 12, height: null, deck, river: '' })
  n.bridges = [
    bridge(rect(24, -90, 36, 220), '시험고가', '고가차도', 310, 'overpass'),
    bridge(rect(-206, -80, -194, 130), '시험지하차도', '지하차도', 210, 'underpass'),
    bridge(rect(24, -210, 36, -170), '시험교', '도로교', 40, 'bridge'),
  ]
  n.water = [
    { geom: rect(-300, -200, 300, -180), kind: 'water' },
    { geom: rect(-300, -210, 300, -170), kind: 'bank' },
  ]
  n.rails = [{ geom: line([-300, J.rail], [300, J.rail]), lines: ['시험선'], kind: 'normal' }]
  return { ...d, ngii: n }
}

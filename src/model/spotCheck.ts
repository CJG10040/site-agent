// 튀는 표고점 거르기 (2026-12-03 사용자 보고 — 광주 신세계 백화점 부지 등고선이 이상함).
// 원인: 광천동 사거리 죽봉대로 한가운데 1:1,000 표고점 32.47m — 33m 옆 1:5,000 표고점은 26.1m, 80m 안 다른 점도 26~27m.
// 주변에 등고선도 없어(평지 시가지) 이 점 하나가 네모난 6m 언덕을 만들었음. 1:5,000 표고점 보탬(supplementSpots)은
// 1:1,000 점 40m 안을 건너뛰어 반박할 점까지 빠졌음.
// (언덕이 '네모난 판'으로 크게 퍼진 것은 같은 날 오전에 넣은 성긴 삼각형 메우기 탓 — lib/terrainFine에서 뺐다. 그래도 이 점이 남으면
//  삼각망에서 뿔 모양 6m 언덕이 되므로 거르기는 그대로 둔다)
//
// 규칙 (모든 대지 공통): 표고점마다 120m 안의 증거 — 1:1,000·1:5,000 등고선과 표고점을 '고른 자료와 상관없이' 모두 — 를 보고,
//   이 높이를 뒷받침하는 증거가 하나도 없고(위로 튀면 '이 높이 근처 이상'인 것이 없음, 아래로 튀면 '이 높이 근처 이하'가 없음)
//   가장 가까운 쪽 끝 증거보다 3m 넘게 벗어나면 뺀다.
//   - '근처'의 폭: 1:1,000 등고선 1.5m(간격 1m) · 1:5,000 등고선 5.5m(간격 5m) · 표고점 2.5m
//   - 진짜 봉우리·웅덩이는 둘레 등고선이 한 간격 안에 있어 남고, 비탈은 위·아래 증거가 다 있어 남음
//   - 주변 증거끼리의 높이 차가 튄 폭의 절반 이하인 '평평한 곳'에서만 뺌 — 산은 1:1,000 등고선이 5m 간격뿐이거나
//     빠진 곳이 있어 정상 표고점이 홀로 높을 수 있음(서구 168.29m 봉우리처럼)
//   - 30m 안 옹벽·석축·제방의 높이만큼은 단차로 인정 (높은 마당·꺼진 광장)
//   - 다리·고가 상판 위 점은 그대로 둠 (땅 만들기에서는 structureZones가 이미 빼고, 3D·DXF 높이 글자로는 맞는 값)
//   - 증거가 2개 미만이면 판단하지 않음(그대로 둠)
//   - 같은 자리(1m 안·같은 높이)의 겹친 점(도엽 경계 중복)은 서로의 증거로 치지 않음
// 시험(2026-12-03, 광주 구 전체): 서구 11,201개 중 5개 · 북구 16,319개 중 1개 · 남구 12,112개 중 1개만 뺌 —
//   모두 평지에서 4~29m 튀는 점(도로 한가운데·철길 둑 옆 등). 신세계 앞 32.47m 포함

import type { Geometry, Position } from 'geojson'
import { ngiiLayer, type Feat } from '../sources/ngiiMap'
import type { PickCtx } from './sourcePick'
import type { Project } from './types'

/** 증거를 찾는 반경(m) */
export const SPOT_CHECK_R = 120
/** 이만큼 넘게 튀어야 뺌(m) */
export const SPOT_JUMP = 3
/** 증거끼리의 높이 차가 튄 폭의 이 비율 이하일 때만(평평한 곳) 뺌 */
export const FLAT_RATIO = 0.5
const WALL_R = 30
const CELL = 60

type Ev = { x: number; y: number; z: number; tol: number; id: number }
type Wall = { pts: [number, number][]; h: number }
type Deck = { bb: [number, number, number, number]; rings: [number, number][][] }

export interface SpotCheck {
  keep: Feat[]
  /** near = 가장 가까운 쪽 끝 증거 높이, spread = 증거끼리 높이 차 */
  dropped: { lon: number; lat: number; z: number; near: number; spread: number }[]
}

const linesOf = (g: Geometry | null): Position[][] =>
  !g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : []

interface Index {
  kx: number
  ky: number
  cells: Map<string, Ev[]>
  walls: Wall[]
  decks: Deck[]
}

let cache: { key: string; idx: Index } | null = null

function indexOf(project: Project, ctx: PickCtx, lat0: number): Index {
  const col = project.collected
  const fs = (k: 'spot' | 'contour' | 'wall' | 'bridge') => (col[ngiiLayer(k)]?.features ?? []) as Feat[]
  const key = `${col[ngiiLayer('sheets')]?.retrieved_at ?? ''}|${fs('spot').length},${fs('contour').length},${fs('wall').length},${fs('bridge').length}|${lat0.toFixed(3)}`
  if (cache?.key === key) return cache.idx
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110574
  const cells = new Map<string, Ev[]>()
  const put = (e: Ev) => {
    const k = `${Math.floor(e.x / CELL)},${Math.floor(e.y / CELL)}`
    const a = cells.get(k)
    if (a) a.push(e)
    else cells.set(k, [e])
  }
  let id = 0
  for (const f of fs('spot')) {
    if (f.geometry?.type !== 'Point') continue
    const z = Number(f.properties.z)
    if (!Number.isFinite(z)) continue
    const [lon, lat] = f.geometry.coordinates
    put({ x: lon * kx, y: lat * ky, z, tol: 2.5, id: id++ })
  }
  for (const f of fs('contour')) {
    const z = Number(f.properties.z)
    if (!Number.isFinite(z)) continue
    const tol = (ctx.scaleOf.get(String(f.properties.sheet)) ?? 5000) === 1000 ? 1.5 : 5.5
    const lid = id++
    for (const l of linesOf(f.geometry)) {
      for (let i = 0; i < l.length; i++) {
        const x = l[i][0] * kx
        const y = l[i][1] * ky
        put({ x, y, z, tol, id: lid })
        if (i + 1 < l.length) {
          const bx = l[i + 1][0] * kx
          const by = l[i + 1][1] * ky
          const n = Math.floor(Math.hypot(bx - x, by - y) / 10)
          for (let j = 1; j <= n; j++) put({ x: x + ((bx - x) * j) / (n + 1), y: y + ((by - y) * j) / (n + 1), z, tol, id: lid })
        }
      }
    }
  }
  const walls: Wall[] = []
  for (const f of fs('wall')) {
    const h = Number(f.properties.h)
    if (!(h > 0.3)) continue
    for (const l of linesOf(f.geometry)) if (l.length > 1) walls.push({ pts: l.map((p) => [p[0] * kx, p[1] * ky] as [number, number]), h })
  }
  // 다리·고가 상판 위 표고점은 땅이 아니라 상판 높이 — 땅 만들기에서는 따로 빼고(structureZones), 3D·DXF 높이 글자로는 맞는 값이라 그대로 둠
  const decks: Deck[] = []
  for (const f of fs('bridge')) {
    const g = f.geometry
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
    for (const poly of polys) {
      const rings = poly.map((r) => r.map((p) => [p[0] * kx, p[1] * ky] as [number, number]))
      const xs = rings[0].map((p) => p[0])
      const ys = rings[0].map((p) => p[1])
      decks.push({ bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], rings })
    }
  }
  const idx = { kx, ky, cells, walls, decks }
  cache = { key, idx }
  return idx
}

function segDist(x: number, y: number, pts: [number, number][]): number {
  let m = Infinity
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i]
    const [bx, by] = pts[i + 1]
    const dx = bx - ax
    const dy = by - ay
    const L2 = dx * dx + dy * dy
    const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0
    m = Math.min(m, Math.hypot(ax + t * dx - x, ay + t * dy - y))
  }
  return m
}

/** 표고점 목록에서 주변 자료와 맞지 않게 튀는 점을 뺀다 (spots는 고른 표고점 Feat) */
export function checkSpots(project: Project, ctx: PickCtx, spots: Feat[]): SpotCheck {
  const pts = spots.filter((f) => f.geometry?.type === 'Point')
  if (!pts.length) return { keep: spots, dropped: [] }
  const lat0 = (pts[0].geometry as { coordinates: number[] }).coordinates[1]
  const { kx, ky, cells, walls, decks } = indexOf(project, ctx, lat0)
  const onDeck = (x: number, y: number) =>
    decks.some((d) => {
      if (x < d.bb[0] - 2 || x > d.bb[2] + 2 || y < d.bb[1] - 2 || y > d.bb[3] + 2) return false
      let c = false
      for (const ring of d.rings)
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, yi] = ring[i]
          const [xj, yj] = ring[j]
          if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
        }
      return c
    })
  const r = Math.ceil(SPOT_CHECK_R / CELL)
  const keep: Feat[] = []
  const dropped: SpotCheck['dropped'] = []
  for (const f of spots) {
    if (f.geometry?.type !== 'Point') {
      keep.push(f)
      continue
    }
    const z = Number(f.properties.z)
    const [lon, lat] = f.geometry.coordinates
    const x = lon * kx
    const y = lat * ky
    const gx = Math.floor(x / CELL)
    const gy = Math.floor(y / CELL)
    let hiOk = false
    let loOk = false
    let maxE = -Infinity
    let minE = Infinity
    let nearest = Infinity
    const ids = new Set<number>()
    for (let j = gy - r; j <= gy + r; j++)
      for (let i = gx - r; i <= gx + r; i++)
        for (const e of cells.get(`${i},${j}`) ?? []) {
          const d = Math.hypot(e.x - x, e.y - y)
          if (d > SPOT_CHECK_R) continue
          // 자기 자신·겹친 같은 점은 증거가 아님
          if (d < 1 && Math.abs(e.z - z) < 0.05) continue
          ids.add(e.id)
          if (e.z + e.tol >= z) hiOk = true
          if (e.z - e.tol <= z) loOk = true
          if (e.z > maxE) maxE = e.z
          if (e.z < minE) minE = e.z
          if (d < nearest) nearest = d
        }
    if (ids.size < 2 || (hiOk && loOk) || !Number.isFinite(z)) {
      keep.push(f)
      continue
    }
    let wallH = 0
    for (const w of walls) if (w.h > wallH && segDist(x, y, w.pts) <= WALL_R) wallH = w.h
    const need = Math.max(SPOT_JUMP, wallH + 1.5)
    const jump = !hiOk ? z - maxE : minE - z
    const spread = maxE - minE
    // 주변이 평평한데(증거끼리 높이 차가 튄 폭의 절반 이하) 혼자 튀는 점만 — 산·언덕은 등고선이 빠진 곳이 있어 정상 표고점이 홀로 높을 수 있음
    if (jump > need && spread <= jump * FLAT_RATIO && !onDeck(x, y)) dropped.push({ lon, lat, z, near: Math.round(!hiOk ? maxE * 10 : minE * 10) / 10, spread: Math.round(spread * 10) / 10 })
    else keep.push(f)
  }
  return { keep, dropped }
}

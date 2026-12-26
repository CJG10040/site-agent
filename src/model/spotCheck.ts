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
//
// 등고선 높이 오타 거르기 (2026-12-09 사용자 선택 — 표고점처럼 등고선 자체 값이 잘못 찍힌 곳):
//   광주 1:1,000 다섯 구 등고선 87,239줄을 훑어 보니 높이 칸이 비어 0m로 적힌 선이 42줄(356160650 22줄·356161304 19줄 등 —
//   둘레 땅 30~50m 한가운데에 0m 선이 모여 있어 지형에 깊은 웅덩이를 팜). 1:5,000 36,035줄은 하나도 없음.
//   규칙: 등고선마다 10m 간격으로 30곳까지 보며, 60m 안(다른 등고선이 2줄 안 되면 200m 안)의 다른 등고선·표고점 — 같은 높이 선은
//   증거로 치지 않음(0m 선끼리 서로 받쳐 줌) — 이 모두 한쪽에 있고 10m(등고선 두 칸) 넘게 벗어나며 둘레가 평평하면(증거끼리 높이 차가
//   벗어난 폭의 절반 이하) 그곳을 '튐'으로 봄 → 본 곳의 60% 넘게 튀면 그 선을 뺌. 다른 등고선이 2줄 넘게 있어야 판단(표고점 하나로는 안 뺌).
//   0m 선을 먼저 거르고(높이 칸이 빈 값 — 둘레가 모두 20m 넘게 높으면 평평하지 않아도 튐으로 봄, 진짜 0m 바닷가는 60m 안에 5·10·15m 선이 있음),
//   도엽 안 0m 선의 30% 넘게 걸리면 그 도엽은 높이 칸이 통째로 빈 것으로 보고 0m 선을 모두 뺌(목포·여수 1:1,000 다섯 도엽은 등고선이 모두 0m).
//   남은 선은 뺀 0m 선을 증거에서 빼고 다시 봄 — 0m 선 옆 진짜 30m 선이 거꾸로 걸리지 않게.
//   뺀 등고선은 표고점 거르기의 증거에서도 뺌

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
/** 등고선: 둘레 증거보다 이만큼(m — 등고선 두 칸) 넘게 벗어나야 '튐' */
export const CONTOUR_JUMP = 10
const CONTOUR_R = 60
const CONTOUR_R_WIDE = 200
/** 본 곳의 이 비율 넘게 튀면 그 등고선을 뺌 */
const CONTOUR_FRAC = 0.6

/** c = 등고선에서 온 증거 */
type Ev = { x: number; y: number; z: number; tol: number; id: number; c?: boolean }
type Wall = { pts: [number, number][]; h: number }
type Deck = { bb: [number, number, number, number]; rings: [number, number][][] }

export interface SpotCheck {
  keep: Feat[]
  /** near = 가장 가까운 쪽 끝 증거 높이, spread = 증거끼리 높이 차 */
  dropped: { lon: number; lat: number; z: number; near: number; spread: number }[]
}

const linesOf = (g: Geometry | null): Position[][] =>
  !g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : []

interface Line {
  id: number
  /** 모은 등고선 목록에서 몇 번째 (같은 자료면 다시 불러와도 같음) */
  at: number
  sheet: string
  z: number
  /** 10m 간격으로 고른 점 (m) */
  pts: [number, number][]
}

export interface ContourDrop {
  lon: number
  lat: number
  z: number
  /** 가장 가까운 쪽 끝 증거 높이 (평균) */
  near: number
  /** 선 길이 (m) */
  len: number
}

/**
 * 칸 번호 → 숫자 열쇠 (2026-12-13: 글자 열쇠 `${i},${j}`를 점 수십만 개마다 만들어 처음 한 번이 1초 넘게 걸렸음).
 * |gy| < 2^19 (위도 90° ÷ 60m ≈ 16만)이라 겹치지 않음
 */
const cellKey = (i: number, j: number) => i * 1048576 + j

interface Index {
  kx: number
  ky: number
  cells: Map<number, Ev[]>
  /** 증거 id 수 (같은 id를 한 번만 세는 표의 크기) */
  nIds: number
  walls: Wall[]
  /** 칸마다 30m 안에 들 수 있는 옹벽 (2026-12-13: 점마다 모든 옹벽과 거리를 재 처음 한 번이 1초 걸렸음) */
  wallCells: Map<number, Wall[]>
  decks: Deck[]
  /** 높이 오타로 뺀 등고선 — 증거 id · 모은 목록에서 몇 번째 */
  dead: Set<number>
  deadAt: Set<number>
  contoursDropped: ContourDrop[]
}

let cache: { key: string; idx: Index } | null = null

/** 모은 표고점·등고선의 첫 좌표 위도 (경위도 → m 환산용) */
function lat0Of(fs: Feat[]): number | null {
  for (const f of fs) {
    const g = f.geometry
    if (!g) continue
    const c = g.type === 'Point' ? g.coordinates : linesOf(g)[0]?.[0]
    if (c) return c[1]
  }
  return null
}

function indexOf(project: Project, ctx: PickCtx): Index | null {
  const col = project.collected
  const fs = (k: 'spot' | 'contour' | 'wall' | 'bridge') => (col[ngiiLayer(k)]?.features ?? []) as Feat[]
  const lat0 = lat0Of(fs('spot')) ?? lat0Of(fs('contour'))
  if (lat0 === null) return null
  const key = `${col[ngiiLayer('sheets')]?.retrieved_at ?? ''}|${fs('spot').length},${fs('contour').length},${fs('wall').length},${fs('bridge').length}|${lat0.toFixed(3)}`
  if (cache?.key === key) return cache.idx
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110574
  const cells = new Map<number, Ev[]>()
  const put = (e: Ev) => {
    const k = cellKey(Math.floor(e.x / CELL), Math.floor(e.y / CELL))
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
  const lines: Line[] = []
  fs('contour').forEach((f, at) => {
    const z = Number(f.properties.z)
    if (!Number.isFinite(z)) return
    const tol = (ctx.scaleOf.get(String(f.properties.sheet)) ?? 5000) === 1000 ? 1.5 : 5.5
    const lid = id++
    const line: Line = { id: lid, at, sheet: String(f.properties.sheet ?? ''), z, pts: [] }
    const add = (x: number, y: number) => {
      put({ x, y, z, tol, id: lid, c: true })
      line.pts.push([x, y])
    }
    for (const l of linesOf(f.geometry)) {
      for (let i = 0; i < l.length; i++) {
        const x = l[i][0] * kx
        const y = l[i][1] * ky
        add(x, y)
        if (i + 1 < l.length) {
          const bx = l[i + 1][0] * kx
          const by = l[i + 1][1] * ky
          const n = Math.floor(Math.hypot(bx - x, by - y) / 10)
          for (let j = 1; j <= n; j++) add(x + ((bx - x) * j) / (n + 1), y + ((by - y) * j) / (n + 1))
        }
      }
    }
    if (line.pts.length) lines.push(line)
  })
  const walls: Wall[] = []
  for (const f of fs('wall')) {
    const h = Number(f.properties.h)
    if (!(h > 0.3)) continue
    for (const l of linesOf(f.geometry)) if (l.length > 1) walls.push({ pts: l.map((p) => [p[0] * kx, p[1] * ky] as [number, number]), h })
  }
  // 옹벽 둘레 상자 + 30m가 걸치는 칸마다 그 옹벽을 넣어 둠 — 30m 밖 옹벽은 어차피 세지 않으므로 결과는 같음
  const wallCells = new Map<number, Wall[]>()
  for (const w of walls) {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const [x, y] of w.pts) {
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
    for (let j = Math.floor((y0 - WALL_R) / CELL); j <= Math.floor((y1 + WALL_R) / CELL); j++)
      for (let i = Math.floor((x0 - WALL_R) / CELL); i <= Math.floor((x1 + WALL_R) / CELL); i++) {
        const k = cellKey(i, j)
        const a = wallCells.get(k)
        if (a) a.push(w)
        else wallCells.set(k, [w])
      }
  }
  // 다리·고가 상판 위 표고점은 땅이 아니라 상판 높이 — 땅 만들기에서는 따로 빼고(structureZones), 3D·DXF 높이 글자로는 맞는 값이라 그대로 둠
  const decks: Deck[] = []
  for (const f of fs('bridge')) {
    const g = f.geometry
    if (!g || f.properties.deck === 'tunnel' || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
    for (const poly of polys) {
      const rings = poly.map((r) => r.map((p) => [p[0] * kx, p[1] * ky] as [number, number]))
      const xs = rings[0].map((p) => p[0])
      const ys = rings[0].map((p) => p[1])
      decks.push({ bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], rings })
    }
  }
  const idx: Index = { kx, ky, cells, nIds: id, walls, wallCells, decks, dead: new Set(), deadAt: new Set(), contoursDropped: [] }
  judgeContours(idx, lines)
  cache = { key, idx }
  return idx
}

/** 30m 안 가장 높은 옹벽·석축 높이 (그 점의 칸에 넣어 둔 옹벽만 봄) */
function wallHAt(idx: Index, x: number, y: number): number {
  let h = 0
  for (const w of idx.wallCells.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL))) ?? []) if (w.h > h && segDist(x, y, w.pts) <= WALL_R) h = w.h
  return h
}

/** 높이 오타 등고선 고르기 (맨 위 설명) — idx.dead·deadAt·contoursDropped를 채움 */
function judgeContours(idx: Index, lines: Line[]) {
  const { cells, dead } = idx
  // 한 번 본 등고선 id 표시 (Set 대신 — 같은 결과, 점마다 Set을 만들지 않게)
  const seenAt = new Int32Array(idx.nIds)
  let stamp = 0
  /** 그 선이 튀면 가장 가까운 쪽 끝 증거 높이(평균), 아니면 null */
  const judge = (ln: Line): number | null => {
    const step = Math.max(1, Math.floor(ln.pts.length / 30))
    let seen = 0
    let bad = 0
    let nearSum = 0
    for (let k = 0; k < ln.pts.length; k += step) {
      const [x, y] = ln.pts[k]
      const gx = Math.floor(x / CELL)
      const gy = Math.floor(y / CELL)
      let mx = -Infinity
      let mn = Infinity
      let nLines = 0
      for (const R of [CONTOUR_R, CONTOUR_R_WIDE]) {
        const r = Math.ceil(R / CELL)
        stamp++
        let ids = 0
        mx = -Infinity
        mn = Infinity
        for (let j = gy - r; j <= gy + r; j++)
          for (let i = gx - r; i <= gx + r; i++) {
            const es = cells.get(cellKey(i, j))
            if (!es) continue
            for (const e of es) {
              // 같은 높이 선(자기 자신·조각·같은 오타)과 이미 뺀 선은 증거가 아님
              if (e.z === ln.z || dead.has(e.id)) continue
              const ex = e.x - x
              const ey = e.y - y
              if (ex > R || ex < -R || ey > R || ey < -R || Math.hypot(ex, ey) > R) continue
              if (e.z > mx) mx = e.z
              if (e.z < mn) mn = e.z
              if (e.c && seenAt[e.id] !== stamp) {
                seenAt[e.id] = stamp
                ids++
              }
            }
          }
        nLines = ids
        if (nLines >= 2) break
      }
      // 다른 등고선이 2줄 안 되면 판단하지 않음 (표고점만으로는 등고선을 빼지 않음)
      if (nLines < 2) continue
      seen++
      const jump = mn > ln.z ? mn - ln.z : mx < ln.z ? ln.z - mx : 0
      const wallNeed = wallHAt(idx, x, y) + 1.5
      const need = Math.max(CONTOUR_JUMP, wallNeed)
      // 0m 선은 둘레가 모두 20m 넘게 높으면 평평하지 않아도 튐 — 진짜 0m(바닷가)는 60m 안에 5·10·15m 선이 있음
      const zeroGap = ln.z === 0 && mn > Math.max(2 * CONTOUR_JUMP, wallNeed)
      if (zeroGap || (jump > need && mx - mn <= jump * FLAT_RATIO)) {
        bad++
        nearSum += mn > ln.z ? mn : mx
      }
    }
    return seen && bad > seen * CONTOUR_FRAC ? nearSum / bad : null
  }
  const drop = (ln: Line, near: number) => {
    dead.add(ln.id)
    idx.deadAt.add(ln.at)
    let len = 0
    for (let k = 1; k < ln.pts.length; k++) len += Math.hypot(ln.pts[k][0] - ln.pts[k - 1][0], ln.pts[k][1] - ln.pts[k - 1][1])
    const [x, y] = ln.pts[Math.floor(ln.pts.length / 2)]
    idx.contoursDropped.push({ lon: x / idx.kx, lat: y / idx.ky, z: ln.z, near: Math.round(near * 10) / 10, len: Math.round(len) })
  }
  // ① 높이 칸이 빈 0m 선부터 — 모두 판단한 뒤 한꺼번에 뺌 (0m 선끼리는 같은 높이라 서로 증거가 아님)
  const zero = lines.filter((ln) => ln.z === 0).map((ln) => ({ ln, near: judge(ln) }))
  // 도엽 안 0m 선의 30% 넘게(2줄 넘게) 맞지 않으면 그 도엽은 높이 칸이 통째로 빈 것 — 나머지 0m 선도 뺌
  // (2026-12-09 전남 바닷가 확인: 목포·여수 1:1,000 다섯 도엽은 등고선이 모두 0m — 가장자리만 이웃 도엽 증거로 걸리고 가운데는 증거가 없었음.
  //  진짜 바닷가 0m 선 830여 줄(108도엽)은 옆에 5·10m 선이 있어 하나도 걸리지 않음)
  const badN = new Map<string, number>()
  const zeroN = new Map<string, number>()
  for (const { ln, near } of zero) {
    zeroN.set(ln.sheet, (zeroN.get(ln.sheet) ?? 0) + 1)
    if (near !== null) badN.set(ln.sheet, (badN.get(ln.sheet) ?? 0) + 1)
  }
  const emptySheet = (sh: string) => (badN.get(sh) ?? 0) >= 2 && (badN.get(sh) ?? 0) >= 0.3 * (zeroN.get(sh) ?? 1)
  const nears = new Map<string, number[]>()
  for (const { ln, near } of zero) if (near !== null) nears.set(ln.sheet, [...(nears.get(ln.sheet) ?? []), near])
  for (const { ln, near } of zero) {
    if (near !== null) drop(ln, near)
    else if (emptySheet(ln.sheet)) {
      const ns = nears.get(ln.sheet) ?? [0]
      drop(ln, ns.reduce((a, b) => a + b, 0) / ns.length)
    }
  }
  // ② 나머지 — 뺀 0m 선은 증거에서 빼고 (0m 선 옆 진짜 선이 거꾸로 걸리지 않게)
  const rest = lines.filter((ln) => ln.z !== 0).map((ln) => ({ ln, near: judge(ln) }))
  for (const { ln, near } of rest) if (near !== null) drop(ln, near)
}

/** 높이 오타로 뺀 등고선인지 가리는 함수 (없으면 null) — 지금 불러온 프로젝트의 속성 객체로 찾음.
 *  골라 자른 사본(sourcePick clipLine)도 원래 것과 속성 객체가 같아 함께 걸림 */
export function badContours(project: Project, ctx: PickCtx): ((f: Feat) => boolean) | null {
  const idx = indexOf(project, ctx)
  if (!idx || !idx.deadAt.size) return null
  const bad = new Set<object>()
  ;((project.collected[ngiiLayer('contour')]?.features ?? []) as Feat[]).forEach((f, at) => {
    if (idx.deadAt.has(at)) bad.add(f.properties)
  })
  return (f) => bad.has(f.properties)
}

/** 높이 오타로 보고 뺀 등고선을 고른 등고선(Feat)에서 걸러냄 */
export function checkContours(project: Project, ctx: PickCtx, contours: Feat[]): { keep: Feat[]; dropped: ContourDrop[] } {
  const bad = contours.length ? badContours(project, ctx) : null
  if (!bad) return { keep: contours, dropped: [] }
  const keep = contours.filter((f) => !bad(f))
  // 고른 자료에 실제로 들어 있던 것이 있을 때만 안내
  return { keep, dropped: keep.length < contours.length ? (indexOf(project, ctx)?.contoursDropped ?? []) : [] }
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
  const idx = pts.length ? indexOf(project, ctx) : null
  if (!idx) return { keep: spots, dropped: [] }
  const { kx, ky, cells, decks, dead } = idx
  const seenAt = new Int32Array(idx.nIds)
  let stamp = 0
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
    stamp++
    let ids = 0
    for (let j = gy - r; j <= gy + r; j++)
      for (let i = gx - r; i <= gx + r; i++) {
        const es = cells.get(cellKey(i, j))
        if (!es) continue
        for (const e of es) {
          const ex = e.x - x
          const ey = e.y - y
          if (ex > SPOT_CHECK_R || ex < -SPOT_CHECK_R || ey > SPOT_CHECK_R || ey < -SPOT_CHECK_R) continue
          const d = Math.hypot(ex, ey)
          if (d > SPOT_CHECK_R) continue
          // 자기 자신·겹친 같은 점, 높이 오타로 뺀 등고선은 증거가 아님
          if ((d < 1 && Math.abs(e.z - z) < 0.05) || dead.has(e.id)) continue
          if (seenAt[e.id] !== stamp) {
            seenAt[e.id] = stamp
            ids++
          }
          if (e.z + e.tol >= z) hiOk = true
          if (e.z - e.tol <= z) loOk = true
          if (e.z > maxE) maxE = e.z
          if (e.z < minE) minE = e.z
          if (d < nearest) nearest = d
        }
      }
    if (ids < 2 || (hiOk && loOk) || !Number.isFinite(z)) {
      keep.push(f)
      continue
    }
    const wallH = wallHAt(idx, x, y)
    const need = Math.max(SPOT_JUMP, wallH + 1.5)
    const jump = !hiOk ? z - maxE : minE - z
    const spread = maxE - minE
    // 주변이 평평한데(증거끼리 높이 차가 튄 폭의 절반 이하) 혼자 튀는 점만 — 산·언덕은 등고선이 빠진 곳이 있어 정상 표고점이 홀로 높을 수 있음
    if (jump > need && spread <= jump * FLAT_RATIO && !onDeck(x, y)) dropped.push({ lon, lat, z, near: Math.round(!hiOk ? maxE * 10 : minE * 10) / 10, spread: Math.round(spread * 10) / 10 })
    else keep.push(f)
  }
  return { keep, dropped }
}

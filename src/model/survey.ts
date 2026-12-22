// 실측 높이 (2026-12-23 사용자: "대지 경계의 고도를 실측해서 입력할 수 있게 … 그 내용을 반영하여 3d모델링과 도판 분석등에도 적용").
// 사용자 결정: 높이 차·해발 둘 다 / 경계 모서리 + 지도 아무 곳이나 / 단이 있는 점만 바깥 높이를 더 / 안 잰 곳은 지도 그대로.
// 여기는 적은 값을 고치는 규칙과, 계산(lib/surveyFit.ts)이 받는 해발 높이로 바꾸는 일.

import type { Position } from 'geojson'
import type { NgiiData } from '../diagrams/data'
import type { Areal } from '../lib/geo'
import { utmkToWgs84, wgs84ToUtmk } from '../lib/proj'
import { cornersOf, insideRings, mapHeightAt, ON_EDGE, onRing, type FitGrid, type MapHeight, type P2, type SurveyInput, type SurveyPt } from '../lib/surveyFit'
import { newId } from './project'
import type { SurveyPoint, SurveyState } from './types'

export const emptySurvey = (): SurveyState => ({ mode: 'diff', base: null, baseElev: null, points: [] })

/** 지도와 이만큼(m) 넘게 다르면 다시 봐 달라고 알림 (막지는 않음) */
export const BIG_DIFF = 3

const isNum = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
const round2 = (v: number) => Math.round(v * 100) / 100

/** 높이 차 방식의 기준점 */
export const baseOf = (s: SurveyState | null | undefined): SurveyPoint | null => (s?.mode === 'diff' ? (s.points.find((p) => p.id === s.base) ?? null) : null)

/** 값을 적은 점 (높이 차 방식이면 기준점도, 기준점이 없으면 비움) */
export function measured(s: SurveyState | null | undefined): SurveyPoint[] {
  if (!s) return []
  const base = baseOf(s)
  if (s.mode === 'diff' && !base) return []
  const got = s.points.filter((p) => isNum(p.v) || p === base)
  // 기준점 하나뿐이고 해발도 모르면 바뀌는 것이 없음
  return got.length === 1 && got[0] === base && !isNum(s.baseElev) && !isNum(base.out) ? [] : got
}

/** 땅 높이를 바꾸는 잰 값이 있는지 */
export const surveyActive = (s: SurveyState | null | undefined): s is SurveyState => measured(s).length > 0

/** 잰 값이 바뀌었는지 가늠하는 서명 (없으면 빈 글 — 예전 도판·환경 계산이 그대로 최신으로 남게) */
export function surveySig(s: SurveyState | null | undefined): string {
  const pts = measured(s)
  if (!s || !pts.length) return ''
  return `${s.mode}|${s.mode === 'diff' ? `${s.base}:${s.baseElev ?? ''}` : ''}|${pts.map((p) => `${p.lon.toFixed(7)},${p.lat.toFixed(7)}:${p.id === s.base && s.mode === 'diff' ? 0 : p.v}:${isNum(p.out) ? p.out : ''}`).join(';')}`
}

/** 대지 경계 고리 (EPSG:5179 m, 첫 점을 되풀이하지 않음) */
export function ringsOf(boundary: Areal): P2[][] {
  const polys = (boundary.type === 'Polygon' ? [boundary.coordinates] : boundary.coordinates) as Position[][][]
  return polys.flatMap((p) =>
    p.map((r) => {
      const q = r.map(([lon, lat]) => wgs84ToUtmk(lon, lat) as P2)
      const [a, b] = [q[0], q[q.length - 1]]
      return q.length > 1 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6 ? q.slice(0, -1) : q
    }),
  )
}

/** 대지 가까이의 옹벽·석축 상단 선 (제방은 벽이 아니라 풀 비탈이라 뺌) */
export function wallsNear(n: Pick<NgiiData, 'walls'> | null | undefined, rings: P2[][], more: P2[] = []): P2[][] {
  if (!n) return []
  const all = [...rings.flat(), ...more]
  const [x0, x1] = [Math.min(...all.map((p) => p[0])) - 60, Math.max(...all.map((p) => p[0])) + 60]
  const [y0, y1] = [Math.min(...all.map((p) => p[1])) - 60, Math.max(...all.map((p) => p[1])) + 60]
  return n.walls
    .filter((w) => w.top && (w.h ?? 0) >= 0.2 && !/^제방/.test(w.kind))
    .flatMap((w) => (w.geom.type === 'LineString' ? [w.geom.coordinates] : w.geom.coordinates))
    .map((l) => l.map(([lon, lat]) => wgs84ToUtmk(lon, lat) as P2))
    .filter((l) => l.some((p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1))
}

export interface SurveyRow {
  /** corner = 경계의 모서리 (자동), edge = 경계 위에 찍은 점, in·out = 대지 안·밖에 찍은 점 */
  kind: 'corner' | 'edge' | 'in' | 'out'
  /** 화면과 지도에 함께 보이는 이름 ('1' … 모서리, 'ㄱ' … 찍은 점) */
  name: string
  lon: number
  lat: number
  /** 저장된 점 (아직 안 적은 모서리는 null) */
  point: SurveyPoint | null
}

const MARKS = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ'
const markOf = (i: number) => MARKS[i % MARKS.length] + (i >= MARKS.length ? String(Math.floor(i / MARKS.length) + 1) : '')

/** 화면에 보일 줄: 지금 경계의 모서리 전부 + 그 밖의 저장된 점 */
export function surveyRows(s: SurveyState | null | undefined, boundary: Areal): SurveyRow[] {
  const rings = ringsOf(boundary)
  const pts = (s?.points ?? []).map((p) => ({ p, xy: wgs84ToUtmk(p.lon, p.lat) as P2 }))
  const used = new Set<SurveyPoint>()
  const out: SurveyRow[] = []
  for (const r of rings)
    for (const i of cornersOf(r)) {
      let best: (typeof pts)[number] | null = null
      let bd = ON_EDGE
      for (const q of pts) {
        const d = Math.hypot(q.xy[0] - r[i][0], q.xy[1] - r[i][1])
        if (d <= bd && !used.has(q.p)) {
          bd = d
          best = q
        }
      }
      if (best) used.add(best.p)
      const [lon, lat] = utmkToWgs84(r[i][0], r[i][1])
      out.push({ kind: 'corner', name: String(out.length + 1), lon, lat, point: best?.p ?? null })
    }
  let k = 0
  for (const { p, xy } of pts) {
    if (used.has(p)) continue
    const kind = onRing(rings, xy[0], xy[1]) ? 'edge' : insideRings(rings, xy[0], xy[1]) ? 'in' : 'out'
    out.push({ kind, name: markOf(k++), lon: p.lon, lat: p.lat, point: p })
  }
  return out
}

/** 경계에서 이만큼(m) 안을 찍으면 경계 위로 붙임 — 변 중간을 정확히 찍기 어려워서 */
export const SNAP = 1

/** 이미 칸이 있는 자리(1m 안)를 찍었으면 그 줄 — 모서리 바로 옆에 어긋난 점이 또 생기지 않게 */
export function rowNear(rows: SurveyRow[], lon: number, lat: number, tol = SNAP): SurveyRow | null {
  const [x, y] = wgs84ToUtmk(lon, lat)
  let best: SurveyRow | null = null
  let bd = tol
  for (const r of rows) {
    const [a, b] = wgs84ToUtmk(r.lon, r.lat)
    const d = Math.hypot(a - x, b - y)
    if (d <= bd) {
      bd = d
      best = r
    }
  }
  return best
}

/** 지도에서 찍은 자리: 경계 가까이면 경계 위의 점으로 */
export function snapToEdge(boundary: Areal, lon: number, lat: number, tol = SNAP): [number, number] {
  const [x, y] = wgs84ToUtmk(lon, lat)
  let best: { d: number; p: P2 } | null = null
  for (const r of ringsOf(boundary))
    r.forEach((a, i) => {
      const b = r[(i + 1) % r.length]
      const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
      const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / (sx * sx + sy * sy || 1)))
      const p: P2 = [a[0] + sx * t, a[1] + sy * t]
      const d = Math.hypot(p[0] - x, p[1] - y)
      if (d <= tol && (!best || d < best.d)) best = { d, p }
    })
  const hit = best as { d: number; p: P2 } | null
  return hit ? utmkToWgs84(hit.p[0], hit.p[1]) : [lon, lat]
}

const inputAt = (p: SurveyPoint): P2 => wgs84ToUtmk(p.lon, p.lat) as P2

/** 점의 지도 높이 (격자 범위 밖이면 null). stepped: 바깥 높이를 따로 적은 점 */
export function mapAt(grid: FitGrid, rings: P2[][], walls: P2[][], lon: number, lat: number, stepped = false): MapHeight | null {
  const [x, y] = wgs84ToUtmk(lon, lat)
  const m = mapHeightAt(grid, { rings, walls }, x, y, stepped)
  return Number.isFinite(m.z) ? m : null
}

/** 적은 값에 더할 높이: 해발이면 0, 높이 차면 기준점의 해발(모르면 지도 높이) */
export function zeroOf(s: SurveyState, grid: FitGrid | null, rings: P2[][], walls: P2[][]): number | null {
  if (s.mode === 'abs') return 0
  if (isNum(s.baseElev)) return s.baseElev
  const base = baseOf(s)
  if (!base || !grid) return null
  return mapAt(grid, rings, walls, base.lon, base.lat, isNum(base.out))?.z ?? null
}

/** 잰 점들을 해발 높이로 바꿔 계산에 넘길 모양으로. 넘길 것이 없으면 null */
export function surveyInput(s: SurveyState | null | undefined, boundary: Areal, n: Pick<NgiiData, 'walls'> | null | undefined, grid: FitGrid): SurveyInput | null {
  const got = measured(s)
  if (!s || !got.length) return null
  const rings = ringsOf(boundary)
  const walls = wallsNear(n, rings, got.map(inputAt))
  const zero = zeroOf(s, grid, rings, walls)
  if (zero === null) return null
  const pts = got.map((p): SurveyPt => {
    const [x, y] = inputAt(p)
    const v = s.mode === 'diff' && p.id === s.base ? 0 : (p.v as number)
    return { x, y, z: zero + v, out: isNum(p.out) ? zero + p.out : null }
  })
  return { pts, rings, corners: rings.map(cornersOf), walls }
}

// ───────────────────────── 고치기 (모두 넘겨받은 것을 바로 고침 — update 안에서 부름) ─────────────────────────

const pointFor = (s: SurveyState, at: { lon: number; lat: number; point: SurveyPoint | null }): SurveyPoint => {
  const old = at.point && s.points.find((p) => p.id === at.point!.id)
  if (old) return old
  const p: SurveyPoint = { id: newId(), lon: at.lon, lat: at.lat, v: null }
  s.points.push(p)
  return p
}

/** 아무것도 적지 않은 모서리 점은 남기지 않음 (찍은 점은 지울 때까지 남김) */
const sweep = (s: SurveyState, p: SurveyPoint, corner: boolean) => {
  if (corner && p.v === null && p.out === undefined && p.id !== s.base) s.points = s.points.filter((q) => q !== p)
}

/** 잰 값 적기 (null = 지움) */
export function setValue(s: SurveyState, row: SurveyRow, v: number | null): void {
  const p = pointFor(s, row)
  p.v = v
  // 높이 차 방식에서 기준점이 아직 없으면 첫 0을 기준점으로
  if (s.mode === 'diff' && !baseOf(s) && v === 0) s.base = p.id
  sweep(s, p, row.kind === 'corner')
}

/** 바깥 높이 적기. undefined = 칸을 닫음 */
export function setOut(s: SurveyState, row: SurveyRow, out: number | null | undefined): void {
  const p = pointFor(s, row)
  if (out === undefined) delete p.out
  else p.out = out
  sweep(s, p, row.kind === 'corner')
}

/** 기준점으로 삼을 수 있는 줄인지: 잰 값이 있거나, 아직 다른 값을 적기 전 (안 잰 점을 기준으로 삼으면 적어 둔 차이가 뜻을 잃음) */
export const canBase = (s: SurveyState, row: SurveyRow): boolean => isNum(row.point?.v) || !s.points.some((p) => p.id !== s.base && (isNum(p.v) || isNum(p.out)))

/** 모든 값을 이 점과의 차이로 고쳐 적고 기준점으로 (높이는 그대로) */
function rebase(s: SurveyState, p: SurveyPoint): void {
  const shift = p.v ?? 0
  for (const q of s.points) {
    if (isNum(q.v)) q.v = round2(q.v - shift)
    if (isNum(q.out)) q.out = round2(q.out - shift)
  }
  if (isNum(s.baseElev)) s.baseElev = round2(s.baseElev + shift)
  s.base = p.id
  p.v = 0
}

/** 기준점 바꾸기 — 이미 적은 값은 새 기준점과의 차이로 고쳐 같은 높이를 지킴 */
export function setBase(s: SurveyState, row: SurveyRow): void {
  if (!canBase(s, row)) return
  const p = pointFor(s, row)
  const old = baseOf(s)
  if (old === p) return
  if (old && !isNum(p.v)) {
    // 적은 것이 기준점뿐일 때 다른 자리로: 앞 기준점은 비움
    old.v = null
    s.baseElev = null
  } else if (old) old.v = 0
  rebase(s, p)
}

/** 방식 바꾸기 — 적어 둔 값은 같은 높이가 되게 바꿔 적음. zero = 지금 방식에서 0에 해당하는 해발 (zeroOf) */
export function setMode(s: SurveyState, mode: SurveyState['mode'], zero: number | null): void {
  if (s.mode === mode) return
  if (mode === 'abs') {
    const base = baseOf(s)
    if (base) base.v = 0
    if (zero !== null)
      for (const q of s.points) {
        if (isNum(q.v)) q.v = round2(q.v + zero)
        if (isNum(q.out)) q.out = round2(q.out + zero)
      }
    s.mode = 'abs'
    s.base = null
    s.baseElev = null
    return
  }
  s.mode = 'diff'
  const first = s.points.find((p) => isNum(p.v))
  if (!first) return
  // 첫 점을 기준점으로, 그 해발은 적은 값 그대로
  const z = first.v as number
  s.base = first.id
  s.baseElev = z
  for (const q of s.points) {
    if (isNum(q.v)) q.v = round2(q.v - z)
    if (isNum(q.out)) q.out = round2(q.out - z)
  }
}

/** 점 지우기 (모서리는 값만 비움 — 칸은 경계에서 다시 나옴). 기준점을 지우면 잰 값이 있는 다음 점이 기준점이 됨 */
export function removePoint(s: SurveyState, id: string): void {
  const wasBase = s.mode === 'diff' && s.base === id
  s.points = s.points.filter((p) => p.id !== id)
  if (!wasBase) return
  s.base = null
  const next = s.points.find((p) => isNum(p.v))
  if (next) rebase(s, next)
  else s.baseElev = null
}

/** 지도에서 찍은 자리를 더함. 이미 점이 있는 자리면 그 점 */
export function addPoint(s: SurveyState, lon: number, lat: number): SurveyPoint {
  const [x, y] = wgs84ToUtmk(lon, lat)
  const near = s.points.find((p) => {
    const [a, b] = wgs84ToUtmk(p.lon, p.lat)
    return Math.hypot(a - x, b - y) <= ON_EDGE
  })
  if (near) return near
  const p: SurveyPoint = { id: newId(), lon, lat, v: null }
  s.points.push(p)
  return p
}

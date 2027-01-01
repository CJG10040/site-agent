// 대지 기준 지형 분석: 상대 높이(대지 중심 = 0m), 50m 평활 경사도·경사 방향, 등고선.

import { contours } from 'd3-contour'
import type { Position } from 'geojson'
import type { Areal } from './geo'
import { utmkToWgs84 } from './proj'
import { stepRead } from './surveyFit'
import { sampleAt, terrainAround, type TerrainGrid } from './terrain'
import { attachGrids, type AnalyzeJob, type SentAnalysis } from './terrainAnalyze'
import type { AnalyzeReply } from './terrainSite.worker'
import { workerLoadFailed } from './siteVersion'

export { FLAT_DEG, SLOPE_BINS } from './terrainAnalyze'
const DIR8 = ['북', '북동', '동', '남동', '남', '남서', '서', '북서']

/** 대지 안 높낮이 차 표현 (10m 격자로는 1m 미만 차이를 가리기 어려움) */
export function rangeText(m: number, fine = false): string {
  if (fine) return m < 0.5 ? '0.5m 미만 (수치지도 2m 지형 기준)' : `약 ${m.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}m (수치지도 2m 지형 기준)`
  return m < 1 ? '1m 미만 (10m 격자 기준)' : `약 ${m.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}m`
}

/** 대지 안 높낮이 차 — 잰 높이를 맞춘 지형이면 그렇다고 밝힘 (2026-12-23 실측 높이) */
export function siteRangeText(t: Pick<TerrainAnalysis, 'site' | 'fine'>): string {
  if (t.fine?.survey) return `약 ${t.site.range.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}m (실측 반영)`
  return rangeText(t.site.range, !!t.fine)
}

/** 도판 설명에 붙는 한마디: 잰 높이를 맞춘 지형 */
export function surveyNote(t: Pick<TerrainAnalysis, 'fine'>): string {
  const s = t.fine?.survey
  return s ? ` · 직접 잰 ${s.inp.pts.length}곳에 맞춤(이웃한 모서리 사이는 직선, 안 잰 곳은 지도 그대로)` : ''
}

export function dir8(bearing: number): string {
  return DIR8[Math.round(bearing / 45) % 8]
}

export interface TerrainAnalysis {
  grid: TerrainGrid
  /** 대지 중심의 해발(m) — 화면에는 쓰지 않고 상대 높이 계산에만 */
  z0: number
  /** 상대 높이 (10m 평활) */
  rel: Float32Array
  /** 50m 평활 경사도(°)·경사 방향(°) */
  slope: Float32Array
  aspect: Float32Array
  center: [number, number]
  radiusM: number
  /** 반경 안 가장 높은·낮은 곳 (상대 높이, 경위도) */
  high: { rel: number; lon: number; lat: number } | null
  low: { rel: number; lon: number; lat: number } | null
  /** 대지 안 높낮이 차(m), 평균 경사도(°), 비탈이 향하는 방향 */
  site: { range: number; meanSlope: number; aspect: number | null; cells: number }
  /** 반경 안 경사도 구간별 비율 (0–5, 5–10, 10–15, 15–20, 20+) */
  slopeShare: number[]
  /** 반경 안 자료가 있는 칸 비율 */
  coverage: number
  /** 수치지도로 만든 대지 주변 2m 지형 (해발, 없으면 null) — 단면은 이것을 먼저 쓴다 */
  fine: TerrainGrid | null
}

/** 상대 높이(대지 중심 = 0): 세밀 지형이 있으면 그것을, 없거나 범위 밖이면 분석 격자 */
export function relAt(t: TerrainAnalysis, x: number, y: number): number {
  if (t.fine) {
    const v = sampleAt(t.fine, stepRead(t.fine.survey?.step, t.fine.z, x, y), x, y)
    if (Number.isFinite(v)) return v - t.z0
  }
  return sampleAt(t.grid, t.rel, x, y)
}

const gridIds = new WeakMap<object, number>()
let gridSeq = 0
function gridId(g: object | null): string {
  if (!g) return '-'
  let id = gridIds.get(g)
  if (id === undefined) {
    id = ++gridSeq
    gridIds.set(g, id)
  }
  return String(id)
}

const cache = new Map<string, Promise<TerrainAnalysis | null>>()

/** 분석 계산을 일꾼에서 (하나 띄워 쓰고 닫음). 일꾼 오류는 그대로 알림 — 화면에서 몰래 다시 계산하지 않음 */
function analyzeInWorker(base: TerrainGrid | null, fine: TerrainGrid | null, center: [number, number], boundary: Areal, radiusM: number): Promise<SentAnalysis | null> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./terrainSite.worker.ts', import.meta.url), { type: 'module' })
    const fail = (message: string) => {
      w.terminate()
      const e = new Error(`지형 분석 일꾼 오류: ${message}`)
      console.error(e)
      reject(e)
    }
    w.onmessage = (ev: MessageEvent<AnalyzeReply>) => {
      w.terminate()
      if (ev.data.ok) resolve(ev.data.t)
      else fail(ev.data.message)
    }
    w.onmessageerror = () => fail('보낸 자료를 읽지 못했습니다')
    w.onerror = (ev) => {
      ev.preventDefault()
      fail(ev.message || workerLoadFailed('지형 분석'))
    }
    const job: AnalyzeJob = { base, fine, center, boundary, radiusM }
    try {
      w.postMessage(job)
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e))
    }
  })
}

export function analyzeTerrain(center: [number, number], boundary: Areal, radiusM: number, fine: TerrainGrid | null = null, bldgs: Areal[] = []): Promise<TerrainAnalysis | null> {
  const key = `${bldgs.length ? gridId(bldgs) : '-'},${center[0].toFixed(6)},${center[1].toFixed(6)},${radiusM},${JSON.stringify(boundary).length},${gridId(fine)}`
  let p = cache.get(key)
  if (!p) {
    p = (async () => {
      const base = await terrainAround(center[0], center[1], radiusM, bldgs)
      // 계산은 일꾼에서 (2026-12-12 — 화면이 멈추지 않게). 격자는 화면에 있는 것을 그대로 다시 붙임 (예전과 같은 객체)
      return attachGrids(await analyzeInWorker(base, fine, center, boundary, radiusM), base, fine)
    })()
    cache.set(key, p)
  }
  return p
}

/** 기복에 맞는 등고선 간격 (선 10~20개 정도) */
export function contourInterval(relief: number): number {
  for (const s of [1, 2, 5, 10, 20, 25, 50, 100]) if (relief / s <= 20) return s
  return 200
}

export interface ContourLine {
  level: number
  /** 주곡선의 5배 간격이면 계곡선(굵게) */
  major: boolean
  /** EPSG:5179 좌표의 고리들 */
  rings: Position[][]
}

/** 상대 높이 격자에서 등고선 (기복 3m 미만이면 빈 배열) */
export function contourLines(t: TerrainAnalysis, interval?: number): ContourLine[] {
  const g = t.grid
  let lo = Infinity
  let hi = -Infinity
  for (const v of t.rel) {
    if (Number.isNaN(v)) continue
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  if (!Number.isFinite(lo) || hi - lo < 3) return []
  const step = interval ?? contourInterval(hi - lo)
  const values = Array.from(t.rel, (v) => (Number.isNaN(v) ? lo - step : v))
  const levels: number[] = []
  for (let l = Math.ceil(lo / step) * step; l <= hi; l += step) levels.push(l)
  const polys = contours().size([g.nx, g.ny]).thresholds(levels)(values)
  return polys.map((mp) => ({
    level: mp.value,
    major: Math.round(mp.value / step) % 5 === 0,
    rings: mp.coordinates.flatMap((poly) => poly.map((ring) => ring.map(([gx, gy]) => [g.x0 + gx * g.cell, g.y0 - gy * g.cell] as Position))),
  }))
}

/** 등고선을 지도용 경위도 선으로 (격자 테두리에 붙은 선분은 뺀다) */
export function contourLonLatLines(t: TerrainAnalysis, interval?: number): { level: number; major: boolean; coords: Position[] }[] {
  const g = t.grid
  const xMin = g.x0 + g.cell
  const xMax = g.x0 + (g.nx - 1) * g.cell
  const yMax = g.y0 - g.cell
  const yMin = g.y0 - (g.ny - 1) * g.cell
  const onEdge = ([x, y]: Position) => x <= xMin || x >= xMax || y >= yMax || y <= yMin
  const out: { level: number; major: boolean; coords: Position[] }[] = []
  for (const line of contourLines(t, interval)) {
    for (const ring of line.rings) {
      let cur: Position[] = []
      for (const p of ring) {
        if (onEdge(p)) {
          if (cur.length > 1) out.push({ level: line.level, major: line.major, coords: cur })
          cur = []
        } else cur.push(utmkToWgs84(p[0], p[1]))
      }
      if (cur.length > 1) out.push({ level: line.level, major: line.major, coords: cur })
    }
  }
  return out
}

/** 지형 자료가 바뀌면(자료 폴더 연결 — 묶음 H2) 분석을 다시 */
export function clearTerrainAnalysis(): void {
  cache.clear()
}

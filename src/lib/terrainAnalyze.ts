// 대지 기준 지형 분석의 계산 부분 (2026-12-12 화면 멈춤 줄이기: 일꾼 terrainSite.worker.ts에서 돈다 — 반경 1.5km에서 화면이 0.2초 넘게 굳었음).
// 지형 타일 받기는 화면(terrainSite.ts analyzeTerrain), 받은 격자로 하는 계산은 여기 — 예전 analyzeTerrain 안의 계산 그대로.

import type { Position } from 'geojson'
import type { Areal } from './geo'
import { utmkToWgs84, wgs84ToUtmk } from './proj'
import { insideRings, onRing, withSurvey } from './surveyFit'
import { sampleAt, slopeAspect, smooth, type TerrainGrid } from './terrain'
import { compositeGrid } from './terrainFine'
import type { TerrainAnalysis } from './terrainSite'

export const SLOPE_BINS = [5, 10, 15, 20] // 경계(°): 0–5, 5–10, 10–15, 15–20, 20 이상
export const FLAT_DEG = 3 // 이보다 완만하면 경사 방향을 칠하지 않음

function insideRing(x: number, y: number, ring: Position[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function polygons5179(b: Areal): Position[][][] {
  const polys = b.type === 'Polygon' ? [b.coordinates] : b.coordinates
  return polys.map((p) => p.map((ring) => ring.map(([lon, lat]) => wgs84ToUtmk(lon, lat))))
}

/** 받아 둔 지형 격자(base: 공개·10m, fine: 수치지도 2m)로 분석 */
export function analyzeFrom(base: TerrainGrid | null, fine: TerrainGrid | null, center: [number, number], boundary: Areal, radiusM: number): TerrainAnalysis | null {
  // 수치지도가 있으면 5m 칸으로 섞고(대지 주변 2m 자료) 평활하지 않는다 — 옹벽 단차가 남도록
  // 잰 높이는 이 5m 칸에서 다시 맞춤 — 도판의 땅이 잰 점에서 잰 값이 되게
  const mixed = fine ? compositeGrid(base, fine, center, radiusM + 150, 5) : base
  const grid = mixed && withSurvey(mixed)
  if (!grid) return null
  const s10 = fine ? Float32Array.from(grid.z) : smooth(grid, 10)
  const s50 = smooth(grid, 25) // 표준편차 25m ≈ 폭 50m 평활
  const { slope, aspect } = slopeAspect(grid, s50)
  const [cx, cy] = wgs84ToUtmk(center[0], center[1])
  const z0 = sampleAt(grid, s10, cx, cy)
  if (!Number.isFinite(z0)) return null
  const rel = new Float32Array(s10.length)
  for (let i = 0; i < s10.length; i++) rel[i] = s10[i] - z0
  const polys = polygons5179(boundary)
  let high: TerrainAnalysis['high'] = null
  let low: TerrainAnalysis['low'] = null
  let siteMin = Infinity
  let siteMax = -Infinity
  const siteZ: number[] = []
  let slopeSum = 0
  let ex = 0
  let ey = 0
  let siteCells = 0
  let inRadius = 0
  let valid = 0
  const share = [0, 0, 0, 0, 0]
  for (let r = 0; r < grid.ny; r++)
    for (let c = 0; c < grid.nx; c++) {
      const x = grid.x0 + (c + 0.5) * grid.cell
      const y = grid.y0 - (r + 0.5) * grid.cell
      if (Math.hypot(x - cx, y - cy) > radiusM) continue
      inRadius++
      const k = r * grid.nx + c
      const v = rel[k]
      if (Number.isNaN(v)) continue
      valid++
      if (!high || v > high.rel) high = { rel: v, lon: x, lat: y }
      if (!low || v < low.rel) low = { rel: v, lon: x, lat: y }
      const sl = slope[k]
      if (!Number.isNaN(sl)) share[SLOPE_BINS.filter((b) => sl >= b).length]++
      const inSite = polys.some((poly) => insideRing(x, y, poly[0]) && !poly.slice(1).some((h) => insideRing(x, y, h)))
      if (inSite) {
        siteCells++
        siteMin = Math.min(siteMin, grid.z[k])
        siteMax = Math.max(siteMax, grid.z[k])
        siteZ.push(grid.z[k])
        if (!Number.isNaN(sl)) {
          slopeSum += sl
          const a = (aspect[k] * Math.PI) / 180
          ex += Math.sin(a) * sl
          ey += Math.cos(a) * sl
        }
      }
    }
  // 대지가 너무 작아 칸이 없으면 중심 칸으로
  if (siteCells === 0) {
    const k = Math.round((grid.y0 - cy) / grid.cell - 0.5) * grid.nx + Math.round((cx - grid.x0) / grid.cell - 0.5)
    siteCells = 1
    siteMin = siteMax = grid.z[k]
    slopeSum = slope[k] || 0
    const a = ((aspect[k] || 0) * Math.PI) / 180
    ex = Math.sin(a) * (slope[k] || 0)
    ey = Math.cos(a) * (slope[k] || 0)
  }
  // 공개 지형(30m)은 칸마다 몇 m씩 들쭉날쭉해 큰 대지일수록 가장 높은·낮은 칸의 차가 부풂 → 1만㎡가 넘으면 위아래 5%를 뺀 차 (2027-01-02)
  if (!fine && grid.bare && siteZ.length >= 100) {
    siteZ.sort((a, b) => a - b)
    siteMin = siteZ[Math.round((siteZ.length - 1) * 0.05)]
    siteMax = siteZ[Math.round((siteZ.length - 1) * 0.95)]
  }
  // 세밀 지형이 있으면 대지 안 높낮이 차는 2m 칸으로 다시 잰다
  if (fine) {
    let lo = Infinity
    let hi = -Infinity
    let n = 0
    for (const poly of polys) {
      const xs = poly[0].map((p) => p[0])
      const ys = poly[0].map((p) => p[1])
      const i0 = Math.max(0, Math.floor((Math.min(...xs) - fine.x0) / fine.cell))
      const i1 = Math.min(fine.nx - 1, Math.ceil((Math.max(...xs) - fine.x0) / fine.cell))
      const j0 = Math.max(0, Math.floor((fine.y0 - Math.max(...ys)) / fine.cell))
      const j1 = Math.min(fine.ny - 1, Math.ceil((fine.y0 - Math.min(...ys)) / fine.cell))
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const x = fine.x0 + (i + 0.5) * fine.cell
          const y = fine.y0 - (j + 0.5) * fine.cell
          if (!insideRing(x, y, poly[0]) || poly.slice(1).some((h) => insideRing(x, y, h))) continue
          const v = fine.z[j * fine.nx + i]
          if (Number.isNaN(v)) continue
          lo = Math.min(lo, v)
          hi = Math.max(hi, v)
          n++
        }
    }
    // 경계 위의 잰 점은 칸 가운데에 걸리지 않으므로 따로
    if (fine.survey)
      for (const q of fine.survey.inp.pts) {
        const { rings } = fine.survey.inp
        if (!onRing(rings, q.x, q.y) && !insideRings(rings, q.x, q.y)) continue
        lo = Math.min(lo, q.z)
        hi = Math.max(hi, q.z)
        n++
      }
    if (n) {
      siteMin = lo
      siteMax = hi
    }
  }
  const toLonLat = (o: { rel: number; lon: number; lat: number } | null) => {
    if (!o) return null
    const [lon, lat] = utmkToWgs84(o.lon, o.lat)
    return { rel: o.rel, lon, lat }
  }
  const meanSlope = slopeSum / siteCells
  const totalShare = share.reduce((a, b) => a + b, 0)
  return {
    grid,
    z0,
    rel,
    slope,
    aspect,
    center,
    radiusM,
    high: toLonLat(high),
    low: toLonLat(low),
    site: {
      range: Number.isFinite(siteMax - siteMin) ? siteMax - siteMin : 0,
      meanSlope,
      aspect: meanSlope >= FLAT_DEG ? ((Math.atan2(ex, ey) * 180) / Math.PI + 360) % 360 : null,
      cells: siteCells,
    },
    slopeShare: share.map((n) => (totalShare ? n / totalShare : 0)),
    coverage: inRadius ? valid / inRadius : 0,
    fine,
  }
}

/** 일꾼에 넘기는 것 */
export interface AnalyzeJob {
  base: TerrainGrid | null
  fine: TerrainGrid | null
  center: [number, number]
  boundary: Areal
  radiusM: number
}

/** 일꾼이 돌려보내는 분석: 받은 격자는 화면에 이미 있으니 빼고 보냄 (fine은 늘, grid는 수치지도가 없으면 base 그대로라) */
export type SentAnalysis = Omit<TerrainAnalysis, 'grid' | 'fine'> & { grid: TerrainGrid | null }

export function analyzeJob(job: AnalyzeJob): { t: SentAnalysis | null; transfer: Transferable[] } {
  const t = analyzeFrom(job.base, job.fine, job.center, job.boundary, job.radiusM)
  if (!t) return { t: null, transfer: [] }
  const { fine: _f, grid, ...rest } = t
  void _f
  const out: SentAnalysis = { ...rest, grid: job.fine ? grid : null }
  return { t: out, transfer: [rest.rel.buffer, rest.slope.buffer, rest.aspect.buffer, ...(out.grid ? [out.grid.z.buffer] : [])] }
}

/** 화면에서: 빼고 보낸 격자를 화면의 그 객체로 다시 붙임 (예전과 같은 객체) */
export function attachGrids(t: SentAnalysis | null, base: TerrainGrid | null, fine: TerrainGrid | null): TerrainAnalysis | null {
  if (!t) return null
  const { grid: sent, ...rest } = t
  const grid = fine ? sent : base
  // 칸 순서도 예전 analyzeTerrain과 같게 (grid 먼저, fine 끝)
  return grid ? { grid, ...rest, fine } : null
}

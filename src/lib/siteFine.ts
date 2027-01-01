// 대지 둘레 2m 지형 + 잰 높이 (2026-12-23 실측 높이). 도판·단면·환경 계산·3D 모형이 모두 이것을 받아 씀 — 실측 보정은 이 한곳에서.
// 잰 높이가 없으면 예전 fineTerrainAsync와 똑같은 격자(같은 물건)를 돌려준다.

import type { DiagramData } from '../diagrams/data'
import { surveyActive, surveyInput, surveySig } from '../model/survey'
import { wgs84ToUtmk } from './proj'
import { sampleAt, terrainAround, type TerrainGrid } from './terrain'
import { FINE_CELL, fineHalfFor } from './terrainFine'
import { fineTerrainAsync, fitSurveyAsync } from './terrainFineAsync'

export type FineFor = Pick<DiagramData, 'center' | 'R' | 'boundary' | 'ngii'> & Pick<Partial<DiagramData>, 'survey' | 'footprints'>

const nearCache = new WeakMap<TerrainGrid, Map<string, TerrainGrid>>()

/** 수치지도가 없을 때: 공개 지형(10m·30m)을 대지 둘레만 2m로 다시 담음 — 잰 높이를 얹을 자리 */
export function finerBase(base: TerrainGrid, d: Pick<FineFor, 'center' | 'boundary'>): TerrainGrid {
  const [cx, cy] = wgs84ToUtmk(d.center[0], d.center[1])
  const polys = (d.boundary.type === 'Polygon' ? [d.boundary.coordinates] : d.boundary.coordinates) as number[][][][]
  let far = 0
  for (const p of polys)
    for (const [lo, la] of p[0]) {
      const [x, y] = wgs84ToUtmk(lo, la)
      far = Math.max(far, Math.abs(x - cx), Math.abs(y - cy))
    }
  const half = Math.ceil(far / 10) * 10 + 150
  const key = `${cx.toFixed(1)},${cy.toFixed(1)},${half}`
  let by = nearCache.get(base)
  if (!by) nearCache.set(base, (by = new Map()))
  const hit = by.get(key)
  if (hit) return hit
  const cell = FINE_CELL
  const x0 = Math.floor((cx - half) / cell) * cell
  const y0 = Math.ceil((cy + half) / cell) * cell
  const n = Math.ceil((2 * half) / cell) + 1
  const z = new Float32Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) z[j * n + i] = sampleAt(base, base.z, x0 + (i + 0.5) * cell, y0 - (j + 0.5) * cell)
  const g: TerrainGrid = { x0, y0, cell, nx: n, ny: n, z, source: base.source, version: base.version, ...(base.bare ? { bare: true } : {}) }
  by.set(key, g)
  return g
}

/** 잰 높이를 얹기 전의 지도 지형 (수치지도 2m, 없으면 공개 지형을 2m로) */
export async function mapFineAsync(d: Pick<FineFor, 'center' | 'R' | 'boundary' | 'ngii' | 'footprints'>): Promise<TerrainGrid | null> {
  const map = await fineTerrainAsync(d.ngii, d.center, fineHalfFor(d.R))
  // 올린 도엽이 대지를 덮지 않으면 공개 지형으로
  const [cx, cy] = wgs84ToUtmk(d.center[0], d.center[1])
  if (map && Number.isFinite(sampleAt(map, map.z, cx, cy))) return map
  const base = await terrainAround(d.center[0], d.center[1], d.R, d.footprints).catch(() => null)
  return base ? finerBase(base, d) : map
}

const done = new WeakMap<TerrainGrid, Map<string, Promise<TerrainGrid | null>>>()

/** 대지 둘레 2m 지형 (잰 높이를 맞춘 것). 수치지도도 잰 높이도 없으면 null */
export async function siteFineAsync(d: FineFor): Promise<TerrainGrid | null> {
  if (!surveyActive(d.survey)) return fineTerrainAsync(d.ngii, d.center, fineHalfFor(d.R))
  const raw = await mapFineAsync(d)
  if (!raw) return null
  const key = `${surveySig(d.survey)}|${JSON.stringify(d.boundary.coordinates)}`
  let by = done.get(raw)
  if (!by) done.set(raw, (by = new Map()))
  const hit = by.get(key)
  if (hit) return hit
  const inp = surveyInput(d.survey, d.boundary, d.ngii, raw)
  const run = inp ? fitSurveyAsync({ ...raw, surveyIn: inp }) : Promise.resolve(raw)
  if (by.size > 5) by.clear()
  by.set(key, run)
  const m = by
  run.catch(() => m.delete(key))
  return run
}

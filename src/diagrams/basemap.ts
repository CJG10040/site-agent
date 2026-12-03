// 바탕도 (2026-12-03 사용자 결정 — 고라니 도판에서 배움): 주제 도판 밑에 가구(연회색)·도로(종이색)·물·녹지(연한 색)·철도 땅(회색)·선로(가는 선)를 깐다.
// 예전엔 건물만 흰 종이 위에 떠 있어 비어 보였음. 주제 색이 먼저 읽히게 바탕은 종이색 쪽으로 많이 흐린 색.
// 도판마다 켜고 끄기(settings.baseMap) — 처음 값은 BASE_ON(건물·점·선을 흰 바탕에 그리는 도판), 땅 전체를 칠하는 도판(항공사진·지형·환경 계산 등)과
// 피겨-그라운드는 처음엔 끔.

import type { DiagramSettings } from '../model/types'
import type { DiagramData } from './data'
import { MAP_CX, MAP_CY, MAP_R, type Frame } from './frame'
import { mix, type Palette } from './palette'

/** 처음부터 바탕도를 까는 도판 */
export const BASE_ON = new Set([
  'zoning',
  'districts',
  'facilities',
  'cadastral',
  'plotsize',
  'landuse',
  'jimok',
  'law',
  'envelope',
  'blocks',
  'use',
  'age',
  'height',
  'high',
  'low',
  'density',
  'enclosure',
  'viewshed',
  'green',
  'roads',
  'transit',
  'choiceWalk',
  'choiceWide',
  'walkshed',
  'speed',
  'speedLocal',
  'population',
  'stores',
  'storesTime',
  'poi',
  'poiReach',
  'observations',
])

/** 바탕도를 고를 수 있는 도판 (지도 도판 — 단면·그래프·하늘 그림·3D 전용 등은 뺌) */
export const BASE_CHOOSABLE = new Set([...BASE_ON, 'aerial', 'terrain', 'slopeWater', 'aspect', 'figure', 'sun', 'sunSite', 'sunWide', 'svfMap', 'windSummer', 'windWinter', 'heat', 'noise'])

export function baseOn(settings: DiagramSettings, id: string): boolean {
  if (!BASE_CHOOSABLE.has(id)) return false
  return settings.baseMap?.[id] ?? BASE_ON.has(id)
}

const isRoadParcel = (jimok: string) => /^도(로)?$/.test(jimok.trim())

/** 바탕도 SVG (도판 단위, 틀로 자르는 것은 compose가) */
export function baseMapSvg(d: DiagramData, f: Frame, pal: Palette): string {
  const block = mix(pal.paper, pal.base, 0.55)
  const road = pal.paper
  const water = mix(pal.paper, pal.water, 0.42)
  const green = mix(pal.paper, pal.green, 0.4)
  const n = d.ngii
  const roadAreas = [...(n?.roads ?? []), ...d.parcels.filter((p) => isRoadParcel(p.jimok)).map((p) => p.geom)]
  const roadLines = [...d.roads.map((r) => ({ geom: r.geom, width: r.width })), ...(n?.centers ?? []).map((c) => ({ geom: c.geom, width: c.width }))]
  const parts: string[] = []
  // 길 자료가 있을 때만 가구색을 깖 (없으면 가구와 길을 가를 수 없어 종이색 그대로)
  if (roadAreas.length || roadLines.length)
    parts.push(`<rect x="${MAP_CX - MAP_R}" y="${MAP_CY - MAP_R}" width="${MAP_R * 2}" height="${MAP_R * 2}" fill="${block}"/>`)
  const greens = d.parks.filter((p) => p.extra.kind === 'park').map((p) => f.path(p.geom)).join('')
  if (greens) parts.push(`<path d="${greens}" fill="${green}" fill-rule="evenodd"/>`)
  const waters = [...d.parks.filter((p) => p.extra.kind === 'river').map((p) => p.geom), ...(n?.water ?? []).filter((w) => w.kind !== 'bank').map((w) => w.geom)].map((g) => f.path(g)).join('')
  if (waters) parts.push(`<path d="${waters}" fill="${water}" fill-rule="evenodd"/>`)
  // 철도 땅 (2026-12-03 사용자 결정: 모든 지도 도판 바탕도에 옅게) — 가구색보다 조금 짙은 회색, 건널목·고가 밑 길이 위로 지나가게 길보다 먼저
  const railLand = (n?.railAreas ?? []).map((g) => f.path(g)).join('')
  if (railLand) parts.push(`<path d="${railLand}" fill="${mix(pal.paper, pal.ink, 0.16)}" fill-rule="evenodd"/>`)
  const ra = roadAreas.map((g) => f.path(g)).join('')
  if (ra) parts.push(`<path d="${ra}" fill="${road}" fill-rule="nonzero"/>`)
  // 중심선은 폭만큼 종이색 띠 (도로 면 자료가 없거나 빈 곳을 메움). 폭 모르면 6m
  const byW = new Map<number, string>()
  for (const l of roadLines) {
    const w = Math.max(4, Math.min(50, l.width ?? 6))
    const k = Math.round(w)
    byW.set(k, (byW.get(k) ?? '') + f.path(l.geom))
  }
  for (const [w, dd] of byW) if (dd) parts.push(`<path d="${dd}" fill="none" stroke="${road}" stroke-width="${(w * f.s).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>`)
  // 선로는 가는 선 (철도 땅이 없는 곳도 보이게, 길 위로 — 고가·지하차도 위 철교)
  const tracks = (n?.rails ?? []).map((r) => f.path(r.geom)).join('')
  if (tracks) parts.push(`<path d="${tracks}" fill="none" stroke="${mix(pal.paper, pal.ink, 0.38)}" stroke-width="0.7" stroke-linejoin="round"/>`)
  return parts.join('')
}

// 필지 바닥 파일을 다시 올릴 때 (2026-12-19 사용자 결정): 주변 필지 레이어에 그린 건물은 '학생이 더한 건물'(모든 안에 공통)로 넣고,
// 그 필지 안에 가운데가 있는 자료 건물은 모두 뺀다(자료 빼기 기록 — ⑥ '학생이 고친 것'에서 되돌림). 3D·도판·일조가 모두 이 기록을 씀.
// 같은 필지를 다시 올리면 전에 그 필지에서 더한 건물은 바꿈.

import { booleanPointInPolygon, feature, point } from '@turf/turf'
import { bldDesc, type DiagramData } from '../diagrams/data'
import { centroidOf } from '../diagrams/frame'
import type { StarterInfo } from '../export/starter3dm'
import type { TriMesh } from '../export/read3dm'
import { meshToMassing } from '../lib/massing'
import { utmkToWgs84, wgs84ToUtmk } from '../lib/proj'
import { applyPlace } from './designs'
import { newEditId } from './edits'
import type { AddEdit, DesignScheme, HideEdit, ProjectEdits } from './types'

export interface NeighborChange {
  layer: string
  pnu: string
  jibun: string
  adds: AddEdit[]
  hides: HideEdit[]
  /** 이 필지를 지금 자료에서 찾았는지 (못 찾으면 옛 건물을 빼지 못함) */
  found: boolean
}

/** 필지 바닥 파일의 주변 필지 레이어 → 더할 건물 + 뺄 자료 건물 */
export function neighborChanges(
  data: Pick<DiagramData, 'center' | 'parcels' | 'buildings'>,
  info: StarterInfo,
  meshes: Record<string, TriMesh>,
  layers: Iterable<string>,
  place: DesignScheme['place'],
  fileName: string,
  now: string,
): NeighborChange[] {
  const [X0, Y0] = wgs84ToUtmk(data.center[0], data.center[1])
  const base = fileName.replace(/\.3dm$/i, '')
  const out: NeighborChange[] = []
  for (const layer of layers) {
    const pi = info.parcels.find((p) => p.layer === layer)
    const mesh = meshes[layer]
    if (!pi || !mesh?.indices.length) continue
    const m = meshToMassing(applyPlace(mesh, place))
    const adds: AddEdit[] = (m?.blocks ?? []).map((b) => ({
      id: newEditId(),
      ring: b.rings[0].map(([x, y]) => utmkToWgs84(x + X0, y + Y0) as [number, number]),
      floors: null,
      heightM: b.height,
      use: '',
      name: `${pi.jibun} 주변 변경`,
      reason: `라이노 필지 바닥 파일 '${base}' — ${pi.jibun} 필지`,
      source: 'rhino' as const,
      pnu: pi.pnu,
      createdAt: now,
    }))
    const parcel = data.parcels.find((p) => p.pnu === pi.pnu)
    const hides: HideEdit[] = []
    if (parcel) {
      const pf = feature(parcel.geom)
      for (const b of data.buildings) {
        // 설계안·학생이 더한 건물은 자료가 아님
        if (b.src === 'design' || b.src === 'user' || b.onSite) continue
        const c = centroidOf(b.geom)
        if (!c || !booleanPointInPolygon(point(c), pf)) continue
        hides.push({
          id: newEditId(),
          layer: 'building',
          lon: c[0],
          lat: c[1],
          name: b.name,
          desc: bldDesc(b),
          reason: `${pi.jibun} 필지를 라이노에서 새로 그림 (${base})`,
          createdAt: now,
        })
      }
    }
    out.push({ layer, pnu: pi.pnu, jibun: pi.jibun, adds, hides, found: !!parcel })
  }
  return out
}

/** 학생이 고친 것에 반영: 같은 필지에서 전에 더한 건물은 지우고 새로 더함, 자료 건물 빼기를 더함 */
export function applyNeighborChanges<E extends ProjectEdits & { adds: AddEdit[] }>(e: E, changes: NeighborChange[]): E {
  if (!changes.length) return e
  const pnus = new Set(changes.map((c) => c.pnu))
  return {
    ...e,
    adds: [...e.adds.filter((a) => !(a.source === 'rhino' && a.pnu && pnus.has(a.pnu))), ...changes.flatMap((c) => c.adds)],
    hides: [...e.hides, ...changes.flatMap((c) => c.hides)],
  }
}

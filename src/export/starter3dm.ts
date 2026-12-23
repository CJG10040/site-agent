// 필지 바닥 파일 (2026-12-19 사용자 요청): 빈 파일 대신 고른 필지의 바닥이 든 .3dm을 주고, 학생이 그 위에 모델링해 다시 올린다.
// 사용자 결정 (결정-기록 2026-12-19):
//  - ⑩ 설계안 칸의 지적도에서 내 대지 + 주변 필지를 골라 한 파일, 필지마다 레이어
//  - 바닥은 평평한 판(필지 둘레 땅 높이의 가운뎃값 — 앱이 건물 자리를 평평하게 앉히는 방식과 같음) + 땅 모양 메시 둘 다
//  - 참고는 둘레 50m 건물 + 땅, 잠긴 레이어로
//  - 내 대지에 그린 것은 설계안(A안…), 주변 필지 레이어에 그린 것은 '학생이 더한 건물'로 넣고 그 필지의 자료 건물은 모두 뺌
// 좌표·단위·지구 기준점은 ⑩ 렌더링 모델과 같음(대지 중심 = 원점, 미터, 높이 0 = 대지 중심 지면) → 다시 올리면 옮기지 않고 제자리.
// 파일 안 문서 문자열 'site-agent:starter'에 어느 레이어가 어느 필지인지 적어, 올릴 때 앱이 알아봄.

import { ownGroundZ } from './samplers'
import type { RhinoModule } from 'rhino3dm'
import { densify, triangulate, type Poly, type SiteModel, type XY } from './siteModel'
import { free, loadRhino, setSiteOrigin, write3dm } from './to3dm'

export const STARTER_KEY = 'site-agent:starter'
/** 참고 둘레 (m) */
export const STARTER_MARGIN = 50

/** 앱이 넣은 바닥·참고 레이어의 맨 윗 레이어 — 올릴 때 매스로 읽지 않음 */
export const FLOOR_ROOT = '필지 바닥 (잠김)'
export const REF_ROOT = '참고 (잠김)'
export const DESIGN_LAYER = '설계 매스 — 내 대지 (여기에 모델링)'

/** 파일에 적어 두는 것 (올릴 때 읽음) */
export interface StarterInfo {
  v: 1
  /** 내 대지 매스 레이어 경로 */
  design: string
  /** 주변 필지: 레이어 경로마다 필지 */
  parcels: { pnu: string; jibun: string; layer: string }[]
  /** 매스로 읽지 않을 레이어(경로가 이것으로 시작) */
  ref: string[]
}

export interface StarterFloor {
  /** 'site' = 내 대지, 아니면 필지 번호 */
  key: string
  label: string
  polys: Poly[]
  /** 평평한 판 높이 (대지 중심 지면 = 0, m) = 필지 둘레 땅 높이의 가운뎃값 */
  z: number
  /** 필지 안팎 땅의 가장 낮은·높은 곳 (높낮이 차 알림) */
  zMin: number
  zMax: number
  /** 모델링할 레이어 이름 */
  layer: string
}

export interface StarterPlan {
  floors: StarterFloor[]
  /** 범위 [minX, minY, maxX, maxY] (필지 + 참고 둘레) */
  box: [number, number, number, number]
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  const n = s.length
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0
}

/** 라이노 레이어 이름에 못 쓰는 글자를 빼고 */
export const layerSafe = (s: string) => s.replace(/[:;\\/"[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()

/** 주변 필지 레이어 이름 ('주변 변경'으로 시작 — 올릴 때 주변 건물로 먼저 골라 둠) */
export const neighborLayer = (jibun: string) => `주변 변경 ${layerSafe(jibun) || '필지'} (여기에 모델링)`

/** 한 필지의 바닥 높이: 둘레 2m마다 땅 높이의 가운뎃값, 안쪽 점까지 넣어 높낮이 차 */
export function floorHeight(polys: Poly[], zAt: (x: number, y: number) => number): { z: number; zMin: number; zMax: number } {
  const edge: number[] = []
  const all: number[] = []
  for (const p of polys) {
    for (const [x, y] of densify(p.outer, 2, true)) {
      const z = zAt(x, y)
      edge.push(z)
      all.push(z)
    }
    for (const [x, y] of triangulate(p, 6).pts) all.push(zAt(x, y))
  }
  const z = Math.round(median(edge) * 100) / 100
  return { z, zMin: all.length ? Math.min(...all) : z, zMax: all.length ? Math.max(...all) : z }
}

/**
 * 고른 필지 → 바닥 (모형 좌표). 내 대지는 늘 넣음(대지 경계 그대로), pnus는 주변 필지 — 대지에 든 필지·모형 밖 필지는 뺌
 */
export function starterPlan(m: SiteModel, pnus: string[]): StarterPlan {
  const floors: StarterFloor[] = []
  if (m.site.length) floors.push({ key: 'site', label: '내 대지', polys: m.site, ...floorHeight(m.site, ownGroundZ(m.samp.ground, m.zAt)), layer: DESIGN_LAYER })
  const used = new Set<string>()
  for (const pnu of pnus) {
    const p = m.parcels.find((q) => q.pnu === pnu && !q.onSite)
    // 가운데가 대지 안인 필지(직접 그린 대지)는 내 대지 바닥에 이미 들어감
    if (!p || used.has(pnu) || insidePolys(polyCenter(p.polys), m.site)) continue
    used.add(pnu)
    let layer = neighborLayer(p.jibun)
    // 지번이 같은 필지가 둘이면 (다른 동) 번호 끝자리로 나눔
    if (floors.some((f) => f.layer === layer)) layer = layer.replace(' (여기에', ` ${pnu.slice(-8)} (여기에`)
    floors.push({ key: pnu, label: p.jibun || pnu, polys: p.polys, ...floorHeight(p.polys, m.zAt), layer })
  }
  let box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const f of floors)
    for (const p of f.polys)
      for (const [x, y] of p.outer) box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]
  if (!Number.isFinite(box[0])) box = [0, 0, 0, 0]
  box = [box[0] - STARTER_MARGIN, box[1] - STARTER_MARGIN, box[2] + STARTER_MARGIN, box[3] + STARTER_MARGIN]
  return { floors, box }
}

function insideRing([x, y]: XY, r: XY[]): boolean {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]
    const [xj, yj] = r[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}
export const insidePolys = (pt: XY, polys: Poly[]) => polys.some((p) => insideRing(pt, p.outer) && !p.holes.some((h) => insideRing(pt, h)))

function polyCenter(ps: Poly[]): XY {
  let sx = 0
  let sy = 0
  let n = 0
  for (const p of ps)
    for (const [x, y] of p.outer) {
      sx += x
      sy += y
      n++
    }
  return n ? [sx / n, sy / n] : [0, 0]
}

/** 필지 바닥 파일 쓰기 */
export async function starterTo3dm(m: SiteModel, plan: StarterPlan, meta: { title: string }): Promise<Uint8Array> {
  const rhino: RhinoModule = await loadRhino()
  const doc = new rhino.File3dm()
  try {
    setSiteOrigin(rhino, doc, m.origin)

    // ── 레이어
    const layerIdx = new Map<string, number>()
    const addLayer = (path: string, color: [number, number, number], o: { locked?: boolean; hidden?: boolean; parent?: string } = {}) => {
      const L = new rhino.Layer()
      L.name = o.parent ? path.slice(o.parent.length + 2) : path
      L.color = { r: color[0], g: color[1], b: color[2], a: 255 }
      if (o.locked) L.locked = true
      if (o.hidden) L.visible = false
      if (o.parent) {
        const pi = layerIdx.get(o.parent)!
        const parent = doc.layers().get(pi)
        L.parentLayerId = parent.id
        free(parent)
      }
      const i = doc.layers().add(L)
      free(L)
      layerIdx.set(path, i)
      return i
    }
    // 모델링할 레이어를 맨 위에 (라이노 레이어 창에서 먼저 보이게)
    for (const f of plan.floors) addLayer(f.layer, f.key === 'site' ? [214, 40, 40] : [230, 120, 20])
    addLayer(FLOOR_ROOT, [90, 90, 90], { locked: true })
    const floorFlat = (f: StarterFloor) => `${FLOOR_ROOT}::${layerSafe(f.label)} 바닥 평평 (높이 ${f.z.toFixed(2)}m)`
    const floorDrape = (f: StarterFloor) => `${FLOOR_ROOT}::${layerSafe(f.label)} 바닥 땅 모양`
    for (const f of plan.floors) {
      if (!layerIdx.has(floorFlat(f))) addLayer(floorFlat(f), f.key === 'site' ? [214, 40, 40] : [230, 120, 20], { locked: true, parent: FLOOR_ROOT })
      if (!layerIdx.has(floorDrape(f))) addLayer(floorDrape(f), [150, 120, 90], { locked: true, parent: FLOOR_ROOT })
    }
    addLayer(REF_ROOT, [120, 120, 120], { locked: true })
    const REF_BLD = `${REF_ROOT}::둘레 건물 (자료)`
    const REF_OLD = `${REF_ROOT}::바뀔 옛 건물·대지 안 기존 건물 (켜서 참고)`
    const REF_GROUND = `${REF_ROOT}::땅 (둘레 ${STARTER_MARGIN}m)`
    addLayer(REF_BLD, [170, 170, 170], { locked: true, parent: REF_ROOT })
    addLayer(REF_OLD, [200, 160, 160], { locked: true, hidden: true, parent: REF_ROOT })
    addLayer(REF_GROUND, [150, 140, 120], { locked: true, parent: REF_ROOT })

    const objs = doc.objects()
    const attrs = (layer: string, name = '', user: Record<string, string> = {}) => {
      const at = new rhino.ObjectAttributes()
      at.layerIndex = layerIdx.get(layer) ?? 0
      if (name) at.name = name
      for (const [k, v] of Object.entries(user)) at.setUserString(k, v)
      return at
    }
    type MB = { mesh: InstanceType<typeof rhino.Mesh>; vs: ReturnType<InstanceType<typeof rhino.Mesh>['vertices']>; fs: ReturnType<InstanceType<typeof rhino.Mesh>['faces']> }
    const newMesh = (): MB => {
      const mesh = new rhino.Mesh()
      return { mesh, vs: mesh.vertices(), fs: mesh.faces() }
    }
    const addMesh = (mb: MB, layer: string, name: string, user: Record<string, string> = {}) => {
      if (!mb.fs.count) {
        free(mb.mesh)
        return
      }
      mb.mesh.normals().computeNormals()
      mb.mesh.compact()
      const at = attrs(layer, name, user)
      objs.addMesh(mb.mesh, at)
      free(mb.mesh)
      free(at)
    }
    const addCurve = (pts: number[][], layer: string, name: string) => {
      const c = new rhino.PolylineCurve([...pts, pts[0]])
      const at = attrs(layer, name)
      objs.addCurve(c, at)
      free(c)
      free(at)
    }
    /** 면을 삼각형으로 (높이 함수) */
    const addFace = (mb: MB, p: Poly, maxEdge: number, z: (x: number, y: number) => number) => {
      const { pts, tris } = triangulate(p, maxEdge)
      const base = mb.vs.count
      for (const [x, y] of pts) mb.vs.add(x, y, z(x, y))
      for (let i = 0; i < tris.length; i += 3) mb.fs.addTriFace(base + tris[i], base + tris[i + 1], base + tris[i + 2])
    }

    // ── 바닥: 필지마다 평평한 판 + 둘레 선, 땅 모양 메시 + 둘레 선
    const drapeEdge = Math.min(4, Math.max(2, m.terrain?.cell ?? 4))
    for (const f of plan.floors) {
      const user = { 필지: f.label, '바닥 높이(m)': f.z.toFixed(2), '땅 높낮이 차(m)': (f.zMax - f.zMin).toFixed(2), ...(f.key !== 'site' ? { pnu: f.key } : {}) }
      const flat = newMesh()
      for (const p of f.polys) addFace(flat, p, 1e9, () => f.z)
      addMesh(flat, floorFlat(f), `${f.label} 바닥 (평평)`, user)
      for (const p of f.polys) for (const r of [p.outer, ...p.holes]) addCurve(r.map(([x, y]) => [x, y, f.z]), floorFlat(f), `${f.label} 경계`)
      const zOf = f.key === 'site' ? ownGroundZ(m.samp.ground, m.zAt) : m.zAt
      const drape = newMesh()
      for (const p of f.polys) addFace(drape, p, drapeEdge, zOf)
      addMesh(drape, floorDrape(f), `${f.label} 바닥 (땅 모양)`, user)
      for (const p of f.polys) for (const r of [p.outer, ...p.holes]) addCurve(densify(r, 2, true).map(([x, y]) => [x, y, zOf(x, y)]), floorDrape(f), `${f.label} 경계 (땅 위)`)
      const [cx, cy] = polyCenter(f.polys)
      const dot = attrs(floorFlat(f))
      objs.addTextDot(`${f.label} · 바닥 ${f.z.toFixed(1)}m`, [cx, cy, f.z], dot)
      free(dot)
    }

    // ── 참고 건물: 범위 안, 고른 주변 필지·대지 안 건물은 '바뀔 옛 건물' (꺼 둠)
    const [x0, y0, x1, y1] = plan.box
    const inBox = (ps: Poly[]) => ps.some((p) => p.outer.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1))
    const neighbors = plan.floors.filter((f) => f.key !== 'site')
    for (const b of m.buildings) {
      if (!inBox(b.parts)) continue
      const c = polyCenter(b.parts)
      const old = b.onSite || neighbors.some((f) => insidePolys(c, f.polys))
      const top = b.top ?? b.base + 0.2
      const mb = newMesh()
      for (const p of b.parts) {
        // 벽
        for (const r of [p.outer, ...p.holes]) {
          const base = mb.vs.count
          for (const [x, y] of r) {
            mb.vs.add(x, y, b.base)
            mb.vs.add(x, y, top)
          }
          const n = r.length
          for (let i = 0; i < n; i++) {
            const j = (i + 1) % n
            mb.fs.addQuadFace(base + 2 * i, base + 2 * j, base + 2 * j + 1, base + 2 * i + 1)
          }
        }
        addFace(mb, p, 1e9, () => top)
      }
      addMesh(mb, old ? REF_OLD : REF_BLD, b.name || '건물', { 층수: b.floors ? String(b.floors) : '모름', '높이(m)': b.top === null ? '모름' : (b.top - b.base).toFixed(1) })
    }

    // ── 참고 땅: 범위 안 지형 칸
    const t = m.terrain
    if (t) {
      const c0 = Math.max(0, Math.floor((x0 - t.x0) / t.cell))
      const c1 = Math.min(t.cols - 1, Math.ceil((x1 - t.x0) / t.cell))
      const r0 = Math.max(0, Math.floor((t.y0 - y1) / t.cell))
      const r1 = Math.min(t.rows - 1, Math.ceil((t.y0 - y0) / t.cell))
      const mb = newMesh()
      const id = new Map<number, number>()
      const vid = (r: number, c: number) => {
        const k = r * t.cols + c
        const z = t.z[k]
        if (Number.isNaN(z)) return -1
        let i = id.get(k)
        if (i === undefined) {
          i = mb.vs.add(t.x0 + c * t.cell, t.y0 - r * t.cell, z)
          id.set(k, i)
        }
        return i
      }
      for (let r = r0; r < r1; r++)
        for (let c = c0; c < c1; c++) {
          const a = vid(r, c)
          const b = vid(r, c + 1)
          const d = vid(r + 1, c + 1)
          const e = vid(r + 1, c)
          if (a < 0 || b < 0 || d < 0 || e < 0) continue
          mb.fs.addQuadFace(e, d, b, a)
        }
      addMesh(mb, REF_GROUND, '땅')
    }

    // ── 앱이 다시 읽을 표 + 사람이 볼 설명
    const info: StarterInfo = {
      v: 1,
      design: DESIGN_LAYER,
      parcels: neighbors.map((f) => ({ pnu: f.key, jibun: f.label, layer: f.layer })),
      ref: [FLOOR_ROOT, REF_ROOT],
    }
    const strings = doc.strings()
    strings.set(STARTER_KEY, JSON.stringify(info))
    strings.set('설명', `${meta.title} 필지 바닥 파일 — '여기에 모델링' 레이어에 그려 저장한 뒤 ⑩ 3D 모형 설계안 칸에 올리세요. 대지 중심 = 원점(m, 위쪽 = 북), 높이 0 = 대지 중심 지면.`)
    strings.set('바닥', plan.floors.map((f) => `${f.label}: 평평한 판 ${f.z.toFixed(2)}m (필지 둘레 땅 높이의 가운뎃값), 땅 높낮이 ${f.zMin.toFixed(1)}~${f.zMax.toFixed(1)}m`).join(' / '))
    return write3dm(doc)
  } finally {
    free(doc)
  }
}

/** 올린 파일의 문서 문자열에서 필지 바닥 파일 표 읽기 (아니면 null) */
export function parseStarter(strings: Record<string, string> | undefined): StarterInfo | null {
  const raw = strings?.[STARTER_KEY]
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as StarterInfo
    if (v?.v !== 1 || typeof v.design !== 'string' || !Array.isArray(v.parcels)) return null
    return { v: 1, design: v.design, parcels: v.parcels.filter((p) => p && typeof p.pnu === 'string' && typeof p.layer === 'string'), ref: Array.isArray(v.ref) ? v.ref.filter((r) => typeof r === 'string') : [] }
  } catch {
    return null
  }
}

/**
 * 표가 없을 때(라이노가 문서 문자열을 지웠거나 오래된 판): 레이어 이름으로 바닥·참고 레이어만 알아봄 — 주변 필지 번호는 몰라
 * 옛 건물을 빼지 못하고 '주변 변경' 레이어로 더하기만 함
 */
export function starterFromLayers(paths: string[]): StarterInfo | null {
  const roots = [FLOOR_ROOT, REF_ROOT].filter((r) => paths.some((p) => p === r || p.startsWith(`${r}::`)))
  return roots.length ? { v: 1, design: DESIGN_LAYER, parcels: [], ref: roots } : null
}

/** 앱이 넣은 바닥·참고 레이어인지 */
export const isStarterRef = (info: StarterInfo | null, path: string) => !!info && info.ref.some((r) => path === r || path.startsWith(`${r}::`))

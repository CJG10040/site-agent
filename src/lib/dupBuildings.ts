// GIS건물통합정보(LT_C_BLDGINFO)에 같은 건물이 두 번 든 것 거르기 (2027-01-02).
// 이 자료에는 건축물대장이 붙은 도형과, 도로명주소 건물을 옮겨 온 듯 층수만 있는 도형이 함께 들어 있다.
// 둘은 같은 건물을 조금 다르게 그린 것이라 겹친다 — 광주 네 곳에서 건물 열에 하나~셋꼴. 건물 수·면적·층수 통계가 부풀고 모형이 겹친다.
// 규칙: 대장이 붙은 도형을 먼저 받고, 나머지는 큰 것부터 — 이미 받은 도형들이 60% 넘게 덮으면 같은 건물로 보고 뺀다.
//  - 대장이 서로 다른 두 건물은 겹쳐도 둘 다 둔다 (같은 대장이 두 번 든 것만 하나로).
//  - 지하상가·지하철역처럼 지하만 있는 시설은 그 위 건물과 견주지 않음 (서로 다른 건물).
//  - 남긴 도형에 층수가 없거나 엉뚱한 대장이 붙었으면 뺀 도형의 층수를 물려준다.

import type { Geometry, Position } from 'geojson'
import { WRONG_REG_RATIO } from './heightRule'
import { isUnderground } from './underground'

/** 겹친 도형의 층수를 물려받은 표시 — 엉뚱한 대장이라도 이 층수는 믿음 */
export const TWIN_FLOORS = '_twin_floors'
/** 이만큼 덮이면 같은 건물 */
export const DUP_COVER = 0.6

interface BldFeat {
  geometry: Geometry | null
  properties: Record<string, unknown> | null
}

export interface DupResult<F> {
  /** 겹친 것을 뺀 건물 (원래 순서) */
  keep: F[]
  /** 뺀 수 */
  dropped: number
  /** 뺀 도형 */
  gone: F[]
}

const numOf = (v: unknown) => {
  const n = Number(String(v ?? '').trim())
  return Number.isFinite(n) ? n : 0
}
const txt = (v: unknown) => String(v ?? '').trim()

type Ring = [number, number][]
interface Shape {
  i: number
  polys: Ring[][]
  box: [number, number, number, number]
  area: number
  reg: string
  /** 지하만 있는 시설 */
  under: boolean
}

function inPolys(x: number, y: number, polys: Ring[][]): boolean {
  for (const rings of polys) {
    let inside = false
    for (const r of rings)
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i]
        const [xj, yj] = r[j]
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
      }
    if (inside) return true
  }
  return false
}

const ringArea = (r: Ring) => {
  let s = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return Math.abs(s / 2)
}

/** 도형 안에 고르게 찍은 점 (8×8 안팎) */
function samples(s: Shape): [number, number][] {
  const [x0, y0, x1, y1] = s.box
  const step = Math.max(0.3, Math.sqrt(s.area / 64))
  const out: [number, number][] = []
  for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) if (inPolys(x, y, s.polys)) out.push([x, y])
  return out
}

/** 건축물대장이 붙었는지 — 붙었으면 그 대장을 가리키는 글 */
function regOf(p: Record<string, unknown>): string {
  const arch = numOf(p.archarea)
  const use = txt(p.usability)
  const day = txt(p.useapr_day)
  return arch > 0 || use || day ? [arch, use, day, txt(p.totalarea), txt(p.dong_nm)].join('|') : ''
}

const CELL = 50

/** 받은 도형들이 어떤 도형을 얼마나 덮는지 재는 표 */
export class CoverIndex {
  private readonly cells = new Map<string, Shape[]>()
  private readonly kx: number
  constructor(
    private readonly lon0: number,
    private readonly lat0: number,
  ) {
    this.kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
  }

  /** 경위도 도형 → 미터 도형 (면이 아니거나 1㎡가 안 되면 null) */
  shape(g: Geometry | null, i = 0, reg = '', under = false): Shape | null {
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return null
    const src = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as Position[][][]
    const polys = src.map((p) => p.map((r) => r.map((c) => [(c[0] - this.lon0) * this.kx, (c[1] - this.lat0) * 110574] as [number, number])))
    const box: Shape['box'] = [Infinity, Infinity, -Infinity, -Infinity]
    let area = 0
    for (const p of polys) {
      if (!p.length) continue
      area += ringArea(p[0]) - p.slice(1).reduce((s, r) => s + ringArea(r), 0)
      for (const [x, y] of p[0]) {
        box[0] = Math.min(box[0], x)
        box[1] = Math.min(box[1], y)
        box[2] = Math.max(box[2], x)
        box[3] = Math.max(box[3], y)
      }
    }
    return area > 1 ? { i, polys, box, area, reg, under } : null
  }

  private eachCell(b: Shape['box'], fn: (k: string) => void) {
    for (let i = Math.floor(b[0] / CELL); i <= Math.floor(b[2] / CELL); i++) for (let j = Math.floor(b[1] / CELL); j <= Math.floor(b[3] / CELL); j++) fn(`${i}:${j}`)
  }

  add(s: Shape) {
    this.eachCell(s.box, (k) => {
      const l = this.cells.get(k)
      if (l) l.push(s)
      else this.cells.set(k, [s])
    })
  }

  /** 덮인 몫(0~1)과 가장 많이 덮은 도형. 대장이 붙은 도형은 같은 대장끼리, 지하 시설은 지하 시설끼리만 견줌 */
  cover(s: Shape): { share: number; host: Shape | null; hostShare: number } {
    const near = new Set<Shape>()
    this.eachCell(s.box, (k) => {
      for (const t of this.cells.get(k) ?? []) if (t.box[0] < s.box[2] && t.box[2] > s.box[0] && t.box[1] < s.box[3] && t.box[3] > s.box[1] && s.under === t.under && (!s.reg || s.reg === t.reg)) near.add(t)
    })
    if (!near.size) return { share: 0, host: null, hostShare: 0 }
    const pts = samples(s)
    const by = new Map<Shape, number>()
    let n = 0
    for (const [x, y] of pts) {
      let any = false
      for (const t of near)
        if (inPolys(x, y, t.polys)) {
          any = true
          by.set(t, (by.get(t) ?? 0) + 1)
        }
      if (any) n++
    }
    if (!n) return { share: 0, host: null, hostShare: 0 }
    const [host, m] = [...by].sort((a, b) => b[1] - a[1])[0]
    return { share: n / pts.length, host, hostShare: m / pts.length }
  }
}

/** 건물 자료의 첫 점을 원점으로 (거리만 재므로 어디든 됨) */
export function coverIndexFor(features: { geometry: Geometry | null }[]): CoverIndex {
  const g = features.find((f) => f.geometry && /Polygon/.test(f.geometry.type))?.geometry as { coordinates: unknown[] } | undefined
  const o = (g?.coordinates.flat(3) ?? []) as number[]
  return new CoverIndex(Number(o[0]) || 127, Number(o[1]) || 35)
}

const memo = new WeakMap<object, DupResult<unknown>>()

/** 겹친 도형을 뺀 건물. 같은 배열이면 한 번만 계산. 층수를 물려받은 건물만 새 물건, 나머지는 받은 물건 그대로 */
export function dedupeBuildings<F extends BldFeat>(features: F[]): DupResult<F> {
  const hit = memo.get(features)
  if (hit) return hit as DupResult<F>
  const index = coverIndexFor(features)
  const shapes = features.flatMap((f, i) => {
    const p = f.properties ?? {}
    return index.shape(f.geometry, i, regOf(p), isUnderground(numOf(p.grnd_flr), txt(p.bld_nm), numOf(p.ugrnd_flr), numOf(p.archarea))) ?? []
  })
  shapes.sort((a, b) => Number(!!b.reg) - Number(!!a.reg) || b.area - a.area || a.i - b.i)
  const drop = new Set<number>()
  /** 남긴 건물 번호 → 뺀 도형의 층수 (가장 넓게 덮은 것) */
  const heir = new Map<number, { floors: number; area: number; foot: number }>()
  for (const s of shapes) {
    const c = index.cover(s)
    if (c.share < DUP_COVER || !c.host) {
      index.add(s)
      continue
    }
    drop.add(s.i)
    const floors = numOf(features[s.i].properties?.grnd_flr)
    const on = c.hostShare * s.area
    // 남긴 도형의 반 넘게를 덮을 때만 층수를 물려줌 (작은 부속 조각의 층수를 큰 건물에 씌우지 않게)
    if (floors > 0 && on >= c.host.area / 2 && on > (heir.get(c.host.i)?.area ?? 0)) heir.set(c.host.i, { floors, area: on, foot: c.host.area })
  }
  const keep = features.flatMap((f, i) => {
    if (drop.has(i)) return []
    const h = heir.get(i)
    if (!h) return [f]
    const p = f.properties ?? {}
    const arch = numOf(p.archarea)
    const wrong = arch > 0 && h.foot > 30 && arch < h.foot * WRONG_REG_RATIO
    if (numOf(p.grnd_flr) > 0 && !wrong) return [f]
    return [{ ...f, properties: { ...p, grnd_flr: String(h.floors), ...(wrong ? { height: '0', [TWIN_FLOORS]: true } : {}) } }]
  })
  const out: DupResult<F> = { keep: drop.size ? keep : features, dropped: drop.size, gone: features.filter((_, i) => drop.has(i)) }
  memo.set(features, out)
  return out
}

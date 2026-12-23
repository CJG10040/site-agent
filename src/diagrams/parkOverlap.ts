// 겹친 공원·녹지를 하나로 (2026-12-23 사용자: "근린공원 레이어가 여러 겹, 확실한 값 하나만 두고 없애도 돼 — 옛날 데이터도 가져오는 것 같다").
// 브이월드의 용도구역 공원(LT_C_UQ162)과 도시계획시설 공간시설(LT_C_UPISUQ153)은 같은 공원을 저마다 담고, UQ162에는 나누기 전 옛 큰 경계('공원')도 남아 있음
// — 광주 한 곳에서 73개가 최대 7겹(넓이 합이 실제의 2.5배). 믿을 만한 것부터 놓고, 이미 놓인 것과 절반 넘게 겹치면 빼고, 덜 겹치면 겹친 데만 잘라 냄.

import { area, bbox, difference, feature, featureCollection, intersect, union } from '@turf/turf'
import type { Feature, MultiPolygon, Polygon } from 'geojson'
import type { Areal } from '../lib/geo'

export interface ParkSource {
  geom: Areal
  name: string
  props: Record<string, unknown>
}

type F = Feature<Polygon | MultiPolygon>

/** 이만큼 덮였으면 같은 자리로 봄 */
const SAME = 0.5
/** 잘라 내고 남은 조각이 이보다 작거나(㎡) 가늘면(넓이 ÷ 둘레 상자 긴 변, m) 경계가 어긋난 부스러기 */
const CRUMB = 60
const THIN = 3

/** 종류가 분명하지 않은 이름: '공원' · '기타 공원시설' 등 */
const vague = (name: string) => !name || /^(도시)?(공원|녹지|광장)(·녹지)?(시설)?$/.test(name.replace(/\s/g, '')) || /^기타/.test(name)

/** 고시 날짜 (YYYYMMDD 숫자, 모르면 0): 도시계획시설은 고시·현황 번호에 날짜가 들어 있고, 용도구역은 고시 연도 */
export function parkDate(p: Record<string, unknown>): number {
  for (const k of ['ntfc_sn', 'present_sn']) {
    const m = /(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])/.exec(String(p[k] ?? ''))
    if (m) return Number(m[0])
  }
  const y = /^(?:19|20)\d{2}/.exec(String(p.dyear ?? ''))
  return y ? Number(y[0]) * 10000 : 0
}

const box = (g: Areal) => bbox(feature(g)) as [number, number, number, number]
const hit = (a: number[], b: number[]) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

/** 면 조각들 가운데 부스러기가 아닌 것 */
function solid(g: Polygon | MultiPolygon): Areal | null {
  const parts = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).filter((c) => {
    const f: Polygon = { type: 'Polygon', coordinates: c }
    const a = area(f)
    const [w, s, e, n] = box(f)
    const long = Math.max((e - w) * 111_000 * Math.cos((s * Math.PI) / 180), (n - s) * 111_000)
    return a >= CRUMB && a / Math.max(1, long) >= THIN
  })
  return !parts.length ? null : parts.length === 1 ? { type: 'Polygon', coordinates: parts[0] } : { type: 'MultiPolygon', coordinates: parts }
}

/** 겹치지 않는 공원 목록과, 겹쳐서 뺀 것. 순서는 자료 순서대로 */
export function singleParks<T extends ParkSource>(list: T[]): { kept: T[]; dropped: T[] } {
  const items = list.map((t, i) => ({ t, i, b: box(t.geom), a: area(feature(t.geom)), vague: vague(t.name), date: parkDate(t.props) }))
  // 믿을 만한 것부터: 종류가 분명한 이름 → 새 고시 → 넓은 것
  const order = [...items].sort((p, q) => Number(p.vague) - Number(q.vague) || q.date - p.date || q.a - p.a || p.i - q.i)
  const put: { i: number; b: number[]; f: F; t: T }[] = []
  const dropped: T[] = []
  for (const c of order) {
    const near = put.filter((k) => hit(k.b, c.b))
    let t = c.t
    if (near.length && c.a > 0) {
      try {
        const over = near.length > 1 ? (union(featureCollection(near.map((k) => k.f))) as F | null) : near[0].f
        const me = feature(c.t.geom) as F
        const both = over && intersect(featureCollection([me, over]))
        const share = both ? area(both) / c.a : 0
        if (share >= SAME) {
          dropped.push(c.t)
          continue
        }
        if (both && area(both) > 1) {
          const left = difference(featureCollection([me, over!]))
          const rest = left && solid(left.geometry)
          if (!rest) {
            dropped.push(c.t)
            continue
          }
          t = { ...c.t, geom: rest }
        }
      } catch {
        // 도형이 꼬여 계산이 안 되면 그대로 둠
      }
    }
    put.push({ i: c.i, b: box(t.geom), f: feature(t.geom) as F, t })
  }
  return { kept: put.sort((p, q) => p.i - q.i).map((k) => k.t), dropped }
}

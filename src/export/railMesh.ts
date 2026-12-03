// 철도 모양 (2026-12-03 사용자 결정): 선로마다 사다리꼴 자갈 둑(밑 폭 5m·높이 0.5m 어림, 역 구내는 이웃 선로와 한 판) + 레일 두 줄(표준궤 1.435m) + 침목(켜고 끔),
// 승강장은 판(밑은 땅까지), 지붕은 얇은 판(기둥은 뺌). 라이노(.3dm)와 3D 미리보기가 같은 삼각형을 쓴다 — 삼각형마다 (x, y, z) × 3.

import { RAIL_GAUGE, RAIL_HEAD, RAIL_NB_FULL, RAIL_NB_MAX, triangulate, type ModelRail, type Poly, type XY } from './siteModel'
import { ribbon } from './streetDetail'
import type { ModelDims } from './modelDims'

const quad = (out: number[], a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d)

/** 레일 머리 폭 (m) */
const HEAD_W = 0.07
/** 자갈 둑 밑을 땅속으로 (비탈에서 뜨지 않게) */
const SINK = 0.15

/** 선로 하나 → 자갈 둑·레일 삼각형
 *  역 구내 (2026-12-03 사용자 지적: 둑이 선로마다 겹쳐 울퉁불퉁): 나란한 이웃 선로(siteModel railNeighbors)가 있는 쪽은 비탈 대신
 *  두 선로 가운데까지 평평하게(두 선로 높이의 평균) 이어, 이웃 선로의 둑과 한 판으로 만남. 비탈 밑은 고르기 전 땅이 더 낮으면 그 땅까지.
 *  2026-12-04 (구멍·계단): 이웃이 5m 넘게 벌어지면 8m까지 차츰 보통 비탈로 바꿈 — 그 사이 비탈 밑이 땅에서 뜨면 땅까지 세운 벽으로 막음. */
export function railTris(r: ModelRail, dm: Pick<ModelDims, 'railBedW' | 'railBedH'>): { bed: number[]; steel: number[] } {
  const bed: number[] = []
  const steel: number[] = []
  const pts = r.pts
  const n = pts.length
  if (n < 2) return { bed, steel }
  const H = dm.railBedH
  // 점마다 밑 폭(철교 위는 좁음) — 윗면 폭: 비탈 1:1.5, 레일 바깥으로 적어도 40cm (밑 폭보다 넓지 않게)
  const bws = r.bw ?? pts.map(() => dm.railBedW)
  const one = ribbon(pts, 2)
  const z = r.z
  /** 비탈 밑 높이: 철교 위는 상판 위 그대로, 땅 위는 땅속으로 조금 (고르기 전 땅이 더 낮으면 거기까지) */
  const zFoot = (i: number) => (r.onDeck?.[i] ? z[i] : Math.min(z[i], r.zg?.[i] ?? z[i]) - SINK)
  type Side = { top: XY[]; topZ: number[]; bot: XY[]; botZ: number[]; flat: boolean[] }
  const lerp = (a: number, b: number, w: number) => a + (b - a) * w
  const side = (left: boolean): Side => {
    const nb = left ? r.nbL : r.nbR
    const nz = left ? r.nbZL : r.nbZR
    const edge = left ? one.left : one.right
    const out: Side = { top: [], topZ: [], bot: [], botZ: [], flat: [] }
    for (let i = 0; i < n; i++) {
      const p = pts[i]
      const nx = edge[i][0] - p[0]
      const ny = edge[i][1] - p[1]
      const at = (off: number): XY => [p[0] + nx * off, p[1] + ny * off]
      const B = bws[i] / 2
      const T = Math.min(B, Math.max(RAIL_GAUGE / 2 + HEAD_W + 0.4, B - H * 1.5))
      const d = nb?.[i] ?? 0
      if (d && d / 2 <= T) {
        // 아주 가까운 이웃(갈라지는 곳)은 그쪽 둑이 덮으므로 비탈을 뺌
        out.top.push(at(T))
        out.topZ.push(z[i] + H)
        out.bot.push(at(T))
        out.botZ.push(z[i] + H)
        out.flat.push(true)
      } else if (d && d <= RAIL_NB_MAX) {
        // 이웃 선로와 가운데에서 만남 (조금 겹쳐 틈이 안 보이게) — 5m 넘게 벌어지면 8m까지 차츰 보통 비탈로
        const w = Math.max(0, Math.min(1, (d - RAIL_NB_FULL) / (RAIL_NB_MAX - RAIL_NB_FULL)))
        const half = d / 2 + 0.1
        const zMid = (z[i] + (nz?.[i] ?? z[i])) / 2 + H
        out.top.push(at(lerp(half, T, w)))
        out.topZ.push(lerp(zMid, z[i] + H, w))
        out.bot.push(at(lerp(half, Math.min(B, half), w)))
        out.botZ.push(lerp(zMid, zFoot(i), w))
        out.flat.push(w === 0)
      } else {
        out.top.push(at(T))
        out.topZ.push(z[i] + H)
        out.bot.push(at(B))
        out.botZ.push(zFoot(i))
        out.flat.push(false)
      }
    }
    return out
  }
  const L = side(true)
  const R = side(false)
  const C = (i: number): number[] => [pts[i][0], pts[i][1], z[i] + H]
  const v = (s: Side, k: 'top' | 'bot', i: number): number[] => [s[k][i][0], s[k][i][1], k === 'top' ? s.topZ[i] : s.botZ[i]]
  for (let i = 0; i + 1 < n; i++) {
    const j = i + 1
    // 윗면 (가운데 → 왼쪽·오른쪽 끝)
    quad(bed, v(L, 'top', i), C(i), C(j), v(L, 'top', j))
    quad(bed, C(i), v(R, 'top', i), v(R, 'top', j), C(j))
    // 비탈 (이웃과 만나는 곳은 없음)
    if (!(L.flat[i] && L.flat[j])) quad(bed, v(L, 'bot', i), v(L, 'top', i), v(L, 'top', j), v(L, 'bot', j))
    if (!(R.flat[i] && R.flat[j])) quad(bed, v(R, 'top', i), v(R, 'bot', i), v(R, 'bot', j), v(R, 'top', j))
    // 비탈 밑이 땅에서 떠 있으면(이웃과 차츰 갈라지는 곳) 땅까지 세운 벽
    const lift = (s: Side, k: number) => s.botZ[k] - zFoot(k) > 0.02
    const g = (s: Side, k: number): number[] => [s.bot[k][0], s.bot[k][1], zFoot(k)]
    if (lift(L, i) || lift(L, j)) quad(bed, g(L, i), v(L, 'bot', i), v(L, 'bot', j), g(L, j))
    if (lift(R, i) || lift(R, j)) quad(bed, v(R, 'bot', i), g(R, i), g(R, j), v(R, 'bot', j))
  }
  // 양 끝 막음 — 땅까지 내림 (이웃과 만나는 평평한 쪽도)
  for (const i of [0, n - 1]) {
    const g = zFoot(i)
    const lg = [L.bot[i][0], L.bot[i][1], g]
    const rg = [R.bot[i][0], R.bot[i][1], g]
    bed.push(...lg, ...v(L, 'top', i), ...C(i))
    bed.push(...lg, ...C(i), ...rg)
    bed.push(...rg, ...C(i), ...v(R, 'top', i))
  }
  // 레일 두 줄: 안쪽 변은 궤간, 바깥 변은 + 머리 폭
  const inner = ribbon(pts, RAIL_GAUGE)
  const outer = ribbon(pts, RAIL_GAUGE + 2 * HEAD_W)
  for (const sd of ['left', 'right'] as const) {
    const a = inner[sd]
    const b = outer[sd]
    for (let i = 0; i + 1 < n; i++) {
      const j = i + 1
      const z1 = z[i] + H
      const z2 = z[j] + H
      const h1 = z1 + RAIL_HEAD
      const h2 = z2 + RAIL_HEAD
      quad(steel, [a[i][0], a[i][1], h1], [b[i][0], b[i][1], h1], [b[j][0], b[j][1], h2], [a[j][0], a[j][1], h2])
      quad(steel, [a[i][0], a[i][1], z1], [a[i][0], a[i][1], h1], [a[j][0], a[j][1], h2], [a[j][0], a[j][1], z2])
      quad(steel, [b[i][0], b[i][1], h1], [b[i][0], b[i][1], z1], [b[j][0], b[j][1], z2], [b[j][0], b[j][1], h2])
    }
  }
  return { bed, steel }
}

/** 침목 (2026-12-03 사용자 요청: 켜고 끌 수 있게): 콘크리트 침목 길이 2.4m·폭 24cm·높이 20cm 어림, 자갈 윗면 위로 4cm 나옴.
 *  간격은 어림 치수 '침목 간격'(처음 0.6m). 레일은 자갈 윗면에 얹혀 있어 침목에 4cm 묻힘 */
export const TIE_LEN = 2.4
const TIE_W = 0.24
const TIE_UP = 0.04
const TIE_DOWN = 0.16

/** 선로 하나의 침목 개수 (항목 개수·크기 어림) */
export function railTieCount(r: ModelRail, gap: number): number {
  let len = 0
  for (let i = 0; i + 1 < r.pts.length; i++) len += Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1])
  return Math.max(0, Math.floor(len / Math.max(0.2, gap)))
}

/** 선로 하나 → 침목 삼각형 (윗면·옆면 네 개, 밑면은 자갈 속이라 뺌) */
export function railTieTris(r: ModelRail, dm: Pick<ModelDims, 'railBedH' | 'railTieGap'>): number[] {
  const out: number[] = []
  const pts = r.pts
  if (pts.length < 2) return out
  const gap = Math.max(0.2, dm.railTieGap)
  const H = dm.railBedH
  let s0 = gap / 2
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[i + 1]
    const len = Math.hypot(x2 - x1, y2 - y1)
    if (len < 1e-6) continue
    const tx = (x2 - x1) / len
    const ty = (y2 - y1) / len
    const nx = -ty
    const ny = tx
    for (let s = s0; s < len; s += gap) {
      const f = s / len
      const cx = x1 + (x2 - x1) * f
      const cy = y1 + (y2 - y1) * f
      const zc = r.z[i] + (r.z[i + 1] - r.z[i]) * f + H
      const top = zc + TIE_UP
      const bot = zc - TIE_DOWN
      const hl = TIE_LEN / 2
      const hw = TIE_W / 2
      const c = (a: number, b: number, zz: number) => [cx + nx * a + tx * b, cy + ny * a + ty * b, zz]
      const p1 = c(-hl, -hw, top)
      const p2 = c(hl, -hw, top)
      const p3 = c(hl, hw, top)
      const p4 = c(-hl, hw, top)
      const q1 = c(-hl, -hw, bot)
      const q2 = c(hl, -hw, bot)
      const q3 = c(hl, hw, bot)
      const q4 = c(-hl, hw, bot)
      quad(out, p1, p2, p3, p4)
      quad(out, q1, q2, p2, p1)
      quad(out, q2, q3, p3, p2)
      quad(out, q3, q4, p4, p3)
      quad(out, q4, q1, p1, p4)
    }
    // 다음 마디는 남은 거리만큼 이어서
    s0 = s0 + Math.ceil(Math.max(0, len - s0) / gap) * gap - len
  }
  return out
}

/** 평평한 판 (윗면·밑면·옆면) — 승강장·지붕 */
export function slabTris(p: Poly, bottom: number, top: number): number[] {
  const out: number[] = []
  const { pts, tris } = triangulate(p, 1000)
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [pts[tris[i]], pts[tris[i + 1]], pts[tris[i + 2]]]
    out.push(a[0], a[1], top, b[0], b[1], top, c[0], c[1], top)
    out.push(a[0], a[1], bottom, c[0], c[1], bottom, b[0], b[1], bottom)
  }
  for (const ring of [p.outer, ...p.holes])
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i]
      const [x2, y2] = ring[(i + 1) % ring.length]
      quad(out, [x1, y1, bottom], [x2, y2, bottom], [x2, y2, top], [x1, y1, top])
    }
  return out
}

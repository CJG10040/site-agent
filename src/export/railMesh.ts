// 철도 모양 (2026-12-03 사용자 결정): 선로마다 사다리꼴 자갈 둑(밑 폭 5m·높이 0.5m 어림) + 레일 두 줄(표준궤 1.435m, 침목은 뺌),
// 승강장은 판(밑은 땅까지), 지붕은 얇은 판(기둥은 뺌). 라이노(.3dm)와 3D 미리보기가 같은 삼각형을 쓴다 — 삼각형마다 (x, y, z) × 3.

import { RAIL_GAUGE, RAIL_HEAD, triangulate, type ModelRail, type Poly, type XY } from './siteModel'
import { ribbon } from './streetDetail'
import type { ModelDims } from './modelDims'

const quad = (out: number[], a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d)

/** 레일 머리 폭 (m) */
const HEAD_W = 0.07
/** 자갈 둑 밑을 땅속으로 (비탈에서 뜨지 않게) */
const SINK = 0.15

/** 선로 하나 → 자갈 둑·레일 삼각형 */
export function railTris(r: ModelRail, dm: Pick<ModelDims, 'railBedW' | 'railBedH'>): { bed: number[]; steel: number[] } {
  const bed: number[] = []
  const steel: number[] = []
  const pts = r.pts
  if (pts.length < 2) return { bed, steel }
  const H = dm.railBedH
  // 점마다 밑 폭(철교 위는 좁음) — 윗면 폭: 비탈 1:1.5, 레일 바깥으로 적어도 40cm (밑 폭보다 넓지 않게)
  const bws = r.bw ?? pts.map(() => dm.railBedW)
  const bot = ribbonW(pts, bws)
  const top = ribbonW(
    pts,
    bws.map((w) => Math.min(w, Math.max(RAIL_GAUGE + 2 * HEAD_W + 0.8, w - 2 * H * 1.5))),
  )
  const z = r.z
  // 철교 위는 상판 위에 얹음 (땅속으로 묻지 않음)
  const zb = (i: number) => z[i] - (r.onDeck?.[i] ? 0 : SINK)
  for (let i = 0; i + 1 < pts.length; i++) {
    const j = i + 1
    const zb1 = zb(i)
    const zb2 = zb(j)
    const zt1 = z[i] + H
    const zt2 = z[j] + H
    // 윗면
    quad(bed, [top.left[i][0], top.left[i][1], zt1], [top.right[i][0], top.right[i][1], zt1], [top.right[j][0], top.right[j][1], zt2], [top.left[j][0], top.left[j][1], zt2])
    // 비탈 (왼쪽·오른쪽)
    quad(bed, [bot.left[i][0], bot.left[i][1], zb1], [top.left[i][0], top.left[i][1], zt1], [top.left[j][0], top.left[j][1], zt2], [bot.left[j][0], bot.left[j][1], zb2])
    quad(bed, [top.right[i][0], top.right[i][1], zt1], [bot.right[i][0], bot.right[i][1], zb1], [bot.right[j][0], bot.right[j][1], zb2], [top.right[j][0], top.right[j][1], zt2])
  }
  // 양 끝 막음
  for (const i of [0, pts.length - 1]) {
    const zbi = zb(i)
    const zt = z[i] + H
    quad(bed, [bot.left[i][0], bot.left[i][1], zbi], [bot.right[i][0], bot.right[i][1], zbi], [top.right[i][0], top.right[i][1], zt], [top.left[i][0], top.left[i][1], zt])
  }
  // 레일 두 줄: 안쪽 변은 궤간, 바깥 변은 + 머리 폭
  const inner = ribbon(pts, RAIL_GAUGE)
  const outer = ribbon(pts, RAIL_GAUGE + 2 * HEAD_W)
  for (const side of ['left', 'right'] as const) {
    const a = inner[side]
    const b = outer[side]
    for (let i = 0; i + 1 < pts.length; i++) {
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

/** 선 양옆으로 점마다 다른 폭의 반씩 (streetDetail.ribbon과 같은 법선) */
function ribbonW(pts: XY[], ws: number[]): { left: XY[]; right: XY[] } {
  const one = ribbon(pts, 2)
  return {
    left: pts.map((p, i) => [p[0] + (one.left[i][0] - p[0]) * ws[i] / 2, p[1] + (one.left[i][1] - p[1]) * ws[i] / 2]),
    right: pts.map((p, i) => [p[0] + (one.right[i][0] - p[0]) * ws[i] / 2, p[1] + (one.right[i][1] - p[1]) * ws[i] / 2]),
  }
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

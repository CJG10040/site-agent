// 다리·고가 모양 (2026-11-16): 상판(윗면·밑면·옆면) + 난간(긴 변을 따라 두께 25cm 벽) + 교각(폭 방향 벽).
// 라이노(.3dm)와 3D 미리보기가 같은 삼각형을 쓴다 — 삼각형마다 꼭짓점 3개 (x, y, z) × 3.
// 평평한 데는 큰 삼각형으로 (lightMesh.ts, 2026-12-23) — 예전엔 4m·2m마다 무조건 나눠 점이 빽빽했음.

import { deckZ, type Deck } from './bridges'
import { DECK_OPTS, lightLine, lightMesh, rimOf, type LightOpts } from './lightMesh'
import { densify, type XY } from './siteModel'

export interface DeckTris {
  slab: number[]
  rail: number[]
  piers: number[]
}

const quad = (out: number[], a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d)

/** @param o 면을 나누는 잣대 (lightMesh.deckOpts — 면 품질을 따름) */
export function deckTris(d: Deck, zAt: (x: number, y: number) => number, o: LightOpts = DECK_OPTS): DeckTris {
  const slab: number[] = []
  const rail: number[] = []
  const piers: number[] = []
  const top = (x: number, y: number) => deckZ(d, x, y)
  for (const p of d.polys) {
    // 윗면·밑면
    const face = lightMesh(p, top, o)
    const { pts, zs, tris } = face
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]]
      slab.push(...pts[a], zs[a], ...pts[b], zs[b], ...pts[c], zs[c])
      if (!d.solid) slab.push(...pts[a], zs[a] - d.thick, ...pts[c], zs[c] - d.thick, ...pts[b], zs[b] - d.thick)
    }
    // 옆면: 윗면 테두리와 같은 점으로. 막힌 경사로는 땅속까지 (옹벽처럼) — 땅이 굽은 데가 드러나지 않게 4m마다
    for (const [i, j] of rimOf(face)) {
      const cut = d.solid ? densify([pts[i], pts[j]], 4, false) : [pts[i], pts[j]]
      const L = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]) || 1
      const side = cut.map(([x, y]) => {
        const t = zs[i] + ((zs[j] - zs[i]) * Math.hypot(x - pts[i][0], y - pts[i][1])) / L
        return { x, y, t, b: d.solid ? Math.min(t, zAt(x, y)) - 0.5 : t - d.thick }
      })
      for (let k = 0; k + 1 < side.length; k++) {
        const [q, r] = [side[k], side[k + 1]]
        quad(slab, [q.x, q.y, q.b], [r.x, r.y, r.b], [r.x, r.y, r.t], [q.x, q.y, q.t])
      }
    }
  }
  // 난간: buildDecks가 고른 변 (반시계 고리의 안쪽 = 왼쪽으로 25cm 두께) — 이어진 변은 한 줄로
  const T = 0.25
  for (const line of chains(d.railSegs)) {
    const p = lightLine(line, top, o)
    if (p.length < 2) continue
    /** 안쪽 선 (꺾인 데서 벌어지지 않게 양옆 변의 가운데 방향) */
    const q = p.map(([x, y, z], k): [number, number, number] => {
      const dir = (a: number, b: number): XY => {
        const [dx, dy] = [p[b][0] - p[a][0], p[b][1] - p[a][1]]
        const L = Math.hypot(dx, dy) || 1
        return [dx / L, dy / L]
      }
      const [u, v] = [k > 0 ? dir(k - 1, k) : dir(0, 1), k + 1 < p.length ? dir(k, k + 1) : dir(k - 1, k)]
      const [nx, ny] = [-(u[1] + v[1]), u[0] + v[0]]
      const N = Math.hypot(nx, ny) || 1
      const w = T / Math.max(0.5, (-u[1] * nx + u[0] * ny) / N)
      return [x + (nx / N) * w, y + (ny / N) * w, z]
    })
    const h = d.rail
    const up = ([x, y, z]: [number, number, number]) => [x, y, z + h]
    for (let k = 0; k + 1 < p.length; k++) {
      quad(rail, p[k], p[k + 1], up(p[k + 1]), up(p[k]))
      quad(rail, q[k + 1], q[k], up(q[k]), up(q[k + 1]))
      quad(rail, up(p[k]), up(p[k + 1]), up(q[k + 1]), up(q[k]))
    }
  }
  // 교각: 폭 방향 벽 (교량 폭의 3/4, 고가는 8m까지)
  for (const pr of d.piers) {
    const { c, along: u, half, th } = pr
    const v: XY = [-u[1], u[0]]
    if (d.zTop(c[0], c[1]) - d.thick - zAt(c[0], c[1]) < 0.5) continue
    const P = (a: number, b: number): XY => [c[0] + u[0] * a + v[0] * b, c[1] + u[1] * a + v[1] * b]
    const ring = [P(-th, -half), P(th, -half), P(th, half), P(-th, half)]
    // 윗변은 그 자리 상판 밑면에 맞춤 (가운데 높이로 두면 상판이 낮아지는 쪽에서 위로 뚫고 나왔음)
    const zb = Math.min(zAt(c[0], c[1]), ...ring.map((q) => zAt(q[0], q[1]))) - 0.5
    const zt = ring.map((q) => d.zTop(q[0], q[1]) - d.thick)
    for (let i = 0; i < 4; i++) {
      const [x1, y1] = ring[i]
      const [x2, y2] = ring[(i + 1) % 4]
      quad(piers, [x1, y1, zb], [x2, y2, zb], [x2, y2, zt[(i + 1) % 4]], [x1, y1, zt[i]])
    }
  }
  return { slab, rail, piers }
}

/** 끝과 끝이 닿는 변들을 한 줄로 */
function chains(segs: [XY, XY][]): XY[][] {
  const out: XY[][] = []
  for (const [a, b] of segs) {
    const last = out[out.length - 1]
    const end = last?.[last.length - 1]
    if (end && Math.hypot(end[0] - a[0], end[1] - a[1]) < 1e-6) last.push(b)
    else out.push([a, b])
  }
  return out
}

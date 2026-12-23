// 빈 대지 (2026-12-23 사용자 지적: 대지를 비웠는데 옛 담장이 남음). 옛 건물뿐 아니라 그 건물에 딸린 담장도 비움.
//   대지 안 담장은 헐 것. 경계를 따라 선 담장은 길 쪽이면 내 대지의 것이라 헐고, 이웃 쪽이면 이웃과 함께 쓰는 담이라 남김.

import { inPoly } from './bridges'
import type { Poly, XY } from './siteModel'

/** 경계를 따라 섰다고 보는 거리 (m) — 1:1,000 지도와 지적도의 어긋남 */
const EDGE = 1
/** 이보다 짧은 토막은 이웃 토막에 붙임 (m) */
const CRUMB = 1.5

/** 점에서 가장 가까운 대지 변: 거리(안쪽이 +)와 변 방향, 바깥을 보는 방향 */
export function siteDepth(site: Poly[], x: number, y: number): { d: number; u: XY; out: XY } | null {
  let best: { d: number; u: XY; out: XY } | null = null
  for (const p of site)
    for (const r of [p.outer, ...p.holes])
      r.forEach((a, i) => {
        const b = r[(i + 1) % r.length]
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
        const L = Math.hypot(dx, dy)
        if (L < 1e-6) return
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (L * L)))
        const d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t)
        if (best && d >= best.d) return
        const u: XY = [dx / L, dy / L]
        const n: XY = [-u[1], u[0]]
        const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        const inn = inPoly([mx + n[0] * 0.05, my + n[1] * 0.05], p)
        best = { d, u, out: inn ? [-n[0], -n[1]] : n }
      })
  if (!best) return null
  const { d, u, out } = best as { d: number; u: XY; out: XY }
  return { d: site.some((p) => inPoly([x, y], p)) ? d : -d, u, out }
}

/** 대지 안(경계에서 1m 넘게 들어온 곳)인지 */
export const wellInside = (site: Poly[], x: number, y: number): boolean => {
  if (!site.some((p) => inPoly([x, y], p))) return false
  const q = siteDepth(site, x, y)
  return !!q && q.d > EDGE
}

/**
 * 담장 선을 헐 토막(old)과 남길 토막으로 나눔.
 * street(x, y) = 그 자리가 길(도로·인도)인지
 */
export function splitAtSite(pts: XY[], site: Poly[], street: (x: number, y: number) => boolean): { pts: XY[]; old: boolean }[] {
  const box = site.reduce((b, p) => p.outer.reduce((c, [x, y]) => [Math.min(c[0], x), Math.min(c[1], y), Math.max(c[2], x), Math.max(c[3], y)], b), [Infinity, Infinity, -Infinity, -Infinity])
  const far = (a: XY, b: XY) => Math.max(a[0], b[0]) < box[0] - EDGE || Math.min(a[0], b[0]) > box[2] + EDGE || Math.max(a[1], b[1]) < box[1] - EDGE || Math.min(a[1], b[1]) > box[3] + EDGE
  if (!pts.some((q, i) => i && !far(pts[i - 1], q))) return [{ pts, old: false }]
  // 0.5m 토막마다 판정 (넣은 점은 끝에서 다시 뺌)
  const seq: { p: XY; own: boolean }[] = [{ p: pts[0], own: true }]
  const seg: { len: number; old: boolean }[] = []
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (L < 1e-6) continue
    const d: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
    const n = far(a, b) ? 1 : Math.ceil(L / 0.5)
    for (let k = 1; k <= n; k++) {
      const at = (t: number): XY => [a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n]
      const [x, y] = at(k - 0.5)
      const q = n === 1 && far(a, b) ? null : siteDepth(site, x, y)
      let old = false
      if (q && q.d > EDGE) old = true
      else if (q && q.d > -EDGE)
        // 경계를 따라 선 담: 바깥이 길이면 내 것 / 경계를 가로지르는 담: 안쪽만
        old = Math.abs(d[0] * q.u[0] + d[1] * q.u[1]) > 0.8 ? [1, 2.5].some((o) => street(x + q.out[0] * (q.d + o), y + q.out[1] * (q.d + o))) : q.d > 0
      seq.push({ p: at(k), own: k === n })
      seg.push({ len: L / n, old })
    }
  }
  // 이어진 토막끼리 묶고 부스러기는 이웃에 붙임
  const runs: { from: number; to: number; len: number; old: boolean }[] = []
  seg.forEach((s, i) => {
    const r = runs[runs.length - 1]
    if (r && r.old === s.old) {
      r.to = i
      r.len += s.len
    } else runs.push({ from: i, to: i, len: s.len, old: s.old })
  })
  for (;;) {
    let k = -1
    runs.forEach((r, i) => {
      if (runs.length > 1 && r.len < CRUMB && (k < 0 || r.len < runs[k].len)) k = i
    })
    if (k < 0) break
    const [a, b] = [runs[k - 1], runs[k + 1]]
    if (a && b) {
      // 양옆은 늘 같은 쪽
      a.to = b.to
      a.len += runs[k].len + b.len
      runs.splice(k, 2)
    } else if (a) {
      a.to = runs[k].to
      a.len += runs[k].len
      runs.splice(k, 1)
    } else {
      b.from = runs[k].from
      b.len += runs[k].len
      runs.splice(k, 1)
    }
  }
  if (runs.length === 1) return [{ pts, old: runs[0].old }]
  return runs.map((r) => ({ old: r.old, pts: seq.slice(r.from, r.to + 2).filter((q, i, l) => q.own || !i || i === l.length - 1).map((q) => q.p) }))
}

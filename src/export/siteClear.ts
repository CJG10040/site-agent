// 빈 대지 (2026-12-23 사용자 지적: 대지를 비웠는데 옛 담장이 남음). 옛 건물뿐 아니라 그 건물에 딸린 담장도 비움.
//   대지 안 담장은 헐 것. 경계를 따라 선 담장은 길 쪽이면 내 대지의 것이라 헐고, 이웃 쪽이면 이웃과 함께 쓰는 담이라 남김.
// 2026-12-24 사용자 '아직도 대지 안에 뭔가가 남아 있어' (유스퀘어: 터미널 안 보행로·안전지대 빗금·화단 옹벽 선) → 대지 안에는 땅만:
//   땅에 깔린 것(길·인도·보도·공원·횡단보도·차선·노면 표시)은 경계에서 꼭 맞게 자르고, 서 있는 것(나무·가로등·지주·정류장·방호 난간)은 1m 넘게 들어온 것을 빼고, 덜 들어온 것은 경계 바로 밖에.
//   남기는 것: 등고선·물·제방(땅의 모양), 필지선, 직접 심은 나무, 설계안, 대지 밖으로 이어지는 다리.

import { inPoly } from './bridges'
import { insideShare, ringDist } from './deckEnds'
import { minus } from './groundCover'
import { insetPoly, lineOutside } from './siteGround'
import type { Poly, XY } from './siteModel'
import { densifyLine } from './streetDetail'

/** 경계를 따라 섰다고 보는 거리 (m) — 1:1,000 지도와 지적도의 어긋남 */
const EDGE = 1
/** 작은 조각·선은 경계에서 이만큼 밖까지만 (m) — 경계 위의 점은 평평하게 한 바닥 높이라 벽에 늘어졌음 */
const LIP = 0.03
const wider = (site: Poly[]) => site.map((p) => insetPoly(p, -LIP))

/** 대지 안을 잘라 낸 면들. small = 화살표·줄무늬처럼 작은 조각도 남김 */
export const offSiteFaces = (polys: Poly[], site: Poly[], small = false): Poly[] => minus(polys, small ? wider(site) : site, small)

/** 대지 안을 잘라 낸 선들 */
export function offSiteLines<T extends XY[] | { pts: XY[] }>(lines: T[], site: Poly[]): T[] {
  if (!site.length) return lines
  const box = boxOf(site)
  const cut = wider(site)
  return lines.flatMap((l): T[] => {
    const pts = Array.isArray(l) ? l : l.pts
    if (!pts.some((q, i) => i && !far(box, pts[i - 1], q, 0))) return [l]
    return lineOutside(pts, cut).map((p) => (Array.isArray(l) ? p : { ...l, pts: p }) as T)
  })
}

/**
 * 통째로(넓이의 90%) 대지 안에 든 다리·고가를 뺌. 자료가 한 고가를 여러 토막으로 나눠 그리므로
 * 맞닿은(1m) 토막끼리 묶어서 봄 — 토막만 보면 대지 위를 지나가는 고가가 가운데서 끊겼음
 */
export function offSiteDecks<T extends { polys: Poly[] }>(decks: T[], site: Poly[]): T[] {
  const own = decks.map((d) => d.polys.every((p) => insideShare(p, site) >= 0.9))
  if (!own.includes(true)) return decks
  const touch = (a: Poly, b: Poly) => a.outer.some(([x, y]) => inPoly([x, y], b) || ringDist([b], x, y) < 1)
  // 밖으로 이어지는 토막에 닿은 것은 남김
  for (let more = true; more; ) {
    more = false
    decks.forEach((d, i) => {
      if (!own[i] || !decks.some((e, k) => !own[k] && d.polys.some((p) => e.polys.some((q) => touch(p, q) || touch(q, p))))) return
      own[i] = false
      more = true
    })
  }
  return decks.filter((_, i) => !own[i])
}

type Box = [number, number, number, number]
const boxOf = (site: Poly[]): Box =>
  site.reduce((b, p) => p.outer.reduce((c, [x, y]): Box => [Math.min(c[0], x), Math.min(c[1], y), Math.max(c[2], x), Math.max(c[3], y)], b), [Infinity, Infinity, -Infinity, -Infinity] as Box)
/** 토막이 대지를 둘러싼 네모에서 pad 넘게 떨어져 있는지 */
const far = (box: Box, a: XY, b: XY, pad: number) =>
  Math.max(a[0], b[0]) < box[0] - pad || Math.min(a[0], b[0]) > box[2] + pad || Math.max(a[1], b[1]) < box[1] - pad || Math.min(a[1], b[1]) > box[3] + pad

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

/** 경계 밖으로 옮길 때 띄우는 거리 (m) */
const CLEAR = 0.3

/**
 * 길가에 서 있는 것(나무·가로등·지주·정류장)의 자리. 대지 안(경계에서 1m 넘게 들어온 곳)이면 null = 비움.
 * 1m 안쪽에 걸친 것은 지도끼리 어긋난 길가 것이라 경계 바로 밖으로 — 그대로 두면 평평하게 한 대지 바닥에 내려섰음
 */
export function offSitePoint(site: Poly[], [x, y]: XY): XY | null {
  const inside = (q: XY) => site.some((p) => inPoly(q, p))
  if (!inside([x, y])) return [x, y]
  const q = siteDepth(site, x, y)
  if (!q || q.d > EDGE) return null
  const to: XY = [x + q.out[0] * (q.d + CLEAR), y + q.out[1] * (q.d + CLEAR)]
  return inside(to) ? null : to
}

/** 길가를 따라 선 것(방호 난간·이웃 담)의 선: 대지 안은 비우고, 1m 안쪽에 걸친 토막은 경계 바로 밖으로 */
export function offSiteRail(pts: XY[], site: Poly[]): XY[][] {
  if (!site.length) return [pts]
  const box = boxOf(site)
  if (!pts.some((q, i) => i && !far(box, pts[i - 1], q, 0))) return [pts]
  const at = densifyLine(pts, 1).map((q) => ({ q, to: offSitePoint(site, q) }))
  if (at.every(({ q, to }) => to && to[0] === q[0] && to[1] === q[1])) return [pts]
  const out: XY[][] = [[]]
  for (const { to } of at) {
    if (to) out[out.length - 1].push(to)
    else if (out[out.length - 1].length) out.push([])
  }
  return out.filter((l) => l.length > 1)
}

/**
 * 담장 선을 헐 토막(old)과 남길 토막으로 나눔.
 * street(x, y) = 그 자리가 길(도로·인도)인지
 */
export function splitAtSite(pts: XY[], site: Poly[], street: (x: number, y: number) => boolean): { pts: XY[]; old: boolean }[] {
  const box = boxOf(site)
  const away = (a: XY, b: XY) => far(box, a, b, EDGE)
  if (!pts.some((q, i) => i && !away(pts[i - 1], q))) return [{ pts, old: false }]
  // 0.5m 토막마다 판정 (넣은 점은 끝에서 다시 뺌)
  const seq: { p: XY; own: boolean }[] = [{ p: pts[0], own: true }]
  const seg: { len: number; old: boolean }[] = []
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (L < 1e-6) continue
    const d: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
    const n = away(a, b) ? 1 : Math.ceil(L / 0.5)
    for (let k = 1; k <= n; k++) {
      const at = (t: number): XY => [a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n]
      const [x, y] = at(k - 0.5)
      const q = n === 1 && away(a, b) ? null : siteDepth(site, x, y)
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

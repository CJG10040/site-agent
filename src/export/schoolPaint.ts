// 어린이보호구역의 붉은 포장 자리 (2026-12-23 사용자: "횡단보도·입구만").
// 지도의 '어린이보호구역(적색 포장)'은 구역 도로 전체이지만 항공사진에서 실제로 붉은 곳은 3~6%였음.
// 네 곳(쌍촌동·유촌동·양림동·농성동)을 항공사진으로 재 보면
//   횡단보도: 다가가는 쪽 차로만(우측통행 → 진행 방향의 오른쪽 절반), 정지선부터 뒤로 31.5m·31.3m·32m. 가운데가 교차로면 교차로를 건너 그 앞부터
//   좁은 길(한 차로): 폭 전체
//   구역이 시작되는 곳: 14곳 가운데 화정동 큰길 하나만 붉었음(골목 입구는 하나도 없음) → 큰길 입구만, 10m 들어간 자리('어린이보호구역' 글씨 다음)부터 양쪽 차로 모두
// 정지선은 정밀도로지도에만 있어 없으면 횡단보도 3m 앞부터.

import { alongLine, roadNet } from './roadNet'
import type { Poly, XY } from './deckLevels'
import { mainAxes, span } from './streetDetail'
import { insideOf, Segs, slim } from './walkBand'

/** 횡단보도 앞 길이, 입구에서 들어간 거리·길이, 입구를 칠하는 차도 폭 (m) */
export const PAINT = { cross: 30, entryAt: 10, entry: 10, wide: 12 }
/** 정지선을 모를 때 횡단보도에서 띄우는 거리 (m) */
const GAP = 3
/** 이보다 짧으면 칠하지 않음 (m) */
const SHORT = 6

export interface PaintRoad {
  pts: XY[]
  width: number | null
  lanes: number | null
  oneway?: boolean
}
interface Station {
  p: XY
  dir: XY
  s: number
}

const dist = (a: XY, b: XY) => Math.hypot(b[0] - a[0], b[1] - a[1])
const dot = (a: XY, b: XY) => a[0] * b[0] + a[1] * b[1]
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]
const middle = (r: XY[]): XY => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length]

const boxOf = (pts: XY[], pad = 0) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of pts) {
    b[0] = Math.min(b[0], x - pad)
    b[1] = Math.min(b[1], y - pad)
    b[2] = Math.max(b[2], x + pad)
    b[3] = Math.max(b[3], y + pad)
  }
  return b
}
const meets = (a: number[], b: number[]) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]

export function schoolPaint(src: {
  /** 지도의 구역 (도로 전체) */
  zones: Poly[]
  crosswalks: Poly[]
  roads: PaintRoad[]
  /** 정밀도로지도 정지선·중앙선 */
  stopLines?: XY[][]
  middles?: XY[][]
  walks?: Poly[]
  /** 도로 면 안인지 (구역은 담·주차장까지 넘어 그려진 곳이 있음) */
  paved?: (x: number, y: number) => boolean
  /** 고가차도 위인지 — 고가 길의 끝은 입구가 아님 */
  over?: (x: number, y: number) => boolean
  half: number
}): Poly[] {
  const { zones, half } = src
  if (!zones.length) return []
  const boxes = zones.map((z) => boxOf(z.outer, 60))
  // 곧은 길은 점이 멀리 있으므로 점이 아니라 둘레 상자로 견줌
  const near = (pts: XY[]) => boxes.some((b) => meets(b, boxOf(pts)))
  const roads = src.roads.filter((r) => r.pts.length > 1 && near(r.pts) && r.pts.slice(1).reduce((s, p, i) => s + dist(r.pts[i], p), 0) > 0.2)
  if (!roads.length) return []
  const net = roadNet(roads.map((r) => r.pts))
  const inZone = insideOf(zones)
  const onWalk = insideOf((src.walks ?? []).filter((p) => near(p.outer)))
  const mids = new Segs()
  ;(src.middles ?? []).forEach((l, i) => mids.add(l, i))
  const stops = (src.stopLines ?? []).filter((l) => l.length > 1 && near(l)).map((l) => ({ c: middle([l[0], l[l.length - 1]]), dir: [l[l.length - 1][0] - l[0][0], l[l.length - 1][1] - l[0][1]] as XY, L: dist(l[0], l[l.length - 1]) }))
  const cws = src.crosswalks.filter((c) => c.outer.length > 2 && near(c.outer)).map((c) => ({ o: c.outer, c: middle(c.outer), ax: mainAxes(c.outer) }))

  /** 점에서 n쪽으로 구역 안 차도가 이어지는 거리 */
  const reach = (p: XY, n: XY) => {
    const ok = (t: number) => {
      const [x, y] = [p[0] + n[0] * t, p[1] + n[1] * t]
      return inZone(x, y) && !onWalk(x, y) && (src.paved?.(x, y) ?? true)
    }
    if (!ok(0)) return 0
    let t = 0
    while (t < 30 && ok(t + 0.5)) t += 0.5
    let [a, b] = [t, t + 0.5]
    while (b - a > 0.05) ok((a + b) / 2) ? (a = (a + b) / 2) : (b = (a + b) / 2)
    return a
  }

  const chains = new Map<number, { st: Station[]; from: number; to: number; nodes: { s: number; w: number }[] }>()
  const chainOf = (i: number) => {
    const had = chains.get(i)
    if (had) return had
    const { pts, from, to } = net.chain(i, 80)
    const st = alongLine(pts, 1)
    // 이 길에 붙는 옆길 자리와 폭
    const nodes: { s: number; w: number }[] = []
    let s = 0
    pts.forEach((p, k) => {
      if (k) s += dist(pts[k - 1], p)
      const d = st[Math.min(st.length - 1, Math.max(0, Math.round(s)))]?.dir
      if (!d || net.degree(p) < 3) return
      const side = net.meet(p).filter((m) => Math.abs(dot(m.dir, d)) < 0.8)
      if (side.length) nodes.push({ s, w: Math.max(...side.map((m) => roads[m.i].width ?? 6)) })
    })
    const c = { st, from, to, nodes }
    chains.set(i, c)
    return c
  }
  /** 횡단보도가 이 길을 건너면 그 자리(가운데)와 길 방향 반 폭 */
  const crossing = (st: Station[], cw: (typeof cws)[number]) => {
    let best: Station | null = null
    let d = cw.ax.lenU / 2 + 1.5
    for (const q of st) {
      const e = dist(q.p, cw.c)
      if (e < d) [d, best] = [e, q]
    }
    // 길쭉한 횡단보도는 짧은 변이 차가 다니는 방향
    if (!best || (cw.ax.lenU >= cw.ax.lenV * 1.6 && Math.abs(dot(best.dir, cw.ax.v)) < 0.8)) return null
    const [a, b] = span(cw.o, best.dir)
    return { s: best.s + (a + b) / 2 - dot(best.p, best.dir), h: (b - a) / 2, off: d }
  }

  const out: Poly[] = []
  /** s0→s1 구간을 칠함. half = 진행 방향 t의 오른쪽 차로만 */
  const paint = (st: Station[], s0: number, s1: number, travel: 1 | -1 | 0) => {
    const run: { p: XY; n: XY; l: number; r: number; m: number | null }[] = []
    for (const q of st) {
      if (q.s < s0 || q.s > s1) continue
      const u = travel < 0 ? -1 : 1
      const n: XY = [q.dir[1] * u, -q.dir[0] * u]
      const [r, l] = [reach(q.p, n), reach(q.p, [-n[0], -n[1]])]
      if (r + l < 1.5) {
        if (run.length) break
        continue
      }
      const ts = travel ? mids.cross(q.p, n, -6, 6, q.dir).map((c) => c.t) : []
      run.push({ p: q.p, n, l, r, m: ts.length ? ts.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)) : null })
    }
    if (run.length < SHORT) return
    // 옆길 어귀·주차장으로 번지지 않게 보통 폭의 1.1배까지만
    const [capR, capL] = [median(run.map((q) => q.r)) * 1.1 + 0.2, median(run.map((q) => q.l)) * 1.1 + 0.2]
    const ms = run.flatMap((q) => (q.m === null ? [] : [q.m]))
    const m0 = ms.length ? median(ms) : 0
    const at = (q: (typeof run)[number], t: number): XY => [q.p[0] + q.n[0] * t, q.p[1] + q.n[1] * t]
    const right = run.map((q) => at(q, Math.min(q.r, capR)))
    const left = run.map((q) => at(q, travel ? Math.min(q.m ?? m0, Math.min(q.r, capR) - 0.5) : -Math.min(q.l, capL)))
    const ring = [...slim(left), ...slim(right.reverse())]
    const area = ring.reduce((a, p, i) => a + p[0] * ring[(i + 1) % ring.length][1] - p[1] * ring[(i + 1) % ring.length][0], 0)
    if (Math.abs(area) > 4) out.push({ outer: area > 0 ? ring : ring.reverse(), holes: [] })
  }

  // ── 횡단보도 앞
  for (const cw of cws) {
    if (!inZone(cw.c[0], cw.c[1]) && !cw.o.some((p) => inZone(p[0], p[1]))) continue
    const box = boxOf(cw.o, 5)
    let hit: { i: number; s: number; h: number; off: number } | null = null
    roads.forEach((r, i) => {
      if (!meets(box, boxOf(r.pts))) return
      const k = crossing(alongLine(r.pts, 1), cw)
      if (k && (!hit || k.off < hit.off)) hit = { i, ...k }
    })
    if (!hit) continue
    const { i, h } = hit as { i: number; h: number }
    const { st, nodes } = chainOf(i)
    const me = crossing(st, cw)
    if (!me) continue
    const others = cws.flatMap((o) => {
      const k = o === cw ? null : crossing(st, o)
      return k ? [k] : []
    })
    for (const side of [1, -1] as const) {
      // 차는 이 쪽에서 횡단보도로 옴
      const travel = -side as 1 | -1
      const next = Math.min(...others.map((o) => side * (o.s - me.s) - o.h).filter((d) => d > h))
      let start = h + GAP
      const marks = stops.flatMap((l) => {
        let q = st[0]
        for (const c of st) if (dist(c.p, l.c) < dist(q.p, l.c)) q = c
        const d = side * (q.s - me.s)
        const right = travel * dot([l.c[0] - q.p[0], l.c[1] - q.p[1]], [q.dir[1], -q.dir[0]])
        return d > h && d < h + 25 && d < next && dist(q.p, l.c) < 15 && right > -1.5 && Math.abs(dot(l.dir, q.dir)) < 0.5 * l.L ? [d] : []
      })
      if (marks.length) start = Math.min(...marks) + 0.3
      else
        for (const n of nodes.map((n) => ({ d: side * (n.s - me.s), w: n.w })).sort((a, b) => a.d - b.d)) if (n.d > h - 1 && n.d < h + 12) start = Math.max(start, n.d + Math.max(3, n.w / 2) + 2)
      let end = Math.min(start + PAINT.cross, next - 1)
      // 큰길을 건너서까지 이어지지 않게
      for (const n of nodes) {
        const d = side * (n.s - me.s)
        if (n.w >= 10 && d > start + 5) end = Math.min(end, d - n.w / 2 - 1)
      }
      if (end - start < SHORT) continue
      const r = roads[i]
      const at = st.find((q) => side > 0 ? q.s >= me.s + start : q.s >= me.s - start)
      const two = !!at && mids.cross(at.p, [at.dir[1], -at.dir[0]], -6, 6, at.dir).length > 0
      const full = !two && (r.oneway || r.lanes === 1 || (r.width !== null && r.width < 6))
      paint(st, side > 0 ? me.s + start : me.s - end, side > 0 ? me.s + end : me.s - start, full ? 0 : travel)
    }
  }

  // ── 구역 입구: 길이 구역 끝을 지나는 곳
  const seen: XY[] = []
  roads.forEach((r, i) => {
    const { st, from, to } = chainOf(i)
    const on = st.map((q) => inZone(q.p[0], q.p[1]))
    for (let k = Math.max(1, Math.floor(from) - 1); k < st.length && st[k].s <= to + 1; k++) {
      if (on[k] === on[k - 1]) continue
      const step = on[k] ? 1 : -1
      const first = on[k] ? k : k - 1
      const { p, s } = st[first]
      // 모형 가장자리에서 잘린 것은 입구가 아님. 도엽 사이 좁은 틈도 아님
      if (Math.max(Math.abs(p[0]), Math.abs(p[1])) > half - 3 || seen.some((q) => dist(q, p) < 5)) continue
      if (![...Array(PAINT.entryAt + PAINT.entry).keys()].every((j) => on[first + step * j]) || [1, 2, 3, 4].some((j) => on[first - step * j])) continue
      const at = [3, 9, 15].map((j) => st[first + step * j])
      if (at.some((q) => src.over?.(q.p[0], q.p[1]))) continue
      // 큰길만. 교차로 한가운데나 구역을 가로지르는 옆길은 옆으로 길게 트여 있음
      const wide = at.map((q) => reach(q.p, [q.dir[1], -q.dir[0]]) + reach(q.p, [-q.dir[1], q.dir[0]]))
      if (Math.min(...wide) < PAINT.wide || Math.max(...wide) > (r.width ?? Math.min(...wide)) * 1.4 + 4) continue
      seen.push(p)
      const [a, b] = [s + step * PAINT.entryAt, s + step * (PAINT.entryAt + PAINT.entry)]
      paint(st, Math.min(a, b), Math.max(a, b), 0)
    }
  })
  return out
}

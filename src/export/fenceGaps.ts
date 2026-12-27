// 찻길을 가로막는 울타리·난간 (2026-12-27 사용자 "울타리도 그렇고" — 무진대로 본선 한가운데를 갈색 울타리가 가로질렀음).
// 수치지도·정밀도로지도의 울타리 선에는 높이가 없음: 둑 밑을 지나는 길의 울타리나 다리 난간이 평면에서는 찻길을 가로지르는데, 땅에 세우면 길을 막음.
// → 찻길을 한쪽 끝에서 다른 쪽 끝까지 가로지르는 토막만 비움. 길을 따라가는 난간·중앙분리대·길 안에서 끝나는 유도 난간은 그대로.

import type { XY } from './deckLevels'

/** 중심선과 이보다 비스듬하면 가로지르는 것 (sin) */
const ACROSS = 0.5
/** 가로지르는 토막의 가장 긴 길이 (m) — 더 길면 길을 따라가는 난간 */
const LONG = 90
/** 선이 길 가장자리 가까이에서 끝나면 건너편까지 닿은 것으로 (m) */
const RIM = 2.5

/** 이만큼 넓은 길을 가로지르면 어디서 끝나든 비움 (m) */
const WIDE = 10
/**
 * 담장·울타리(가드레일 말고)가 넓은 찻길의 중심선을 가로지르는 토막을 그 길 폭만큼 비움.
 * 본선 밑을 비스듬히 지나는 강변길의 울타리는 길에서 시작해 길에서 끝나, 한쪽 끝에서 다른 쪽 끝까지인지로는 못 가림 (2026-12-27 무진교 서쪽 끝: 본선 한가운데 갈색 울타리)
 */
export function clearWide(lanes: { pts: XY[]; w: number }[]): (pts: XY[]) => XY[][] {
  const wide = lanes.filter((l) => l.w >= WIDE)
  return (pts) => {
    const cut: [number, number][] = []
    let s = 0
    const at = [0]
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]]
      const [rx, ry] = [b[0] - a[0], b[1] - a[1]]
      const L = Math.hypot(rx, ry)
      for (const l of wide)
        for (let k = 1; k < l.pts.length; k++) {
          const [c, d] = [l.pts[k - 1], l.pts[k]]
          if (Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || Math.min(c[0], d[0]) > Math.max(a[0], b[0]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1]) || Math.min(c[1], d[1]) > Math.max(a[1], b[1])) continue
          const [qx, qy] = [d[0] - c[0], d[1] - c[1]]
          const M = Math.hypot(qx, qy)
          const den = rx * qy - ry * qx
          const sin = Math.abs(den) / (L * M || 1)
          if (sin < 0.35) continue
          const t = ((c[0] - a[0]) * qy - (c[1] - a[1]) * qx) / den
          const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den
          if (t < 0 || t > 1 || u < 0 || u > 1) continue
          const half = (l.w / 2 + 1) / sin
          cut.push([s + t * L - half, s + t * L + half])
        }
      s += L
      at.push(s)
    }
    if (!cut.length) return [pts]
    cut.sort((p, q) => p[0] - q[0])
    const point = (v: number): XY => {
      const i = Math.max(1, at.findIndex((q) => q >= v))
      const t = (v - at[i - 1]) / (at[i] - at[i - 1] || 1)
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]
    }
    const out: XY[][] = []
    const keep = (from: number, to: number) => {
      if (to - from > 1) out.push([point(from), ...pts.filter((_, i) => at[i] > from + 1e-6 && at[i] < to - 1e-6), point(to)])
    }
    let from = 0
    for (const [p, q] of cut) {
      keep(from, Math.min(p, s))
      from = Math.max(from, q)
    }
    keep(from, s)
    return out
  }
}

/** 넓은 길의 폭 안에 비스듬히 들어온 토막을 뺌 (중심선까지 닿지 않아도) — 길 밑에 묻힌 강둑 선 */
export function outsideWide(lanes: { pts: XY[]; w: number }[]): (pts: XY[]) => XY[][] {
  const S = 40
  const cells = new Map<string, { a: XY; b: XY; r: number }[]>()
  for (const { pts, w } of lanes) {
    if (w < WIDE) continue
    const r = w / 2 + 1
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]]
      for (let u = Math.floor((Math.min(a[0], b[0]) - r) / S); u <= Math.floor((Math.max(a[0], b[0]) + r) / S); u++)
        for (let v = Math.floor((Math.min(a[1], b[1]) - r) / S); v <= Math.floor((Math.max(a[1], b[1]) + r) / S); v++) {
          const k = `${u},${v}`
          cells.get(k)?.push({ a, b, r }) ?? cells.set(k, [{ a, b, r }])
        }
    }
  }
  const under = ([x, y]: XY, d: XY) =>
    (cells.get(`${Math.floor(x / S)},${Math.floor(y / S)}`) ?? []).some(({ a, b, r }) => {
      const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
      const L = Math.hypot(sx, sy)
      if (L < 0.05 || Math.abs(d[0] * sy - d[1] * sx) / L < 0.35) return false
      const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / (L * L)))
      return Math.hypot(a[0] + sx * t - x, a[1] + sy * t - y) < r
    })
  return (pts) => {
    const seq: XY[] = [pts[0]]
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]]
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2))
      for (let k = 1; k <= n; k++) seq.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
    }
    const hit = seq.slice(1).map((b, i) => {
      const a = seq[i]
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      return under([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], [(b[0] - a[0]) / L, (b[1] - a[1]) / L])
    })
    if (!hit.includes(true)) return [pts]
    const out: XY[][] = []
    for (let i = 0; i < hit.length; i++) {
      if (hit[i]) continue
      let j = i
      while (j + 1 < hit.length && !hit[j + 1]) j++
      out.push(seq.slice(i, j + 2))
      i = j
    }
    return out
  }
}

/**
 * @param lanes 차도 중심선
 * @param paved 차도 면인지
 */
export function clearRoads(lanes: { pts: XY[] }[], paved: (x: number, y: number) => boolean): (pts: XY[]) => XY[][] {
  const S = 25
  const cells = new Map<string, [XY, XY][]>()
  for (const { pts } of lanes)
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]]
      for (let u = Math.floor(Math.min(a[0], b[0]) / S); u <= Math.floor(Math.max(a[0], b[0]) / S); u++)
        for (let v = Math.floor(Math.min(a[1], b[1]) / S); v <= Math.floor(Math.max(a[1], b[1]) / S); v++) {
          const k = `${u},${v}`
          cells.get(k)?.push([a, b]) ?? cells.set(k, [[a, b]])
        }
    }
  const cross = (a: XY, b: XY): boolean =>
    (cells.get(`${Math.floor(a[0] / S)},${Math.floor(a[1] / S)}`) ?? []).some(([c, d]) => {
      const o = (p: XY, q: XY, r: XY) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
      if (o(a, b, c) > 0 === o(a, b, d) > 0 || o(c, d, a) > 0 === o(c, d, b) > 0) return false
      const [L, M] = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(d[0] - c[0], d[1] - c[1])]
      return Math.abs((b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])) / (L * M || 1) > ACROSS
    })
  return (pts) => {
    // 1m마다 (넣은 점은 뒤에서 다시 뺌)
    const seq: { p: XY; own: boolean }[] = [{ p: pts[0], own: true }]
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]]
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])))
      for (let k = 1; k <= n; k++) seq.push({ p: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], own: k === n })
    }
    const on = seq.map(({ p }) => paved(p[0], p[1]))
    if (!on.includes(true)) return [pts]
    /** 끝에서 밖으로 RIM m 나가면 길 밖인지 */
    const past = (i: number, j: number) => {
      const [p, q] = [seq[i].p, seq[j]?.p ?? seq[i].p]
      const L = Math.hypot(p[0] - q[0], p[1] - q[1])
      return L > 0 && !paved(p[0] + ((p[0] - q[0]) / L) * RIM, p[1] + ((p[1] - q[1]) / L) * RIM)
    }
    const drop = on.map(() => false)
    for (let i = 0; i < seq.length; i++) {
      if (!on[i]) continue
      let j = i
      while (j + 1 < seq.length && on[j + 1]) j++
      let hit = false
      for (let k = Math.max(1, i); k <= j && !hit; k++) hit = cross(seq[k - 1].p, seq[k].p)
      if (hit && j - i <= LONG && (i > 0 || past(i, i + 1)) && (j + 1 < seq.length || past(j, j - 1))) for (let k = i; k <= j; k++) drop[k] = true
      i = j
    }
    if (!drop.includes(true)) return [pts]
    const out: XY[][] = []
    for (let i = 0; i < seq.length; i++) {
      if (drop[i]) continue
      let j = i
      while (j + 1 < seq.length && !drop[j + 1]) j++
      if (j - i >= 1) out.push(seq.slice(i, j + 1).filter((q, k, a) => q.own || k === 0 || k === a.length - 1).map((q) => q.p))
      i = j
    }
    return out
  }
}

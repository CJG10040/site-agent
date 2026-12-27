// 지하차도 (2026-12-26, 사용자: "고가도로 및 지하차도 … 어디서든 잘 작동하도록") — 수치지도는 지하차도 면(입체교차부 A009)만 있고 바닥 높이가 없음.
// 예전에는 그리지 않아 평평한 도로였음. 얇은 첫 판:
//  - 면을 길이 방향 1m마다 잘라(가운데·왼쪽·오른쪽) 굽은 것도 따라감. 교차로에서 둘로 나뉜 면은 이어서 하나로
//  - 덮인 구간 = 위를 가로지르는 도로·철길 자리. 옹벽이 그려져 있으면 옹벽이 끊긴 데까지
//  - 바닥 = 덮인 구간에서 위 도로보다 6m 아래(면 안에 표고점이 있으면 그 높이로 맞춤), 양 끝은 땅 높이, 그 사이는 10% 안의 경사로
//  - 트인 구간은 땅을 파고 옹벽을 세움(wallGround의 벽 구간), 덮인 구간 어귀에는 어두운 입구

import { inPoly } from './bridges'
import type { Poly, XY } from './deckLevels'
import type { WallRun } from './wallGround'

type ZFn = (x: number, y: number) => number

/** 가로로 자른 한 자리 */
export interface Sec {
  c: XY
  l: XY
  r: XY
  /** 바닥 높이 */
  z: number
}

/** 트인 구간 하나: from/to = 덮인 구간으로 들어가는 끝인지 */
export interface OpenCut {
  name: string
  secs: Sec[]
  from: boolean
  to: boolean
}

export interface UnderpassIn {
  src: { polys: Poly[]; name: string }[]
  /** 땅 위의 길·철길 (폭 m) */
  lines: { pts: XY[]; w: number }[]
  /** 옹벽 선 */
  walls: XY[][]
  contours: { pts: XY[]; z: number }[]
  spots: { x: number; y: number; z: number }[]
  zAt: ZFn
}

/** 위 도로에서 바닥까지 (m): 차도 / 좁은 길 */
const DEEP = { road: 6, lane: 4.2 }
/** 이보다 얕으면 지하차도로 보지 않음 */
const SHALLOW = 3.4
const GRADE = 0.1
/** 경사로 양 끝에서 굽어 드는 몫 */
const EASE = 0.15
/** 옹벽 두께 (m) */
export const SIDE = 0.25

const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]]
const len = (a: XY) => Math.hypot(a[0], a[1])
const unit = (a: XY): XY => {
  const l = len(a) || 1
  return [a[0] / l, a[1] / l]
}
const move = (p: XY, d: XY, t: number): XY => [p[0] + d[0] * t, p[1] + d[1] * t]
const mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]

/** 점 p를 지나 방향 n으로 자른 구간들 (t 값) */
function cuts(polys: Poly[], p: XY, n: XY): [number, number][] {
  const out: [number, number][] = []
  for (const q of polys) {
    const ts: number[] = []
    for (const r of [q.outer, ...q.holes])
      for (let i = 0; i < r.length; i++) {
        const [a, b] = [sub(r[i], p), sub(r[(i + 1) % r.length], p)]
        const [da, db] = [a[0] * -n[1] + a[1] * n[0], b[0] * -n[1] + b[1] * n[0]]
        if (da > 0 === db > 0) continue
        const t = da / (da - db)
        ts.push((a[0] + (b[0] - a[0]) * t) * n[0] + (a[1] + (b[1] - a[1]) * t) * n[1])
      }
    ts.sort((a, b) => a - b)
    for (let i = 0; i + 1 < ts.length; i += 2) out.push([ts[i], ts[i + 1]])
  }
  return out.sort((a, b) => a[0] - b[0])
}

interface Line {
  c: XY
  l: XY
  r: XY
  dir: XY
  /** 면이 있는 자리인지 (둘로 나뉜 사이는 아님) */
  on: boolean
}

/** 길쭉한 면을 길이 방향 1m마다 자름 */
export function sectionsOf(polys: Poly[]): Line[] {
  const pts = polys.flatMap((p) => p.outer)
  let [far, u]: [number, XY] = [0, [1, 0]]
  for (const a of pts) for (const b of pts) if (len(sub(b, a)) > far) [far, u] = [len(sub(b, a)), unit(sub(b, a))]
  if (far < 20) return []
  const n: XY = [-u[1], u[0]]
  const o = pts[0]
  const ts = pts.map((p) => sub(p, o)[0] * u[0] + sub(p, o)[1] * u[1])
  const [t0, t1] = [Math.min(...ts), Math.max(...ts)]
  const raw: { t: number; c: XY; w: number }[] = []
  for (let t = t0 + 1; t < t1; t += 2) {
    const p = move(o, u, t)
    const best = cuts(polys, p, n).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0]
    if (best) raw.push({ t, c: move(p, n, (best[0] + best[1]) / 2), w: best[1] - best[0] })
  }
  if (raw.length < 6) return []
  const w0 = mid(raw.map((q) => q.w))
  const good = raw.filter((q) => q.w > w0 * 0.8 && q.w < w0 * 1.4)
  if (good.length < 5) return []
  // 가운데 선을 부드럽게 하고 양 끝을 이어 늘임
  const soft = good.map((_, i): XY => {
    const k = Math.min(3, i, good.length - 1 - i)
    const g = good.slice(i - k, i + k + 1).map((q) => q.c)
    return [g.reduce((s, q) => s + q[0], 0) / g.length, g.reduce((s, q) => s + q[1], 0) / g.length]
  })
  // (끝이 비스듬히 잘린 면은 끝의 가운데 점이 옆으로 밀리므로 폭의 반만큼은 버리고 이음)
  const off = Math.min(Math.round(w0 / 4), Math.floor((soft.length - 4) / 2))
  if (off > 0) soft.splice(0, off)
  if (off > 0) soft.splice(soft.length - off)
  const m = soft.length
  const [d0, d1] = [unit(sub(soft[0], soft[Math.min(6, m - 1)])), unit(sub(soft[m - 1], soft[Math.max(0, m - 7)]))]
  const more = w0 + 6 + Math.max(0, off) * 2
  const axis = [move(soft[0], d0, more), ...soft, move(soft[m - 1], d1, more)]
  const step: { p: XY; dir: XY }[] = []
  for (let i = 0; i + 1 < axis.length; i++) {
    const d = sub(axis[i + 1], axis[i])
    const k = Math.max(1, Math.round(len(d)))
    for (let t = 0; t < k; t++) step.push({ p: move(axis[i], d, t / k), dir: unit(d) })
  }
  const out: (Line | null)[] = step.map(({ p }, i) => {
    const near = step.slice(Math.max(0, i - 4), i + 5).map((q) => q.dir)
    const d = unit([near.reduce((s, q) => s + q[0], 0), near.reduce((s, q) => s + q[1], 0)] as XY)
    const across: XY = [-d[1], d[0]]
    const hit = cuts(polys, p, across).find(([a, b]) => a <= 0 && b >= 0)
    if (!hit || hit[1] - hit[0] < w0 * 0.6) return null
    // 옆으로 벌어진 자리(면이 붙은 데)는 보통 폭까지만
    const [a, b] = [Math.max(hit[0], -w0 * 0.75), Math.min(hit[1], w0 * 0.75)]
    return { c: move(p, across, (a + b) / 2), l: move(p, across, b), r: move(p, across, a), dir: d, on: true }
  })
  const [first, last] = [out.findIndex(Boolean), out.length - 1 - [...out].reverse().findIndex(Boolean)]
  if (first < 0) return []
  const list: Line[] = []
  for (let i = first; i <= last; i++) {
    const s = out[i]
    if (s) {
      list.push(s)
      continue
    }
    let j = i
    while (!out[j]) j++
    const [a, b] = [list[list.length - 1], out[j]!]
    const k = j - i + 1
    for (let q = 1; q < k; q++) {
      const mix = (v: XY, w: XY): XY => [v[0] + ((w[0] - v[0]) * q) / k, v[1] + ((w[1] - v[1]) * q) / k]
      list.push({ c: mix(a.c, b.c), l: mix(a.l, b.l), r: mix(a.r, b.r), dir: unit(mix(a.dir, b.dir)), on: false })
    }
    i = j - 1
  }
  return list
}

/** 교차로에서 둘로 나뉜 면을 한 지하차도로 (끝이 마주 보고 200m 안, 같은 방향) */
export function pairUp(src: { polys: Poly[]; name: string }[]): { polys: Poly[]; name: string }[] {
  const items = src.flatMap((s) => s.polys.map((p) => ({ polys: [p], name: s.name, secs: sectionsOf([p]) })))
  const out: { polys: Poly[]; name: string }[] = []
  const used = new Set<number>()
  items.forEach((a, i) => {
    if (used.has(i)) return
    used.add(i)
    const group = [a]
    for (let grown = true; grown; ) {
      grown = false
      items.forEach((b, j) => {
        if (used.has(j) || b.secs.length < 10) return
        const fits = group.some((g) => {
          if (g.secs.length < 10) return false
          return [g.secs[0], g.secs[g.secs.length - 1]].some((p, pi) =>
            [b.secs[0], b.secs[b.secs.length - 1]].some((q) => {
              const d = sub(q.c, p.c)
              const L = len(d)
              const way: XY = pi ? p.dir : [-p.dir[0], -p.dir[1]]
              const w = len(sub(p.l, p.r))
              const side = Math.abs(d[0] * -way[1] + d[1] * way[0])
              return L < 200 && (L < 3 || d[0] * way[0] + d[1] * way[1] > 0) && side < w * 0.7 && Math.abs(p.dir[0] * q.dir[0] + p.dir[1] * q.dir[1]) > 0.94
            }),
          )
        })
        if (!fits) return
        used.add(j)
        group.push(b)
        grown = true
      })
    }
    out.push({ polys: group.flatMap((g) => g.polys), name: group.map((g) => g.name).find(Boolean) ?? '' })
  })
  return out
}

/**
 * 파낸 지하차도 속을 길이 방향으로 지나는 토막을 뺀 땅 위의 길 — 그대로 두면 덮개 위 땅이 아래 길의 비탈에 맞춰 꺼짐
 * (2026-12-27 광양 향매지하차도). 짧아서 파지 않은 지하차도는 길이 땅 위에 그려지므로 그대로 둠
 */
export function offUnderpass<T extends { pts: XY[] }>(lines: T[], src: { polys: Poly[]; name: string }[], cuts: OpenCut[]): T[] {
  // (차도 양옆에 따로 그린 보도 지하도처럼 면 하나하나도 봄)
  const tubes = pairUp(src)
    .filter(({ polys }) => cuts.some((c) => polys.some((p) => [0.25, 0.5, 0.75].some((t) => inPoly(c.secs[Math.floor((c.secs.length - 1) * t)].c, p)))))
    .flatMap(({ polys }) => [polys, ...(polys.length > 1 ? polys.map((p) => [p]) : [])])
    .map(sectionsOf)
    .filter((S) => S.length >= 20)
    .map((S) => {
      const v = S.flatMap((s) => [s.l, s.r])
      const [x, y] = [v.map((p) => p[0]), v.map((p) => p[1])]
      return { S, x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) }
    })
  if (!tubes.length) return lines
  const under = (p: XY, d: XY) =>
    tubes.some(({ S, x0, x1, y0, y1 }) => {
      if (p[0] < x0 || p[0] > x1 || p[1] < y0 || p[1] > y1) return false
      let [best, s] = [Infinity, S[0]]
      for (const q of S) {
        const e = (q.c[0] - p[0]) ** 2 + (q.c[1] - p[1]) ** 2
        if (e < best) [best, s] = [e, q]
      }
      return Math.sqrt(best) < len(sub(s.l, s.r)) / 2 && Math.abs(d[0] * s.dir[0] + d[1] * s.dir[1]) > 0.85
    })
  return lines.flatMap((l) => {
    const runs: XY[][] = [[]]
    let cut = false
    for (let i = 0; i + 1 < l.pts.length; i++) {
      const [a, d] = [l.pts[i], sub(l.pts[i + 1], l.pts[i])]
      const k = Math.max(1, Math.ceil(len(d) / 2))
      for (let t = 0; t < k; t++) {
        const run = runs[runs.length - 1]
        if (under(move(a, d, (t + 0.5) / k), unit(d))) {
          cut = true
          if (run.length) runs.push([])
          continue
        }
        if (!run.length) run.push(move(a, d, t / k))
        run.push(move(a, d, (t + 1) / k))
      }
    }
    return cut ? runs.filter((r) => r.length > 1).map((pts) => ({ ...l, pts })) : [l]
  })
}

/** 0→1: 양 끝이 굽어 드는 경사 */
const ease = (t: number) => {
  if (t <= 0) return 0
  if (t >= 1) return 1
  const k = 1 / (1 - EASE)
  if (t < EASE) return (k * t * t) / (2 * EASE)
  if (t > 1 - EASE) return 1 - (k * (1 - t) * (1 - t)) / (2 * EASE)
  return k * (t - EASE / 2)
}

/** 지하차도마다 트인 구간과 바닥 높이 */
export function underpassCuts({ src, lines, walls, contours, spots, zAt }: UnderpassIn): OpenCut[] {
  const out: OpenCut[] = []
  for (const { polys, name } of pairUp(src)) {
    const S = sectionsOf(polys)
    const N = S.length
    if (N < 40) continue
    const w = mid(S.filter((s) => s.on).map((s) => len(sub(s.l, s.r))))
    if (w < 3 || w > 32) continue
    /** 가장 가까운 자리와 옆으로 떨어진 거리 (왼쪽 +) */
    const locate = (p: XY): { i: number; d: number } | null => {
      let [best, i] = [Infinity, -1]
      S.forEach((s, k) => {
        const e = (s.c[0] - p[0]) ** 2 + (s.c[1] - p[1]) ** 2
        if (e < best) [best, i] = [e, k]
      })
      const s = S[i]
      const v = sub(p, s.c)
      if (Math.abs(v[0] * s.dir[0] + v[1] * s.dir[1]) > 1.5) return null
      return { i, d: v[0] * -s.dir[1] + v[1] * s.dir[0] }
    }
    const [bx0, by0, bx1, by1] = S.reduce((b, s) => [Math.min(b[0], s.c[0]), Math.min(b[1], s.c[1]), Math.max(b[2], s.c[0]), Math.max(b[3], s.c[1])], [Infinity, Infinity, -Infinity, -Infinity]).map((v, k) => v + (k < 2 ? -w : w))
    const walk = (pts: XY[], run: (p: XY, dir: XY) => void) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, b] = [pts[i], pts[i + 1]]
        if (Math.max(a[0], b[0]) < bx0 || Math.min(a[0], b[0]) > bx1 || Math.max(a[1], b[1]) < by0 || Math.min(a[1], b[1]) > by1) continue
        const d = sub(b, a)
        const k = Math.max(1, Math.ceil(len(d)))
        for (let t = 0; t < k; t++) run(move(a, d, (t + 0.5) / k), unit(d))
      }
    }
    // 위를 가로지르는 길 → 덮인 구간
    const cover = new Uint8Array(N)
    for (let i = 0; i < N; i++) {
      if (S[i].on) continue
      let j = i
      while (j + 1 < N && !S[j + 1].on) j++
      // 8m 안의 틈은 도엽 경계에서 나뉜 것
      if (j - i < 8) {
        // (비스듬히 잘린 끝은 폭만큼 단면이 일그러짐)
        const far = 4 + Math.round(w * 0.8)
        const [p, q] = [Math.max(0, i - far), Math.min(N - 1, j + far)]
        const [a, b] = [S[p], S[q]]
        for (let k = p; k <= q; k++) {
          const mix = (v: XY, u: XY): XY => move(v, sub(u, v), (k - p) / (q - p))
          S[k] = { ...S[k], c: mix(a.c, b.c), l: mix(a.l, b.l), r: mix(a.r, b.r), on: true }
        }
      }
      else cover.fill(1, i, j + 1)
      i = j
    }
    /** 가로지르는 선이 왼쪽 변·오른쪽 변에 닿은 자리 */
    const [left, right] = [new Uint8Array(N), new Uint8Array(N)]
    for (const l of lines)
      walk(l.pts, (p, dir) => {
        const q = locate(p)
        if (!q || Math.abs(q.d) > w * 0.6) return
        const s = S[q.i]
        const sin = Math.abs(dir[0] * s.dir[1] - dir[1] * s.dir[0])
        if (sin < 0.5) return
        if (Math.abs(q.d) > w * 0.35) {
          ;(q.d > 0 ? left : right).fill(1, Math.max(0, q.i - 6), q.i + 7)
          return
        }
        const half = (Math.max(l.w / 2, 2) + 1) / sin
        for (let k = Math.max(0, Math.round(q.i - half)); k <= Math.min(N - 1, Math.round(q.i + half)); k++) cover[k] = 1
      })
    // 옹벽이 그려진 자리
    const wall = new Uint8Array(N)
    /** 길을 가로막은 벽 = 덮인 구간 어귀 */
    const mouth = new Uint8Array(N)
    /** 옹벽 선이 면의 변에서 떨어진 거리 (밖 +) — 왼쪽·오른쪽 */
    const gap: [number[], number[]] = [[], []]
    for (const l of walls)
      walk(l, (p, dir) => {
        const q = locate(p)
        if (!q) return
        const s = S[q.i]
        const cos = Math.abs(dir[0] * s.dir[0] + dir[1] * s.dir[1])
        if (cos < 0.3 && Math.abs(q.d) < w * 0.3) for (let k = Math.max(0, q.i - 4); k <= Math.min(N - 1, q.i + 4); k++) mouth[k] = 1
        const side = q.d > 0 ? s.l : s.r
        const out = Math.abs(q.d) - len(sub(side, s.c))
        if (cos > 0.85 && Math.abs(out) < 2 && s.on) gap[q.d > 0 ? 0 : 1].push(out)
        if (cos > 0.85 && Math.abs(Math.abs(q.d) - w / 2) < 2) for (let k = Math.max(0, q.i - 2); k <= Math.min(N - 1, q.i + 2); k++) wall[k] = 1
      })
    // (20m가 안 되면 끝에 조금 걸친 것 — 옹벽이 그려진 지하차도로 보지 않음. 광주 신가지하차도: 덮인 도로를 네 군데나 팠음)
    const walled = wall.reduce((t, v) => t + v, 0) >= 20
    if (walled) {
      // 옹벽이 그려진 지하차도: 옹벽이 선 데가 트인 구간, 끊긴 데는 덮인 구간. 가로지르는 길의 폭이 옹벽 자리까지 번진 것은 자름
      for (let i = 0; i < N; i++) {
        if (!cover[i]) continue
        let j = i
        while (j + 1 < N && cover[j + 1]) j++
        // (옹벽 사이에서 한쪽으로만 닿은 선은 옆길 중심선이 가운데 선까지 그려진 것 — 덮개가 아님)
        const across = left.subarray(i, j + 1).includes(1) && right.subarray(i, j + 1).includes(1)
        if (!across || wall.subarray(i, j + 1).includes(0)) for (let k = i; k <= j; k++) if (wall[k] && S[k].on) cover[k] = 0
        i = j
      }
      for (let i = 0; i < N; i++) {
        if (wall[i]) continue
        let j = i
        while (j + 1 < N && !wall[j + 1]) j++
        const crossed = cover.subarray(i, j + 1).includes(1)
        if (i > 0 && j < N - 1) cover.fill(j - i + 1 < 15 && !crossed ? 0 : 1, i, j + 1)
        else {
          // 끝쪽에 옹벽이 없음: 어귀 벽이 있으면 끝까지 덮임, 없으면 가로지르는 길까지만 (그 밖이 40m 넘을 때 — 경사로를 낼 만한 길이)
          const shut = mouth[i ? i : j] || mouth[i ? i - 1 : Math.min(N - 1, j + 1)]
          if (crossed) {
            const far = i ? cover.lastIndexOf(1) : cover.indexOf(1)
            const rest = i ? N - 1 - far : far
            const [a, b] = i ? [i, rest >= 40 ? far : N - 1] : [rest >= 40 ? far : 0, j]
            cover.fill(1, a, b + 1)
          } else if (shut) cover.fill(1, i, j + 1)
        }
        i = j
      }
    }
    // 옹벽이 안 그려진 쪽의 어귀: 높이가 다른 등고선 둘이 3m 안에 겹쳐 길을 가로지르면 수직으로 떨어지는 곳
    // (경사로라면 등고선 사이가 10m는 떨어짐) → 등고선이 변을 따라가는 쪽이 트인 구간, 반대쪽은 다음 덮개까지 덮임
    const cuts: { i: number; z: number }[] = []
    const hug = new Uint8Array(N)
    for (const { pts, z } of contours) {
      const hit: { i: number; d: number }[] = []
      walk(pts, (p, dir) => {
        const q = locate(p)
        if (!q || Math.abs(q.d) > w * 0.6 + 1) return
        const s = S[q.i]
        const cos = Math.abs(dir[0] * s.dir[0] + dir[1] * s.dir[1])
        if (cos > 0.85 && Math.abs(q.d) > w * 0.35) hug[q.i] = 1
        if (cos < 0.5 && s.on) hit.push({ i: q.i, d: q.d })
      })
      for (const h of hit)
        if (Math.abs(h.d) < 1 && [-1, 1].every((e) => hit.some((o) => o.d * e > w * 0.3 && Math.abs(o.i - h.i) < 6)) && !cuts.some((c) => c.z === z && Math.abs(c.i - h.i) < 2)) cuts.push({ i: h.i, z })
    }
    for (const c of cuts) {
      if (cover[c.i] || !cuts.some((o) => o.z > c.z && Math.abs(o.i - c.i) <= 3)) continue
      const beside = (e: number) => Array.from({ length: 15 }, (_, k) => hug[c.i + e * (k + 3)] ?? 0).reduce((t, v) => t + v, 0)
      const [back, on] = [beside(-1), beside(1)]
      if (Math.abs(on - back) < 5) continue
      const e = on > back ? -1 : 1
      let j = c.i
      while (S[j] && !cover[j] && !(wall[j] && j !== c.i)) j += e
      if (S[j] && cover[j]) cover.fill(1, Math.min(c.i, j), Math.max(c.i, j) + 1)
    }
    // 면이 옹벽 선보다 안쪽(1m쯤)이나 바깥에 그려진 도엽: 변을 옹벽 선으로 (사이에 빈 땅이 띠로 남지 않게)
    const [gl, gr] = gap.map((v) => (v.length > 20 ? mid(v) : 0))
    for (const s of S) [s.l, s.r] = [move(s.l, unit(sub(s.l, s.c)), gl), move(s.r, unit(sub(s.r, s.c)), gr)]
    if (!cover.includes(1)) continue
    // 옹벽이 없으면 첫 덮개부터 마지막 덮개까지 다 덮인 것으로 (사이가 트였다는 근거가 없음)
    if (!walled) cover.fill(1, cover.indexOf(1), cover.lastIndexOf(1) + 1)
    const spans: [number, number][] = []
    for (let i = 0; i < N; i++) {
      if (!cover[i]) continue
      let j = i
      // 12m 안으로 떨어진 두 덮개는 하나로
      for (let k = i; k < N && k <= j + 12; k++) if (cover[k]) j = k
      spans.push([i, j])
      i = j
    }
    // 땅 높이: 끝은 면 바로 밖, 덮개는 그 위와 양옆
    const ground = (p: XY[]) => {
      const v = p.map(([x, y]) => zAt(x, y)).filter(Number.isFinite)
      return v.length ? mid(v) : NaN
    }
    const endZ = [0, N - 1].map((i) => {
      for (let k = 0; k < N; k++) {
        const s = S[i ? N - 1 - k : k]
        const z = ground([s.l, s.r, s.c].map((p) => (k ? p : move(p, s.dir, i ? 3 : -3))))
        if (Number.isFinite(z)) return z
      }
      return NaN
    })
    if (endZ.some((z) => !Number.isFinite(z))) continue
    /** 덮개마다 위 땅 높이 */
    const topOf = ([a, b]: [number, number]) => ground(S.slice(a, b + 1).flatMap((s) => [s.c, move(s.l, unit(sub(s.l, s.r)), 3), move(s.r, unit(sub(s.r, s.l)), 3)]))
    // 면 안의 표고점: 바닥에 찍힌 것으로 깊이를 맞추고, 둘레 땅보다 높으면(고가를 지하차도로 적은 도엽) 만들지 않음
    const marks: { i: number; z: number }[] = []
    let up = 0
    for (const p of spots) {
      const q = p.x > bx0 && p.x < bx1 && p.y > by0 && p.y < by1 ? locate([p.x, p.y]) : null
      if (!q || Math.abs(q.d) > w / 2) continue
      const s = S[q.i]
      const beside = ground([move(s.l, unit(sub(s.l, s.r)), 4), move(s.r, unit(sub(s.r, s.l)), 4)])
      if (p.z > beside + 2.5) up++
      else if (beside - p.z > 1.5) marks.push({ i: q.i, z: p.z })
    }
    if (up) continue
    // 덮개마다 바닥 높이. 경사로를 10%로 내려도 얕은 덮개(보도육교·회차로 따위)는 없는 것으로 치고 다시
    let list = spans.map((s) => ({ s, G: topOf(s) })).filter((q) => Number.isFinite(q.G))
    let floors: number[] = []
    while (list.length) {
      const last = list.length - 1
      const [A, B] = [list[0].s[0], list[last].s[1]]
      floors = list.map(({ s, G }, k) => {
        const seen = marks.flatMap(({ i, z }) => {
          if (i >= s[0] && i <= s[1]) return [z]
          const [z0, t] = k === 0 && i < A ? [endZ[0], ease(i / A)] : k === last && i > B ? [endZ[1], ease((N - 1 - i) / (N - 1 - B))] : [0, 0]
          return t > 0.35 ? [z0 + (z - z0) / t] : []
        })
        let F = seen.length ? Math.max(G - 9, Math.min(G - 4.5, mid(seen))) : G - (w < 5 ? DEEP.lane : DEEP.road)
        if (k === 0 && A >= 15) F = Math.max(F, endZ[0] - GRADE * A * (1 - EASE))
        if (k === last && N - 1 - B >= 15) F = Math.max(F, endZ[1] - GRADE * (N - 1 - B) * (1 - EASE))
        return F
      })
      const bad = list.findIndex(({ G }, k) => G - floors[k] < SHALLOW)
      if (bad < 0) break
      list = list.filter((_, k) => k !== bad)
    }
    if (!list.length) continue
    const sec = (i: number, z: number): Sec => ({ c: S[i].c, l: S[i].l, r: S[i].r, z })
    const [A, B] = [list[0].s[0], list[list.length - 1].s[1]]
    const [F0, F1] = [floors[0], floors[floors.length - 1]]
    if (A >= 15) out.push({ name, from: false, to: true, secs: S.slice(0, A + 1).map((_, i) => sec(i, endZ[0] + (F0 - endZ[0]) * ease(i / A))) })
    if (N - 1 - B >= 15) out.push({ name, from: true, to: false, secs: S.slice(B).map((_, k) => sec(B + k, endZ[1] + (F1 - endZ[1]) * ease((N - 1 - B - k) / (N - 1 - B)))) })
    for (let k = 0; k + 1 < list.length; k++) {
      const [a, b] = [list[k].s[1], list[k + 1].s[0]]
      if (b - a >= 8) out.push({ name, from: true, to: true, secs: S.slice(a, b + 1).map((_, i) => sec(a + i, floors[k] + ((floors[k + 1] - floors[k]) * i) / (b - a))) })
    }
  }
  return out
}

/** 모형 밖·내 대지에 든 자리를 뺀 구간 (잘린 끝은 입구가 아님) */
export function keepCuts(list: OpenCut[], ok: (p: XY) => boolean): OpenCut[] {
  return list.flatMap((c) => {
    const out: OpenCut[] = []
    let i = 0
    const good = (s: Sec) => ok(s.l) && ok(s.r) && ok(s.c)
    while (i < c.secs.length) {
      if (!good(c.secs[i])) {
        i++
        continue
      }
      let j = i
      while (j + 1 < c.secs.length && good(c.secs[j + 1])) j++
      if (j - i >= 6) out.push({ name: c.name, secs: c.secs.slice(i, j + 1), from: c.from && i === 0, to: c.to && j === c.secs.length - 1 })
      i = j + 1
    }
    return out
  })
}

/** 트인 구간의 면. inset = 벽 안쪽으로 들인 폭 */
export function cutPoly(c: OpenCut, inset = 0): Poly {
  const n = c.secs.length
  const secs = inset ? c.secs.filter((_, i) => (!c.from || i > 0) && (!c.to || i < n - 1)) : c.secs
  const side = (a: XY, b: XY): XY => (inset ? move(a, unit(sub(b, a)), inset) : a)
  const [l, r] = [secs.map((s) => side(s.l, s.r)), secs.map((s) => side(s.r, s.l))]
  const ring = [...r, ...l.reverse()]
  const area = ring.reduce((s, p, i) => s + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0)
  return { outer: area > 0 ? ring : ring.reverse(), holes: [] }
}

/** 트인 구간 안이면 바닥 높이, 아니면 null */
export function floorAt(list: OpenCut[]): (x: number, y: number) => number | null {
  const boxes = list.map((c) => {
    const p = c.secs.flatMap((s) => [s.l, s.r])
    return { c, b: [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))] }
  })
  return (x, y) => {
    for (const { c, b } of boxes) {
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue
      for (let i = 0; i + 1 < c.secs.length; i++) {
        const [s, t] = [c.secs[i], c.secs[i + 1]]
        const side = (a: XY, e: XY) => (e[0] - a[0]) * (y - a[1]) - (e[1] - a[1]) * (x - a[0])
        // 왼쪽 선의 오른쪽, 오른쪽 선의 왼쪽, 두 자른 선 사이
        if (side(s.l, t.l) > 0 || side(s.r, t.r) < 0 || side(s.r, s.l) > 0 || side(t.r, t.l) < 0) continue
        const [d0, d1] = [Math.abs(side(s.r, s.l)), Math.abs(side(t.r, t.l))]
        return s.z + ((t.z - s.z) * d0) / (d0 + d1 || 1)
      }
    }
    return null
  }
}

/** 옹벽 구간: 양옆과 덮인 구간 어귀를 따라 ㄷ자로 (단차가 0.3m 넘는 데만). zAt = 파기 전 땅 */
export function sideWalls(c: OpenCut, zAt: ZFn): WallRun[] {
  type P = { top: XY; foot: XY; up: XY; hi: number; lo: number }
  const n = c.secs.length
  const ahead = (i: number): XY => unit(sub(c.secs[Math.min(n - 1, i + 1)].c, c.secs[Math.max(0, i - 1)].c))
  const put = (top: XY, outs: XY[], lo: number): P => {
    const up = unit([outs.reduce((s, q) => s + q[0], 0), outs.reduce((s, q) => s + q[1], 0)])
    // 옆 도로 높이: 변에 바짝 붙은 칸은 빈 땅이 섞여 울퉁불퉁하므로 1.5~3.5m 밖에서
    const hi = mid([1.5, 2.5, 3.5].map((d) => zAt(top[0] + up[0] * d, top[1] + up[1] * d)))
    return { top, foot: outs.reduce((p, q) => move(p, q, -SIDE), top), up, hi, lo }
  }
  const across = (i: number, dir: XY): P[] => {
    const s = c.secs[i]
    const w = sub(s.r, s.l)
    const k = Math.max(2, Math.round(len(w) / 2))
    return Array.from({ length: k - 1 }, (_, q) => put(move(s.l, w, (q + 1) / k), [dir], s.z))
  }
  const out = (i: number, left: boolean): XY => unit(left ? sub(c.secs[i].l, c.secs[i].r) : sub(c.secs[i].r, c.secs[i].l))
  // 왼쪽을 따라 앞으로 → 앞 어귀 → 오른쪽을 따라 뒤로 → (뒤 어귀)
  const back = (d: XY): XY => [-d[0], -d[1]]
  const corner = (i: number): XY[] => (i === n - 1 && c.to ? [ahead(i)] : i === 0 && c.from ? [back(ahead(0))] : [])
  const keep = (i: number) => i % 2 === 0 || i === n - 1
  const list: P[] = []
  for (let i = 0; i < n; i++) if (keep(i)) list.push(put(c.secs[i].l, [out(i, true), ...corner(i)], c.secs[i].z))
  if (c.to) list.push(...across(n - 1, ahead(n - 1)))
  const turn = list.length
  for (let i = n - 1; i >= 0; i--) if (keep(i)) list.push(put(c.secs[i].r, [out(i, false), ...corner(i)], c.secs[i].z))
  if (c.from) list.push(...across(0, back(ahead(0))).reverse())
  // 윗선을 길 따라 고르게 (2m 간격 점 다섯씩의 가운데 값 → 평균)
  for (const how of [mid, (v: number[]) => v.reduce((s, q) => s + q, 0) / v.length]) {
    const was = list.map((p) => p.hi)
    list.forEach((p, i) => {
      const [a, b] = i < turn ? [0, turn] : [turn, list.length]
      const k = Math.min(3, i - a, b - 1 - i)
      const near = was.slice(i - k, i + k + 1)
      if (near.every(Number.isFinite)) p.hi = how(near)
    })
  }
  const ok = (p: P) => Number.isFinite(p.hi) && p.hi - p.lo > 0.3
  const runs: WallRun[] = []
  const add = (ps: P[]) => {
    if (ps.length > 1) runs.push({ wall: -1, kind: '지하차도 옹벽', h: null, sort: 'concrete', top: ps.map((p) => p.top), foot: ps.map((p) => p.foot), hi: ps.map((p) => p.hi), lo: ps.map((p) => p.lo), up: ps.map((p) => p.up) })
  }
  // 어귀가 뒤에 있으면 그쪽이 이어지도록 오른쪽부터 (둘 다면 한 바퀴 닫음)
  const seq = c.from && c.to ? [...list, list[0]] : c.from ? [...list.slice(turn), ...list.slice(0, turn)] : list
  const brk = c.from || c.to ? -1 : turn
  let cur: P[] = []
  seq.forEach((p, i) => {
    if (i === brk) {
      add(cur)
      cur = []
    }
    if (ok(p)) cur.push(p)
    else {
      add(cur)
      cur = []
    }
  })
  add(cur)
  return runs
}

/** 덮인 구간 어귀: 어두운 입구(hole)와 그 위 가로보(beam). hi = 어귀 위 땅 높이 */
export function mouths(c: OpenCut, zAt: ZFn): { hole: number[]; beam: number[] }[] {
  const n = c.secs.length
  return [...(c.from ? [0] : []), ...(c.to ? [n - 1] : [])].flatMap((i) => {
    const s = c.secs[i]
    const dir = unit(sub(c.secs[i ? n - 1 : 0].c, c.secs[i ? n - 3 : 2].c))
    const o = move(s.c, dir, 0.6)
    const hi = zAt(o[0], o[1])
    const h = Math.min(hi - s.z - 1, 5.2)
    if (!(h > 2)) return []
    const hole: number[] = []
    const beam: number[] = []
    const w = len(sub(s.r, s.l))
    const e = unit(sub(s.r, s.l))
    const at = (v: number, d: number, z: number) => {
      const p = move(move(s.l, e, v), dir, -d)
      return [p[0], p[1], z]
    }
    const quad = (to: number[], a: number[], b: number[], p: number[], q: number[]) => to.push(...a, ...b, ...p, ...a, ...p, ...q)
    // 넓으면 가운데 벽을 두고 둘로
    const m = SIDE + 0.25
    const bays: [number, number][] = w > 13 ? [[m, w / 2 - 0.4], [w / 2 + 0.4, w - m]] : [[m, w - m]]
    for (const [a, b] of bays) quad(hole, at(a, SIDE + 0.03, s.z - 0.05), at(b, SIDE + 0.03, s.z - 0.05), at(b, SIDE + 0.03, s.z + h), at(a, SIDE + 0.03, s.z + h))
    const [d0, d1, z0, z1] = [SIDE, SIDE + 0.35, s.z + h, s.z + h + 0.45]
    const [a, b] = [SIDE, w - SIDE]
    quad(beam, at(a, d1, z0), at(b, d1, z0), at(b, d1, z1), at(a, d1, z1))
    quad(beam, at(a, d1, z1), at(b, d1, z1), at(b, d0, z1), at(a, d0, z1))
    quad(beam, at(a, d0, z0), at(b, d0, z0), at(b, d1, z0), at(a, d1, z0))
    return [{ hole, beam }]
  })
}

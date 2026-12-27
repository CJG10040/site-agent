// 도로중심선의 이어짐 (2026-12-23) — 다리·고가가 어느 길의 것인지, 어디서 옆길과 합쳐지는지 볼 때 씀.
// 수치지도·도로망 중심선은 길이 만나는 곳(마디)마다 끊어 그림 → 두 선이 마디 없이 엇갈리면 위아래로 지나는 길.

import { inPoly, type Poly, type XY } from './deckLevels'

/** 끝점이 이만큼 가까우면 같은 마디 (m) */
const NODE = 0.6

export interface RoadNet {
  lines: XY[][]
  /** 이 점에 모이는 선 끝의 수 */
  degree: (p: XY) => number
  /** 이 점에 모이는 선과, 이 점에서 떠나는 방향 */
  meet: (p: XY) => { i: number; dir: XY }[]
  /** 선 i의 양 끝을, 곧게 이어지는 선을 따라 len m씩 늘인 것 (from·to = 원래 선이 놓인 거리) */
  chain: (i: number, len: number) => { pts: XY[]; from: number; to: number }
}

const dist = (a: XY, b: XY) => Math.hypot(b[0] - a[0], b[1] - a[1])
const lengthOf = (pts: XY[]) => pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0)

export function roadNet(all: XY[][]): RoadNet {
  const lines = all.filter((l) => l.length > 1 && lengthOf(l) > 0.1)
  const cells = new Map<string, { i: number; end: 0 | 1; p: XY }[]>()
  const key = (x: number, y: number) => `${Math.floor(x / NODE)},${Math.floor(y / NODE)}`
  lines.forEach((l, i) => {
    for (const end of [0, 1] as const) {
      const p = end ? l[l.length - 1] : l[0]
      const k = key(p[0], p[1])
      cells.set(k, [...(cells.get(k) ?? []), { i, end, p }])
    }
  })
  const at = (p: XY) => {
    const out: { i: number; end: 0 | 1; p: XY }[] = []
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const e of cells.get(key(p[0] + dx * NODE, p[1] + dy * NODE)) ?? []) if (dist(e.p, p) <= NODE) out.push(e)
    return out
  }
  /** 끝에서 바깥 방향 (끝 3m로 잼) */
  const heading = (pts: XY[]): XY => {
    const b = pts[pts.length - 1]
    let a = pts[pts.length - 2]
    for (let k = pts.length - 2; k >= 0; k--) {
      a = pts[k]
      if (dist(a, b) >= 3) break
    }
    const L = dist(a, b) || 1
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
  }
  /** pts 끝에서 곧게(37° 안) 이어지는 선들을 len m까지 붙임 */
  const extend = (pts: XY[], i0: number, len: number): XY[] => {
    const out = [...pts]
    const used = new Set([i0])
    let left = len
    while (left > 0) {
      const h = heading(out)
      let best: { i: number; pts: XY[] } | null = null
      let cos = 0.8
      for (const e of at(out[out.length - 1])) {
        if (used.has(e.i)) continue
        const q = e.end ? [...lines[e.i]].reverse() : lines[e.i]
        const g = heading([...q].reverse())
        const c = -(g[0] * h[0] + g[1] * h[1])
        if (c > cos) [cos, best] = [c, { i: e.i, pts: q }]
      }
      if (!best) break
      used.add(best.i)
      for (let k = 1; k < best.pts.length && left > 0; k++) {
        const a = out[out.length - 1]
        const b = best.pts[k]
        const L = dist(a, b)
        if (L < 1e-6) continue
        out.push(L <= left ? b : [a[0] + ((b[0] - a[0]) * left) / L, a[1] + ((b[1] - a[1]) * left) / L])
        left -= L
      }
    }
    return out
  }
  return {
    lines,
    degree: (p) => at(p).length,
    meet: (p) =>
      at(p).map(({ i, end }) => {
        const [x, y] = heading(end ? lines[i] : [...lines[i]].reverse())
        return { i, dir: [-x, -y] as XY }
      }),
    chain: (i, len) => {
      const l = lines[i]
      const back = extend([...l].reverse(), i, len)
      const from = lengthOf(back) - lengthOf(l)
      const pts = extend(back.reverse(), i, len)
      return { pts, from, to: from + lengthOf(l) }
    },
  }
}

/** 선 위 step m마다의 점 (s = 앞에서 잰 거리, dir = 방향) */
export function alongLine(pts: XY[], step: number): { p: XY; dir: XY; s: number }[] {
  const out: { p: XY; dir: XY; s: number }[] = []
  let base = 0
  let next = 0
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]]
    const L = dist(a, b)
    if (L < 1e-6) continue
    const dir: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
    for (; next <= base + L; next += step) out.push({ p: [a[0] + dir[0] * (next - base), a[1] + dir[1] * (next - base)], dir, s: next })
    base += L
  }
  return out
}

/** 고리를 가로지르는 변: 점 a→b가 지나는 첫 변 */
function crossedEdge(p: Poly, a: XY, b: XY): [XY, XY] | null {
  let best: [XY, XY] | null = null
  let at = Infinity
  for (const r of [p.outer, ...p.holes])
    for (let i = 0; i < r.length; i++) {
      const [c, d] = [r[i], r[(i + 1) % r.length]]
      const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])
      if (Math.abs(den) < 1e-9) continue
      const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den
      const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den
      if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 && t < at) [at, best] = [t, [c, d]]
    }
  return best
}

/** 이보다 짧은 틈만 메움 (m) */
const GAP = 10

/**
 * 고가 조각 사이의 틈: 도로중심선이 한 조각에서 나와 10m 안에 다른 조각으로 들어가면 이어진 상판 — 좁은 쪽 끝 변의 폭으로 메움.
 * (2026-12-23 동운고가 남쪽: 축척이 다른 두 지도의 조각이 섞여 본선과 옆 램프 사이가 4m 벌어져 공중에서 끊겨 보였음)
 */
export function deckGaps(polys: Poly[], net: RoadNet): { a: number; b: number; fill: Poly }[] {
  const out: { a: number; b: number; fill: Poly }[] = []
  if (polys.length < 2) return out
  const boxes = polys.map((p) => {
    const xs = p.outer.map((q) => q[0])
    const ys = p.outer.map((q) => q[1])
    return [Math.min(...xs) - GAP, Math.min(...ys) - GAP, Math.max(...xs) + GAP, Math.max(...ys) + GAP]
  })
  const done = new Set<string>()
  net.lines.forEach((l, i) => {
    if (!boxes.some(([x0, y0, x1, y1]) => !(l.every((q) => q[0] < x0) || l.every((q) => q[0] > x1) || l.every((q) => q[1] < y0) || l.every((q) => q[1] > y1)))) return
    const seq = alongLine(net.chain(i, GAP).pts, 0.5)
    let last: { k: number; s: number; j: number } | null = null
    seq.forEach(({ p, s }, j) => {
      const ks = polys.flatMap((q, k) => (inPoly(p, q) ? [k] : []))
      if (!ks.length) return
      if (last && s - last.s > 0.6 && s - last.s <= GAP && !ks.includes(last.k)) {
        const k = ks[0]
        const id = `${Math.min(last.k, k)},${Math.max(last.k, k)}`
        const [from, to] = [seq[last.j], seq[j]]
        const e0 = crossedEdge(polys[last.k], from.p, to.p)
        const e1 = crossedEdge(polys[k], to.p, from.p)
        if (e0 && e1 && !done.has(id)) {
          const [narrow, wide, sg] = dist(...e0) <= dist(...e1) ? [e0, e1, 1] : [e1, e0, -1]
          const L = dist(from.p, to.p)
          const dir: XY = [(sg * (to.p[0] - from.p[0])) / L, (sg * (to.p[1] - from.p[1])) / L]
          // 좁은 끝 변의 두 모서리를 길 방향으로 넓은 쪽 변까지 (0.3m 겹치게)
          const w: XY = [wide[1][0] - wide[0][0], wide[1][1] - wide[0][1]]
          const den = dir[0] * w[1] - dir[1] * w[0]
          const reach = (q: XY) => (Math.abs(den) < 1e-6 ? L : ((wide[0][0] - q[0]) * w[1] - (wide[0][1] - q[1]) * w[0]) / den)
          const [t0, t1] = narrow.map(reach)
          // 변끼리 마주 보지 않으면(비스듬히 스치면) 메우지 않음
          if (t0 > -1 && t1 > -1 && t0 < 1.5 * GAP && t1 < 1.5 * GAP) {
            const go = (q: XY, t: number): XY => [q[0] + dir[0] * t, q[1] + dir[1] * t]
            const ring: XY[] = [go(narrow[0], -0.3), go(narrow[1], -0.3), go(narrow[1], t1 + 0.3), go(narrow[0], t0 + 0.3)]
            const area = ring.reduce((s2, q, m) => s2 + q[0] * ring[(m + 1) % 4][1] - q[1] * ring[(m + 1) % 4][0], 0)
            done.add(id)
            out.push({ a: last.k, b: k, fill: { outer: area < 0 ? ring.reverse() : ring, holes: [] } })
          }
        }
      }
      last = { k: ks.includes(last?.k ?? -1) ? last!.k : ks[0], s, j }
    })
  })
  return out
}

/** 가로지르는 길의 폭을 모를 때 (m) */
const CROSS_W = 12
/** 교차로 가장자리 앞 정지선·횡단보도 자리 (m) */
const STOP = 4

/**
 * 고가 끝(tip)에서 바깥(dir)으로 도로중심선을 따라 곧게 갈 수 있는 거리: 옆길과 합쳐지는 마디(선 셋 이상)나, 길이 1.5m 넘게 휘는 곳까지.
 * 가로지르는 길과 만나는 마디(교차로)면 그 길의 가장자리 앞에서 멈춤 — 교차로 한가운데까지 내려오면 안 됨 (2026-12-23 동운고가 남쪽 램프).
 * widthOf = 선의 도로 폭(모르면 null). 끝에 중심선이 없으면 null
 */
export function openRun(net: RoadNet, tip: XY, dir: XY, width: number, max: number, widthOf?: (line: number) => number | null): number | null {
  let best: { i: number; s: number; rev: boolean } | null = null
  let near = Math.max(2, width / 2)
  net.lines.forEach((l, i) => {
    if (!l.some((q) => Math.abs(q[0] - tip[0]) < 400 && Math.abs(q[1] - tip[1]) < 400)) return
    for (const { p, dir: e, s } of alongLine(l, 1)) {
      const d = dist(p, tip)
      const cos = e[0] * dir[0] + e[1] * dir[1]
      if (d < near && Math.abs(cos) > 0.9) [near, best] = [d, { i, s, rev: cos < 0 }]
    }
  })
  if (!best) return null
  const { i, s, rev } = best as { i: number; s: number; rev: boolean }
  const c = net.chain(i, max + 5)
  const pts = rev ? [...c.pts].reverse() : c.pts
  const total = lengthOf(pts)
  const s0 = rev ? total - (c.from + s) : c.from + s
  let run = 0
  // 마디: 늘인 선의 꼭짓점 중 선 끝이 셋 넘게 모이는 곳
  let base = 0
  for (let k = 1; k < pts.length; k++) {
    base += dist(pts[k - 1], pts[k])
    if (base > s0 + 1 && net.degree(pts[k]) >= 3) {
      const across = net.meet(pts[k]).filter((e) => Math.abs(e.dir[0] * dir[0] + e.dir[1] * dir[1]) < 0.7)
      const edge = across.length ? Math.max(...across.map((e) => (widthOf?.(e.i) ?? CROSS_W) / 2)) + STOP : 0
      return Math.max(0, Math.min(run || base - s0, base - s0 - edge, max))
    }
    const [dx, dy] = [pts[k][0] - tip[0], pts[k][1] - tip[1]]
    const side0 = near
    const side = Math.abs(dx * dir[1] - dy * dir[0])
    if (base > s0 && side > side0 + 1.5) {
      // 휘기 시작하는 곳: 마지막으로 곧던 꼭짓점과 이 꼭짓점 사이에서 1.5m 벗어나는 자리
      const L = dist(pts[k - 1], pts[k])
      const prev = Math.abs((pts[k - 1][0] - tip[0]) * dir[1] - (pts[k - 1][1] - tip[1]) * dir[0])
      const t = side === prev ? 0 : Math.max(0, Math.min(1, (side0 + 1.5 - prev) / (side - prev)))
      run = Math.max(1, base - L + t * L - s0)
      return Math.min(run, max)
    }
  }
  return Math.min(Math.max(1, total - s0), max)
}

/** 다리 위 길의 중심선이 다리 자리를 드나드는 곳: 여기서만 상판이 도로와 이어짐 (r = 길 폭의 반 + 2m) */
export interface DeckJoin {
  x: number
  y: number
  r: number
}

/** 밑길을 다리 밖으로 이어 보는 거리 (m) */
const OUT = 60

export interface UnderPath {
  /** 다리 번호 (넣은 순서) */
  deck: number
  /** 다리 밖 60m까지 이은 밑길 중심선 (상판 밑 높이에서 10% 경사로 돌아올 길이 — underGround가 쓰는 만큼만 남김) */
  pts: XY[]
  w: number
}

/**
 * 다리 밑을 지나는 길: 다리 자리 안에서 다리 위 길의 중심선과 마디 없이 엇갈리는 길 (2026-12-23 제2광천교 밑 천변 도로).
 * 둘 중 물을 건너는 쪽이 위, 아니면 다리 자리를 세 배 넘게 길게 지나는 쪽이 위, 아니면 다리 밖 땅이 1m 넘게 높은 쪽이 위, 그래도 모르면 더 긴 쪽.
 * wetOnly: 마디 없이 이어 그린 중심선(브이월드)이라 물을 건너는지로 가려지는 것만 믿음
 */
export function underPaths(
  decks: Poly[][],
  net: RoadNet,
  width: (line: number) => number,
  ground: (x: number, y: number) => number,
  wet: (x: number, y: number) => boolean,
  wetOnly = false,
  /** 도로 면 위인지 */
  paved: (x: number, y: number) => boolean = () => false,
): { under: UnderPath[]; joins: (DeckJoin[] | null)[] } {
  const out: UnderPath[] = []
  /** 다리마다 이어지는 곳 (다리 위 중심선이 없으면 null = 모름) */
  const joins: (DeckJoin[] | null)[] = decks.map(() => null)
  decks.forEach((polys, deck) => {
    const xs = polys.flatMap((p) => p.outer.map((q) => q[0]))
    const ys = polys.flatMap((p) => p.outer.map((q) => q[1]))
    if (!xs.length) return
    const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    const inside = (p: XY) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && polys.some((q) => inPoly(p, q))
    const cand = net.lines.flatMap((l, i) => {
      if (Math.max(...l.map((q) => q[0])) < x0 || Math.min(...l.map((q) => q[0])) > x1 || Math.max(...l.map((q) => q[1])) < y0 || Math.min(...l.map((q) => q[1])) > y1) return []
      return alongLine(l, 1).some(({ p }) => inside(p)) ? [i] : []
    })
    if (!cand.length) return
    const info = new Map<number, { pts: XY[]; len: number; wet: number; through: boolean; out: number; far: number }>()
    const look = (i: number) => {
      const had = info.get(i)
      if (had) return had
      const { pts } = net.chain(i, OUT + Math.hypot(x1 - x0, y1 - y0))
      const seq = alongLine(pts, 1)
      const inn = seq.map(({ p }) => inside(p))
      const outs: number[] = []
      const fars: number[] = []
      for (let k = 0; k + 1 < seq.length; k++)
        if (inn[k] !== inn[k + 1]) {
          const at = (d: number) => seq[inn[k] ? Math.min(seq.length - 1, k + d) : Math.max(0, k + 1 - d)].p
          outs.push(ground(...at(6)))
          fars.push(ground(...at(20)))
        }
      const it = {
        pts,
        len: inn.filter(Boolean).length,
        wet: seq.filter(({ p }, k) => inn[k] && wet(p[0], p[1])).length,
        /** 다리 자리를 지나 양쪽으로 나감 */
        through: outs.length === 2 && !inn[0] && !inn[inn.length - 1],
        out: outs.length ? outs.reduce((a, b) => a + b, 0) / outs.length : NaN,
        far: fars.length ? fars.reduce((a, b) => a + b, 0) / fars.length : NaN,
      }
      info.set(i, it)
      return it
    }
    const under = new Set<number>()
    for (let a = 0; a < cand.length; a++)
      for (let b = a + 1; b < cand.length; b++) {
        const x = crossing(net.lines[cand[a]], net.lines[cand[b]])
        const [A, B] = [look(cand[a]), look(cand[b])]
        if (!x) {
          // 지도가 입체교차를 네거리처럼 한 마디로 이어 둔 곳 (2026-12-26 여수 제2산단IC1교): 두 길이 다리 자리를 곧게 지나가고
          // 바깥 땅 높이가 2.5m 넘게 다르면 낮은 쪽이 밑길
          // (다리 바로 옆은 둑의 등고선에 끌려 밑길도 높게 재임 — 20m 밖에서 뚜렷이 갈려도 밑길. 2026-12-27 남원IC교: 밑길이 상판에 막혀 있었음)
          const [d6, d20] = [A.out - B.out, A.far - B.far]
          const apart = Math.abs(d6) > 2.5 || (!A.wet && !B.wet && Math.abs(d20) > 2.5 && Math.sign(d6) === Math.sign(d20) && Math.abs(d6) > 0.8)
          if (wetOnly || !A.through || !B.through || !apart) continue
          const y = crossing(A.pts, B.pts)
          const node = (l: XY[]) => !!y && Math.min(dist(l[0], y), dist(l[l.length - 1], y)) < NODE * 1.5
          if (y && inside(y) && (node(net.lines[cand[a]]) || node(net.lines[cand[b]]))) {
            // (상판을 따라 길게 가는 쪽은 언제나 다리 위 길 — 여러 층 분기점)
            const top = Math.max(A.len, B.len) > 2.5 * Math.min(A.len, B.len) ? A.len > B.len : A.out > B.out
            under.add(top ? cand[b] : cand[a])
          }
          continue
        }
        if (!inside(x)) continue
        const byWater = A.wet > 3 !== B.wet > 3
        if (wetOnly && !byWater) continue
        const long = Math.max(A.len, B.len) > 3 * Math.min(A.len, B.len)
        const byGround = !long && Math.abs(A.out - B.out) > 1
        const top = byWater ? A.wet > 3 : byGround ? A.out > B.out : A.len >= B.len
        under.add(top ? cand[b] : cand[a])
      }
    // 다리 위 중심선이 안 그려진 긴 다리 (2026-12-26 순천 남순천IC교: 밑을 가로지르는 길을 모두 '이어지는 길'로 보아 455m 고속도로 다리가 땅에 깔렸음):
    // 옆 변으로 들어와 맞은편 옆 변으로 나가는 길은 밑길
    const bare = wetOnly ? [] : polys.map(slab).filter((s) => s.L > 2.5 * s.w && !cand.some((i) => look(i).len > Math.min(s.L * 0.5, s.w * 4)) && pavedRim(s, paved) < 0.4)
    for (const s of bare)
      for (const i of cand) if (!under.has(i) && crossesSides(s, look(i).pts)) under.add(i)
    const seen: XY[][] = []
    for (const i of under) {
      // 같은 길의 이어지는 조각은 한 번만
      const mid = net.lines[i][net.lines[i].length >> 1]
      if (seen.some((pts) => alongLine(pts, 1).some(({ p }) => dist(p, mid) < 1.5))) continue
      const seq = alongLine(look(i).pts, 1)
      const first = seq.findIndex(({ p }) => inside(p))
      let last = first
      seq.forEach(({ p }, k) => {
        if (inside(p)) last = k
      })
      const pts = seq.slice(Math.max(0, first - OUT), last + OUT + 1).map(({ p }) => p)
      if (pts.length < 2) continue
      seen.push(pts)
      out.push({ deck, pts, w: width(i) })
    }
    // 밑길에서 갈라진 길: 다리 자리 안에서 밑길에 붙어 끝나고, 그 밑길과 높이가 같고, 다리 위 길보다는 2.5m 넘게 낮음
    // (2026-12-27 광주 우산교 — 다리로 올라오는 길로 보아 상판 끝이 9m 내려앉았음)
    const forks = (i: number) => {
      const it = look(i)
      if (wetOnly || it.wet > 3) return false
      return [it.pts[0], it.pts[it.pts.length - 1]].some(
        (e) =>
          inside(e) &&
          seen.some((pts) => pts.some((q) => dist(q, e) < 1.5)) &&
          Math.abs(ground(e[0], e[1]) - it.out) < 2.5 &&
          cand.some((k) => !under.has(k) && look(k).out > it.out + 2.5),
      )
    }
    const mine: DeckJoin[] = []
    let any = false
    for (const i of cand) {
      // 밑길에 이어지는 조각(다리 자리 안에서 밑길과 겹치는 것)은 다리 위 길이 아님
      const mineIn = alongLine(net.lines[i], 1).filter(({ p }) => inside(p))
      if (under.has(i) || seen.some((pts) => mineIn.every(({ p }) => pts.some((q) => dist(p, q) < 1.5)))) continue
      // 1:1,000과 1:5,000에 같은 밑길이 몇 m 어긋나 따로 있는 것도 (한쪽은 다리 위 길과 마디를 나눠 가져 엇갈림으로 안 보임 —
      // 2026-12-26 유촌3교: 밑길이 드나드는 자리를 이어지는 곳으로 보아 상판 옆이 3m 내려앉았음)
      const near = Math.min(5, Math.max(3, width(i) / 2))
      if (forks(i)) continue
      if (mineIn.length > 3 * near && seen.some((pts) => mineIn.filter(({ p }) => pts.some((q) => dist(p, q) < near)).length > mineIn.length * 0.8)) continue
      const seq = alongLine(net.chain(i, 3).pts, 1)
      // (다리 위 중심선이 없는 긴 다리에 옆 변으로 드나드는 길은 이어지는 길이 아님)
      if (bare.length && !seq.some(({ p }, k) => k > 0 && inside(p) !== inside(seq[k - 1].p) && !bare.some((s) => sideAt(s, seq[k - 1].p, p)))) continue
      any = true
      for (let k = 0; k + 1 < seq.length; k++) if (inside(seq[k].p) !== inside(seq[k + 1].p) && !bare.some((s) => sideAt(s, seq[k].p, seq[k + 1].p))) mine.push({ x: seq[k].p[0], y: seq[k].p[1], r: width(i) / 2 + 2 })
    }
    // 중심선이 다리 앞에서 끊긴 끝 (다리 위 중심선이 없는 도엽)
    if (bare.length)
      for (const [i, l] of net.lines.entries())
        for (const e of [l[0], l[l.length - 1]]) {
          if (e[0] < x0 - 3 || e[0] > x1 + 3 || e[1] < y0 - 3 || e[1] > y1 + 3 || inside(e) || under.has(i) || seen.some((pts) => pts.some((q) => dist(q, e) < 3))) continue
          const back = alongLine(e === l[0] ? l : [...l].reverse(), 1)[Math.min(8, Math.floor(lengthOf(l)))]?.p
          if (!back) continue
          const d = dist(back, e) || 1
          const on: XY = [e[0] + ((e[0] - back[0]) / d) * 3, e[1] + ((e[1] - back[1]) / d) * 3]
          if (!inside(on)) continue
          any = true
          mine.push({ x: e[0], y: e[1], r: width(i) / 2 + 2 })
        }
    if (any) joins[deck] = mine
  })
  return { under: out, joins }
}


interface Slab {
  ring: XY[]
  /** 직사각형으로 볼 때의 폭·길이 */
  w: number
  L: number
}

function slab(p: Poly): Slab {
  const ring = p.outer
  let [a, s] = [0, 0]
  ring.forEach((q, i) => {
    const r = ring[(i + 1) % ring.length]
    a += q[0] * r[1] - r[0] * q[1]
    s += dist(q, r) / 2
  })
  const w = (s - Math.sqrt(Math.max(0, s * s - 2 * Math.abs(a)))) / 2
  return { ring, w, L: s - w }
}

/** 다리 둘레 바로 바깥(2m)이 도로인 몫 — 넓은 길이 개울을 건너는 짧은 다리(경간 5m × 길 폭 50m)는 긴 변이 모두 도로에 닿음 */
function pavedRim({ ring }: Slab, paved: (x: number, y: number) => boolean): number {
  let [n, on] = [0, 0]
  for (const { p, dir } of alongLine([...ring, ring[0]], 2)) {
    n++
    // (고리 방향을 가리지 않게 양쪽을 다 봄: 안쪽은 다리 자리라 도로 면이 겹칠 수 있어 바깥만 셈)
    const side = inPoly([p[0] + dir[1] * 2, p[1] - dir[0] * 2], { outer: ring, holes: [] }) ? -1 : 1
    if (paved(p[0] + dir[1] * 2 * side, p[1] - dir[0] * 2 * side)) on++
  }
  return n ? on / n : 0
}

/** 선분 pq가 다리 둘레를 드나드는 자리마다 옆 변인지: 그 변에서 안쪽으로 곧게 잰 두께가 다리 폭쯤이면 옆 변, 훨씬 길면 다리 끝 */
function gates({ ring, w }: Slab, p: XY, q: XY): boolean[] {
  const r: XY = [q[0] - p[0], q[1] - p[1]]
  return ring.flatMap((a, k) => {
    const b = ring[(k + 1) % ring.length]
    const t = hit(p, r, a, b)
    if (t === null || t > 1) return []
    const e = dist(a, b)
    const x: XY = [p[0] + r[0] * t, p[1] + r[1] * t]
    // 두 법선 가운데 안쪽을 향한 것으로 맞은편 변까지
    const v: XY = [-(b[1] - a[1]) / e, (b[0] - a[0]) / e]
    const inn = inPoly([x[0] + v[0] * 0.1, x[1] + v[1] * 0.1], { outer: ring, holes: [] }) ? 1 : -1
    let deep = Infinity
    ring.forEach((c, j) => {
      const d = j === k ? null : hit([x[0] + v[0] * inn * 0.05, x[1] + v[1] * inn * 0.05], [v[0] * inn, v[1] * inn], c, ring[(j + 1) % ring.length])
      if (d !== null) deep = Math.min(deep, d)
    })
    return [deep <= 1.7 * w]
  })
}

const sideAt = (s: Slab, p: XY, q: XY) => gates(s, p, q).some(Boolean)

/** 길이 다리의 옆 변으로 들어와 옆 변으로 나가는지 */
function crossesSides(s: Slab, pts: XY[]): boolean {
  const g = pts.slice(1).flatMap((q, i) => gates(s, pts[i], q))
  return g.length >= 2 && g.every(Boolean)
}

/** p에서 r 방향으로 선분 ab에 닿는 자리 (r의 몇 배), 안 닿으면 null */
function hit(p: XY, r: XY, a: XY, b: XY): number | null {
  const s: XY = [b[0] - a[0], b[1] - a[1]]
  const den = r[0] * s[1] - r[1] * s[0]
  if (Math.abs(den) < 1e-9) return null
  const q: XY = [a[0] - p[0], a[1] - p[1]]
  const t = (q[0] * s[1] - q[1] * s[0]) / den
  const u = (q[0] * r[1] - q[1] * r[0]) / den
  return t >= 0 && u >= 0 && u < 1 ? t : null
}

/** 두 선이 끝점(마디)이 아닌 곳에서 20° 넘게 엇갈리는 점 */
function crossing(a: XY[], b: XY[]): XY | null {
  const ends = [a[0], a[a.length - 1], b[0], b[b.length - 1]]
  for (let i = 0; i + 1 < a.length; i++)
    for (let j = 0; j + 1 < b.length; j++) {
      const r: XY = [a[i + 1][0] - a[i][0], a[i + 1][1] - a[i][1]]
      const s: XY = [b[j + 1][0] - b[j][0], b[j + 1][1] - b[j][1]]
      const den = r[0] * s[1] - r[1] * s[0]
      if (Math.abs(den) < 0.34 * Math.hypot(...r) * Math.hypot(...s)) continue
      const q: XY = [b[j][0] - a[i][0], b[j][1] - a[i][1]]
      const t = (q[0] * s[1] - q[1] * s[0]) / den
      const u = (q[0] * r[1] - q[1] * r[0]) / den
      if (t < 0 || t > 1 || u < 0 || u > 1) continue
      const x: XY = [a[i][0] + r[0] * t, a[i][1] + r[1] * t]
      if (ends.every((e) => dist(e, x) > NODE)) return x
    }
  return null
}

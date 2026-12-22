// 다리·고가·지하차도 모양 (2026-12-22 ⑩ 모형 리뉴얼 첫 판). 높이는 roadNet이 푼 길 높이(상판 zTop)를 쓰고, 여기서는 모양만:
//  - 상판: 얇은 바닥판 + 가운데 거더 + 방호벽. 밑이 1.8m보다 낮은 곳은 떠 있는 상판 대신 양옆 옹벽(접속 경사로), 떠오르는 자리에 교대
//  - 기둥: 간격대로 두되 밑을 지나는 차로·선로·물을 피해 앞뒤로 옮김. 좁은 상판은 T형(기둥 하나 + 코핑), 넓은 상판은 둘·셋, 피할 수 없으면 길 밖 문형.
//    물을 건너는 다리는 물길 방향 벽 기둥
//  - 지하차도: 바닥 길 + 양옆 옹벽 + 위로 길·선로가 지나는 곳만 덮개. 옆 땅은 그대로 두고 지형 면만 파냄
// 라이노·미리보기가 같은 삼각형을 쓰도록 여기서 한 번만 만듦 (삼각형마다 x·y·z × 3).

import type { Deck } from './bridges'
import type { ModelDims } from './modelDims'
import type { CarryLine, NetDeckIn, RoadNet, XY } from './roadNet'
import { triangulate } from './siteModel'

interface Poly {
  outer: XY[]
  holes: XY[][]
}

/** 켜고 끄는 묶음: 다리·고가 상판 / 기둥·교대 / 지하차도 / 옹벽(접속 경사로) */
export type StructItem = 'bridges' | 'piers' | 'underpass'
export type StructCat = 'slab' | 'barrier' | 'pier' | 'wall' | 'cover' | 'rim' | 'floor'
export interface StructMesh {
  item: StructItem
  cat: StructCat
  name: string
  tris: number[]
}

export interface StructInput {
  net: RoadNet
  ins: NetDeckIn[]
  /** ins와 같은 순서 (면이 없거나 길이 없어 뺀 것은 null) */
  decks: (Deck | null)[]
  /** 땅 (지하차도를 파기 전) */
  zAt: (x: number, y: number) => number
  waterAt: (x: number, y: number) => number | null
  onRoad: (x: number, y: number) => boolean
  dims: ModelDims
  half: number
  /** 지형 칸 크기 */
  cell: number
}

export interface StructResult {
  meshes: StructMesh[]
  /** 지하차도 덮개 면 (이 위는 땅 높이 길·땅) — 지하차도 번호마다 */
  covers: Map<number, Poly[]>
}

const SLAB = 0.45
/** 이보다 밑이 낮으면 옹벽으로 */
const SOLID = 1.8

const unit = (a: XY, b: XY): XY => {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
}
type P3 = [number, number, number]
const quad = (o: number[], a: P3, b: P3, c: P3, d: P3) => o.push(...a, ...b, ...c, ...a, ...c, ...d)

/** 네 밑점(반시계)과 밑·위 높이로 상자 */
function prism(o: number[], ring: XY[], lo: (p: XY) => number, hi: (p: XY) => number, caps = true) {
  const n = ring.length
  for (let i = 0; i < n; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % n]
    quad(o, [a[0], a[1], lo(a)], [b[0], b[1], lo(b)], [b[0], b[1], hi(b)], [a[0], a[1], hi(a)])
  }
  if (!caps) return
  for (let i = 1; i + 1 < n; i++) {
    const [a, b, c] = [ring[0], ring[i], ring[i + 1]]
    o.push(a[0], a[1], hi(a), b[0], b[1], hi(b), c[0], c[1], hi(c))
    o.push(a[0], a[1], lo(a), c[0], c[1], lo(c), b[0], b[1], lo(b))
  }
}

/**
 * 나란히 붙은 갈래의 높이가 벌어지는 곳을 갈라 냄 (2026-12-22 동운고가: 내려가는 램프와 본선이 한 면이라 사이가 삼각형으로 찌그러졌음).
 * 긴 줄부터 두고, 뒤 줄은 먼저 둔 줄과 15cm 넘게 벌어지는 구간만 자기 띠로 — 띠 경계는 두 줄 사이를 폭 비율로 나눈 선.
 * @returns 띠마다: 그 줄 토막과 면(상판과 겹칠 다각형). 첫 칸은 띠 없는 나머지(여러 줄을 섞은 면)
 */
export function splitBranches(lines: CarryLine[]): { rest: CarryLine[]; bands: { line: CarryLine; band: Poly }[] } {
  const ord = [...lines].sort((a, b) => lineLen(b) * b.hw - lineLen(a) * a.hw)
  const rest: CarryLine[] = []
  const bands: { line: CarryLine; band: Poly }[] = []
  ord.forEach((ln, li) => {
    if (!li) {
      rest.push(ln)
      return
    }
    const n = ln.pts.length
    const L: number[] = []
    const R: number[] = []
    const apart: boolean[] = []
    const us = ln.pts.map((_, i) => unit(ln.pts[Math.max(0, i - 1)], ln.pts[Math.min(n - 1, i + 1)]))
    ln.pts.forEach((p, i) => {
      let l = ln.hw + 14
      let r = ln.hw + 14
      let dz = 0
      for (let o = 0; o < li; o++) {
        const f = footOn(ord[o], p)
        const reach = ln.hw + ord[o].hw + 6
        if (f.d > reach) continue
        const side = (f.at[0] - p[0]) * -us[i][1] + (f.at[1] - p[1]) * us[i][0]
        const cut = Math.max(0.5, (f.d * ln.hw) / (ln.hw + ord[o].hw))
        if (side >= 0) l = Math.min(l, cut)
        else r = Math.min(r, cut)
        dz = Math.max(dz, Math.abs(f.z - ln.z[i]))
      }
      L.push(l)
      R.push(r)
      apart.push(dz > 0.15)
    })
    // 벌어진 구간이 이어지게: 처음 벌어진 뒤로는 끝까지 (둘 다 땅에 닿아 다시 같은 높이가 되어도)
    const first = apart.indexOf(true)
    const last = apart.lastIndexOf(true)
    if (first < 0 || last - first < 2) {
      rest.push(ln)
      return
    }
    // 두 끝 중 본선에 붙은 쪽은 남기고, 떨어진 쪽(다른 줄이 가까이 없거나 땅)은 끝까지 띠로
    const near = (i: number) => ord.slice(0, li).some((o) => footOn(o, ln.pts[i]).d < 2.5)
    const a = near(0) ? first : 0
    const b = near(n - 1) ? last : n - 1
    if (a > 0) rest.push({ pts: ln.pts.slice(0, a + 1), z: ln.z.slice(0, a + 1), hw: ln.hw })
    if (b < n - 1) rest.push({ pts: ln.pts.slice(b), z: ln.z.slice(b), hw: ln.hw })
    const left: XY[] = []
    const right: XY[] = []
    for (let i = a; i <= b; i++) {
      const p = ln.pts[i]
      left.push([p[0] - us[i][1] * L[i], p[1] + us[i][0] * L[i]])
      right.push([p[0] + us[i][1] * R[i], p[1] - us[i][0] * R[i]])
    }
    // 띠를 면 끝 밖으로 조금 늘림 (땅에 닿는 쪽만)
    const ext = (arr: XY[], u: XY, k: number) => [arr[k][0] + u[0] * 6, arr[k][1] + u[1] * 6] as XY
    if (b === n - 1) {
      left.push(ext(left, us[b], left.length - 1))
      right.push(ext(right, us[b], right.length - 1))
    }
    if (a === 0) {
      const u: XY = [-us[0][0], -us[0][1]]
      left.unshift(ext(left, u, 0))
      right.unshift(ext(right, u, 0))
    }
    bands.push({ line: { pts: ln.pts.slice(a, b + 1), z: ln.z.slice(a, b + 1), hw: ln.hw }, band: { outer: [...right, ...left.reverse()], holes: [] } })
  })
  return { rest, bands }
}

const lineLen = (l: CarryLine) => l.pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - l.pts[i][0], q[1] - l.pts[i][1]), 0)
/** 줄에서 가장 가까운 곳: 거리·자리·높이 */
function footOn(l: CarryLine, p: XY): { d: number; at: XY; z: number } {
  let best = { d: Infinity, at: p, z: 0 }
  for (let i = 0; i + 1 < l.pts.length; i++) {
    const [a, b] = [l.pts[i], l.pts[i + 1]]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const L2 = dx * dx + dy * dy
    const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0
    const at: XY = [a[0] + dx * t, a[1] + dy * t]
    const d = Math.hypot(p[0] - at[0], p[1] - at[1])
    if (d < best.d) best = { d, at, z: l.z[i] + (l.z[i + 1] - l.z[i]) * t }
  }
  return best
}

/** 끝이 맞닿아 곧게 이어지는 길 토막을 한 줄로 */
export function joinCarry(lines: CarryLine[]): CarryLine[] {
  const pool = lines.filter((l) => l.pts.length >= 2).map((l) => ({ pts: [...l.pts], z: [...l.z], hw: l.hw }))
  for (;;) {
    let best: { i: number; j: number; ri: boolean; rj: boolean; s: number } | null = null
    for (let i = 0; i < pool.length; i++)
      for (let j = i + 1; j < pool.length; j++)
        for (const ri of [false, true])
          for (const rj of [false, true]) {
            const a = pool[i].pts
            const b = pool[j].pts
            // i의 끝(ri면 처음) ↔ j의 처음(rj면 끝)
            const pa = ri ? a[0] : a[a.length - 1]
            const pb = rj ? b[b.length - 1] : b[0]
            if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) > 0.8) continue
            const qa = ri ? a[Math.min(2, a.length - 1)] : a[Math.max(0, a.length - 3)]
            const qb = rj ? b[Math.max(0, b.length - 3)] : b[Math.min(2, b.length - 1)]
            const u = unit(qa, pa)
            const v = unit(pb, qb)
            const s = u[0] * v[0] + u[1] * v[1]
            if (s > 0.75 && (!best || s > best.s)) best = { i, j, ri, rj, s }
          }
    if (!best) return pool
    const a = pool[best.i]
    const b = pool[best.j]
    const ap = best.ri ? [...a.pts].reverse() : a.pts
    const az = best.ri ? [...a.z].reverse() : a.z
    const bp = best.rj ? [...b.pts].reverse() : b.pts
    const bz = best.rj ? [...b.z].reverse() : b.z
    pool[best.i] = { pts: [...ap, ...bp.slice(1)], z: [...az, ...bz.slice(1)], hw: Math.max(a.hw, b.hw) }
    pool.splice(best.j, 1)
  }
}

interface Station {
  p: XY
  u: XY
  s: number
  /** 왼쪽·오른쪽으로 면 끝까지 */
  l: number
  r: number
}

function stationsOf(line: CarryLine, step: number, has: (x: number, y: number) => boolean): Station[] {
  const out: Station[] = []
  let s = 0
  let next = 0
  for (let i = 1; i < line.pts.length; i++) {
    const [a, b] = [line.pts[i - 1], line.pts[i]]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (L < 1e-6) continue
    const u: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
    while (next <= s + L + 1e-9) {
      const t = next - s
      const p: XY = [a[0] + u[0] * t, a[1] + u[1] * t]
      if (has(p[0], p[1])) out.push({ p, u, s: next, l: 0, r: 0 })
      next += step
    }
    s += L
  }
  // 방향은 앞뒤 3 표본 평균 (꺾인 곳에서 거더가 뒤틀리지 않게)
  const us = out.map((q, i) => {
    let x = 0
    let y = 0
    for (let j = Math.max(0, i - 3); j <= Math.min(out.length - 1, i + 3); j++)
      if (Math.abs(out[j].s - q.s) < 3.5 * step) {
        x += out[j].u[0]
        y += out[j].u[1]
      }
    const L = Math.hypot(x, y) || 1
    return [x / L, y / L] as XY
  })
  out.forEach((q, i) => (q.u = us[i]))
  for (const q of out) {
    const ray = (sx: number) => {
      let last = 0
      for (let t = 0.5; t <= 40; t += 0.5) {
        if (!has(q.p[0] - q.u[1] * sx * t, q.p[1] + q.u[0] * sx * t)) break
        last = t
      }
      return last
    }
    q.l = ray(1)
    q.r = ray(-1)
  }
  return out
}

const sideAt = (q: Station, t: number): XY => [q.p[0] - q.u[1] * t, q.p[1] + q.u[0] * t]

export function buildStructs(inp: StructInput): StructResult {
  const { net, ins, decks, zAt, waterAt, onRoad, dims: dm, half, cell } = inp
  const meshes: StructMesh[] = []
  const covers = new Map<number, Poly[]>()
  const bag = new Map<string, StructMesh>()
  const put = (item: StructItem, cat: StructCat, name: string): number[] => {
    const k = `${item}_${cat}`
    let m = bag.get(k)
    if (!m) {
      m = { item, cat, name, tris: [] }
      bag.set(k, m)
      meshes.push(m)
    }
    return m.tris
  }
  const inPolys = (polys: Poly[]) => (x: number, y: number) => polys.some((p) => hasPt(p, x, y))

  /** 밑을 지나는 땅 길·선로: 기둥 자리로 얼마나 나쁜지 (0 = 좋음) */
  const lowSegs: { a: XY; b: XY; hw: number; rail: boolean }[] = []
  for (const e of net.edges) for (let i = 0; i + 1 < e.pts.length; i++) if (e.lv[i] < 0 || e.lv[i + 1] < 0) lowSegs.push({ a: e.pts[i], b: e.pts[i + 1], hw: e.hw, rail: e.rail })
  const badness = (segs: typeof lowSegs, x: number, y: number): number => {
    let bad = 0
    for (const s of segs) {
      const dx = s.b[0] - s.a[0]
      const dy = s.b[1] - s.a[1]
      const L2 = dx * dx + dy * dy
      const t = L2 ? Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / L2)) : 0
      const d = Math.hypot(x - s.a[0] - t * dx, y - s.a[1] - t * dy)
      if (s.rail) {
        if (d < 4) bad = Math.max(bad, 3)
      } else if (d < s.hw + 0.6) bad = Math.max(bad, s.hw >= 9 && d < 1.2 ? 0.25 : 1)
    }
    return bad
  }

  decks.forEach((dk, k) => {
    if (!dk) return
    const has = inPolys(dk.polys)
    const top = dk.zTop
    const lines = joinCarry(net.carry[k])
    if (ins[k].deck === 'underpass') return underpass(dk, k, has, lines)
    const walk = /보도/.test(dk.sub)
    const caps = net.caps[k]
    const others = decks.filter((o, j): o is Deck => !!o && j !== k && ins[j].deck !== 'underpass').map((o) => ({ o, has: inPolys(o.polys) }))
    const slab = put('bridges', 'slab', '다리·고가 상판')
    const wall = put('bridges', 'wall', '접속 경사로 옹벽')
    const rail = put('bridges', 'barrier', '다리·고가 난간')
    const pier = put('piers', 'pier', '다리·고가 기둥·교대')
    const ts = Math.min(SLAB, dk.thick)

    // ── 바닥판 윗면(도로 면을 꺼도 비지 않게)·밑면
    for (const p of dk.polys)
      for (const [a, b, c] of trisOf(p, 4)) {
        const f = (q: XY): P3 => [q[0], q[1], top(q[0], q[1]) - ts]
        slab.push(...f(a), ...f(c), ...f(b))
        for (const q of [a, b, c]) slab.push(q[0], q[1], top(q[0], q[1]))
      }
    // ── 둘레: 바닥판 옆면 / 옹벽 + 난간
    for (const p of dk.polys)
      for (const ring of [p.outer, ...p.holes])
        for (let i = 0; i < ring.length; i++) {
          const A = ring[i]
          const B = ring[(i + 1) % ring.length]
          const len = Math.hypot(B[0] - A[0], B[1] - A[1])
          if (len < 0.02) continue
          const n: XY = [(B[1] - A[1]) / len, -(B[0] - A[0]) / len]
          const m = Math.max(1, Math.ceil(len / 2))
          for (let j = 0; j < m; j++) {
            const a: XY = [A[0] + ((B[0] - A[0]) * j) / m, A[1] + ((B[1] - A[1]) * j) / m]
            const b: XY = [A[0] + ((B[0] - A[0]) * (j + 1)) / m, A[1] + ((B[1] - A[1]) * (j + 1)) / m]
            const c: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
            const zt = top(c[0], c[1])
            // 같은 구조물의 다른 조각이나 이어지는 상판과 맞닿은 변은 비움
            const ox = c[0] + n[0] * 0.8
            const oy = c[1] + n[1] * 0.8
            if (has(ox, oy) || others.some(({ o, has: h }) => h(ox, oy) && Math.abs(o.zTop(ox, oy) - zt) < 0.8)) continue
            const edge = Math.max(Math.abs(c[0]), Math.abs(c[1])) > half - 0.5
            const out = zAt(c[0] + n[0] * 0.7, c[1] + n[1] * 0.7)
            const wet = waterAt(c[0] + n[0] * 0.7, c[1] + n[1] * 0.7) !== null || waterAt(c[0], c[1]) !== null
            const far = zAt(c[0] + n[0] * 1.8, c[1] + n[1] * 1.8)
            const atCap = caps.some((q) => q.out[0] * n[0] + q.out[1] * n[1] > 0.45 && Math.hypot(q.at[0] - c[0], q.at[1] - c[1]) < q.hw * 1.6 + 6)
            const joined = !edge && !wet && (atCap ? Math.abs(far - zt) < 0.8 : onRoad(c[0] + n[0] * 1.8, c[1] + n[1] * 1.8) && Math.abs(far - zt) < 0.45)
            const za = top(a[0], a[1])
            const zb = top(b[0], b[1])
            if (joined) {
              quad(slab, [a[0], a[1], za - ts], [b[0], b[1], zb - ts], [b[0], b[1], zb], [a[0], a[1], za])
              continue
            }
            const solid = !wet && !edge && zt - dk.thick - out < SOLID
            if (solid) {
              const la = Math.min(zAt(a[0], a[1]), out) - 0.6
              const lb = Math.min(zAt(b[0], b[1]), out) - 0.6
              quad(wall, [a[0], a[1], Math.min(la, za)], [b[0], b[1], Math.min(lb, zb)], [b[0], b[1], zb], [a[0], a[1], za])
            } else quad(slab, [a[0], a[1], za - ts], [b[0], b[1], zb - ts], [b[0], b[1], zb], [a[0], a[1], za])
            // 난간: 안쪽으로 25cm 두께 (모형 가장자리에서 잘린 변·땅과 30cm 안 차이인 옹벽 끝은 없음)
            if (edge || dk.rail <= 0 || (solid && zt - out < 0.3)) continue
            const w = walk ? 0.08 : 0.25
            const ai: XY = [a[0] - n[0] * w, a[1] - n[1] * w]
            const bi: XY = [b[0] - n[0] * w, b[1] - n[1] * w]
            quad(rail, [a[0], a[1], za], [b[0], b[1], zb], [b[0], b[1], zb + dk.rail], [a[0], a[1], za + dk.rail])
            quad(rail, [bi[0], bi[1], zb], [ai[0], ai[1], za], [ai[0], ai[1], za + dk.rail], [bi[0], bi[1], zb + dk.rail])
            quad(rail, [a[0], a[1], za + dk.rail], [b[0], b[1], zb + dk.rail], [bi[0], bi[1], zb + dk.rail], [ai[0], ai[1], za + dk.rail])
          }
        }

    // ── 길 줄마다: 떠 있는 구간 → 거더·교대·기둥
    const span = /보도/.test(dk.sub) ? dm.spanWalk : dk.kind === 'overpass' ? dm.spanOver : dm.spanRoad
    for (const line of lines) {
      const st = stationsOf(line, 1, has)
      if (st.length < 3) continue
      const gap = st.map((q) => {
        const w = waterAt(q.p[0], q.p[1])
        return top(q.p[0], q.p[1]) - dk.thick - (w !== null ? Math.min(w, zAt(q.p[0], q.p[1])) - 1 : zAt(q.p[0], q.p[1]))
      })
      const segs = lowSegs.filter((s) => {
        const [x0, y0, x1, y1] = dk.bbox
        return Math.max(s.a[0], s.b[0]) > x0 - 25 && Math.min(s.a[0], s.b[0]) < x1 + 25 && Math.max(s.a[1], s.b[1]) > y0 - 25 && Math.min(s.a[1], s.b[1]) < y1 + 25
      })
      let i0 = -1
      for (let i = 0; i <= st.length; i++) {
        const open = i < st.length && gap[i] >= SOLID && (i0 < 0 || st[i].s - st[i - 1].s < 1.5)
        if (open && i0 < 0) i0 = i
        if (open || i0 < 0) continue
        const run = st.slice(i0, i)
        const [i00, i11] = [i0, i - 1]
        i0 = i < st.length && gap[i] >= SOLID ? i : -1
        if (run.length < 3) continue
        const Lo = run[run.length - 1].s - run[0].s
        // 거더: 폭의 62%, 상판 두께까지
        if (dk.thick > ts + 0.1)
          for (let q = 0; q + 1 < run.length; q += 2) {
            const a = run[q]
            const b = run[Math.min(run.length - 1, q + 2)]
            const z = (s: Station, d: number) => top(s.p[0], s.p[1]) - d
            const [al, ar] = [sideAt(a, a.l * 0.62), sideAt(a, -a.r * 0.62)]
            const [bl, br] = [sideAt(b, b.l * 0.62), sideAt(b, -b.r * 0.62)]
            const [ta, tb, ba, bb] = [z(a, ts * 0.6), z(b, ts * 0.6), z(a, dk.thick), z(b, dk.thick)]
            quad(slab, [ar[0], ar[1], ba], [br[0], br[1], bb], [br[0], br[1], tb], [ar[0], ar[1], ta])
            quad(slab, [bl[0], bl[1], bb], [al[0], al[1], ba], [al[0], al[1], ta], [bl[0], bl[1], tb])
            quad(slab, [al[0], al[1], ba], [bl[0], bl[1], bb], [br[0], br[1], bb], [ar[0], ar[1], ba])
          }
        // 교대: 옹벽·땅에서 떠오르는 자리마다 (모형 가장자리에서 잘린 끝은 없음)
        for (const [q, sgn, at] of [
          [run[0], 1, i00],
          [run[run.length - 1], -1, i11],
        ] as const) {
          if (at === 0 || at === st.length - 1) {
            const [x, y] = q.p
            if (Math.max(Math.abs(x), Math.abs(y)) > half - 3) continue
          }
          const th = walk ? 0.5 : 1
          const back: Station = { ...q, p: [q.p[0] - q.u[0] * sgn * th, q.p[1] - q.u[1] * sgn * th] }
          const ring: XY[] = sgn > 0 ? [sideAt(back, -q.r + 0.05), sideAt(q, -q.r + 0.05), sideAt(q, q.l - 0.05), sideAt(back, q.l - 0.05)] : [sideAt(q, -q.r + 0.05), sideAt(back, -q.r + 0.05), sideAt(back, q.l - 0.05), sideAt(q, q.l - 0.05)]
          const lo = Math.min(...ring.map((p) => zAt(p[0], p[1])), zAt(q.p[0] + q.u[0] * sgn * 3, q.p[1] + q.u[1] * sgn * 3)) - 1
          prism(pier, ring, () => lo, (p) => top(p[0], p[1]) - ts * 0.5)
        }
        // 기둥
        const n = Math.round(Lo / span)
        if (n < 2 || Lo < 20) continue
        for (let j = 1; j < n; j++) {
          const s0 = run[0].s + (Lo * j) / n
          let best: { cost: number; q: Station; cols: number[]; wide: boolean } | null = null
          for (const q of run) {
            const off = Math.abs(q.s - s0)
            if (off > span * 0.38) continue
            const B = q.l + q.r
            const mid = (q.l - q.r) / 2
            const lays: { cols: number[]; wide: boolean; c: number }[] = B < 5 ? [{ cols: [mid], wide: false, c: 0 }] : B < 11 ? [{ cols: [mid], wide: false, c: 0 }, { cols: [mid - B / 2 + 0.8, mid + B / 2 - 0.8], wide: true, c: 0.3 }] : B < 19 ? [{ cols: [mid - B * 0.24, mid + B * 0.24], wide: false, c: 0 }, { cols: [mid], wide: false, c: 0.25 }, { cols: [mid - B / 2 + 0.9, mid + B / 2 - 0.9], wide: true, c: 0.3 }] : [{ cols: Array.from({ length: Math.ceil(B / 9) }, (_, t) => mid - B / 2 + (B * (t + 0.5)) / Math.ceil(B / 9)), wide: false, c: 0 }]
            for (const l of lays) {
              const bad = l.cols.reduce((t, c) => {
                const [x, y] = sideAt(q, c)
                return t + badness(segs, x, y)
              }, 0)
              const cost = bad * 4 + l.c + (off / span) * 0.8
              if (!best || cost < best.cost) best = { cost, q, cols: l.cols, wide: l.wide }
            }
          }
          // 어디에 두어도 밑 길 한가운데면 세우지 않음 (그 경간은 길게)
          if (!best || best.cost >= 4) continue
          const { q, cols } = best
          const wet = waterAt(q.p[0], q.p[1]) !== null
          const zu = top(q.p[0], q.p[1]) - dk.thick
          dk.piers.push({ c: q.p, along: q.u, half: (q.l + q.r) * 0.4, th: 0.8 })
          const foot = (x: number, y: number) => Math.min(zAt(x, y), waterAt(x, y) ?? Infinity) - 1.2
          if (wet || dk.kind === 'bridge' && ins[k].rail) {
            // 물길 방향 벽 기둥 (양 끝 둥글게)
            const hw = ((q.l + q.r) / 2) * 0.8
            const mid = (q.l - q.r) / 2
            const t = walk ? 0.35 : 0.7
            const ring: XY[] = []
            for (let a = 0; a <= 6; a++) ring.push(offs(q, mid + hw - t + t * Math.sin((a * Math.PI) / 6), t * Math.cos((a * Math.PI) / 6)))
            for (let a = 0; a <= 6; a++) ring.push(offs(q, mid - hw + t - t * Math.sin((a * Math.PI) / 6), -t * Math.cos((a * Math.PI) / 6)))
            const lo = foot(q.p[0], q.p[1])
            prism(pier, ring, () => lo, () => zu + 0.02, false)
            continue
          }
          // 코핑(가로보) + 둥근 기둥
          const tall = zu - zAt(q.p[0], q.p[1])
          const ch = walk ? 0 : Math.min(1.3, tall * 0.22)
          const B = q.l + q.r
          const mid = (q.l - q.r) / 2
          if (ch > 0.2) {
            const w = best.wide ? B / 2 : B * 0.4
            const ring = [offs(q, mid - w, -0.9), offs(q, mid - w, 0.9), offs(q, mid + w, 0.9), offs(q, mid + w, -0.9)]
            // 양 끝이 얇은 T자: 가운데 두께 ch, 끝은 그 절반
            const lo = (p: XY) => {
              const t = Math.abs((p[0] - q.p[0]) * -q.u[1] + (p[1] - q.p[1]) * q.u[0] - mid) / w
              return zu - ch * (best!.wide || cols.length > 1 ? 1 : 1 - 0.5 * t)
            }
            const c0 = [offs(q, mid - w * 0.35, -0.9), offs(q, mid - w * 0.35, 0.9)]
            const c1 = [offs(q, mid + w * 0.35, -0.9), offs(q, mid + w * 0.35, 0.9)]
            const hi = () => zu + 0.02
            if (cols.length > 1) prism(pier, ring.reverse(), lo, hi)
            else {
              const mlo = () => zu - ch
              prism(pier, [ring[1], ring[0], c0[0], c0[1]], (p) => (p === c0[0] || p === c0[1] ? mlo() : zu - ch * 0.5), hi)
              prism(pier, [c0[1], c0[0], c1[0], c1[1]], mlo, hi)
              prism(pier, [c1[1], c1[0], ring[3], ring[2]], (p) => (p === c1[0] || p === c1[1] ? mlo() : zu - ch * 0.5), hi)
            }
          }
          const rad = walk ? 0.4 : cols.length === 1 ? 1.1 : 0.75
          for (const c of cols) {
            const o = sideAt(q, c)
            const ring: XY[] = Array.from({ length: 14 }, (_, a) => [o[0] + rad * Math.cos((a * Math.PI) / 7), o[1] + rad * Math.sin((a * Math.PI) / 7)])
            const lo = foot(o[0], o[1])
            prism(pier, ring, () => lo, () => zu - ch + 0.05, false)
          }
        }
      }
    }
  })
  return { meshes: meshes.filter((m) => m.tris.length), covers }

  function underpass(dk: Deck, k: number, has: (x: number, y: number) => boolean, lines: CarryLine[]) {
    const floor = dk.zTop
    const thick = dk.thick
    const wall = put('underpass', 'wall', '지하차도 옹벽')
    const cov = put('underpass', 'cover', '지하차도 덮개')
    const rim = put('underpass', 'rim', '지하차도 둘레')
    const fl = put('underpass', 'floor', '지하차도 바닥')
    for (const p of dk.polys) for (const t of trisOf(p, 4)) for (const q of t) fl.push(q[0], q[1], floor(q[0], q[1]))
    const polys: Poly[] = []
    const line = [...lines].sort((a, b) => b.pts.length - a.pts.length)[0]
    if (line) {
      const st = stationsOf(line, 1, has)
      const depth = st.map((q) => zAt(q.p[0], q.p[1]) - floor(q.p[0], q.p[1]))
      // 위로 지나는 길·선로마다 덮는 구간
      const iv: [number, number][] = []
      for (const c of net.crossings) {
        if (c.deck !== k) continue
        let bi = -1
        let bd = 6
        st.forEach((q, i) => {
          const d = Math.hypot(q.p[0] - c.at[0], q.p[1] - c.at[1])
          if (d < bd) {
            bd = d
            bi = i
          }
        })
        if (bi < 0) continue
        const q = st[bi]
        const sin = Math.max(0.35, Math.abs(q.u[0] * c.dir[1] - q.u[1] * c.dir[0]))
        const cos = Math.abs(q.u[0] * c.dir[0] + q.u[1] * c.dir[1])
        const h = (c.hw + 1.5) / sin + (Math.max(q.l, q.r) * Math.min(cos, 0.7)) / sin
        iv.push([q.s - h, q.s + h])
      }
      iv.sort((a, b) => a[0] - b[0])
      const run: [number, number][] = []
      for (const [a, b] of iv) {
        const last = run[run.length - 1]
        if (last && a - last[1] < 18) last[1] = Math.max(last[1], b)
        else run.push([a, b])
      }
      for (const [a, b] of run) {
        const qs = st.filter((q, i) => q.s >= a && q.s <= b && depth[i] > thick + 2.2)
        if (qs.length < 3) continue
        const pick = qs.filter((_, i) => i % 3 === 0 || i === qs.length - 1)
        const L = pick.map((q) => sideAt(q, q.l + 0.6))
        const R = pick.map((q) => sideAt(q, -q.r - 0.6))
        polys.push({ outer: [...R, ...[...L].reverse()], holes: [] })
        const hi = (p: XY) => zAt(p[0], p[1]) + 0.01
        const lo = (p: XY) => zAt(p[0], p[1]) - thick
        for (let i = 0; i + 1 < pick.length; i++) {
          const [l0, l1, r0, r1] = [L[i], L[i + 1], R[i], R[i + 1]]
          quad(cov, [r0[0], r0[1], hi(r0)], [r1[0], r1[1], hi(r1)], [l1[0], l1[1], hi(l1)], [l0[0], l0[1], hi(l0)])
          quad(cov, [l0[0], l0[1], lo(l0)], [l1[0], l1[1], lo(l1)], [r1[0], r1[1], lo(r1)], [r0[0], r0[1], lo(r0)])
        }
        // 입구 이마 (땅 위로 90cm 흉벽)
        for (const i of [0, pick.length - 1]) {
          const [l, r] = [L[i], R[i]]
          const q = pick[i]
          const s = i ? 0.3 : -0.3
          const ring: XY[] = [r, l, [l[0] + q.u[0] * s, l[1] + q.u[1] * s], [r[0] + q.u[0] * s, r[1] + q.u[1] * s]]
          prism(cov, i ? ring.reverse() : ring, lo, (p) => zAt(p[0], p[1]) + 0.9)
        }
      }
    }
    covers.set(k, polys)
    const covered = inPolys(polys)
    const W = Math.max(3, cell * 1.6 + 1)
    for (const p of dk.polys)
      for (const ring of [p.outer, ...p.holes])
        for (let i = 0; i < ring.length; i++) {
          const A = ring[i]
          const B = ring[(i + 1) % ring.length]
          const len = Math.hypot(B[0] - A[0], B[1] - A[1])
          if (len < 0.02) continue
          const n: XY = [(B[1] - A[1]) / len, -(B[0] - A[0]) / len]
          const m = Math.max(1, Math.ceil(len / 2))
          const at = (t: number, o: number): XY => [A[0] + ((B[0] - A[0]) * t) / m + n[0] * o, A[1] + ((B[1] - A[1]) * t) / m + n[1] * o]
          for (let j = 0; j < m; j++) {
            const [a, b] = [at(j, 0), at(j + 1, 0)]
            const c = at(j + 0.5, 0)
            if (has(c[0] + n[0] * 0.5, c[1] + n[1] * 0.5) || Math.max(Math.abs(c[0]), Math.abs(c[1])) > half - 0.5) continue
            const [ao, bo] = [at(j, 0.3), at(j + 1, 0.3)]
            const [aw, bw] = [at(j, W), at(j + 1, W)]
            const g = (q: XY) => zAt(q[0], q[1])
            const cv = covered(c[0], c[1])
            const d = g(c) - floor(c[0], c[1])
            // 둘레 땅 띠 (파낸 지형 면과 옹벽 사이를 덮음)
            quad(rim, [a[0], a[1], g(a) + 0.02], [aw[0], aw[1], g(aw) + 0.02], [bw[0], bw[1], g(bw) + 0.02], [b[0], b[1], g(b) + 0.02])
            const cap = net.caps[k].some((q) => q.out[0] * n[0] + q.out[1] * n[1] > 0.7 && Math.hypot(q.at[0] - c[0], q.at[1] - c[1]) < q.hw * 1.6 + 6)
            if (d < 0.25 || cap) continue
            const up = cv ? -thick : Math.min(0.9, d)
            quad(wall, [b[0], b[1], floor(b[0], b[1]) - 0.4], [a[0], a[1], floor(a[0], a[1]) - 0.4], [a[0], a[1], g(a) + up], [b[0], b[1], g(b) + up])
            if (cv) continue
            quad(wall, [ao[0], ao[1], g(ao) - 0.3], [bo[0], bo[1], g(bo) - 0.3], [bo[0], bo[1], g(b) + up], [ao[0], ao[1], g(a) + up])
            quad(wall, [a[0], a[1], g(a) + up], [ao[0], ao[1], g(a) + up], [bo[0], bo[1], g(b) + up], [b[0], b[1], g(b) + up])
          }
        }
  }
}

/** 줄 옆으로 t, 앞으로 f 떨어진 점 */
const offs = (q: Station, t: number, f: number): XY => [q.p[0] - q.u[1] * t + q.u[0] * f, q.p[1] + q.u[0] * t + q.u[1] * f]

function hasPt(p: Poly, x: number, y: number): boolean {
  const ring = (r: XY[]) => {
    let inside = false
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside
    return inside
  }
  return ring(p.outer) && !p.holes.some(ring)
}

function* trisOf(p: Poly, e: number): Generator<[XY, XY, XY]> {
  const { pts, tris } = triangulate(p, e)
  for (let i = 0; i < tris.length; i += 3) yield [pts[tris[i]], pts[tris[i + 1]], pts[tris[i + 2]]]
}

// 다리 밑을 지나는 길 (2026-12-23 사용자: "다리 아래 도로가 있는데 둘이 겹쳐서 다리 아래 도로가 사라짐" — 제2광천교 밑 천변 도로).
// 예전엔 다리 자리의 도로·보도를 모두 상판 위로 보아, 밑길이 지워지고 상판이 밑길 높이로 끌려 내려갔음.
// 밑길 = 다리 위 길과 마디 없이 엇갈리는 중심선(roadNet.underPaths), 또는 다리 밖 땅이 상판보다 훨씬 낮은 면.
// 밑길은 땅에 두고, 상판 밑에 지나다닐 높이가 나오게 땅을 길 따라 완만하게 낮춘다.

import { polyArea } from './contour'
import type { TerrainGrid } from '../lib/terrain'
import { alongUnder, deckAt, inPoly, type Deck, type UnderRoad } from './bridges'
import type { Poly, XY } from './deckLevels'
import { alongLine, type DeckJoin, type RoadNet } from './roadNet'
import { ribbon } from './streetDetail'

/** 상판 밑에서 밑길까지 비워 둘 높이 (m) */
const CLEAR = { road: 2.5, walk: 2.2 }
/** 밑길이 다리 밖에서 원래 땅으로 돌아가는 경사 */
const DIP = 0.1
/** 밑길을 다리 밖에서 늘 고르는 거리 (m) */
const NEAR = 30
/** 나란한 다리 사이가 이보다 좁으면 그 틈도 다리 밑으로 보고 곧게 이음 (m) — 틈에 남은 높은 땅 때문에 밑길이 솟지 않게 */
const GAP = 25

type Box = [number, number, number, number]
const boxOf = (polys: Poly[]): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const p of polys)
    for (const [x, y] of p.outer) {
      b[0] = Math.min(b[0], x)
      b[1] = Math.min(b[1], y)
      b[2] = Math.max(b[2], x)
      b[3] = Math.max(b[3], y)
    }
  return b
}
const holds = (polys: Poly[], p: XY) => polys.some((q) => inPoly(p, q))

/** 밑길 차도 가장자리에서 이만큼 안이면 그 길의 인도 (m) */
const BY_LOW = 8

/** 길 가운데에서 떨어진 거리와 가장 가까운 자리 */
export function nearPath(pts: XY[], x: number, y: number): { d: number; i: number } {
  let d = Infinity
  let i = 0
  for (let k = 0; k < pts.length; k++) {
    const e = (pts[k][0] - x) ** 2 + (pts[k][1] - y) ** 2
    if (e < d) [d, i] = [e, k]
  }
  return { d: Math.sqrt(d), i }
}

/** 고리 변까지 거리 */
function edgeDist(r: XY[], x: number, y: number): number {
  let best = Infinity
  for (let i = 0; i < r.length; i++) {
    const [a, b] = [r[i], r[(i + 1) % r.length]]
    const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
    const L2 = sx * sx + sy * sy
    const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / L2)) : 0
    best = Math.min(best, (a[0] + sx * t - x) ** 2 + (a[1] + sy * t - y) ** 2)
  }
  return Math.sqrt(best)
}

/**
 * 도로 면이 다리 위 길을 싣고 있는지: 다리 위 길이 드나드는 곳의 바로 안과 바로 밖이 모두 그 면.
 * (2026-12-26 유덕교: 넓은 길이 짧은 다리 밑을 지나면 밑길 폭이 상판을 다 덮어, 위아래 길을 합친 도로 면이 통째로 밑길로 잡혔음 →
 *  다리 위 도로가 사라지고, 앞뒤 둑까지 밑길 높이로 파였음)
 */
export function carriesOver(p: Poly, deck: Poly[], joins: DeckJoin[]): boolean {
  return joins.some((j) => {
    let [inn, out] = [0, 0]
    for (let k = 0; k < 16; k++) {
      const q: XY = [j.x + 3 * Math.cos((k * Math.PI) / 8), j.y + 3 * Math.sin((k * Math.PI) / 8)]
      if (!inPoly(q, p)) continue
      if (holds(deck, q)) inn++
      else out++
    }
    return inn > 2 && out > 2
  })
}

/** 도로 면 중 밑길의 면: 다리 자리 안 부분이 거의 밑길을 따라가고, 다리 밖으로 이어지는 것 (다리 위 길의 면은 아님) */
export function underSurfaces(roads: Poly[], deck: Poly[], paths: UnderRoad[], joins: DeckJoin[] = []): Poly[] {
  if (!paths.length) return []
  const D = boxOf(deck)
  return roads.filter((p) => {
    const b = boxOf([p])
    const [x0, y0, x1, y1] = [Math.max(b[0], D[0]), Math.max(b[1], D[1]), Math.min(b[2], D[2]), Math.min(b[3], D[3])]
    if (x0 >= x1 || y0 >= y1) return false
    if (!p.outer.some((q) => !holds(deck, q))) return false
    const step = Math.max(1, Math.min(4, Math.sqrt(((x1 - x0) * (y1 - y0)) / 2000)))
    let n = 0
    let on = 0
    for (let x = x0 + step / 2; x < x1; x += step)
      for (let y = y0 + step / 2; y < y1; y += step) {
        if (!inPoly([x, y], p) || !holds(deck, [x, y])) continue
        n++
        if (paths.some((u) => nearPath(u.pts, x, y).d < u.w / 2 + 4)) on++
      }
    // 밑길이 지나지 않는 면이 다리 자리에 살짝 겹친 것은 옆 다리 끝의 윗길 (2026-12-26 유촌1교 끝 네거리가 밑길 높이로 3m 꺼졌음)
    if (n * step * step < polyArea(p) * 0.05 && !paths.some((u) => u.pts.some((q) => inPoly(q, p)))) return false
    return n * step * step > 4 && on / n >= 0.7 && !carriesOver(p, deck, joins)
  })
}

/** 다리 앞뒤 도로 면의 폭을 볼 거리·한쪽으로 볼 폭 (m) */
const FRONT = [2, 8, 14]
const SIDE = 30

/**
 * 밑길 중 면이 없는 자리(자료가 다리에서 끊어 그린 곳)를 띠로 메움. 띠의 폭은 다리 바로 앞뒤 도로 면의 폭
 * (2026-12-27 광주 우산교: 40m 넓이 도로가 다리 밑에서만 중심선에 적힌 7m로 좁아져 흙바닥이 보였음)
 */
export function underStrips(deck: Poly[], paths: UnderRoad[], surfaces: Poly[], paved: (x: number, y: number) => boolean = () => false): Poly[] {
  const out: Poly[] = []
  /** 다리 밖 k번째 점부터 s쪽으로 나가며 본 도로 면의 [왼쪽, 오른쪽] 폭. 여러 거리에서 재어 좁은 쪽 (옆길·네거리의 벌어진 데는 뺌) */
  const front = (u: UnderRoad, k: number, s: number): [number, number] => {
    const got = FRONT.flatMap((d) => {
      const i = k + s * d
      const [a, p, b] = [u.pts[i - 1], u.pts[i], u.pts[i + 1]]
      if (!a || !b || holds(deck, p) || !paved(p[0], p[1])) return []
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const n: XY = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]
      return [
        [1, -1].map((q) => {
          let t = 0
          while (t < SIDE && paved(p[0] + n[0] * q * (t + 1), p[1] + n[1] * q * (t + 1))) t++
          return t
        }),
      ]
    })
    return [0, 1].map((q) => Math.max(u.w / 2, got.length < 2 ? 0 : Math.min(...got.map((g) => g[q])))) as [number, number]
  }
  for (const u of paths) {
    const bare = u.pts.map((p) => holds(deck, p) && !surfaces.some((q) => inPoly(p, q)))
    for (let i = 0; i < bare.length; i++) {
      if (!bare[i]) continue
      let j = i
      while (j + 1 < bare.length && bare[j + 1]) j++
      if (j - i >= 3) {
        const seg = u.pts.slice(Math.max(0, i - 2), j + 3)
        const [A, B] = [front(u, i, -1), front(u, j, 1)]
        const mid = ribbon(seg, 2)
        const [left, right] = [mid.left, mid.right].map((side, q) =>
          side.map((p, k): XY => {
            const half = A[q] + ((B[q] - A[q]) * k) / Math.max(1, side.length - 1)
            return [seg[k][0] + (p[0] - seg[k][0]) * half, seg[k][1] + (p[1] - seg[k][1]) * half]
          }),
        )
        const ring = [...left, ...[...right].reverse()] as XY[]
        const area = ring.reduce((s, q, k) => s + q[0] * ring[(k + 1) % ring.length][1] - q[1] * ring[(k + 1) % ring.length][0], 0)
        out.push({ outer: area < 0 ? ring.reverse() : ring, holes: [] })
      }
      i = j
    }
  }
  return out
}

/** 다리 위 인도로 볼 옆 변에서의 거리 (m) */
export const SIDEWALK = 5
/** 상판 옆 변에 붙어 다리를 따라가는 조각인지 = 다리 위 인도 */
export function alongSide(p: Poly, dk: Deck): boolean {
  const ring = alongLine([...p.outer, p.outer[0]], 2).map((q) => q.p)
  const t = ring.map(([x, y]) => (x - dk.c[0]) * dk.u[0] + (y - dk.c[1]) * dk.u[1])
  const v = ring.map(([x, y]) => (x - dk.c[0]) * dk.v[0] + (y - dk.c[1]) * dk.v[1])
  const long = Math.max(...t) - Math.min(...t)
  if (ring.length < 6 || long < 12 || long < 2 * (Math.max(...v) - Math.min(...v))) return false
  const sides = dk.polys.flatMap((q) => q.outer.map((a, k): [XY, XY] => [a, q.outer[(k + 1) % q.outer.length]])).filter(([a, b]) => Math.abs((b[0] - a[0]) * dk.u[0] + (b[1] - a[1]) * dk.u[1]) > 0.8 * Math.hypot(b[0] - a[0], b[1] - a[1]))
  const by = ring.filter(([x, y]) =>
    sides.some(([a, b]) => {
      const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
      const k = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / (sx * sx + sy * sy || 1)))
      return Math.hypot(a[0] + sx * k - x, a[1] + sy * k - y) < SIDEWALK + 0.5
    }),
  ).length
  return by > ring.length * 0.85
}

/**
 * 상판 자리의 인도 조각이 밑길의 인도인지: 밑길(차도)을 나란히 따라가며 상판을 비스듬히·가로로 건너감.
 * 나란히 붙은 다리 여럿이면 바로 밖이 옆 다리라 높이로는 못 가림 (exitsBelow) — 밑길 인도가 본선 위에 띠로 얹혔음 (2026-12-27 무진교 천변좌하로)
 */
export function walksBeneath(p: Poly, dk: Deck): boolean {
  if (/보도|육교/.test(dk.sub)) return false
  const roads = (dk.under ?? []).filter((u) => !u.walk && u.pts.length > 4)
  if (!roads.length) return false
  const ring = alongLine([...p.outer, p.outer[0]], 1.5).map((q) => q.p)
  if (ring.length < 6) return false
  // (밑길 옆에 80% 넘게 든 것만 자세히 — 긴 인도는 점이 천 개가 넘음)
  const beside = roads.map((u) => {
    const [a, b, c, d] = boxOf([{ outer: u.pts, holes: [] }])
    const far = u.w / 2 + BY_LOW
    const at: { i: number; k: number }[] = []
    ring.forEach(([x, y], k) => {
      if (x < a - far || x > c + far || y < b - far || y > d + far) return
      const q = nearPath(u.pts, x, y)
      if (q.d <= far) at.push({ i: q.i, k })
    })
    return at
  })
  if (!beside.some((at) => at.length > ring.length * 0.8)) return false
  // 긴 방향: 한 점에서 가장 먼 점, 그 점에서 다시 가장 먼 점
  const farthest = (o: XY) => ring.reduce((m, q) => ((q[0] - o[0]) ** 2 + (q[1] - o[1]) ** 2 > (m[0] - o[0]) ** 2 + (m[1] - o[1]) ** 2 ? q : m), o)
  const e0 = farthest(ring[0])
  const e1 = farthest(e0)
  const far = Math.hypot(e1[0] - e0[0], e1[1] - e0[1])
  if (far < 5) return false
  const dir: XY = [(e1[0] - e0[0]) / far, (e1[1] - e0[1]) / far]
  if (Math.abs(dir[0] * dk.u[0] + dir[1] * dk.u[1]) > 0.9) return false
  return roads.some((u, r) => {
    const at = beside[r]
    if (at.length <= ring.length * 0.8) return false
    const along = at.filter(({ i }) => {
      const [a, b] = [u.pts[Math.max(0, i - 3)], u.pts[Math.min(u.pts.length - 1, i + 3)]]
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      return Math.abs((b[0] - a[0]) * dir[0] + (b[1] - a[1]) * dir[1]) / L > 0.8
    }).length
    return along > at.length * 0.6
  })
}

/** 면이 다리 자리를 드나드는 곳의 바깥 땅이 모두 상판보다 drop m 넘게 낮은지 (= 밑으로 지나감) */
export function exitsBelow(p: Poly, dk: Deck, ground: (x: number, y: number) => number, drop: number): boolean {
  const b = boxOf([p])
  if (b[2] < dk.bbox[0] || b[0] > dk.bbox[2] || b[3] < dk.bbox[1] || b[1] > dk.bbox[3]) return false
  let n = 0
  let low = 0
  for (const q of dk.polys)
    for (const { p: e, dir } of alongLine([...q.outer, q.outer[0]], 1.5)) {
      // 반시계 고리의 바깥 = 오른쪽
      const o: XY = [e[0] + dir[1] * 1.5, e[1] - dir[0] * 1.5]
      if (holds(dk.polys, o) || !inPoly(o, p)) continue
      const g = ground(o[0], o[1])
      // (값이 없으면 근거로 안 봄 — 나란히 붙은 옆 다리로 나감)
      if (!Number.isFinite(g)) continue
      n++
      if (dk.zTop(e[0], e[1]) - g > drop) low++
    }
  return n >= 2 && low / n >= 0.8
}

/** 면이 다리 상판을 덮는 몫 (0~1) */
export function covers(p: Poly, dk: Pick<Deck, 'polys' | 'bbox'>): number {
  const [x0, y0, x1, y1] = dk.bbox
  const step = Math.max(1, Math.sqrt(((x1 - x0) * (y1 - y0)) / 900))
  let n = 0
  let on = 0
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let y = y0 + step / 2; y < y1; y += step) {
      if (!holds(dk.polys, [x, y])) continue
      n++
      if (inPoly([x, y], p)) on++
    }
  return n ? on / n : 0
}

/** 다리 밑을 지나는 보도 중심선: 다리 자리를 드나드는 곳의 바깥 땅이 모두 상판보다 1.5m 넘게 낮은 것 */
export function underWalks(dk: Deck, net: RoadNet, width: (i: number) => number, ground: (x: number, y: number) => number, others: Deck[] = []): UnderRoad[] {
  const out: UnderRoad[] = []
  const [x0, y0, x1, y1] = dk.bbox
  net.lines.forEach((l, i) => {
    if (l.every((q) => q[0] < x0) || l.every((q) => q[0] > x1) || l.every((q) => q[1] < y0) || l.every((q) => q[1] > y1)) return
    if (!alongLine(l, 1).some(({ p }) => holds(dk.polys, p))) return
    const seq = alongLine(net.chain(i, 40).pts, 1).map(({ p }) => p)
    const inn = seq.map((p) => holds(dk.polys, p))
    // 다리 밑길을 따라가는 보도(밑길의 인도)는 나가는 자리의 땅을 보지 않음 — 모퉁이를 돌아 교대·둑에 붙은 끝이 상판 높이라, 상판 위에 가로로 깔렸음 (2026-12-26 유덕교)
    const beside = alongUnder([dk], seq)
    /** 다리를 드나드는 곳마다 상판에서 바깥 땅까지 내려가는 높이 */
    const drops: number[] = []
    /** 한쪽 옆변으로 들어와 맞은편 옆변으로 나가는지 */
    let across = true
    let into = -1
    for (let k = 0; k + 1 < seq.length; k++) {
      if (inn[k] === inn[k + 1]) continue
      const step = inn[k] ? 1 : -1
      const e = inn[k] ? k : k + 1
      let o = Math.max(0, Math.min(seq.length - 1, e + 4 * step))
      // 나란한 옆 다리 밑으로 이어지면 그 다리 너머의 땅에서 (2026-12-26 유촌3교: 다리 셋 밑을 지나는 산책로가 상판 위에 비스듬히 깔렸음)
      if (others.some((q) => q !== dk && q.kind === 'bridge' && holds(q.polys, seq[o]))) {
        let m = e
        while (seq[m] && others.some((q) => q.kind === 'bridge' && holds(q.polys, seq[m]))) m += step
        if (!seq[m]) continue
        o = Math.max(0, Math.min(seq.length - 1, m + 3 * step))
      }
      drops.push(dk.zTop(seq[e][0], seq[e][1]) - ground(seq[o][0], seq[o][1]))
      if (step < 0) into = e
      else {
        const side = (q: XY) => (q[0] - dk.c[0]) * dk.v[0] + (q[1] - dk.c[1]) * dk.v[1]
        across &&= into >= 0 && Math.abs(side(seq[e]) - side(seq[into])) > Math.max(5, 1.4 * dk.W)
        into = -1
      }
    }
    // 차도를 가로질러 상판을 건너는 보도는 없음 → 한쪽 끝만 뚜렷이 낮아도 밑으로 지나감
    const low = drops.filter((v) => v > 1.5).length
    if (!beside && !(low > 0 && (low === drops.length || across))) return
    const first = inn.indexOf(true)
    const last = inn.lastIndexOf(true)
    const pts = seq.slice(Math.max(0, first - 20), last + 21)
    if (pts.length > 1 && !out.some((u) => pts.filter((p) => nearPath(u.pts, p[0], p[1]).d < 1).length > pts.length / 2)) out.push({ pts, w: width(i), walk: true })
  })
  return out
}

/** 밑길 위에 선 교각은 길을 비켜, 남는 자리에만 (상판 밖으로 삐져나온 부분도 뺌) */
export function clearPiers(dk: Deck, zAt: (x: number, y: number) => number): void {
  if (!dk.under?.length) return
  const tall = (q: Deck['piers'][number]) => dk.zTop(q.c[0], q.c[1]) - dk.thick - zAt(q.c[0], q.c[1]) > 0.5
  dk.piers = dk.piers.flatMap((p) => {
    const v: XY = [-p.along[1], p.along[0]]
    const free = (t: number) =>
      holds(dk.polys, [p.c[0] + v[0] * t, p.c[1] + v[1] * t]) &&
      dk.under!.every((u) => nearPath(u.pts, p.c[0] + v[0] * t, p.c[1] + v[1] * t).d > u.w / 2 + 0.8)
    const out: Deck['piers'] = []
    const n = Math.max(2, Math.ceil(p.half * 4))
    let from: number | null = null
    let whole = true
    for (let k = 0; k <= n + 1; k++) {
      const t = -p.half + (2 * p.half * Math.min(k, n)) / n
      const ok = k <= n && free(t)
      if (!ok && k <= n) whole = false
      if (ok && from === null) from = t
      if (!ok && from !== null) {
        const to = k > n ? p.half : t - (2 * p.half) / n
        if (to - from >= 1) out.push({ ...p, c: [p.c[0] + (v[0] * (from + to)) / 2, p.c[1] + (v[1] * (from + to)) / 2], half: (to - from) / 2 })
        from = null
      }
    }
    return (whole ? [p] : out).filter(tall)
  })
}

/** 밑길에 딸린 차로로 볼 가장 먼 자리 (m, 길 가운데에서) */
const SPLIT = 15
/** 갈라진 차로 사이 섬 (m) */
const ISLE = 5

/**
 * 밑길과 나란히 다리 밑으로 들어가는 옆 차로 (2026-12-23 제2광천교: 1:5,000 지도는 밑길을 섬 양쪽 두 갈래로 그리는데, 한 갈래만 낮춰 다른 갈래가 다리 앞에 흙더미로 남았음).
 * 10m 넘게 나란히 가서 다리 가장자리에 닿는데 거기가 상판보다 1.2m 넘게 낮거나, 상판 쪽이 인도로 막힌 차도 = 다리 밑으로 들어가는 길
 * (1:5,000 등고선은 그 차로를 상판 높이로 보아 높이만으로는 모름. 상판으로 올라가는 옆길은 다리 위 차도와 바로 이어짐).
 * @param lid 그 자리 상판 윗면 (다리 밖은 null)
 * @returns 자리마다 [왼쪽, 오른쪽]으로 같이 낮출 반 폭 (없으면 0)
 */
export function splitLanes(
  pts: XY[],
  half: number,
  lid: (x: number, y: number) => number | null,
  zAt: (x: number, y: number) => number,
  onRoad: (x: number, y: number) => boolean,
  onWalk: (x: number, y: number) => boolean,
): [Float32Array, Float32Array] {
  const n = pts.length
  const out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)]
  const inn = pts.map((p) => lid(p[0], p[1]) !== null)
  const at = (i: number, o: number): XY => {
    const [a, b] = [pts[Math.max(0, i - 3)], pts[Math.min(n - 1, i + 3)]]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [pts[i][0] - ((b[1] - a[1]) / L) * o, pts[i][1] + ((b[0] - a[0]) / L) * o]
  }
  for (let e = 0; e + 1 < n; e++) {
    if (inn[e] === inn[e + 1]) continue
    const step = inn[e] ? 1 : -1
    const edge = inn[e] ? e : e + 1
    for (const s of [0, 1] as const) {
      let last = half
      for (let o = half + 0.5; o <= SPLIT && o - last <= ISLE; o += 0.5) {
        const side = s ? -1 : 1
        let top: number | null = null
        /** 가장자리 안쪽 5m의 인도 */
        let walk = 0
        const run: number[] = []
        // (비스듬히 지나가면 다리 가장자리가 옆으로 갈수록 앞뒤로 밀림)
        for (let i = edge - step * SPLIT; (i - edge) * step <= NEAR; i += step) {
          if (i < 0 || i >= n) continue
          const [x, y] = at(i, side * o)
          const t = lid(x, y)
          if (t !== null) {
            top = t
            walk = onWalk(x, y) ? 5 : walk - 1
            run.length = 0
          } else if (top !== null) {
            if (!onRoad(x, y)) break
            run.push(i)
          }
        }
        if (top === null || run.length < 10) continue
        const q = at(run[2], side * o)
        const h = zAt(...at(run[9], side * o))
        // 고치기 전부터 밑길보다 1m 넘게 높으면 위쪽의 다른 길 (광천1교 앞 네거리)
        let bank = Math.abs(zAt(...pts[run[9]]) - h) > 1
        for (let m = last; m < o; m += 0.5) bank ||= zAt(...at(run[9], side * m)) > h + 1
        // 상판에 닿는 길, 층이 다르거나 사이가 둑으로 막힌 다른 길은 그대로
        if ((walk <= 0 && top - zAt(q[0], q[1]) < 1.2) || bank) continue
        last = o
        // 다리 밑으로 조금 더
        for (let k = -6; k < run.length; k++) {
          const i = k < 0 ? run[0] + step * k : run[k]
          if (i >= 0 && i < n) out[s][i] = Math.max(out[s][i], o)
        }
      }
    }
  }
  return out
}

/** 다리 위 길이 드나드는 끝의 바로 바깥 길 자리인지 (다리 축 방향으로 끝보다 바깥, 옆으로는 길 폭 안) */
export function beyondEnd(dk: Deck, x: number, y: number): boolean {
  if (!dk.joins?.length || holds(dk.polys, [x, y])) return false
  return dk.joins.some((j) => {
    const out = Math.sign((j.x - dk.c[0]) * dk.u[0] + (j.y - dk.c[1]) * dk.u[1])
    const t = ((x - j.x) * dk.u[0] + (y - j.y) * dk.u[1]) * out
    return t > -2 && Math.abs((x - j.x) * dk.v[0] + (y - j.y) * dk.v[1]) < j.r + 3
  })
}

/** 밑길 가운데에서 떨어진 거리와, 그 자리에서 밑길로 볼 반 폭 (옆 차로까지) */
export function underHalf(u: UnderRoad, x: number, y: number): { d: number; i: number; half: number } {
  const { d, i } = nearPath(u.pts, x, y)
  if (!u.side) return { d, i, half: u.w / 2 }
  const [p, a, b] = [u.pts[i], u.pts[Math.max(0, i - 1)], u.pts[Math.min(u.pts.length - 1, i + 1)]]
  const left = (b[0] - a[0]) * (y - p[1]) - (b[1] - a[1]) * (x - p[0]) > 0
  return { d, i, half: Math.max(u.w / 2, u.side[left ? 0 : 1][i]) }
}

/** 길이 이 다리 위로 지나가는 자리 (면 안인데 이 다리의 밑길이 아님) */
const rides = (q: Deck, x: number, y: number) => holds(q.polys, [x, y]) && !(q.under ?? []).some((v) => nearPath(v.pts, x, y).d < 1.5)
/**
 * 밑길이 이어서 다른 다리 위로 올라가면 그 다리 앞에서 끊음 (2026-12-26): 산월나들목 밑을 지난 고속도로가 바로 첨단교 위로,
 * 장성분기점 연결로가 한 다리를 건너 다음 다리 밑으로 — 다리 끝 둑까지 밑길 높이로 3~5m 파였음
 */
function trimRides(u: UnderRoad, dk: Deck, bridges: Deck[]): void {
  const others = bridges.filter((q) => q !== dk && !(q.under ?? []).includes(u))
  const up = u.pts.map(([x, y]) => others.some((q) => rides(q, x, y)))
  if (!up.includes(true)) return
  const mine = u.pts.map((p, i) => !up[i] && holds(dk.polys, p))
  let [from, to] = [mine.indexOf(true), mine.lastIndexOf(true)]
  if (from < 0) [from, to] = [0, -1]
  else {
    while (from > 0 && !up[from - 1]) from--
    // (다리를 사이에 두고 다시 밑으로 가는 길은 첫 토막만)
    const stop = up.indexOf(true, from)
    if (stop > 0) to = stop - 1
    while (to < u.pts.length - 1 && !up[to + 1]) to++
  }
  u.pts = u.pts.slice(from, to + 1)
  if (u.side) u.side = [u.side[0].slice(from, to + 1), u.side[1].slice(from, to + 1)]
}

/** 상판 둘레의 땅을 의심하는 거리 (m): 교대·옹벽에 붙은 등고선이 삼각망으로 밑길까지 끌려 와, 밑길이 다리 쪽으로 솟음 */
const HAZE = 25
/** 그 너머 이만큼에서 밑길의 높이와 기울기를 잼 (m) */
const CLEAN = 20

/**
 * 밑길의 미더운 높이: 다리에서 25m 밖 두 토막의 높이와 기울기로 이은 것보다 높은 자리는 다리 둑이 섞인 것 → 그 선까지 낮춤.
 * (2026-12-27 사용자 "다리와 지형이 헷갈려하는 경우가 많은 것 같아") 낮은 자리(지하차도처럼 꺼지는 길)와 밑길 위 표고점은 그대로 믿음
 * @param h 길을 따라 1m마다의 땅, a·b 상판 밑의 처음·끝 번호, low 밑길 위 표고점 (번호와 높이)
 */
export function clearHaze(h: number[], a: number, b: number, low: { i: number; z: number }[] = []): number[] {
  const n = h.length
  /** 다리 밖 [d0, d1] m 토막의 가운데 자리·높이·다리 쪽으로 가는 기울기 */
  const side = (at: number, dir: 1 | -1) => {
    const room = dir < 0 ? at : n - 1 - at
    const d1 = Math.min(room, HAZE + CLEAN)
    const d0 = Math.min(HAZE, d1 - 8)
    if (d0 < 10) return null
    const q = Array.from({ length: Math.floor(d1 - d0) + 1 }, (_, k) => h[at + dir * Math.round(d0 + k)])
    const mid = [...q].sort((x, y) => x - y)[q.length >> 1]
    const g = (q[0] - q[q.length - 1]) / Math.max(1, q.length - 1)
    return { i: at + dir * ((d0 + d1) / 2), z: mid, g: Math.max(-0.06, Math.min(0.06, g)), from: at + dir * d0 }
  }
  const [p, q] = [side(a, -1), side(b, 1)]
  if (!p && !q) return h
  const [i0, i1] = [p ? p.from : 0, q ? q.from : n - 1]
  return h.map((v, i) => {
    if (i < i0 || i > i1) return v
    const left = p ? p.z + p.g * (i - p.i) : Infinity
    const right = q ? q.z + q.g * (q.i - i) : Infinity
    // 양쪽을 곧게 이은 선, 고갯마루면 두 비탈이 만나는 데까지
    const line = p && q ? p.z + ((q.z - p.z) * (i - p.i)) / (q.i - p.i) : (p ?? q)!.z
    let top = Math.max(line, Math.min(left, right)) + 0.1
    for (const s of low) top = Math.max(top, s.z - 0.05 * Math.abs(i - s.i))
    // (끝에서는 원래 땅과 서서히 만남)
    const ease = Math.min(1, Math.min(p ? i - i0 : Infinity, q ? i1 - i : Infinity) / 8)
    return v > top ? v - (v - top) * ease : v
  })
}

/** 밑길을 따라 땅을 고름: 다리 밑은 양쪽 땅을 곧게 잇되 상판 밑에 지나다닐 높이를 비우고, 밖은 10%로 원래 땅까지 (sg를 바로 고침, 해발 높이) */
export function underGround(
  sg: TerrainGrid,
  decks: Deck[],
  X0: number,
  Y0: number,
  z0: number,
  zAt: (x: number, y: number) => number,
  waterAt: (x: number, y: number) => number | null,
  onRoad: (x: number, y: number) => boolean,
  faces: (u: UnderRoad) => Poly[],
  /** 높이를 아는 하천 둔치 — 밑길을 낮출 때 옆 둔치도 같이 완만하게 낮춰 도랑이 생기지 않게 */
  berm: (x: number, y: number) => boolean = () => false,
  /** 위아래 도로를 나누는 옹벽이 두 점 사이에 있는지 (bankRoads.ts) — 옹벽 너머 길은 밑길을 따라 낮추지 않음 */
  apart: (a: XY, b: XY) => boolean = () => false,
  /** 도로 위 표고점 (모형 높이) */
  spots: { x: number; y: number; z: number }[] = [],
): void {
  // 밑길이 나란한 다리 여럿 밑을 지날 수 있어, 덮는 다리를 모두 봄
  const bridges = decks.filter((q) => q.kind === 'bridge')
  const cover = (x: number, y: number) => deckAt(bridges, x, y)
  // 같은 길이 나란한 다리 둘의 밑길로 두 번 들어 있으면 긴 쪽으로 한 번만 고름 (짧은 쪽이 끝나는 데서 턱이 지지 않게)
  // 차도 먼저 (나란한 보도는 그 차도 높이를 따름)
  const jobs = bridges.flatMap((dk) => (dk.under ?? []).map((u) => ({ dk, u }))).sort((a, b) => Number(!!a.u.walk) - Number(!!b.u.walk) || b.u.pts.length - a.u.pts.length)
  const done: { pts: XY[]; w: number; z?: number[] }[] = []
  for (const { dk, u } of jobs) {
    trimRides(u, dk, bridges)
    if (u.pts.length < 3) {
      dk.under = dk.under?.filter((v) => v !== u)
      continue
    }
    const need = u.walk ? CLEAR.walk : CLEAR.road
    const ceil = u.pts.map(([x, y]) => {
      const q = cover(x, y)
      return q ? q.zTop(x, y) - q.thick - need : Infinity
    })
    for (let i = 1; i < ceil.length; i++) ceil[i] = Math.min(ceil[i], ceil[i - 1] + DIP)
    for (let i = ceil.length - 2; i >= 0; i--) ceil[i] = Math.min(ceil[i], ceil[i + 1] + DIP)
    // 다리 밖 30m까지만 고르고, 더 멀리는 아직 땅을 낮춰야 하는 데까지만 (이미 낮은 길은 먼 땅을 건드리지 않게 — 무진교)
    const mine = u.pts.map((p) => holds(dk.polys, p))
    const land = u.pts.map(([x, y]) => zAt(x, y))
    const [in0, in1] = [mine.indexOf(true), mine.lastIndexOf(true)]
    const clean =
      u.walk || in0 < 0
        ? land
        : clearHaze(
            land,
            in0,
            in1,
            spots.flatMap((s) => {
              const { d, i } = nearPath(u.pts, s.x, s.y)
              const lid = cover(s.x, s.y)
              return d < u.w / 2 + 2 && s.z < dk.zTop(...u.pts[Math.max(in0, Math.min(in1, i))]) - 2.5 && (!lid || s.z < lid.zTop(s.x, s.y) - 2.5) ? [{ i, z: s.z }] : []
            }),
          )
    const low = (i: number) => ceil[i] < clean[i]
    // 다리 끝 변(위 길이 드나드는 변)으로 나가고 다리 밖에서도 위 길 높이가 계속되면 밑길은 그 밑에 묻혀 있음 (지도의 다리 면이 실제보다 짧음) → 다리 가장자리에서 멈춤.
    // 그대로 파면 본선 가장자리가 1m씩 패였음 (2026-12-27 무진교 서쪽 끝)
    const buried = (e: number, dir: 1 | -1) => !u.walk && e >= 0 && !!u.pts[e + dir * 4] && beyondEnd(dk, ...u.pts[e + dir * 4]) && [4, 12, 20].every((d) => clean[e + dir * d] !== undefined && Math.abs(clean[e + dir * d] - dk.zTop(...u.pts[e])) < 1.5 && onRoad(...u.pts[e + dir * d]))
    const [stop0, stop1] = [buried(in0, -1), buried(in1, 1)]
    let from = stop0 ? in0 : Math.max(0, in0 - NEAR)
    let to = stop1 ? in1 : Math.min(u.pts.length - 1, in1 + NEAR)
    // (낮춘 데서 원래 땅으로 넘어갈 10m 더)
    if (!stop0 && low(from)) {
      while (from > 0 && low(from)) from--
      from = Math.max(0, from - 10)
    }
    if (!stop1 && low(to)) {
      while (to < u.pts.length - 1 && low(to)) to++
      to = Math.min(u.pts.length - 1, to + 10)
    }
    u.pts = u.pts.slice(from, to + 1)
    if (u.side) u.side = [u.side[0].slice(from, to + 1), u.side[1].slice(from, to + 1)]
    const { pts } = u
    const cap = ceil.slice(from, to + 1)
    const n = pts.length
    if (n < 3) continue
    const mineAt = (i: number) => holds(dk.polys, pts[i])
    const inside = pts.filter((p) => holds(dk.polys, p))
    if (done.some((o) => Math.abs(o.w - u.w) < 1 && inside.every((p) => nearPath(o.pts, p[0], p[1]).d < 1))) continue
    const mark: (typeof done)[number] = { pts, w: u.w }
    done.push(mark)
    const lids = pts.map(([x, y]) => cover(x, y))
    const inn = lids.map((q) => !!q)
    // 밑 차도 옆의 보도는 차도 높이로 — 교대에 붙은 끝에서 재면 둑과 섞인 높이라 다리 밑 양옆이 솟았음 (2026-12-27 유덕교)
    const beside = (x: number, y: number): number => {
      let [best, v] = [Infinity, Infinity]
      if (u.walk)
        for (const o of done) {
          if (!o.z) continue
          const q = nearPath(o.pts, x, y)
          if (q.d < o.w / 2 + 10 && q.d < best) [best, v] = [q.d, o.z[q.i] + 0.15]
        }
      return v
    }
    const next = pts.map(([x, y]) => beside(x, y))
    /** 밑 차도를 따라가는 보도 */
    const along = pts.filter((_, i) => mineAt(i) && Number.isFinite(next[i])).length > inside.length * 0.6
    const was = pts.map(([x, y], i) => (along && Number.isFinite(next[i]) ? next[i] : (clean[from + i] ?? zAt(x, y))))
    const z = [...was]
    const under = [...inn]
    for (let i = 0; i < n; i++) {
      if (under[i] || i === 0 || !under[i - 1]) continue
      const j = inn.indexOf(true, i)
      if (j > 0 && j - i <= GAP) for (let k = i; k < j; k++) under[k] = true
    }
    // 다리 밑: 드나드는 자리(3m 밖) 땅 높이를 곧게 이음
    for (let i = 0; i < n; i++) {
      if (!under[i] || along) continue
      let j = i
      while (j + 1 < n && under[j + 1]) j++
      const a = i > 0 ? was[Math.max(0, i - 3)] : j + 1 < n ? was[Math.min(n - 1, j + 3)] : was[i]
      const b = j + 1 < n ? was[Math.min(n - 1, j + 3)] : a
      for (let k = i; k <= j; k++) z[k] = a + ((b - a) * (k - i + 1)) / (j - i + 2)
      i = j
    }
    for (let i = 0; i < n; i++) z[i] = Math.min(z[i], cap[i])
    // 솟은 데는 다리 밖까지 10%를 넘지 않게 깎음
    for (let i = 1; i < n; i++) z[i] = Math.min(z[i], z[i - 1] + DIP)
    for (let i = n - 2; i >= 0; i--) z[i] = Math.min(z[i], z[i + 1] + DIP)
    for (let t = 0; t < 4; t++) {
      const q = [...z]
      for (let i = 0; i < n; i++) {
        let s = 0
        let m = 0
        for (let k = Math.max(0, i - 4); k <= Math.min(n - 1, i + 4); k++) {
          s += q[k]
          m++
        }
        z[i] = Math.min(s / m, cap[i])
      }
    }
    // 양 끝 10m는 원래 땅으로
    for (let i = 0; i < n; i++) {
      if (under[i]) continue
      const t = Math.min(1, Math.min(i, n - 1 - i) / 10)
      z[i] = was[i] + (z[i] - was[i]) * t * t * (3 - 2 * t)
    }
    if (!u.walk) mark.z = z
    // 다리와 다리 사이에서도: 어느 다리의 끝 변 너머로 위 길이 12m 넘게 이어지는 토막은 밑길이 그 밑에 묻힌 자리 → 위 길을 파지 않음
    const sunk = pts.map(([x, y], i) => !u.walk && !lids[i] && onRoad(x, y) && bridges.some((q) => Math.abs(was[i] - q.zTop(x, y)) < 1.8 && beyondEnd(q, x, y) && q.joins!.some((j) => Math.hypot(j.x - x, j.y - y) < 45)))
    for (let i = 0; i < n; i++) {
      if (!sunk[i]) continue
      let j = i
      while (j + 1 < n && sunk[j + 1]) j++
      if (j - i < 12) sunk.fill(false, i, j + 1)
      i = j
    }
    // 면 밖 여유: 5m 칸에서는 옆 칸의 비탈이 면 안까지 반 칸 끌려 들어와 길 귀퉁이가 뾰족하게 솟았음 (2026-12-23 제2광천교)
    const rim = Math.max(1, sg.cell * 0.6)
    const flat = u.w / 2 + rim
    const own = faces(u).map((p) => ({ p, b: boxOf([p]) }))
    const upRoad = (x: number, y: number) => {
      if (!u.side || !onRoad(x, y)) return onRoad(x, y)
      const { d, half } = underHalf(u, x, y)
      return half <= u.w / 2 || d > half + 0.5
    }
    /** 위쪽 길과 그 옆 인도 자리 (밑길 비탈에 끌려 내려가지 않게) */
    const upper = (x: number, y: number) => upRoad(x, y) || [0, 1, 2, 3, 4, 5, 6, 7].some((k) => upRoad(x + 3 * Math.cos((k * Math.PI) / 4), y + 3 * Math.sin((k * Math.PI) / 4)))
    /** 밑길 면에서 떨어진 거리 (면이 폭보다 넓게 벌어진 곳·갈라진 차로까지 평평하게) */
    const off = (x: number, y: number, d: number) => {
      let e = Math.max(0, d - (u.side ? underHalf(u, x, y).half + rim : flat))
      for (const { p, b } of own) {
        if (!e) break
        if (x < b[0] - e || x > b[2] + e || y < b[1] - e || y > b[3] + e) continue
        e = inPoly([x, y], p) ? 0 : Math.min(e, Math.max(0, edgeDist(p.outer, x, y) - rim))
      }
      return e
    }
    /** 비탈이 닿는 거리: 길 밖 땅은 1:1, 옆에서 만나는 길은 20% */
    const side = u.walk ? 8 : 20
    const [bx0, by0, bx1, by1] = boxOf([{ outer: pts, holes: [] }])
    const r = flat + side
    const c0 = Math.max(0, Math.floor((bx0 - r + X0 - sg.x0) / sg.cell))
    const c1 = Math.min(sg.nx - 1, Math.ceil((bx1 + r + X0 - sg.x0) / sg.cell))
    const r0 = Math.max(0, Math.floor((sg.y0 - (by1 + r + Y0)) / sg.cell))
    const r1 = Math.min(sg.ny - 1, Math.ceil((sg.y0 - (by0 - r + Y0)) / sg.cell))
    const bank: number[] = []
    for (let row = r0; row <= r1; row++)
      for (let c = c0; c <= c1; c++) {
        const k = row * sg.nx + c
        if (!Number.isFinite(sg.z[k])) continue
        const x = sg.x0 + (c + 0.5) * sg.cell - X0
        const y = sg.y0 - (row + 0.5) * sg.cell - Y0
        const { d, i } = nearPath(pts, x, y)
        if (d > r || waterAt(x, y) !== null) continue
        // 길 끝 너머는 그대로 (끝은 이미 원래 높이 — 비탈진 길의 앞쪽이 끝 높이로 끌려가 턱이 지지 않게)
        const past = i === 0 ? 1 : i === n - 1 ? n - 2 : -1
        if (past >= 0 && !holds(dk.polys, pts[i]) && (x - pts[i][0]) * (pts[i][0] - pts[past][0]) + (y - pts[i][1]) * (pts[i][1] - pts[past][1]) > 0) continue
        const old = sg.z[k] - z0
        // 다리 끝 바로 밖, 다리 위 길이 이어지는 둑은 밑길 폭 안에 들어도 그대로 (2026-12-26 유덕교: 밑길 35m가 다리 길이와 같아 둑 끝이 4m 꺼졌음)
        if (onRoad(x, y) && bridges.some((q) => (q === dk || d > u.w / 2) && old > q.zTop(x, y) - 1.2 && beyondEnd(q, x, y))) continue
        const e = off(x, y, d)
        const lid = cover(x, y)
        const open = !lid
        if (open && sunk[i] && onRoad(x, y)) continue
        if (open && Math.abs(old - z[i]) > 1 && apart(pts[i], [x, y])) continue
        if (e > 0 && open && old > dk.zTop(x, y) - 1.2 && upper(x, y)) continue
        // 단으로 세운 하천 둘레: 옹벽·제방 너머의 다른 단(다른 길)은 그대로
        const far = Math.abs(old - z[i]) > 1.5
        if (e > 0 && open && berm(x, y) && ((far && e > 3) || (u.walk && onRoad(x, y)))) continue
        const soft = berm(x, y) && !far
        const s = e * (soft ? 0.06 : open && onRoad(x, y) ? 0.2 : 1)
        if (e > 0 && open && !upper(x, y) && Math.abs(old - z[i]) > s) bank.push(k)
        sg.z[k] = z0 + Math.min(Math.max(z[i] - s, Math.min(z[i] + s, old)), lid ? Math.max(old, lid.zTop(x, y) - lid.thick - 1) : Infinity)
      }
    // 비탈의 모난 칸을 고르게
    for (let t = 0; t < 4; t++) {
      const q = bank.map((k) => {
        const nb = [k - 1, k + 1, k - sg.nx, k + sg.nx].map((j) => sg.z[j]).filter(Number.isFinite)
        return nb.length ? (sg.z[k] + nb.reduce((a, b) => a + b, 0) / nb.length) / 2 : sg.z[k]
      })
      bank.forEach((k, j) => (sg.z[k] = q[j]))
    }
  }
}

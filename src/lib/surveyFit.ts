// 잰 높이(실측)를 지형 격자에 맞춤 (2026-12-23 사용자: "대지와 주변의 고도는 매우 정확해야 해 … 대지 경계의 고도를 실측해서 입력").
// 도판·단면·환경 계산이 쓰는 2m 지형과, 3D 모형이 땅을 다듬은 뒤의 지형에 같은 계산을 쓴다 — 우선순위가 가장 높음(실측 > 노면 > 표고점·등고선).
//  - 고치는 것은 높이가 아니라 '잰 값 − 지도 높이'의 차이: 차이를 매끈하게 퍼뜨려 지도의 땅 모양을 살림
//  - 경계의 이웃한 두 모서리를 다 재면 그 사이는 직선. 안 잰 곳은 지도 그대로 — 잰 곳에서 FADE m에 걸쳐 돌아감 (사용자 결정).
//    경계를 빠짐없이 재면 안쪽은 잰 경계끼리 이음
//  - 옹벽·석축 선은 넘지 않음
//  - 단(바깥 높이를 따로 잰 곳, 지도에 옹벽이 있는 경계)에서만 땅이 칼집처럼 갈라져 경계에서 수직. 단이 없는 경계는 한 장의 땅

export type P2 = [number, number]

/** 잰 곳에서 이만큼(m) 떨어지면 지도 높이 (정밀도로지도 노면을 도로 밖에서 푸는 폭과 같음) */
export const FADE = 20
/** 경계에서 이 거리(m) 안의 점은 경계 위의 점으로 봄 */
export const ON_EDGE = 0.5
/** 단이 진 경계에서 지도 높이를 읽을 때 물러나는 거리(m) — 지도의 옹벽은 2m 칸에서 비스듬히 번져 있고 경계와 조금 어긋남 */
const BACK = 5
/** 경계 옆 이 거리(m) 안에 지도의 옹벽·석축이 지나면 단이 있는 자리로 봄 */
export const WALL_NEAR = 3
/** 따로 떨어진 점이 받치는 둥근 자리의 반지름(m) — 한 칸만 뾰족해지지 않게 */
const DISC = 4

/** 잰 점 (평면 m, 높이는 해발) */
export interface SurveyPt {
  x: number
  y: number
  /** 잰 높이. 경계의 단에서는 안쪽(대지 쪽) */
  z: number
  /** 단 바깥 높이 */
  out: number | null
}

export interface SurveyInput {
  pts: SurveyPt[]
  /** 대지 경계 고리들 (바깥·구멍), 첫 점을 되풀이하지 않음 */
  rings: P2[][]
  /** 모서리로 치는 꼭짓점 (고리마다 번호) — 사이에 안 잰 모서리가 있으면 직선으로 잇지 않음 */
  corners: number[][]
  /** 지도의 옹벽·석축 상단 선 */
  walls: P2[][]
}

export interface FitGrid {
  x0: number
  y0: number
  nx: number
  ny: number
  cell: number
  z: Float32Array
}

/** 단이 있을 때 안쪽 면·바깥쪽 면 (같은 격자). 경계 안은 inner, 밖은 outer로 읽으면 경계에서 수직 */
export interface StepLayers {
  inner: Float32Array
  outer: Float32Array
  rings: P2[][]
  /** 단이 선 경계 자리 (약 1m마다) — 지도의 옹벽 대신 이 단을 세움 */
  at: P2[]
}

export interface FitResult {
  z: Float32Array
  step: StepLayers | null
  /** 잰 점마다: 맞춘 뒤 남은 차이 (m, 안·밖 중 큰 쪽) */
  left: number[]
}

/** 격자를 읽는 방식: 겹선형(도판) / 메시와 같은 삼각형(3D 모형, 북서–남동 대각선) */
export type ReadBy = 'bilinear' | 'tri'

type Wts = [number, number][]

function weightsAt(g: FitGrid, x: number, y: number, by: ReadBy): Wts | null {
  const fc = (x - g.x0) / g.cell - 0.5
  const fr = (g.y0 - y) / g.cell - 0.5
  const c = Math.floor(fc)
  const r = Math.floor(fr)
  if (c < 0 || r < 0 || c + 1 >= g.nx || r + 1 >= g.ny) return null
  const [u, v] = [fc - c, fr - r]
  const k = r * g.nx + c
  const [tl, tr, bl, br] = [k, k + 1, k + g.nx, k + g.nx + 1]
  const w: Wts =
    by === 'bilinear'
      ? [
          [tl, (1 - u) * (1 - v)],
          [tr, u * (1 - v)],
          [bl, (1 - u) * v],
          [br, u * v],
        ]
      : v >= u
        ? [
            [tl, 1 - v],
            [bl, v - u],
            [br, u],
          ]
        : [
            [tl, 1 - u],
            [tr, u - v],
            [br, v],
          ]
  return w.filter((q) => q[1] > 1e-9)
}

function readAt(g: FitGrid, z: ArrayLike<number>, x: number, y: number, by: ReadBy): number {
  const w = weightsAt(g, x, y, by)
  if (!w) return NaN
  let s = 0
  for (const [k, q] of w) s += z[k] * q
  return s
}

export function insideRings(rings: P2[][], x: number, y: number): boolean {
  let hit = false
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [ax, ay] = r[j]
      const [bx, by] = r[i]
      if (by > y !== ay > y && x < ((ax - bx) * (y - by)) / (ay - by) + bx) hit = !hit
    }
  return hit
}

/** 선분 ab에서 가장 가까운 점 */
function foot(a: P2, b: P2, x: number, y: number): { d: number; t: number } {
  const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
  const L2 = sx * sx + sy * sy
  const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / L2)) : 0
  return { d: Math.hypot(a[0] + sx * t - x, a[1] + sy * t - y), t }
}

const crosses = (a: P2, b: P2, c: P2, d: P2): boolean => {
  const o = (p: P2, q: P2, r: P2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return o(a, b, c) > 0 !== o(a, b, d) > 0 && o(c, d, a) > 0 !== o(c, d, b) > 0
}

/** 고리 위 자리: 고리 번호 + 시작점에서 잰 길이 */
interface OnRing {
  ring: number
  s: number
}

interface RingInfo {
  pts: P2[]
  /** 꼭짓점까지 길이 (마지막 = 한 바퀴) */
  at: number[]
  len: number
}

const ringInfo = (r: P2[]): RingInfo => {
  const at = [0]
  for (let i = 0; i < r.length; i++) {
    const b = r[(i + 1) % r.length]
    at.push(at[i] + Math.hypot(b[0] - r[i][0], b[1] - r[i][1]))
  }
  return { pts: r, at, len: at[r.length] }
}

function pointOn(R: RingInfo, s: number): { p: P2; dir: P2 } {
  const q = ((s % R.len) + R.len) % R.len
  let i = 0
  while (i + 1 < R.pts.length && R.at[i + 1] <= q) i++
  const [a, b] = [R.pts[i], R.pts[(i + 1) % R.pts.length]]
  const L = R.at[i + 1] - R.at[i] || 1
  const t = (q - R.at[i]) / L
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] }
}

/** 점이 경계 위(ON_EDGE m 안)면 그 자리 */
export function onRing(rings: P2[][], x: number, y: number): OnRing | null {
  let best: (OnRing & { d: number }) | null = null
  rings.forEach((r, ring) => {
    let s = 0
    for (let i = 0; i < r.length; i++) {
      const b = r[(i + 1) % r.length]
      const L = Math.hypot(b[0] - r[i][0], b[1] - r[i][1])
      const f = foot(r[i], b, x, y)
      if (f.d <= ON_EDGE && (!best || f.d < best.d)) best = { ring, s: s + f.t * L, d: f.d }
      s += L
    }
  })
  return best
}

/** 모서리로 칠 꼭짓점: 거의 곧은 자리(꺾임 8° 미만)와 0.5m 안에 붙은 점은 뺌 */
export function cornersOf(ring: P2[]): number[] {
  const out: number[] = []
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]
    const last = out.length ? ring[out[out.length - 1]] : null
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < ON_EDGE) continue
    // 앞뒤로 1m 넘게 떨어진 점과 이루는 꺾임
    let a = i
    let b = i
    for (let k = 1; k < ring.length && Math.hypot(ring[a][0] - p[0], ring[a][1] - p[1]) < 1; k++) a = (i + ring.length - k) % ring.length
    for (let k = 1; k < ring.length && Math.hypot(ring[b][0] - p[0], ring[b][1] - p[1]) < 1; k++) b = (i + k) % ring.length
    const u: P2 = [p[0] - ring[a][0], p[1] - ring[a][1]]
    const v: P2 = [ring[b][0] - p[0], ring[b][1] - p[1]]
    const turn = Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]))
    if (turn >= (8 * Math.PI) / 180) out.push(i)
  }
  if (out.length > 1) {
    const [a, b] = [ring[out[0]], ring[out[out.length - 1]]]
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < ON_EDGE) out.pop()
  }
  return out
}

/** 경계 위 점 옆으로 지도의 옹벽·석축이 지나는지 */
export function wallBeside(walls: P2[][], x: number, y: number): boolean {
  return walls.some((l) => l.some((a, i) => i > 0 && foot(l[i - 1], a, x, y).d < WALL_NEAR))
}

/** 경계 위 점에서 대지 안쪽(또는 바깥쪽)으로 물러난 자리 — 좁은 대지에서는 덜 물러남 */
function stepBack(rings: P2[][], p: P2, side: 'in' | 'out', dirs: P2[]): P2 {
  const want = side === 'in'
  for (const d of [BACK, BACK / 2, 1])
    for (const n of dirs) {
      const q: P2 = [p[0] + n[0] * d, p[1] + n[1] * d]
      const far: P2 = [p[0] + n[0] * d * 1.5, p[1] + n[1] * d * 1.5]
      if (insideRings(rings, q[0], q[1]) === want && insideRings(rings, far[0], far[1]) === want) return q
    }
  return p
}

/** 경계 위 자리에서 수직인 두 방향 (모서리에서는 앞뒤 변의 이등분 방향도) */
function normalsAt(R: RingInfo, s: number): P2[] {
  const [a, b] = [pointOn(R, s - 0.3).dir, pointOn(R, s + 0.3).dir]
  const m: P2 = [a[0] + b[0], a[1] + b[1]]
  const L = Math.hypot(m[0], m[1])
  // 모서리에서는 두 변에서 고루 물러나게 조금 더 멀리
  const far = Math.min(1.6, 2 / Math.max(L, 0.01))
  const all: P2[] = [...(L > 0.2 ? [[(m[0] / L) * far, (m[1] / L) * far] as P2] : []), a, b]
  return all.flatMap((d): P2[] => [
    [-d[1], d[0]],
    [d[1], -d[0]],
  ])
}

export interface MapHeight {
  /** 지도 높이 (단이 있는 자리에서는 대지 안쪽) */
  z: number
  /** 단 바깥쪽 지도 높이 */
  out: number
  /** 지도에 옹벽·석축이 있는 경계 */
  wall: boolean
  /** 대지 경계 위의 점 */
  edge: boolean
}

/** 점의 지도 높이 (화면의 '지도와 n m 차이', 높이 차 방식의 기준점) */
export function mapHeightAt(g: FitGrid, inp: Pick<SurveyInput, 'rings' | 'walls'>, x: number, y: number, stepped = false, by: ReadBy = 'bilinear'): MapHeight {
  const at = onRing(inp.rings, x, y)
  const wall = !!at && wallBeside(inp.walls, x, y)
  const z = readAt(g, g.z, x, y, by)
  if (!at || (!wall && !stepped)) return { z, out: z, wall, edge: !!at }
  const ns = normalsAt(ringInfo(inp.rings[at.ring]), at.s)
  const read = (side: 'in' | 'out') => {
    const q = stepBack(inp.rings, [x, y], side, ns)
    const v = readAt(g, g.z, q[0], q[1], by)
    return Number.isFinite(v) ? v : z
  }
  return { z: read('in'), out: read('out'), wall, edge: true }
}

/** 경계를 따라 놓은 자리: 안·밖 목표 높이와 지도 높이 */
interface Sample {
  p: P2
  /** 잰 높이가 정해진 자리 (직선 구간·잰 점) */
  zin: number
  zout: number
  /** 지도 높이 (단이 진 만큼 물러나 읽음) */
  min: number
  mout: number
  /** 단이 진 정도 0~1 — 0보다 크면 여기서 땅이 안·밖으로 갈라짐 */
  tau: number
}

/**
 * 지도 격자를 잰 높이에 맞춤. 맞출 것이 없으면 null.
 * 땅은 한 장이고, 단이 선 경계에서만 칼집처럼 갈라짐 — 단이 없는 경계에는 틈이 생기지 않음.
 */
export function fitSurvey(g: FitGrid, inp: SurveyInput, by: ReadBy = 'bilinear'): FitResult | null {
  const { nx, ny, cell } = g
  const map = g.z
  const pts = inp.pts.filter((p) => Number.isFinite(p.z) && Number.isFinite(readAt(g, map, p.x, p.y, by)))
  if (!pts.length) return null
  const rings = inp.rings.map(ringInfo)
  const cx = (c: number) => g.x0 + (c + 0.5) * cell
  const cy = (r: number) => g.y0 - (r + 0.5) * cell

  // ── 1) 점 나누기: 경계 위 / 그 밖
  const edge: { p: SurveyPt; at: OnRing; m: MapHeight; stepped: boolean }[] = []
  const free: SurveyPt[] = []
  for (const p of pts) {
    const at = onRing(inp.rings, p.x, p.y)
    if (!at) {
      free.push(p)
      continue
    }
    const wall = wallBeside(inp.walls, p.x, p.y)
    const stepped = wall || (p.out !== null && Math.abs(p.out - p.z) > 0.005)
    edge.push({ p, at, m: mapHeightAt(g, inp, p.x, p.y, stepped, by), stepped })
  }
  const outOf = (e: (typeof edge)[number]) => e.p.out ?? (e.m.wall ? e.m.out : e.p.z)
  /** 옹벽 옆인데 바깥을 안 잰 점 — 바깥은 지도 그대로 */
  const mapOut = (e: (typeof edge)[number]) => e.p.out === null && e.m.wall

  // ── 2) 경계 자리: 이웃한 잰 점 사이는 직선, 그 밖은 잰 점만 (단이 진 점은 단이 FADE m에 걸쳐 사라지게)
  const line: Sample[] = []
  const lone: Sample[] = []
  let closed = rings.length > 0
  const spacing = Math.min(1, cell / 2)
  /** 경계 위 자리의 지도 높이 (단이 진 정도만큼 안·밖으로 물러나 읽음) */
  const mapOn = (p: P2, tau: number): [number, number] => {
    const z = readAt(g, map, p[0], p[1], by)
    if (tau <= 0) return [z, z]
    const m = mapHeightAt(g, inp, p[0], p[1], true, by)
    return [z + (m.z - z) * tau, z + (m.out - z) * tau]
  }
  const put = (s: Sample) => {
    if (Number.isFinite(s.min) && Number.isFinite(s.mout)) line.push(s)
  }
  rings.forEach((R, ring) => {
    const on = edge.filter((e) => e.at.ring === ring).sort((a, b) => a.at.s - b.at.s)
    if (!on.length) {
      closed = false
      return
    }
    const cornerS = (inp.corners[ring] ?? []).map((i) => R.at[i])
    /** 안 잰 모서리 */
    const blank = cornerS.filter((s) => !on.some((e) => Math.min(Math.abs(e.at.s - s), R.len - Math.abs(e.at.s - s)) <= ON_EDGE))
    const linked = new Set<number>()
    /** 단이 진 점에서 안 잰 쪽으로: 차이도 단도 고르게 줄어 지도로 돌아감 */
    const fade = (e: (typeof on)[number], dir: 1 | -1, room: number) => {
      const far = Math.min(FADE, room)
      const n = Math.max(1, Math.ceil(far / spacing))
      for (let k = 1; k <= n; k++) {
        const t = 1 - k / n
        const { p } = pointOn(R, e.at.s + (dir * far * k) / n)
        const [min, mout] = mapOn(p, t)
        put({ p, min, mout, zin: min + (e.p.z - e.m.z) * t, zout: mout + (outOf(e) - e.m.out) * t, tau: t })
      }
    }
    on.forEach((a, i) => {
      const j = (i + 1) % on.length
      const b = on[j]
      const span = on.length === 1 ? R.len : (b.at.s - a.at.s + R.len) % R.len
      const gap = on.length === 1 || blank.some((s) => (s - a.at.s + R.len) % R.len < span)
      if (gap) {
        closed = false
        if (a.stepped) fade(a, 1, span / 2)
        if (b.stepped) fade(b, -1, span / 2)
        return
      }
      if (span < 1e-6) return
      linked.add(i).add(j)
      const n = Math.max(1, Math.ceil(span / spacing))
      for (let k = 0; k <= n; k++) {
        const t = k / n
        const { p } = pointOn(R, a.at.s + span * t)
        const tau = (a.stepped ? 1 - t : 0) + (b.stepped ? t : 0)
        const [min, mout] = mapOn(p, tau)
        // 바깥: 잰 점끼리는 직선, 안 잰 쪽으로 갈수록 지도 높이
        const asMap = (mapOut(a) ? 1 - t : 0) + (mapOut(b) ? t : 0)
        const straight = outOf(a) + (outOf(b) - outOf(a)) * t
        put({ p, min, mout, zin: a.p.z + (b.p.z - a.p.z) * t, zout: straight + (mout - straight) * asMap, tau })
      }
    })
    on.forEach((e, i) => {
      if (linked.has(i)) return
      const s: Sample = { p: [e.p.x, e.p.y], zin: e.p.z, zout: outOf(e), min: e.m.z, mout: e.m.out, tau: e.stepped ? 1 : 0 }
      if (e.stepped) put(s)
      else lone.push(s)
    })
  })
  if (!inp.rings.length) closed = false
  const slit = line.filter((s) => s.tau > 0)

  // ── 3) 계산할 범위
  const all = [...pts.map((p): P2 => [p.x, p.y]), ...(closed ? inp.rings.flat() : line.map((s) => s.p))]
  const pad = FADE + 3 * cell
  const c0 = Math.max(0, Math.floor((Math.min(...all.map((p) => p[0])) - pad - g.x0) / cell))
  const c1 = Math.min(nx - 1, Math.ceil((Math.max(...all.map((p) => p[0])) + pad - g.x0) / cell))
  const r0 = Math.max(0, Math.floor((g.y0 - Math.max(...all.map((p) => p[1])) - pad) / cell))
  const r1 = Math.min(ny - 1, Math.ceil((g.y0 - Math.min(...all.map((p) => p[1])) + pad) / cell))
  const W = c1 - c0 + 1
  const H = r1 - r0 + 1
  if (W < 2 || H < 2) return null
  const N = W * H
  const ctr = (k: number): P2 => [cx(c0 + (k % W)), cy(r0 + Math.floor(k / W))]
  const gk = (k: number) => (r0 + Math.floor(k / W)) * nx + c0 + (k % W)
  /** 전체 격자 번호 → 계산 범위 번호 (밖이면 -1) */
  const lk = (j: number) => {
    const [c, r] = [(j % nx) - c0, Math.floor(j / nx) - r0]
    return c >= 0 && r >= 0 && c < W && r < H ? r * W + c : -1
  }
  const isIn = new Uint8Array(N)
  for (let k = 0; k < N; k++) {
    const [x, y] = ctr(k)
    isIn[k] = insideRings(inp.rings, x, y) ? 1 : 0
  }

  /** 칼집에서 가장 가까운 자리 (reach m 안, 없으면 null) */
  const S = Math.max(BACK + 1, 3 * cell)
  const bins = new Map<string, Sample[]>()
  for (const s of slit) {
    const id = `${Math.floor(s.p[0] / S)},${Math.floor(s.p[1] / S)}`
    const o = bins.get(id)
    if (o) o.push(s)
    else bins.set(id, [s])
  }
  const slitNear = (x: number, y: number, reach: number): { s: Sample; d: number } | null => {
    if (!bins.size) return null
    let best: { s: Sample; d: number } | null = null
    for (let i = -1; i <= 1; i++)
      for (let q = -1; q <= 1; q++)
        for (const s of bins.get(`${Math.floor(x / S) + i},${Math.floor(y / S) + q}`) ?? []) {
          const d = Math.hypot(s.p[0] - x, s.p[1] - y)
          if (d <= reach && (!best || d < best.d)) best = { s, d }
        }
    return best
  }

  // ── 4) 넘지 못하는 이웃: 옹벽 선이 두 칸 가운데를 가름 (단으로 바꿔 세운 경계 옆의 옹벽은 뺌 — 경계의 단이 그 옹벽) + 칼집
  const cutE = new Uint8Array(N)
  const cutS = new Uint8Array(N)
  const steps = slit.filter((s) => s.tau > 0.5)
  const atStep = (a: P2, b: P2) => steps.some((s) => foot(a, b, s.p[0], s.p[1]).d < BACK && Math.hypot((a[0] + b[0]) / 2 - s.p[0], (a[1] + b[1]) / 2 - s.p[1]) < BACK + 2)
  const active: [P2, P2][] = []
  for (const l of inp.walls)
    for (let i = 1; i < l.length; i++) {
      const n = Math.max(1, Math.ceil(Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]) / 4))
      for (let q = 0; q < n; q++) {
        const at = (t: number): P2 => [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t]
        const [a, b] = [at(q / n), at((q + 1) / n)]
        const [ax, ay] = [Math.min(a[0], b[0]), Math.min(a[1], b[1])]
        if (ax > cx(c1) + cell || Math.max(a[0], b[0]) < cx(c0) - cell || ay > cy(r0) + cell || Math.max(a[1], b[1]) < cy(r1) - cell) continue
        if (!atStep(a, b)) active.push([a, b])
      }
    }
  for (const [a, b] of active) {
    const ca = Math.floor((Math.min(a[0], b[0]) - g.x0) / cell - 0.5) - c0
    const cb = Math.floor((Math.max(a[0], b[0]) - g.x0) / cell - 0.5) - c0
    const ra = Math.floor((g.y0 - Math.max(a[1], b[1])) / cell - 0.5) - r0
    const rb = Math.floor((g.y0 - Math.min(a[1], b[1])) / cell - 0.5) - r0
    for (let r = Math.max(0, ra); r <= Math.min(H - 1, rb + 1); r++)
      for (let c = Math.max(0, ca); c <= Math.min(W - 1, cb + 1); c++) {
        const k = r * W + c
        const p = ctr(k)
        if (c + 1 < W && crosses(p, ctr(k + 1), a, b)) cutE[k] = 1
        if (r + 1 < H && crosses(p, ctr(k + W), a, b)) cutS[k] = 1
      }
  }
  if (slit.length)
    for (let k = 0; k < N; k++) {
      const [x, y] = ctr(k)
      if (k % W < W - 1 && isIn[k] !== isIn[k + 1] && slitNear(x + cell / 2, y, cell)) cutE[k] = 1
      if (k + W < N && isIn[k] !== isIn[k + W] && slitNear(x, y - cell / 2, cell)) cutS[k] = 1
    }
  /** 두 점 사이를 옹벽이 가르는지 */
  const split = (a: P2, b: P2) => active.some(([c, d]) => crosses(a, b, c, d))

  // ── 5) 차이(잰 값 − 지도) 자리
  const dots = free.map((p) => ({ p: [p.x, p.y] as P2, z: p.z, r: p.z - readAt(g, map, p.x, p.y, by), inn: insideRings(inp.rings, p.x, p.y) }))
  const c = new Float32Array(N)
  const fix = new Uint8Array(N)
  const near = new Float32Array(N).fill(Infinity)
  const pin = (p: P2, d: number, v: (inn: boolean) => number, side: boolean | null) => {
    const a = Math.max(0, Math.floor((p[0] - d - g.x0) / cell) - c0)
    const b = Math.min(W - 1, Math.floor((p[0] + d - g.x0) / cell) - c0)
    const t = Math.max(0, Math.floor((g.y0 - p[1] - d) / cell) - r0)
    const u = Math.min(H - 1, Math.floor((g.y0 - p[1] + d) / cell) - r0)
    for (let r = t; r <= u; r++)
      for (let q = a; q <= b; q++) {
        const k = r * W + q
        const m = ctr(k)
        const e = Math.hypot(m[0] - p[0], m[1] - p[1])
        if (e > d || e >= near[k] || (active.length && split(m, p))) continue
        // 칼집 너머로는 받치지 않음
        if (side !== null && (isIn[k] === 1) !== side && slitNear((m[0] + p[0]) / 2, (m[1] + p[1]) / 2, 1.5 * cell)) continue
        near[k] = e
        c[k] = v(isIn[k] === 1)
        fix[k] = 1
      }
  }
  for (const s of line) pin(s.p, 1.5 * cell, (inn) => (inn ? s.zin - s.min : s.zout - s.mout), null)
  // 떨어져 있는 점: 둥근 자리로 받침 (가까운 잰 곳과는 반씩)
  const others = [...line, ...lone, ...dots].map((s) => s.p)
  for (const q of [...lone.map((s) => ({ p: s.p, r: s.zin - s.min, inn: null })), ...dots]) {
    let d = DISC
    for (const o of others) {
      const e = Math.hypot(o[0] - q.p[0], o[1] - q.p[1])
      if (e > 1e-6) d = Math.min(d, e / 2)
    }
    pin(q.p, Math.max(d, 1.01 * cell), () => q.r, q.inn)
  }

  // 잰 곳에서 걸어간 거리 (옹벽·칼집은 못 넘음) — FADE 밖은 지도 그대로. 경계를 다 쟀으면 안쪽은 끝까지
  const dist = new Float32Array(N).fill(Infinity)
  let front: number[] = []
  for (let k = 0; k < N; k++)
    if (fix[k]) {
      dist[k] = 0
      front.push(k)
    }
  const step4: [number, (k: number) => boolean][] = [
    [1, (k) => k % W < W - 1 && !cutE[k]],
    [-1, (k) => k % W > 0 && !cutE[k - 1]],
    [W, (k) => k + W < N && !cutS[k]],
    [-W, (k) => k >= W && !cutS[k - W]],
  ]
  const free4 = (k: number, i: number) => step4[i][1](k)
  const D2 = Math.SQRT2 * cell
  while (front.length) {
    const next = new Set<number>()
    for (const k of front) {
      const go = (m: number, d: number) => {
        if (dist[k] + d < dist[m] - 1e-4 && dist[k] + d < FADE + 2 * cell) {
          dist[m] = dist[k] + d
          next.add(m)
        }
      }
      for (let i = 0; i < 4; i++) if (free4(k, i)) go(k + step4[i][0], cell)
      for (const i of [0, 1])
        for (const j of [2, 3]) {
          const [a, b] = [step4[i][0], step4[j][0]]
          if (free4(k, i) && free4(k + a, j) && free4(k, j) && free4(k + b, i)) go(k + a + b, D2)
        }
    }
    front = [...next]
  }
  const open = new Uint8Array(N)
  for (let k = 0; k < N; k++) open[k] = Number.isFinite(map[gk(k)]) && (fix[k] || dist[k] < FADE || (closed && isIn[k])) ? 1 : 0

  // 매끈하게 퍼뜨림 (이웃 평균 — SOR). 열린 칸 밖은 0(지도 그대로), 옹벽·칼집 너머는 없는 셈
  const todo: number[] = []
  for (let k = 0; k < N; k++) if (open[k] && !fix[k]) todo.push(k)
  const reach = Math.max(FADE, closed ? Math.min(W, H) * cell * 0.5 : 0) / cell
  const omega = 2 / (1 + Math.sin(Math.PI / Math.max(8, 2 * reach)))
  for (let it = 0; it < 1200; it++) {
    let moved = 0
    for (const k of todo) {
      let s = 0
      let n = 0
      for (let i = 0; i < 4; i++) {
        if (!free4(k, i)) continue
        const m = k + step4[i][0]
        s += open[m] ? c[m] : 0
        n++
      }
      if (!n) continue
      const d = omega * (s / n - c[k])
      c[k] += d
      if (Math.abs(d) > moved) moved = Math.abs(d)
    }
    if (moved < 2e-4) break
  }

  // ── 6) 지도 높이 + 차이. 칼집 옆은 지도의 비스듬한 옹벽 대신 제 쪽 땅 높이를 이어 씀
  const z = Float32Array.from(map)
  /** 칼집 너머 칸에 비치는 제 쪽 땅 (경계 위·바로 옆을 읽을 때만 씀) — 안쪽 면은 바깥 칸에, 바깥 면은 안쪽 칸에 */
  const ghost = new Float32Array(N).fill(NaN)
  for (let k = 0; k < N; k++) {
    if (!open[k]) continue
    const j = gk(k)
    let base = map[j]
    const [x, y] = ctr(k)
    const hit = slitNear(x, y, Math.max(BACK, 1.5 * cell))
    if (hit && hit.d < BACK) {
      // 경계에서는 물러나 읽은 높이, BACK m 떨어지면 지도 높이로
      const ref = isIn[k] ? hit.s.min : hit.s.mout
      base += (ref - base) * Math.min(1, (1 - hit.d / BACK) * 1.6) * hit.s.tau
    }
    z[j] = base + c[k]
    if (hit && hit.d < 1.5 * cell) ghost[k] = z[j] + (isIn[k] ? hit.s.zout - hit.s.zin : hit.s.zin - hit.s.zout)
  }

  // ── 7) 잰 자리에서 꼭 맞게: 남은 차이를 그 자리를 이루는 칸들에 나눔
  /** 칸 값을 담은 자리: [격자 번호, 0 = 땅 / 1 = 비친 땅, 무게] */
  type Cells = [number, 0 | 1, number][]
  const cellsAt = (p: P2, side: 'in' | 'out'): Cells | null => {
    const w = weightsAt(g, p[0], p[1], by)
    if (!w) return null
    const out = w.map(([j, q]): Cells[number] => {
      const k = lk(j)
      return k >= 0 && (isIn[k] === 1) !== (side === 'in') && !Number.isNaN(ghost[k]) ? [k, 1, q] : [j, 0, q]
    })
    return out.every(([k, t]) => Number.isFinite(t ? ghost[k] : z[k])) ? out : null
  }
  interface Tie {
    w: Cells
    z: number
  }
  const soft: Tie[] = []
  const hard: Tie[] = []
  const tie = (to: Tie[], p: P2, side: 'in' | 'out', v: number) => {
    const w = cellsAt(p, side)
    if (w) to.push({ w, z: v })
  }
  for (const s of line) {
    tie(soft, s.p, 'in', s.zin)
    if (slit.length) tie(soft, s.p, 'out', s.zout)
  }
  for (const e of edge) {
    tie(hard, [e.p.x, e.p.y], 'in', e.p.z)
    if (slit.length) tie(hard, [e.p.x, e.p.y], 'out', outOf(e))
  }
  for (const q of dots) tie(hard, q.p, q.inn ? 'in' : 'out', q.z)
  // 칼집이 끝난 바로 뒤의 경계: 안·밖이 같은 땅
  if (slit.length)
    for (const R of rings)
      for (let s = 0; s < R.len; s += spacing) {
        const { p } = pointOn(R, s)
        const hit = slitNear(p[0], p[1], 4 * cell)
        if (!hit || hit.d < 1.01 * spacing) continue
        const [a, b] = [cellsAt(p, 'in'), cellsAt(p, 'out')]
        if (!a || !b || a.every((q, i) => q[1] === b[i][1])) continue
        soft.push({ w: [...a, ...b.map(([k, t, q]): Cells[number] => [k, t, -q])].filter((q, i, m) => !m.some((o, n) => n !== i && o[0] === q[0] && o[1] === q[1])), z: 0 })
      }
  const pull = (t: Tie) => {
    let v = 0
    let s2 = 0
    for (const [k, on, w] of t.w) {
      v += (on ? ghost[k] : z[k]) * w
      s2 += w * w
    }
    if (!s2) return 0
    const e = (t.z - v) / s2
    for (const [k, on, w] of t.w) {
      if (on) ghost[k] += e * w
      else z[k] += e * w
    }
    return Math.abs(t.z - v)
  }
  for (let it = 0; it < (slit.length ? 120 : 30); it++) {
    let worst = 0
    for (const t of soft) worst = Math.max(worst, pull(t))
    for (const t of hard) worst = Math.max(worst, pull(t))
    if (worst < 5e-4) break
  }
  // 마지막은 잰 점 자체 (선 위의 중간 자리보다 먼저)
  for (let it = 0; it < 60; it++) {
    let worst = 0
    for (const t of hard) worst = Math.max(worst, pull(t))
    if (worst < 1e-4) break
  }

  if (!slit.length) return { z, step: null, left: inp.pts.map((p) => Math.abs(readAt(g, z, p.x, p.y, by) - p.z)) }
  const inner = Float32Array.from(z)
  const outer = Float32Array.from(z)
  for (let k = 0; k < N; k++) if (!Number.isNaN(ghost[k])) (isIn[k] ? outer : inner)[gk(k)] = ghost[k]
  const left = inp.pts.map((p) => {
    const at = onRing(inp.rings, p.x, p.y)
    const use = at || insideRings(inp.rings, p.x, p.y) ? inner : outer
    const e = Math.abs(readAt(g, use, p.x, p.y, by) - p.z)
    return at && p.out !== null ? Math.max(e, Math.abs(readAt(g, outer, p.x, p.y, by) - p.out)) : e
  })
  return { z, step: { inner, outer, rings: inp.rings, at: steps.map((s) => s.p) }, left }
}

/** 단이 있으면 경계 안·밖을 가려 읽음 (없으면 그대로) */
export function stepRead(step: StepLayers | null | undefined, z: Float32Array, x: number, y: number): Float32Array {
  return step ? (insideRings(step.rings, x, y) ? step.inner : step.outer) : z
}

/** 격자에 붙여 두는 맞춤 결과 */
export interface SurveyDone {
  /** 맞추기 전 (지도 그대로) */
  raw: Float32Array
  inp: SurveyInput
  step: StepLayers | null
  left: number[]
}

/** 격자에 실어 온 잰 높이(surveyIn)를 맞춤. 맞춤은 지도 높이에 딱 한 번 — 칸을 바꾸면 맞추기 전 높이부터 다시 */
export function withSurvey<G extends FitGrid & { survey?: SurveyDone; surveyIn?: SurveyInput }>(g: G, by: ReadBy = 'bilinear'): G {
  if (!g.surveyIn) return g
  const { surveyIn, ...rest } = g
  const r = fitSurvey(g, surveyIn, by)
  return (r ? { ...rest, z: r.z, survey: { raw: g.z, inp: surveyIn, step: r.step, left: r.left } } : rest) as G
}

/** 잰 높이를 맞춘 격자의 높이. 단이 있으면 대지 안·밖을 가려 읽음 */
export function heightAt(g: FitGrid & { survey?: SurveyDone }, x: number, y: number, by: ReadBy = 'bilinear'): number {
  return readAt(g, stepRead(g.survey?.step, g.z, x, y), x, y, by)
}

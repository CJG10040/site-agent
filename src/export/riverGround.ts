// 하천 둘레 땅을 단(段)으로 세움 (2026-12-23 사용자: "하천 주변은 무작정 부드럽게 잇기보단 제방처리를" — 제2광천교 사진과 견줌).
// 수치지도 등고선은 5m 간격이라 하천 둘레엔 한두 줄뿐이고, 둔치·제방 도로 위에는 높이 숫자가 거의 없음 → 예전 지형은 그 사이를 비스듬히 메워
// 제방 도로가 실제보다 2~3m 낮고(옹벽 1.5m + 2m가 그려져 있는데 천변 도로와 1m 차이) 다리가 낮게 깔려 밑길을 도랑처럼 파야 했음.
// 여기서는 평평한 단(둔치·천변 도로·제방 도로) 사이의 높이 차가 옹벽·석축·제방 선에서만 나게 높이를 한꺼번에 풂:
//   이웃 칸 높이 차의 제곱 합을 가장 작게(벽이 없으면 0, 벽을 건너면 그려진 높이 h만큼, 벽은 느슨하게) + 표고점·노면 실측·벽에서 떨어진 등고선은 그 높이에.
//   제방 상단–하단 선 사이는 비탈, 벽에 붙은 등고선은 '벽의 위와 아래 사이에 그 높이가 있다'로만 씀.
// 하천에서 100m 안, 벽·제방이 있는 곳만 고치고 가장자리에서 원래 지형으로 이어짐 (모형 사본만 — 도판·환경 계산의 지형은 그대로).

import { inPoly, type Poly, type XY } from './deckLevels'

export interface RiverInput {
  W: number
  H: number
  cell: number
  /** (0,0) 칸 가운데의 모형 좌표 (행이 늘면 y가 줄어듦) */
  ox: number
  oy: number
  /** 원래 지형 (해발) */
  Z0: Float32Array
  water: Uint8Array
  /** 하천 자리 (물 + 하천경계, 연못·저수지는 뺌 — riverCells) */
  river: Uint8Array
  /** 옹벽·석축·제방 선 (kind 앞 두 글자로 갈래를 가름) */
  walls: { pts: XY[]; top: boolean; h: number | null; kind: string }[]
  /** 절토·성토 상단·하단 선 (높이 없음) */
  fills: { pts: XY[]; top: boolean }[]
  spots: { x: number; y: number; z: number }[]
  contours: { pts: XY[]; z: number }[]
  /** 정밀도로지도 노면 높이 (지형 기준으로 맞춘 것) */
  hd: { x: number; y: number; z: number }[]
  /** 다리·고가 자리 (그 위의 높이는 땅이 아님) */
  decks: Poly[]
  /** 그 가운데 다리 자리: 밑은 벽(교대) 선이 가려져 안 그려져 있음 → 제방 높이가 다리 밑으로 돌아 둔치로 새지 않게 끊음 */
  spans: Poly[]
}

export interface RiverGround {
  /** 다시 푼 땅 높이 (해발, 밖은 원래 지형) */
  Z: Float32Array
  /** 다시 푼 몫 0~1 (가장자리에서 0) */
  w: Float32Array
  /** 제방·절성토 비탈 (하단 선 ~ 상단 선) */
  slopes: Poly[]
  /** 벽 선이 지나는 칸 사이의 높이 차 (칸 i와 오른쪽 / 아래 칸) */
  tE: Float32Array
  tS: Float32Array
  /** 1m 넘는 제방·옹벽 상단 선 (높은 쪽이 왼쪽인지)과 성토 상단 선(어느 쪽인지 모름) — 고수부지가 끝나는 자리를 정함 */
  tops: { pts: XY[]; highLeft?: boolean }[]
}

/** 제방·옹벽 상단 선이 지나는 칸 */
export interface TopCells {
  /** 상단 높이 (선이 없는 칸은 −∞) */
  z: Float32Array
  /** 높은 쪽 방향 (칸 좌표) */
  x: Float32Array
  y: Float32Array
}

export function topCells(p: { W: number; H: number; cell: number; ox: number; oy: number; Z: Float32Array; tops: RiverGround['tops'] }): TopCells {
  const { W, H, cell, ox, oy, Z, tops } = p
  const out = { z: new Float32Array(W * H).fill(-Infinity), x: new Float32Array(W * H), y: new Float32Array(W * H) }
  const at = (x: number, y: number) => {
    const [c, r] = [Math.round((x - ox) / cell), Math.round((oy - y) / cell)]
    return c < 0 || r < 0 || c >= W || r >= H ? -1 : r * W + c
  }
  for (const t of tops) {
    const line = along(t.pts, cell / 2)
    const side = (q: XY, left: XY, s: number) => Math.max(...[cell, cell * 1.6].map((d) => at(q[0] + left[0] * s * d, q[1] + left[1] * s * d)).map((j) => (j < 0 ? -Infinity : Z[j])))
    const s = (t.highLeft ?? line.reduce((a, { p: q, left }) => a + Math.sign(side(q, left, 1) - side(q, left, -1)), 0) > 0) ? 1 : -1
    let last = -1
    for (const { p: q, left } of line) {
      const i = at(q[0], q[1])
      if (i < 0) {
        last = -1
        continue
      }
      const z = Math.max(Z[i], side(q, left, s))
      // 비스듬히 지나는 선 사이로 새지 않게 모서리 칸도
      const turn = last >= 0 && last % W !== i % W && Math.floor(last / W) !== Math.floor(i / W) ? [Math.floor(last / W) * W + (i % W)] : []
      for (const k of [i, ...turn])
        if (z > out.z[k]) {
          out.z[k] = z
          out.x[k] = left[0] * s
          out.y[k] = -left[1] * s
        }
      last = i
    }
  }
  return out
}

/** 고수부지는 제방 마루보다 이만큼(m) 넘게 낮음 */
const BELOW = 1.2
/** 제방·옹벽 뒤 땅은 이 거리(m) 안에 더 높은 제방·옹벽이 또 있어야 고수부지 */
const BEHIND = 60
/** 뒤에 제방·옹벽 선이 없는 자리(다리 어귀 등)는 물가에서 이만큼(m)만 */
const SHORE = 25
/** 고수부지에서 이보다 좁게(m) 삐져나온 가지는 뺌 */
const THIN = 12

/** 하천에서 이 거리(m) 안, 벽·제방에서 이 거리 안만 */
const REACH = 100
const NEAR_WALL = 45
/** 가장자리에서 원래 지형으로 이어지는 폭 (m) */
const FADE = 20
/** 상단–하단 선 짝을 찾는 거리 (m) */
const PAIR = 15
/** 고수부지를 찾아 나가는 거리 (m) — 제방 마루도 이 거리 안에서 */
export const WIDE = 130
/** 벽을 건너는 자리의 느슨함 (벽 높이보다 표고점이 이김). 광주 5곳에서 표고점 1/3씩 숨기고 맞혀 보면 0.03~0.5에서 오차가 거의 같아(가운데 0.1~0.5m), 적힌 벽 높이가 살아남는 쪽으로 */
const LOOSE = 0.25

/** 칸에서 표시한 칸까지 거리 (칸 단위, 1·1.414 거리) */
export function chamfer(src: Uint8Array, W: number, H: number): Float32Array {
  const d = new Float32Array(W * H)
  for (let i = 0; i < d.length; i++) d[i] = src[i] ? 0 : 1e9
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const i = r * W + c
      if (c > 0) d[i] = Math.min(d[i], d[i - 1] + 1)
      if (r > 0) d[i] = Math.min(d[i], d[i - W] + 1)
      if (r > 0 && c > 0) d[i] = Math.min(d[i], d[i - W - 1] + 1.414)
      if (r > 0 && c + 1 < W) d[i] = Math.min(d[i], d[i - W + 1] + 1.414)
    }
  for (let r = H - 1; r >= 0; r--)
    for (let c = W - 1; c >= 0; c--) {
      const i = r * W + c
      if (c + 1 < W) d[i] = Math.min(d[i], d[i + 1] + 1)
      if (r + 1 < H) d[i] = Math.min(d[i], d[i + W] + 1)
      if (r + 1 < H && c + 1 < W) d[i] = Math.min(d[i], d[i + W + 1] + 1.414)
      if (r + 1 < H && c > 0) d[i] = Math.min(d[i], d[i + W - 1] + 1.414)
    }
  return d
}

/** 하천으로 볼 가장 짧은 길이 (m) — 이보다 작은 외딴 물은 연못 */
const RIVER_MIN = 60

/** 하천 자리: 물·하천경계 가운데 연못·저수지와 외딴 작은 물을 뺌 (공원 연못 둘레에 고수부지·제방이 생기지 않게).
 *  이어진 덩어리마다 보고, 자료 가장자리에 닿은 덩어리는 잘린 하천일 수 있어 남김 */
export function riverCells(p: { W: number; H: number; cell: number; water: Uint8Array; banks: Uint8Array; ponds: Uint8Array; edge: (i: number) => boolean }): Uint8Array {
  const { W, H, cell, water, banks, ponds, edge } = p
  const out = new Uint8Array(W * H)
  const seen = new Uint8Array(W * H)
  const on = (i: number) => banks[i] || (water[i] && !ponds[i])
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || !on(s)) continue
    const part = [s]
    seen[s] = 1
    let [c0, c1, r0, r1, cut] = [W, 0, H, 0, false]
    for (let k = 0; k < part.length; k++) {
      const i = part[k]
      const [c, r] = [i % W, Math.floor(i / W)]
      c0 = Math.min(c0, c)
      c1 = Math.max(c1, c)
      r0 = Math.min(r0, r)
      r1 = Math.max(r1, r)
      cut ||= edge(i)
      for (let y = Math.max(0, r - 1); y <= Math.min(H - 1, r + 1); y++)
        for (let x = Math.max(0, c - 1); x <= Math.min(W - 1, c + 1); x++) {
          const j = y * W + x
          if (seen[j] || !on(j)) continue
          seen[j] = 1
          part.push(j)
        }
    }
    if (cut || Math.hypot(c1 - c0 + 1, r1 - r0 + 1) * cell >= RIVER_MIN) for (const i of part) out[i] = 1
  }
  return out
}

const ringArea = (r: XY[]) => r.reduce((a, p, i) => a + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2

/** 선을 step(m)마다 찍은 점과 왼쪽 방향 */
function along(pts: XY[], step: number): { p: XY; left: XY }[] {
  const out: { p: XY; left: XY }[] = []
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (L < 1e-6) continue
    const n = Math.max(1, Math.ceil(L / step))
    const left: XY = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]
    for (let k = 0; k < n + (i + 2 === pts.length ? 1 : 0); k++) out.push({ p: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], left })
  }
  return out
}

/** 점에서 선까지: 거리·가장 가까운 자리·어느 쪽(+왼쪽) */
function toLine(pts: XY[], x: number, y: number): { d: number; q: XY; side: number } {
  let best = { d: Infinity, q: pts[0], side: 0 }
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]]
    const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
    const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / (sx * sx + sy * sy || 1)))
    const q: XY = [a[0] + sx * t, a[1] + sy * t]
    const d = Math.hypot(x - q[0], y - q[1])
    if (d < best.d) best = { d, q, side: Math.sign(sx * (y - a[1]) - sy * (x - a[0])) }
  }
  return best
}

interface Bank {
  pts: XY[]
  kind: string
  h: number
  /** 왼쪽이 낮음 */
  lowLeft: boolean
}

export function riverGround(inp: RiverInput): RiverGround | null {
  const { W, H, cell, ox, oy, Z0 } = inp
  const N = W * H
  const col = (x: number) => (x - ox) / cell
  const row = (y: number) => (oy - y) / cell
  const river = inp.river
  if (!river.some((v) => v)) return null
  const dRiver = chamfer(river, W, H)
  const cellAt = (x: number, y: number) => {
    const c = Math.round(col(x))
    const r = Math.round(row(y))
    return c < 0 || r < 0 || c >= W || r >= H ? -1 : r * W + c
  }
  const nearRiver = (pts: XY[], m: number) =>
    along(pts, 4).some(({ p }) => {
      const i = cellAt(p[0], p[1])
      return i >= 0 && dRiver[i] * cell < m
    })

  // ── 벽·제방: 낮은 쪽 정하기 (같은 갈래의 하단 선이 있는 쪽 → 표고점 → 그린 방향: 옹벽·석축은 오른쪽, 제방은 왼쪽이 낮음
  //   — 광주 하천 5곳의 상단·하단 짝 60쌍 가운데 55쌍이 이대로)
  const lows = inp.walls.filter((w) => !w.top && w.pts.length > 1 && nearRiver(w.pts, REACH + 40))
  const tops = inp.walls.filter((w) => w.top && w.pts.length > 1 && (w.h ?? 0) >= 0.3 && nearRiver(w.pts, REACH + 40))
  const boxOf = (pts: XY[], m: number) => {
    const xs = pts.map((q) => q[0])
    const ys = pts.map((q) => q[1])
    return [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m]
  }
  const inBox = (b: number[], x: number, y: number) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]
  const onDeck = (x: number, y: number) => inp.decks.some((p) => inPoly([x, y], p))
  /** 다리 자리 가장자리 2m 안 */
  const atRim = (x: number, y: number) => inp.spans.some((p) => toLine([...p.outer, p.outer[0]], x, y).d < 2)
  const spots = inp.spots.filter((s) => !onDeck(s.x, s.y))
  const sort = (w: { kind: string }) => w.kind.slice(0, 2)
  const lowPts = lows.flatMap((w) => along(w.pts, 2).map(({ p }) => ({ p, k: sort(w) })))
  const seen: XY[][] = []
  const banks: Bank[] = []
  for (const w of tops) {
    // 같은 선이 두 번 들어 있으면(도엽 겹침) 한 번만
    const line = along(w.pts, 3)
    if (seen.some((s) => line.filter(({ p }) => toLine(s, p[0], p[1]).d < 0.4).length > line.length * 0.8)) continue
    seen.push(w.pts)
    const b = boxOf(w.pts, 25)
    let vote = 0
    for (const { p, k } of lowPts) {
      if (k !== sort(w) || !inBox(b, p[0], p[1])) continue
      const t = toLine(w.pts, p[0], p[1])
      if (t.d < PAIR && t.d > 0.05) vote += t.side / (1 + t.d)
    }
    let lowLeft = sort(w) === '제방'
    if (Math.abs(vote) > 0.5) lowLeft = vote > 0
    else {
      const z = { l: [] as number[], r: [] as number[] }
      for (const s of spots) {
        if (!inBox(b, s.x, s.y)) continue
        const t = toLine(w.pts, s.x, s.y)
        if (t.d < 25 && t.side) (t.side > 0 ? z.l : z.r).push(s.z)
      }
      const mean = (a: number[]) => a.reduce((s, q) => s + q, 0) / a.length
      if (z.l.length && z.r.length && Math.abs(mean(z.l) - mean(z.r)) > 0.5) lowLeft = mean(z.l) < mean(z.r)
    }
    banks.push({ pts: w.pts, kind: sort(w), h: w.h!, lowLeft })
  }

  // ── 고칠 범위
  const wallMask = new Uint8Array(N)
  let strong = false
  for (const b of banks) {
    if (b.h < 1 || !nearRiver(b.pts, 70)) continue
    for (const { p } of along(b.pts, cell / 2)) {
      const i = cellAt(p[0], p[1])
      if (i >= 0) {
        wallMask[i] = 1
        strong = true
      }
    }
  }
  if (!strong) return null
  const dWall = chamfer(wallMask, W, H)
  const D = new Uint8Array(N)
  for (let i = 0; i < N; i++) {
    const a = dRiver[i] * cell
    const b = dWall[i] * cell
    if (Number.isFinite(Z0[i]) && ((a <= REACH && b <= NEAR_WALL) || (a <= 0 && b <= REACH))) D[i] = 1
  }

  // ── 이웃 칸 사이: 오른쪽(E)·아래(S) 변의 세기와 높이 차
  const wE = new Float32Array(N).fill(1)
  const wS = new Float32Array(N).fill(1)
  const tE = new Float32Array(N)
  const tS = new Float32Array(N)
  const hits = new Map<number, { at: number; h: number }[]>()
  const cross = (key: number, at: number, h: number) => {
    const a = hits.get(key)
    if (!a) hits.set(key, [{ at, h }])
    // 한 벽을 두 번 그린 것(0.7m 안, 같은 방향)은 높은 쪽 하나만
    else {
      const twin = a.find((q) => Math.abs(q.at - at) < 0.7 && Math.sign(q.h) === Math.sign(h) && q.h && h)
      if (twin) twin.h = Math.abs(h) > Math.abs(twin.h) ? h : twin.h
      else a.push({ at, h })
    }
  }
  /** 선이 건너는 칸 사이 변마다: 높은 쪽 방향 up으로 h만큼 */
  const lay = (pts: XY[], h: number, lowLeft: boolean) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = [col(pts[i][0]), row(pts[i][1])]
      const [bx, by] = [col(pts[i + 1][0]), row(pts[i + 1][1])]
      if (Math.max(ax, bx) < 0 || Math.max(ay, by) < 0 || Math.min(ax, bx) > W || Math.min(ay, by) > H) continue
      // 왼쪽 방향 (칸 좌표: y가 뒤집힘)
      const lx = by - ay
      const ly = -(bx - ax)
      const s = lowLeft ? -1 : 1 // 왼쪽이 높으면 +
      for (let r = Math.max(0, Math.ceil(Math.min(ay, by))); r <= Math.min(H - 1, Math.floor(Math.max(ay, by))); r++) {
        if (ay === by) break
        const x = ax + ((bx - ax) * (r - ay)) / (by - ay)
        const c = Math.floor(x)
        if (c >= 0 && c + 1 < W) cross((r * W + c) * 2, (x - c) * cell, Math.sign(lx) * s * h)
      }
      for (let c = Math.max(0, Math.ceil(Math.min(ax, bx))); c <= Math.min(W - 1, Math.floor(Math.max(ax, bx))); c++) {
        if (ax === bx) break
        const y = ay + ((by - ay) * (c - ax)) / (bx - ax)
        const r = Math.floor(y)
        if (r >= 0 && r + 1 < H) cross((r * W + c) * 2 + 1, (y - r) * cell, Math.sign(ly) * s * h)
      }
    }
  }
  for (const b of banks) lay(b.pts, b.h, b.lowLeft)
  hits.forEach((a, key) => {
    const i = key >> 1
    const h = a.reduce((s, q) => s + q.h, 0)
    if (key & 1) {
      wS[i] = LOOSE
      tS[i] = h
    } else {
      wE[i] = LOOSE
      tE[i] = h
    }
  })
  // 비탈 칸: 하단 선에서 가장 가까운 상단 선까지
  const slope = new Uint8Array(N)
  /** 비탈이 몇 칸에 걸치는지 — 칸마다의 느슨함을 그만큼 줄여, 비탈이 넓어도 벽 하나만큼만 느슨하게 (넓은 제방이 h보다 낮아지지 않게) */
  const across = new Float32Array(N).fill(1)
  const slopes: Poly[] = []
  const span = (from: { pts: XY[]; grass: boolean }[], to: { pts: XY[] }[], reach: number, known: boolean) => {
    const boxes = to.map((w) => boxOf(w.pts, reach))
    for (const w of from) {
      let run: { p: XY; q: XY; d: number }[] = []
      const flush = () => {
        const wide = run.filter((k) => k.d > 0.6).length
        if (w.grass && run.length > 2 && wide > run.length / 2) {
          const ring = [...run.map((k) => k.p), ...run.map((k) => k.q).reverse()]
          slopes.push({ outer: ringArea(ring) > 0 ? ring : ring.reverse(), holes: [] })
        }
        run = []
      }
      let k0 = 0
      for (const { p } of along(w.pts, cell / 2)) {
        let best: { d: number; q: XY } | null = null
        to.forEach((t, k) => {
          if (!inBox(boxes[k], p[0], p[1])) return
          const n = toLine(t.pts, p[0], p[1])
          if (n.d < reach && (!best || n.d < best.d)) best = n
        })
        if (!best) {
          flush()
          continue
        }
        const { d, q } = best as { d: number; q: XY }
        const last = run[run.length - 1]
        if (last && Math.hypot(last.q[0] - q[0], last.q[1] - q[1]) > 6) flush()
        if (k0++ % 2 === 0 || !run.length) run.push({ p, q, d })
        const n = Math.max(1, Math.ceil(d / (cell / 2)))
        for (let k = 0; k <= n; k++) {
          const i = cellAt(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n)
          if (i < 0) continue
          slope[i] = 1
          if (known) across[i] = Math.max(across[i], d / cell)
        }
      }
      flush()
    }
  }
  for (const k of ['제방', '옹벽', '석축']) span(lows.filter((w) => sort(w) === k).map((w) => ({ pts: w.pts, grass: k === '제방' })), banks.filter((b) => b.kind === k), PAIR, true)
  const fills = inp.fills.filter((w) => w.pts.length > 1 && nearRiver(w.pts, REACH))
  span(fills.filter((w) => !w.top).map((w) => ({ pts: w.pts, grass: true })), fills.filter((w) => w.top), 25, false)
  for (let i = 0; i < N; i++) {
    if (i % W < W - 1 && (slope[i] || slope[i + 1])) wE[i] = Math.min(1, LOOSE * Math.max(across[i], across[i + 1]))
    if (i + W < N && (slope[i] || slope[i + W])) wS[i] = Math.min(1, LOOSE * Math.max(across[i], across[i + W]))
  }
  // 물과 다리 밑은 높이를 모름: 양쪽이 서로 끌지 않게
  const blind = Uint8Array.from(inp.water)
  for (const p of inp.spans) {
    const b = boxOf(p.outer, 0)
    for (let r = Math.max(0, Math.floor(row(b[3]))); r <= Math.min(H - 1, Math.ceil(row(b[1]))); r++)
      for (let c = Math.max(0, Math.floor(col(b[0]))); c <= Math.min(W - 1, Math.ceil(col(b[2]))); c++) if (inPoly([ox + c * cell, oy - r * cell], p)) blind[r * W + c] = 1
  }
  for (let i = 0; i < N; i++) {
    if (i % W < W - 1 && (blind[i] || blind[i + 1])) wE[i] = Math.min(wE[i], 0.01)
    if (i + W < N && (blind[i] || blind[i + W])) wS[i] = Math.min(wS[i], 0.01)
  }

  // ── 아는 높이
  const aW = new Float32Array(N)
  const aZ = new Float32Array(N)
  const pin = (i: number, z: number, w: number) => {
    aZ[i] = (aZ[i] * aW[i] + z * w) / (aW[i] + w)
    aW[i] += w
  }
  const edgeOfWall = (i: number) => slope[i] === 1 || dWall[i] * cell < Math.max(3, cell)
  for (const s of spots) {
    const i = cellAt(s.x, s.y)
    if (i >= 0 && D[i] && !inp.water[i]) pin(i, s.z, 4)
  }
  for (const h of inp.hd) {
    const i = cellAt(h.x, h.y)
    if (i >= 0 && D[i] && !inp.water[i] && !onDeck(h.x, h.y)) pin(i, h.z, 0.5)
  }
  const held: { i: number; z: number; rim?: boolean }[] = []
  for (const ct of inp.contours) {
    if (!nearRiver(ct.pts, REACH + 20)) continue
    const done = new Set<number>()
    for (const { p } of along(ct.pts, cell / 2)) {
      const i = cellAt(p[0], p[1])
      if (i < 0 || !D[i] || done.has(i) || inp.water[i]) continue
      // 다리 가장자리에 붙은 등고선은 교대(다리 끝 벽)의 단: 위아래 선이 한 칸에 겹치므로 그 높이로 묶지 않고, '위쪽 땅은 적어도 이 높이'로만 씀
      // (2026-12-26 유촌3교: 겹친 20m·25m 선을 평균해 둑 위 도로가 22.5m로 내려앉았음)
      const rim = atRim(p[0], p[1])
      if (!rim && onDeck(p[0], p[1])) continue
      done.add(i)
      if (rim) held.push({ i, z: ct.z, rim })
      else if (edgeOfWall(i)) held.push({ i, z: ct.z })
      else pin(i, ct.z, 0.5)
    }
  }
  // 가장자리는 원래 지형에 (벽 옆 칸은 원래 지형이 틀린 곳이라 뺌)
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const i = r * W + c
      if (!D[i] || inp.water[i] || river[i]) continue
      const out = (c > 0 && !D[i - 1]) || (c + 1 < W && !D[i + 1]) || (r > 0 && !D[i - W]) || (r + 1 < H && !D[i + W])
      if (out && dWall[i] * cell > 8) pin(i, Z0[i], 0.3)
    }

  const Z = Z0.slice()
  const solve = () => relax({ W, H, D, wE, wS, tE, tS, aW, aZ, Z })
  solve()
  // 벽에 붙은 등고선: 그 높이가 벽 위와 아래 사이에 있어야 함 → 어긋난 쪽만 당김
  for (let pass = 0; pass < 2; pass++) {
    let bad = 0
    const reach = Math.max(2, Math.round(6 / cell))
    for (const { i: at, z, rim } of held) {
      let i = at
      const r0 = Math.floor(i / W)
      const c0 = i % W
      if (blind[i]) {
        // 가장자리 칸이 다리 안이면 옆의 땅 칸에서 시작
        const k = [i - 1, i + 1, i - W, i + W, i - 2, i + 2, i - 2 * W, i + 2 * W].find((j) => j >= 0 && j < N && D[j] && !blind[j])
        if (k === undefined) continue
        i = k
      }
      let lo = i
      let hi = i
      for (let r = Math.max(0, r0 - reach); r <= Math.min(H - 1, r0 + reach); r++)
        for (let c = Math.max(0, c0 - reach); c <= Math.min(W - 1, c0 + reach); c++) {
          const j = r * W + c
          // (물과 다리 밑은 높이를 모르는 자리)
          if (!D[j] || blind[j]) continue
          if (Z[j] < Z[lo]) lo = j
          if (Z[j] > Z[hi]) hi = j
        }
      if (Z[hi] < z) {
        pin(hi, z + 0.2, 0.3)
        bad++
      } else if (!rim && Z[lo] > z) {
        pin(lo, z - 0.2, 0.3)
        bad++
      }
    }
    if (!bad) break
    solve()
  }
  // 비탈 칸은 위아래 단 사이를 고르게
  const S = new Uint8Array(N)
  for (let i = 0; i < N; i++) S[i] = D[i] && slope[i] && !inp.water[i] ? 1 : 0
  for (let k = 0; k < 60; k++)
    for (let r = 1; r + 1 < H; r++)
      for (let c = 1; c + 1 < W; c++) {
        const i = r * W + c
        if (S[i]) Z[i] = (Z[i - 1] + Z[i + 1] + Z[i - W] + Z[i + W]) / 4
      }

  const out = new Uint8Array(N)
  for (let i = 0; i < N; i++) out[i] = D[i] ? 0 : 1
  const dOut = chamfer(out, W, H)
  const w = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    if (!D[i]) continue
    const t = Math.min(1, (dOut[i] * cell) / FADE)
    w[i] = t * t * (3 - 2 * t)
    Z[i] = Z0[i] + (Z[i] - Z0[i]) * w[i]
  }
  return { Z, w, slopes, tE, tS, tops: [...banks.filter((b) => b.h >= 1).map((b) => ({ pts: b.pts, highLeft: !b.lowLeft })), ...fills.filter((w) => w.top).map((w) => ({ pts: w.pts }))] }
}

/** 켤레기울기로 풂: Σ w (z_j − z_i − t)² + Σ a (z − b)² 가 가장 작은 z (D 칸만) */
function relax(p: {
  W: number
  H: number
  D: Uint8Array
  wE: Float32Array
  wS: Float32Array
  tE: Float32Array
  tS: Float32Array
  aW: Float32Array
  aZ: Float32Array
  Z: Float32Array
}): void {
  const { W, H, D, wE, wS, tE, tS, aW, aZ, Z } = p
  const N = W * H
  const ids: number[] = []
  const at = new Int32Array(N).fill(-1)
  for (let i = 0; i < N; i++)
    if (D[i]) {
      at[i] = ids.length
      ids.push(i)
    }
  const n = ids.length
  if (!n) return
  const E: [Int32Array, Int32Array, Float64Array] = [new Int32Array(2 * n), new Int32Array(2 * n), new Float64Array(2 * n)]
  let m = 0
  const b = new Float64Array(n)
  const diag = new Float64Array(n).fill(1e-6)
  let mean = 0
  for (const i of ids) mean += Z[i] / n
  const link = (i: number, j: number, w: number, t: number) => {
    const [u, v] = [at[i], at[j]]
    E[0][m] = u
    E[1][m] = v
    E[2][m] = w
    m++
    diag[u] += w
    diag[v] += w
    b[u] -= w * t
    b[v] += w * t
  }
  for (const i of ids) {
    if (i % W < W - 1 && D[i + 1]) link(i, i + 1, wE[i], tE[i])
    if (i + W < N && D[i + W]) link(i, i + W, wS[i], tS[i])
    const k = at[i]
    diag[k] += aW[i]
    b[k] += aW[i] * (aZ[i] - mean)
  }
  const mul = (x: Float64Array, y: Float64Array) => {
    for (let k = 0; k < n; k++) y[k] = diag[k] * x[k]
    for (let e = 0; e < m; e++) {
      const [u, v, w] = [E[0][e], E[1][e], E[2][e]]
      y[u] -= w * x[v]
      y[v] -= w * x[u]
    }
  }
  const x = new Float64Array(n)
  for (let k = 0; k < n; k++) x[k] = Z[ids[k]] - mean
  const r = new Float64Array(n)
  const q = new Float64Array(n)
  mul(x, q)
  let rz = 0
  const d = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    r[k] = b[k] - q[k]
    d[k] = r[k] / diag[k]
    rz += r[k] * d[k]
  }
  const stop = 1e-9 * n
  for (let it = 0; it < 1500 && rz > stop; it++) {
    mul(d, q)
    let dq = 0
    for (let k = 0; k < n; k++) dq += d[k] * q[k]
    const a = rz / dq
    let next = 0
    for (let k = 0; k < n; k++) {
      x[k] += a * d[k]
      r[k] -= a * q[k]
      next += (r[k] * r[k]) / diag[k]
    }
    const beta = next / rz
    rz = next
    for (let k = 0; k < n; k++) d[k] = r[k] / diag[k] + beta * d[k]
  }
  for (let k = 0; k < n; k++) Z[ids[k]] = x[k] + mean
}

/** 칸마다 가장 가까운 표시한 칸 번호 (없으면 −1) */
function nearest(src: Uint8Array, W: number, H: number): Int32Array {
  const id = new Int32Array(W * H).fill(-1)
  for (let i = 0; i < id.length; i++) if (src[i]) id[i] = i
  const d2 = (i: number, j: number) => ((i % W) - (j % W)) ** 2 + (Math.floor(i / W) - Math.floor(j / W)) ** 2
  const pull = (i: number, j: number) => {
    if (id[j] >= 0 && (id[i] < 0 || d2(i, id[j]) < d2(i, id[i]))) id[i] = id[j]
  }
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const i = r * W + c
      if (c > 0) pull(i, i - 1)
      if (r > 0) pull(i, i - W)
      if (r > 0 && c > 0) pull(i, i - W - 1)
      if (r > 0 && c + 1 < W) pull(i, i - W + 1)
    }
  for (let r = H - 1; r >= 0; r--)
    for (let c = W - 1; c >= 0; c--) {
      const i = r * W + c
      if (c + 1 < W) pull(i, i + 1)
      if (r + 1 < H) pull(i, i + W)
      if (r + 1 < H && c + 1 < W) pull(i, i + W + 1)
      if (r + 1 < H && c > 0) pull(i, i + W - 1)
    }
  return id
}

/** 고수부지·둔치 잔디 자리: 하천에서 땅을 따라 번져 나가되 제방 마루(130m 안 가장 높은 단)보다 1.2m 넘게 낮은 데까지 — 하천에서 볼 때 마지막 제방·옹벽에서 멈춤.
 *  하천에서 떨어진 조각과 좁은 가지(골목으로 새어 나간 것)는 뺌. 칸 표시 1 */
export function bermCells(p: { W: number; H: number; cell: number; Z: Float32Array; keep: Float32Array; river: Uint8Array; top: Float32Array; ridge: Float32Array; tops: TopCells; stop: Uint8Array; road: Uint8Array; house: Uint8Array }): Uint8Array {
  const { W, H, cell, Z, keep, river, top, ridge, tops, stop, road, house } = p
  const out = new Uint8Array(W * H)
  const todo: number[] = []
  // 가장 가까운 하천 칸 (제방 뒤 시가지로 번지지 않게: 그쪽을 바라볼 때 사이에 1m 넘게 솟은 데나 제방 마루(ridge)가 있으면 제방 뒤)
  const near = nearest(river, W, H)
  /** 다시 세운 자리 밖은 하천에서 WIDE m까지만 (넓은 고수부지 가운데) */
  const far = (i: number) => near[i] < 0 || Math.hypot((i % W) - (near[i] % W), Math.floor(i / W) - Math.floor(near[i] / W)) * cell > WIDE
  const hidden = (i: number) => {
    const j = near[i]
    if (j < 0) return true
    const [c0, r0, c1, r1] = [i % W, Math.floor(i / W), j % W, Math.floor(j / W)]
    const n = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0))
    /** 하천 쪽에서 올라서는 벽인지 */
    const up = (q: number) => tops.z[q] > -Infinity && tops.x[q] * (c0 - c1) + tops.y[q] * (r0 - r1) > 0
    let over = false
    for (let k = 1; k < n; k++) {
      const q = Math.round(r0 + ((r1 - r0) * k) / n) * W + Math.round(c0 + ((c1 - c0) * k) / n)
      if (Z[q] > Z[i] + 1 || (keep[q] > 0.5 && Z[q] > ridge[q] - 0.8)) return true
      over ||= up(q)
    }
    // 벽을 올라선 땅: 그 뒤에 더 높은 벽이 또 있으면 둔치 단, 없으면 제방 위 (도로·시가지)
    const L = Math.hypot(c1 - c0, r1 - r0)
    if (!over && L * cell <= SHORE) return false
    for (let k = 1; (k * L) / n <= (over ? BEHIND : WIDE) / cell; k++) {
      const [c, r] = [Math.round(c0 - ((c1 - c0) * k) / n), Math.round(r0 - ((r1 - r0) * k) / n)]
      if (c < 0 || r < 0 || c >= W || r >= H) break
      const q = r * W + c
      if (tops.z[q] > Z[i] + BELOW && up(q)) return false
    }
    return true
  }
  // 건물에서 8m 안은 둔치가 아님 (집 사이 빈 땅으로 번지지 않게)
  const toHouse = chamfer(house, W, H)
  const go = (i: number, from: number) => {
    if (toHouse[i] * cell < 8 || out[i] || river[i] || stop[i] || (keep[i] < 0.3 && far(i)) || !(Z[i] < top[i] - BELOW) || (from >= 0 && !river[from] && Z[i] - Z[from] > 0.4 * cell) || hidden(i)) return
    out[i] = 1
    todo.push(i)
  }
  const sides = (i: number, f: (j: number) => void) => {
    if (i % W > 0) f(i - 1)
    if (i % W < W - 1) f(i + 1)
    if (i >= W) f(i - W)
    if (i + W < W * H) f(i + W)
  }
  for (let i = 0; i < W * H; i++) if (river[i]) sides(i, (j) => go(j, i))
  while (todo.length) {
    const i = todo.pop()!
    sides(i, (j) => go(j, i))
  }
  // 도로로 나뉜 덩어리마다: 하천에 닿지 않고 건물이 있으면 둔치가 아니라 시가지
  const seen = new Uint8Array(W * H)
  for (let s = 0; s < W * H; s++) {
    if (!out[s] || seen[s] || road[s]) continue
    const part = [s]
    seen[s] = 1
    let shore = false
    let built = false
    for (let k = 0; k < part.length; k++) {
      if (house[part[k]]) built = true
      sides(part[k], (j) => {
        if (river[j]) shore = true
        else if (!seen[j] && !road[j] && !stop[j]) {
          seen[j] = 1
          part.push(j)
        }
      })
    }
    if (built && !shore) for (const i of part) out[i] = 0
  }
  // 좁은 가지 떼기: 하천·다리 밑과 합친 모양을 깎았다가 다시 불림
  const all = new Uint8Array(W * H)
  const none = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i++) {
    all[i] = out[i] || river[i] || stop[i] ? 1 : 0
    none[i] = all[i] ? 0 : 1
  }
  const deep = chamfer(none, W, H)
  const core = new Uint8Array(W * H)
  const r = THIN / 2 / cell
  for (let i = 0; i < W * H; i++) core[i] = deep[i] > r ? 1 : 0
  const back = chamfer(core, W, H)
  for (let i = 0; i < W * H; i++) if (out[i] && back[i] > r + 0.5) out[i] = 0
  // 하천·다리 밑에서 이어지지 않는 조각 떼기
  const tied = new Uint8Array(W * H)
  const next: number[] = []
  const tie = (j: number) => {
    if (!out[j] || tied[j]) return
    tied[j] = 1
    next.push(j)
  }
  for (let i = 0; i < W * H; i++) if (river[i] || stop[i]) sides(i, tie)
  while (next.length) sides(next.pop()!, tie)
  for (let i = 0; i < W * H; i++) if (!tied[i]) out[i] = 0
  return out
}

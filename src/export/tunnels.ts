// 터널 (2026-12-26, 사용자: "어디서든 잘 작동하도록") — 수치지도는 터널 속 도로 면·중심선을 산 위에 그대로 그려 두고,
// 터널 면(A011)을 따로 겹쳐 둠. 예전에는 그 도로가 산을 타고 넘었음(여수·순천·장성 고속도로 터널: 도로가 40% 비탈로 산을 오름).
//  → 터널 면 안의 도로·중심선은 모형에서 빼고(산은 산대로), 도로가 터널로 들어가는 자리마다 콘크리트 입구를 세움

import { inPoly, type Poly, type XY } from './deckLevels'

export interface TunnelSrc {
  polys: Poly[]
  name: string
  /** 시설 한계 높이 (m, 모르면 null) */
  height: number | null
}

/** 터널 입구: 자리(도로 폭 가운데), 산 쪽 방향(단위), 도로 폭·뚫린 높이 */
export interface Portal {
  x: number
  y: number
  dir: XY
  w: number
  h: number
  name: string
}

/** 입구 벽: 길 양옆으로 더 나온 폭 · 뚫린 곳 위 높이 · 앞뒤 두께 (m) */
export const PORTAL = { side: 2.4, over: 1.6, front: 0.3, back: 6.5, hole: 0.5 }

const boxOf = (p: Poly) => p.outer.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity])

/** 터널 면 안인지 */
export function inTunnels(tunnels: TunnelSrc[]): (x: number, y: number) => boolean {
  const list = tunnels.flatMap((t) => t.polys).map((p) => ({ p, b: boxOf(p) }))
  return (x, y) => list.some(({ p, b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inPoly([x, y], p))
}

/** 터널 면의 폭 (길쭉한 면이라 넓이 ÷ 둘레의 반) */
const wideOf = (p: Poly) => {
  let [a, l] = [0, 0]
  p.outer.forEach((q, i) => {
    const r = p.outer[(i + 1) % p.outer.length]
    a += q[0] * r[1] - r[0] * q[1]
    l += Math.hypot(r[0] - q[0], r[1] - q[1])
  })
  return Math.abs(a) / Math.max(1, l)
}

/**
 * 선을 터널 속 구간(터널을 따라가는 것)을 뺀 조각(open)과, 산 위에서 터널을 가로질러 넘는 조각(over — 고갯길·산길, 모형 좌표)으로 나눔.
 * 좌표는 받은 그대로, xy = 모형 좌표로 바꾸는 함수
 */
export function openParts(line: number[][], xy: (p: number[]) => XY, tunnels: TunnelSrc[]): { open: number[][][]; over: XY[][] } {
  const polys = tunnels.flatMap((t) => t.polys)
  const inside = inTunnels(tunnels)
  // 1m 걸음으로 잘게
  const pts: { p: number[]; q: XY; in: boolean; own: boolean }[] = []
  for (let k = 0; k + 1 < line.length; k++) {
    const [a, b] = [line[k], line[k + 1]]
    const [p, q] = [xy(a), xy(b)]
    const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1])))
    for (let t = k ? 1 : 0; t <= n; t++) {
      const v: XY = [p[0] + ((q[0] - p[0]) * t) / n, p[1] + ((q[1] - p[1]) * t) / n]
      pts.push({ p: t === 0 ? a : t === n ? b : [a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n], q: v, in: inside(v[0], v[1]), own: t === 0 || t === n })
    }
  }
  if (!pts.some((v) => v.in)) return { open: [line], over: [] }
  const over: XY[][] = []
  for (let i = 0; i < pts.length; i++) {
    if (!pts[i].in) continue
    let j = i
    while (j + 1 < pts.length && pts[j + 1].in) j++
    const mid = pts[(i + j) >> 1].q
    const w = Math.max(0, ...polys.filter((p) => inPoly(mid, p)).map(wideOf))
    // 양쪽으로 다 빠져나오고 터널 폭의 2.2배를 넘지 않으면 산 위에서 가로지르는 길
    if (i > 0 && j + 1 < pts.length && j - i < 2.2 * w) {
      over.push(pts.slice(Math.max(0, i - 2), j + 3).map((v) => v.q))
      for (let k = i; k <= j; k++) pts[k].in = false
    }
    i = j
  }
  const open: number[][][] = []
  let cur: number[][] = []
  const end = () => {
    if (cur.length > 1) open.push(cur)
    cur = []
  }
  pts.forEach((v, i) => {
    if (v.in) end()
    else if (v.own || !cur.length || pts[i + 1]?.in) cur.push(v.p)
  })
  end()
  return { open, over }
}

/** 도로 중심선이 터널 면으로 들어가는 자리마다 입구 하나 */
export function portalsOf(tunnels: TunnelSrc[], lines: XY[][], half: number): Portal[] {
  const any = inTunnels(tunnels)
  const out: Portal[] = []
  for (const t of tunnels) {
    const mine = inTunnels([t])
    const wide = Math.max(...t.polys.map(wideOf))
    for (const l of lines)
      for (let k = 0; k + 1 < l.length; k++) {
        const [a, b] = [l[k], l[k + 1]]
        const len = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (len < 0.05) continue
        const u: XY = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
        const n = Math.ceil(len / 0.5)
        let was = mine(a[0], a[1])
        for (let i = 1; i <= n; i++) {
          const p: XY = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]
          const now = mine(p[0], p[1])
          if (now === was) continue
          was = now
          const dir: XY = now ? u : [-u[0], -u[1]]
          // 도엽 경계에서 잘린 이음매는 입구가 아님
          if (any(p[0] - dir[0] * 2.5, p[1] - dir[1] * 2.5) || !mine(p[0] + dir[0] * 2.5, p[1] + dir[1] * 2.5)) continue
          // 안쪽 2.5m에서 잰 폭과 그 가운데
          const q: XY = [p[0] + dir[0] * 2.5, p[1] + dir[1] * 2.5]
          const side = (s: number) => {
            let d = 0
            while (d < 25 && mine(q[0] - dir[1] * s * (d + 0.25), q[1] + dir[0] * s * (d + 0.25))) d += 0.25
            return d
          }
          const [L, R] = [side(1), side(-1)]
          const w = L + R
          // (산 위에서 비스듬히 넘는 길: 옆으로 잰 폭이 터널 폭보다 훨씬 넓음)
          if (w < 2 || w > 1.5 * wide + 1) continue
          const c: XY = [p[0] - dir[1] * ((L - R) / 2), p[1] + dir[0] * ((L - R) / 2)]
          if (Math.max(Math.abs(c[0]), Math.abs(c[1])) > half - 3) continue
          // 같은 입구로 들어가는 다른 선(중앙선 양쪽)
          if (out.some((o) => Math.hypot(o.x - c[0], o.y - c[1]) < Math.max(3, (o.w + w) / 3) && o.dir[0] * dir[0] + o.dir[1] * dir[1] > 0.7)) continue
          const clear = t.height && t.height > 2 ? t.height : w > 6 ? 4.8 : 3.5
          out.push({ x: c[0], y: c[1], dir, w, h: clear + (w > 6 ? 1.6 : 0.6), name: t.name })
        }
      }
  }
  return out
}

/** 입구 좌표: u = 산 쪽으로, v = 옆으로 */
export const portalUV = (p: Portal, x: number, y: number): XY => [(x - p.x) * p.dir[0] + (y - p.y) * p.dir[1], -(x - p.x) * p.dir[1] + (y - p.y) * p.dir[0]]

export interface Cells {
  W: number
  H: number
  cell: number
  z: Float32Array
  x: (c: number) => number
  y: (r: number) => number
  col: (x: number) => number
  row: (y: number) => number
}
function each(f: Cells, p: Portal, reach: number, run: (i: number, u: number, v: number) => void) {
  const R = Math.ceil(reach / f.cell) + 1
  const [c0, r0] = [Math.round(f.col(p.x)), Math.round(f.row(p.y))]
  for (let r = Math.max(0, r0 - R); r <= Math.min(f.H - 1, r0 + R); r++)
    for (let c = Math.max(0, c0 - R); c <= Math.min(f.W - 1, c0 + R); c++) {
      const [u, v] = portalUV(p, f.x(c), f.y(r))
      run(r * f.W + c, u, v)
    }
}

/**
 * 입구 앞 도로: 산의 가파른 땅이 번져 솟은 앞 9m를 그 바깥 도로 높이로 (도로를 고르기 전).
 * 바깥에 잴 도로가 없으면 앞 도로에서 가장 낮은 높이
 */
export function clearFront(f: Cells, portals: Portal[], road: (i: number) => boolean): void {
  for (const p of portals) {
    const far: number[] = []
    const near: number[] = []
    each(f, p, 24, (i, u, v) => {
      if (!road(i) || !Number.isFinite(f.z[i]) || Math.abs(v) > p.w / 2) return
      if (u < -9 && u > -18) far.push(f.z[i])
      else if (u <= 0 && u >= -9) near.push(f.z[i])
    })
    if (!near.length) continue
    far.sort((a, b) => a - b)
    near.sort((a, b) => a - b)
    const low = far.length > 3 ? far[far.length >> 1] : near[Math.floor(near.length * 0.1)]
    each(f, p, 24, (i, u, v) => {
      if (road(i) && u <= 0.5 && u >= -9 && Math.abs(v) <= p.w / 2 + 2 && f.z[i] > low) f.z[i] = low
    })
  }
}

/** 입구 벽 뒤쪽 산 — 길 옆 비탈로 깎지 않을 칸 */
export function behindPortals(f: Cells, portals: Portal[], stop: Uint8Array): void {
  for (const p of portals)
    each(f, p, p.w / 2 + 24, (i, u, v) => {
      if (u > 0 && u < 18 && Math.abs(v) < p.w / 2 + 14) stop[i] = 1
    })
}

/** 입구 바닥 높이 (고른 뒤의 앞 도로) */
export function portalFloor(p: Portal, zAt: (x: number, y: number) => number): number {
  const hs = [-6, -4, -2.5].flatMap((u) => [-0.25, 0, 0.25].map((k) => zAt(p.x + p.dir[0] * u - p.dir[1] * k * p.w, p.y + p.dir[1] * u + p.dir[0] * k * p.w))).filter(Number.isFinite)
  hs.sort((a, b) => a - b)
  return hs.length ? hs[hs.length >> 1] : NaN
}

/** 입구 뒤 산: 입구 벽 윗면까지는 흙이 덮이게, 벽 자리는 도로 높이로 (땅이 뚫린 곳 앞을 막지 않게) */
export function coverPortals(f: Cells, portals: Portal[], floor: number[]): void {
  portals.forEach((p, k) => {
    const z0 = floor[k]
    if (!Number.isFinite(z0)) return
    const top = z0 + p.h + PORTAL.over - 0.3
    const half = p.w / 2 + PORTAL.side
    each(f, p, p.w / 2 + 20, (i, u, v) => {
      if (!Number.isFinite(f.z[i])) return
      // 땅 면은 칸 사이를 비스듬히 이으므로(대각선 1.42칸), 솟는 칸은 뚫린 곳에서 그만큼 떨어지게
      const d = f.cell * 1.42
      if (u > -1.5 && u <= PORTAL.hole + d && Math.abs(v) <= p.w / 2 + 0.2 + d) f.z[i] = z0
      else if (u > PORTAL.hole + d && u < 12 && Math.abs(v) <= half + 1.5) f.z[i] = Math.max(f.z[i], top - Math.max(0, Math.abs(v) - half) * 0.7)
    })
  })
}

/** 입구 하나의 면: body = 콘크리트 벽(앞면·옆면·윗면·뚫린 곳 안쪽), hole = 어두운 뒷면 */
export function portalMesh(p: Portal, z0: number): { body: number[]; hole: number[] } {
  const body: number[] = []
  const hole: number[] = []
  const at = (u: number, v: number, z: number): [number, number, number] => [p.x + p.dir[0] * u - p.dir[1] * v, p.y + p.dir[1] * u + p.dir[0] * v, z]
  const tri = (to: number[], a: number[], b: number[], c: number[]) => to.push(...a, ...b, ...c)
  const quad = (to: number[], a: number[], b: number[], c: number[], d: number[]) => {
    tri(to, a, b, c)
    tri(to, a, c, d)
  }
  const W = p.w / 2 + PORTAL.side
  const w = p.w / 2 + 0.2
  const low = z0 - 1
  const top = z0 + p.h + PORTAL.over
  const [f, b] = [-PORTAL.front, PORTAL.back]
  // 뚫린 곳 둘레: 곧은 벽 위에 반타원 천장
  const wall = p.h * 0.45
  const arch: XY[] = [[-w, z0 - 0.5]]
  for (let k = 0; k <= 14; k++) {
    const t = Math.PI - (Math.PI * k) / 14
    arch.push([Math.cos(t) * w, z0 + wall + Math.sin(t) * (p.h - wall)])
  }
  arch.push([w, z0 - 0.5])
  // 앞면: 둘레의 점마다 바깥 테두리로 이음
  const rim = arch.map(([v, z]): XY => (z <= z0 + wall + 0.01 ? [Math.sign(v) * W, z] : [Math.max(-W, Math.min(W, (v / w) * W * 1.4)), top]))
  for (let k = 0; k + 1 < arch.length; k++) {
    const [a, c, d, e] = [arch[k], arch[k + 1], rim[k + 1], rim[k]]
    quad(body, at(f, a[0], a[1]), at(f, c[0], c[1]), at(f, d[0], d[1]), at(f, e[0], e[1]))
    // 테두리가 옆변에서 윗변으로 넘어가는 모서리
    if (e[1] < top - 0.01 !== d[1] < top - 0.01) {
      const s = Math.sign(e[1] < top - 0.01 ? e[0] : d[0])
      tri(body, at(f, e[0], e[1]), at(f, d[0], d[1]), at(f, s * W, top))
    }
    // 안쪽 면
    quad(body, at(f, a[0], a[1]), at(PORTAL.hole, a[0], a[1]), at(PORTAL.hole, c[0], c[1]), at(f, c[0], c[1]))
    if (k && k + 2 < arch.length) tri(hole, at(PORTAL.hole, 0, z0 - 0.5), at(PORTAL.hole, a[0], a[1]), at(PORTAL.hole, c[0], c[1]))
  }
  tri(hole, at(PORTAL.hole, 0, z0 - 0.5), at(PORTAL.hole, arch[0][0], arch[0][1]), at(PORTAL.hole, arch[1][0], arch[1][1]))
  tri(hole, at(PORTAL.hole, 0, z0 - 0.5), at(PORTAL.hole, arch[arch.length - 2][0], arch[arch.length - 2][1]), at(PORTAL.hole, arch[arch.length - 1][0], arch[arch.length - 1][1]))
  // 아래 테두리 (땅속)
  for (const s of [-1, 1]) {
    quad(body, at(f, s * W, low), at(f, s * w, low), at(f, s * w, z0 - 0.5), at(f, s * W, z0 - 0.5))
    quad(body, at(f, s * W, low), at(f, s * W, top), at(b, s * W, top), at(b, s * W, low))
  }
  quad(body, at(f, -W, top), at(f, W, top), at(b, W, top), at(b, -W, top))
  return { body, hole }
}

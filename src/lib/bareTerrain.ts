// 공개 지형에서 건물 높이 거르기 (2027-01-02).
// 공개 지형(Copernicus GLO-30)은 위에서 본 겉면 높이라 큰 건물이 있으면 땅이 지붕까지 솟는다
// (유스퀘어: 평지인데 대지 안 높낮이 차 28m). 건물이 닿은 30m 칸을 둘레의 빈 땅에 맞춘 비스듬한 면과 견줘, 솟은 만큼 깎는다 (들어 올리지는 않음).
//  - 네 방향 모두에서 양옆보다 솟았을 때만, 그 높이까지만 — 집이 빽빽한 비탈·능선·골짜기를 건드리지 않게.
//  - 큰 건물(1,000㎡부터)은 튄 만큼 모두, 작은 건물은 4m를 넘는 만큼만 (집이 늘어선 언덕의 땅 모양을 지키려고).
//  - 건물이 닿지 않은 곳은 거의 그대로.
//  - 네 방향 모두 둘레보다 5m 넘게 꺼진 작은 자리(공개 지형의 구멍)는 둘레 높이로 메운다 — 건물 자료가 없어도.
//  - 면은 가까운 빈 칸일수록 크게 보고, 튀는 칸(도형에 없는 건물·나무)은 덜 봄.
// 국토지리정보원 10m 지형과 수치지도에는 쓰지 않는다 (이미 땅 높이).

import type { Geometry, Position } from 'geojson'
import { isAreal, type Areal } from './geo'
import { wgs84ToUtmk } from './proj'
import type { TerrainGrid } from './terrain'

/** 공개 지형의 원래 간격 */
const STEP = 30
export const BARE = {
  /** 빈 땅을 찾는 반경(칸, 30m) */
  reach: 6,
  /** 이 몫보다 건물이 적게 닿은 칸을 빈 땅으로 봄 */
  open: 0.35,
  /** 이 몫부터는 튄 만큼 모두 깎음 (그 아래는 몫만큼) */
  full: 0.35,
  /** 둘레 땅에서 이만큼(m)까지는 튄 것으로 보지 않음 — 작은 집이 늘어선 언덕의 땅 모양을 지키려고 */
  keep: 4,
  /** 되풀이 (앞에서 깎은 땅으로 둘레를 다시 봄) */
  turns: 4,
  /** 건물을 벗어난 뒤 이만큼(칸) 더 나가며 견줌 — 영상에서 번진 가장자리를 땅으로 보지 않게 */
  out: 1,
  /** 이보다 넓은 건물(㎡, 30m 칸 하나쯤)은 지붕이 칸을 차지하므로 튄 만큼 모두 깎음 */
  big: 1000,
}

function footM2(g: Areal): number {
  const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as Position[][][]
  let s = 0
  for (const [r] of polys) {
    if (!r?.length) continue
    const k = 111320 * 110574 * Math.cos((r[0][1] * Math.PI) / 180)
    let a = 0
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[0][0]) * (r[i][1] - r[0][1]) - (r[i][0] - r[0][0]) * (r[j][1] - r[0][1])
    s += Math.abs(a / 2) * k
  }
  return s
}

/** 건물이 닿은 몫: 30m 칸과 그 둘레 10m (위성 영상의 번짐) */
function* builtShare(bldgs: Areal[], x0: number, y0: number, nx: number, ny: number): Generator<void, Float32Array> {
  // 10m 칸에 건물이 있는지 → 30m 칸 + 둘레 한 칸(50m 창)의 평균
  const w = nx * 3
  const h = ny * 3
  const fine = new Uint8Array(w * h)
  const S = 10
  let seen = 0
  for (const g of bldgs) {
    if (++seen % 500 === 0) yield
    const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as Position[][][]
    for (const poly of polys) {
      const rings = poly.map((r) => r.map(([lo, la]) => wgs84ToUtmk(lo, la)))
      if (!rings[0]?.length) continue
      let lo = Infinity
      let hi = -Infinity
      for (const p of rings[0]) {
        lo = Math.min(lo, p[1])
        hi = Math.max(hi, p[1])
      }
      // 작은 건물도 빠지지 않게 줄 간격은 5m, 칸은 걸치기만 해도 건물
      for (let y = Math.floor(lo / 5) * 5 + 2.5; y < hi; y += 5) {
        const row = Math.floor((y0 - y) / S)
        if (row < 0 || row >= h) continue
        const xs: number[] = []
        for (const r of rings)
          for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            const a = r[i]
            const b = r[j]
            if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]))
          }
        xs.sort((a, b) => a - b)
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const c0 = Math.max(0, Math.floor((xs[k] - x0) / S))
          const c1 = Math.min(w - 1, Math.floor((xs[k + 1] - x0) / S))
          for (let c = c0; c <= c1; c++) fine[row * w + c] = 1
        }
      }
    }
  }
  const out = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      let n = 0
      for (let v = -1; v <= 3; v++)
        for (let u = -1; u <= 3; u++) {
          const r = j * 3 + v
          const c = i * 3 + u
          if (r >= 0 && c >= 0 && r < h && c < w) n += fine[r * w + c]
        }
      out[j * nx + i] = n / 25
    }
  return out
}

/** 둘레의 빈 칸에 맞춘 면의 높이 (튀는 칸은 덜 보며 세 번 맞춤). 빈 칸이 모자라면 낮은 쪽 값 */
function planeAt(z: Float32Array, share: Float32Array, nx: number, ny: number, i: number, j: number): number {
  const R = BARE.reach
  const us: number[] = []
  const vs: number[] = []
  const hs: number[] = []
  const ws: number[] = []
  const all: number[] = []
  for (let v = -R; v <= R; v++)
    for (let u = -R; u <= R; u++) {
      const d2 = u * u + v * v
      const r = j + v
      const c = i + u
      if (d2 > R * R || r < 0 || c < 0 || r >= ny || c >= nx) continue
      const h = z[r * nx + c]
      if (Number.isNaN(h)) continue
      all.push(h)
      if (share[r * nx + c] > BARE.open) continue
      us.push(u)
      vs.push(v)
      hs.push(h)
      ws.push(1 / (1 + d2 / 6))
    }
  if (!all.length) return NaN
  if (hs.length < 8) return all.sort((a, b) => a - b)[Math.floor((all.length - 1) * 0.25)]
  const k = new Float64Array(hs.length).fill(1)
  let a = 0
  let b = 0
  let c = 0
  for (let it = 0; it < 4; it++) {
    let s = 0, su = 0, sv = 0, suu = 0, svv = 0, suv = 0, sh = 0, suh = 0, svh = 0
    for (let q = 0; q < hs.length; q++) {
      const w = ws[q] * k[q]
      s += w; su += w * us[q]; sv += w * vs[q]; suu += w * us[q] * us[q]; svv += w * vs[q] * vs[q]; suv += w * us[q] * vs[q]
      sh += w * hs[q]; suh += w * us[q] * hs[q]; svh += w * vs[q] * hs[q]
    }
    // 빈 칸이 한쪽에 몰리면 기울기가 튀므로 기울기를 조금 누름
    const ridge = 2 * s
    const A = suu - (su * su) / s + ridge
    const B = suv - (su * sv) / s
    const D = svv - (sv * sv) / s + ridge
    const E = suh - (su * sh) / s
    const F = svh - (sv * sh) / s
    const det = A * D - B * B
    b = (E * D - B * F) / det
    c = (A * F - B * E) / det
    a = (sh - b * su - c * sv) / s
    // 위로 튄 칸(도형에 없는 건물·나무)을 더 세게 누름
    const res = hs.map((h, q) => h - (a + b * us[q] + c * vs[q]))
    const mad = res.map(Math.abs).sort((x, y) => x - y)[res.length >> 1] + 0.3
    for (let q = 0; q < hs.length; q++) k[q] = 1 / (1 + (res[q] / (res[q] > 0 ? 1.5 * mad : 3 * mad)) ** 2)
  }
  return a
}

const WAYS = [[1, 0], [0, 1], [1, 1], [1, -1]]

/**
 * 양옆보다 솟은 높이: 네 방향마다 건물을 벗어난 양쪽 두 칸(같은 거리)을 이은 선과 견준 것 중 가장 작은 값.
 * 고른 비탈은 어느 방향이든 0이라, 집이 한쪽에 몰린 비탈도 깎이지 않음
 */
function riseOf(z: Float32Array, h: number, share: Float32Array, nx: number, ny: number, i: number, j: number): number {
  let low = Infinity
  for (const [u, v] of WAYS) {
    let rise = NaN
    let past = 0
    for (let L = 1; L <= BARE.reach; L++) {
      const i0 = i - u * L, i1 = i + u * L, j0 = j - v * L, j1 = j + v * L
      if (i0 < 0 || i1 >= nx || Math.min(j0, j1) < 0 || Math.max(j0, j1) >= ny) break
      const a = j0 * nx + i0
      const b = j1 * nx + i1
      const r = h - (z[a] + z[b]) / 2
      if (Number.isNaN(r)) break
      if (past) rise = Math.max(rise, r)
      else rise = r
      if ((past || (share[a] <= BARE.open && share[b] <= BARE.open)) && past++ >= BARE.out) break
    }
    if (!Number.isNaN(rise)) low = Math.min(low, rise)
  }
  return low === Infinity ? 0 : low
}

/** 잘못 꺼진 자리 찾기 */
export const PIT = {
  /** 양옆을 보는 거리(칸) */
  reach: 3,
  /** 네 방향 모두 양쪽이 이만큼(m) 높으면 잘못 꺼진 자리 */
  deep: 5,
  /** 거기 이어진 가장자리는 이만큼까지 함께 메움 */
  edge: 1,
  /** 가장 깊은 자리 둘레 이만큼(칸)까지, 메울 높이보다 이만큼(m) 넘게 낮은 칸은 번진 가장자리로 봄 */
  ring: 1,
  under: 1,
  /** 이보다 넓게(칸) 이어지면 진짜 웅덩이·채석장일 수 있어 그대로 둠 */
  most: 30,
}

/** 네 방향 모두에서 양쪽 땅(낮은 쪽)보다 꺼진 깊이. 하천·골짜기·지하차도는 길이 방향이 열려 있어 0 */
function sinkOf(z: Float32Array, nx: number, ny: number, i: number, j: number): number {
  let low = Infinity
  for (const [u, v] of WAYS) {
    let m = 0
    for (let L = 1; L <= PIT.reach; L++) {
      const i0 = i - u * L, i1 = i + u * L, j0 = j - v * L, j1 = j + v * L
      if (i0 < 0 || i1 >= nx || Math.min(j0, j1) < 0 || Math.max(j0, j1) >= ny) break
      const d = Math.min(z[j0 * nx + i0], z[j1 * nx + i1]) - z[j * nx + i]
      if (Number.isNaN(d)) break
      m = Math.max(m, d)
    }
    low = Math.min(low, m)
    if (low <= 0) return 0
  }
  return low
}

/**
 * 공개 지형에 가끔 있는 구멍(평평한 도로가 100m쯤 8m 꺼진 것 — 유스퀘어 동쪽 죽봉대로, 2027-01-02)을 둘레 높이로 메울 양 (30m 칸).
 * 구멍이 없으면 null
 */
export function pitFill(z: Float32Array, nx: number, ny: number): Float32Array | null {
  const sink = new Float32Array(nx * ny)
  const seeds: number[] = []
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      sink[k] = sinkOf(z, nx, ny, i, j)
      if (sink[k] >= PIT.deep) seeds.push(k)
    }
  const seen = new Uint8Array(nx * ny)
  let out: Float32Array | null = null
  for (const s of seeds) {
    if (seen[s]) continue
    seen[s] = 1
    const part = [s]
    for (let q = 0; q < part.length; q++) {
      const i = part[q] % nx
      for (const k of [i > 0 ? part[q] - 1 : -1, i < nx - 1 ? part[q] + 1 : -1, part[q] - nx, part[q] + nx])
        if (k >= 0 && k < seen.length && !seen[k] && sink[k] >= PIT.edge) {
          seen[k] = 1
          part.push(k)
        }
    }
    if (part.length > PIT.most) continue
    // 번진 가장자리
    const top = Math.max(...part.filter((k) => sink[k] >= PIT.deep).map((k) => z[k] + sink[k]))
    for (let t = 0, from = 0; t < PIT.ring; t++) {
      const to = part.length
      for (; from < to; from++)
        for (let v = -1; v <= 1; v++)
          for (let u = -1; u <= 1; u++) {
            const i = (part[from] % nx) + u
            const j = Math.floor(part[from] / nx) + v
            const k = j * nx + i
            if (i < 0 || j < 0 || i >= nx || j >= ny || seen[k] || !(z[k] < top - PIT.under)) continue
            seen[k] = 1
            part.push(k)
          }
    }
    // 둘레 칸에서 이어지는 매끈한 면 (이웃 네 칸의 평균이 되게 되풀이)
    const h = new Map(part.map((k) => [k, z[k] + sink[k]]))
    for (let t = 0; t < 60; t++)
      for (const k of part) {
        let sum = 0
        let n = 0
        for (const m of [k - 1, k + 1, k - nx, k + nx]) {
          const v = h.get(m) ?? z[m]
          if (!Number.isFinite(v)) continue
          sum += v
          n++
        }
        if (n) h.set(k, sum / n)
      }
    out ??= new Float32Array(nx * ny)
    for (const k of part) out[k] = Math.max(0, h.get(k)! - z[k])
  }
  return out
}

const isPublic = (g: TerrainGrid) => g.source === 'mapterhorn' || g.source === 'terrarium'

/** 공개 지형 격자(10m 칸)에서 건물 높이를 거른 새 격자. 건물이 없으면 받은 격자 그대로 */
export function bareGround(g: TerrainGrid, bldgs: Areal[]): TerrainGrid {
  const it = bareSteps(g, bldgs)
  for (;;) {
    const r = it.next()
    if (r.done) return r.value
  }
}

const memo = new WeakMap<TerrainGrid, WeakMap<Areal[], Promise<TerrainGrid>>>()

/** bareGround와 같은 결과 — 25ms마다 쉬어 화면이 멈추지 않게. 같은 격자·같은 건물이면 한 번만 */
export function bareGroundAsync(g: TerrainGrid, bldgs: Areal[]): Promise<TerrainGrid> {
  if (!isPublic(g)) return Promise.resolve(g)
  let by = memo.get(g)
  if (!by) memo.set(g, (by = new WeakMap()))
  let p = by.get(bldgs)
  if (!p) {
    p = (async () => {
      const it = bareSteps(g, bldgs)
      let t0 = performance.now()
      for (;;) {
        const r = it.next()
        if (r.done) return r.value
        if (performance.now() - t0 > 25) {
          await new Promise((ok) => setTimeout(ok, 0))
          t0 = performance.now()
        }
      }
    })()
    by.set(bldgs, p)
  }
  return p
}

interface Feats {
  features: { geometry: Geometry | null }[]
}
const NONE: Areal[] = []
const prints = new WeakMap<object, { addr: object | undefined; list: Areal[] }>()

/** 공개 지형을 거를 건물 도형: 수집한 건물 자료 둘 다 (고치거나 뺀 것과 상관없이 — 지형을 잰 때 서 있던 건물). 같은 자료면 같은 배열 */
export function footprintsOf(bldg: Feats | undefined, addr: Feats | undefined): Areal[] {
  const key = bldg?.features ?? addr?.features
  if (!key) return NONE
  const hit = prints.get(key)
  if (hit && hit.addr === addr?.features) return hit.list
  const list = [...(bldg?.features ?? []), ...(addr?.features ?? [])].flatMap((f) => (isAreal(f.geometry) ? [f.geometry] : []))
  prints.set(key, { addr: addr?.features, list })
  return list
}

function* bareSteps(g: TerrainGrid, bldgs: Areal[]): Generator<void, TerrainGrid> {
  if (!isPublic(g)) return g
  // 30m 칸은 좌표의 30m 배수에 맞춤 — 범위가 다른 격자(도판·환경 계산)에서도 같은 자리는 같은 값
  const x0 = Math.floor(g.x0 / STEP) * STEP
  const y0 = Math.ceil(g.y0 / STEP) * STEP
  const nx = Math.ceil((g.x0 + g.nx * g.cell - x0) / STEP)
  const ny = Math.ceil((y0 - (g.y0 - g.ny * g.cell)) / STEP)
  const sum = new Float32Array(nx * ny)
  const cnt = new Uint16Array(nx * ny)
  for (let r = 0; r < g.ny; r++)
    for (let c = 0; c < g.nx; c++) {
      const v = g.z[r * g.nx + c]
      if (Number.isNaN(v)) continue
      const k = Math.floor((y0 - (g.y0 - (r + 0.5) * g.cell)) / STEP) * nx + Math.floor((g.x0 + (c + 0.5) * g.cell - x0) / STEP)
      sum[k] += v
      cnt[k]++
    }
  const z = new Float32Array(nx * ny)
  for (let k = 0; k < z.length; k++) z[k] = cnt[k] ? sum[k] / cnt[k] : NaN
  // 잘못 꺼진 자리를 먼저 메우고(건물 둘레 땅을 재는 데 섞이지 않게) 솟은 곳을 깎음
  const pit = pitFill(z, nx, ny)
  if (pit) for (let k = 0; k < z.length; k++) z[k] += pit[k]
  const share = yield* builtShare(bldgs, x0, y0, nx, ny)
  // 이 범위에 닿은 건물이 없으면(다른 대지의 자료 등) 건물을 거르지 않은 것
  const built = share.some((v) => v > 0)
  if (!built && !pit) return g
  const large = yield* builtShare(bldgs.filter((b) => footM2(b) >= BARE.big), x0, y0, nx, ny)
  // 둘레 땅에서 튄 만큼(뺄 높이)을 30m 칸에서 구해 10m 칸에 부드럽게 얹음
  const cut = new Float32Array(nx * ny)
  for (let t = 0; built && t < BARE.turns; t++) {
    const cur = z.map((v, k) => v - cut[k])
    const next = new Float32Array(nx * ny)
    for (let j = 0; j < ny; j++) {
      yield
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        if (!share[k] || Number.isNaN(z[k])) continue
        // 솟은 곳만 깎음 — 골짜기·평지를 들어 올리지 않게, 비탈·언덕은 양옆과 견줘 정말 튄 높이까지만
        const top = riseOf(cur, z[k], share, nx, ny, i, j)
        if (!(top > (large[k] ? 0 : BARE.keep))) continue
        const d = Math.min(top, z[k] - planeAt(cur, share, nx, ny, i, j))
        if (!(d > 0)) continue
        const all = Math.min(1, large[k] / BARE.full)
        const part = Math.min(1, share[k] / BARE.full)
        next[k] = d * all + Math.max(0, d - BARE.keep) * Math.max(0, part - all)
      }
    }
    cut.set(next)
  }
  if (pit) for (let k = 0; k < cut.length; k++) cut[k] -= pit[k]
  // 고친 뒤의 30m 땅 (cut에는 메운 양이 들어 있고 z에는 이미 더해져 있음)
  const fixed = z.map((v, k) => v - cut[k] - (pit ? pit[k] : 0))
  const out = new Float32Array(g.z)
  for (let r = 0; r < g.ny; r++) {
    yield
    for (let c = 0; c < g.nx; c++) {
      const q = r * g.nx + c
      if (Number.isNaN(out[q])) continue
      const fx = (g.x0 + (c + 0.5) * g.cell - x0) / STEP - 0.5
      const fy = (y0 - (g.y0 - (r + 0.5) * g.cell)) / STEP - 0.5
      const i = Math.floor(fx)
      const j = Math.floor(fy)
      let m = 0
      let much = 0
      let flat = 0
      for (let v = 0; v < 2; v++)
        for (let u = 0; u < 2; u++) {
          const ii = Math.min(nx - 1, Math.max(0, i + u))
          const jj = Math.min(ny - 1, Math.max(0, j + v))
          const w = (u ? fx - i : 1 - fx + i) * (v ? fy - j : 1 - fy + j)
          m += w * cut[jj * nx + ii]
          much += w * Math.abs(cut[jj * nx + ii])
          flat += w * fixed[jj * nx + ii]
        }
      // 많이 고친 곳은 고친 30m 땅을 매끈하게 이은 높이로 — 원자료의 30m 계단이 줄무늬로 남지 않게
      const t = Number.isNaN(flat) ? 0 : Math.min(1, much / 2)
      out[q] = (out[q] - m) * (1 - t) + (t ? flat * t : 0)
    }
  }
  return { ...g, z: out, ...(built ? { bare: true } : {}) }
}

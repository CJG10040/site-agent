// 3D 모형 땅 다듬기 (2026-11-16 사용자 결정 — 하천: 물·둔치 나누기, 도로: 매끈한 면 + 땅 맞춤).
// 지형 격자(해발, EPSG:5179) 사본에서 모형 범위만 고친다. 도판·환경 계산이 쓰는 원래 지형은 그대로.
//  - 물: 물 면 안 칸마다 가까운(40m) 물가 땅 중 가장 낮은 곳 → 하천을 따라 넓게(12m) 고르게 한 것이 물 높이. 물 밑 땅은 물 높이 - 0.6m로 파냄
//    (예전: 물 면을 울퉁불퉁한 하천 바닥에 그대로 얹어 둑을 넘나들었고, 같은 하천을 자료 4개가 겹쳐 그림)
//  - 도로: 도로 면 안 높이를 넓게(약 18m) 평균한 매끈한 면으로 바꾸고, 도로 밖 4m는 원래 땅으로 서서히 이음.
//    정밀도로지도 노면 실측 높이(5m 칸)가 있으면 그 칸은 6배 무게 — 지형과의 높이 기준 차이(중앙값)를 먼저 빼고, 2.5m 넘게 어긋난 점(고가·지하차도)은 뺌.
//    교량 상판 밑은 고르지 않음 (하천 바닥이 그대로 보이게).
//  - 건물 자리(2026-12-10 사용자 결정 — docs/지형-등고선-조사.md 후보 E, 모형 사본만): 수치지도 등고선은 건물에서 끊겨 건물 밑 땅은 비탈로 메워져 있음 →
//    발자국 둘레(외곽선 위 1m마다) 땅의 가운뎃값으로 발자국 안을 평평한 판으로, 밖 3m는 원래 땅으로 서서히 이음.
//    발자국 둘레·안 땅 높이 차가 1.5m(반 층) 넘으면 반지하·단진 건물로 보고 그대로. 도로·물 칸은 안 건드림. 칸이 4m보다 크면(수치지도 없음) 안 함.

import { behindPortals, clearFront, coverPortals, portalFloor, type Cells, type Portal } from './tunnels'
import { laneProfiles, levelRoads, roadside } from './roadSlopes'
import { contours } from 'd3-contour'
import type { TerrainGrid } from '../lib/terrain'
import { hits } from './bankRoads'
import { inPoly } from './deckLevels'
import { bermCells, chamfer, riverCells, riverGround, topCells, WIDE, type RiverGround, type RiverInput } from './riverGround'
import { waterLevelFn, type WaterData } from './samplers'

type XY = [number, number]
interface Poly {
  outer: XY[]
  holes: XY[][]
}

export interface ShapeInput {
  X0: number
  Y0: number
  half: number
  roads: Poly[]
  /** 땅을 고르지 않을 곳 (교량 상판 밑) */
  noRoad: Poly[]
  water: Poly[]
  /** 둔치 (하천경계) — 물가에서 둑까지 비탈을 고름 */
  banks?: Poly[]
  /** 정밀도로지도 노면 높이 (모형 좌표 x·y, 높이는 자료 그대로) */
  hd: { x: number; y: number; z: number }[]
  /** 하천 깊이 강조 (2026-11-17 사용자 결정: 막대로 조절, 렌더링·콘타 모형 같은 값): 0 = 자료 그대로(물가 땅 높이), 1 = 처음 어림, 1.5 = 더 깊게. 없으면 1 */
  depthScale?: number
  /** 어림 치수 (modelDims): 물 밑 파기(m), 둔치 물가 턱(m), 둔치 비탈(%) — 없으면 0.6·0.4·30 */
  waterCarve?: number
  bankStep?: number
  bankSlope?: number
  /** 땅을 부드럽게 할 곳 (둔치·공원·녹지)과 평균 내는 반경(m) — 2026-12-03 사용자 요청, 0이면 그대로 */
  soften?: Poly[]
  softR?: number
  /** 평평하게 할 건물 발자국 (모형 좌표) — 2026-12-10 사용자 결정 */
  pads?: Poly[][]
  /** 보도 중심선·폭 (하천 둘레의 길을 고를 때) */
  walks?: { pts: [number, number][]; w: number }[]
  /** 차도 중심선·폭 — 이 선이 가로지르는 높이 차는 옹벽이 아니라 비탈로 폄 */
  lanes?: { pts: [number, number][]; w: number }[]
  /** 위아래 도로를 끊는 교대 선 (bankRoads.ts) */
  ends?: [number, number][][]
  /** 위아래 도로를 나누는 것으로 확인된 옹벽의 선분 (bankRoads.ts) — 이 선 너머와는 절대 섞지 않음 */
  split?: [XY, XY][]
  /** 옹벽 위아래로 높이를 이미 푼 도로 칸 (bankRoads.ts, 격자 번호) — 하천 둘레를 단으로 세울 때 바꾸지 않음 */
  solved?: Set<number>
  /** 고가 상판 자리 — 길을 따라 고를 때 상판 밑 땅 높이를 읽지 않게 */
  over?: Poly[]
  /** 고가 접속 경사로 옆벽의 선 (approach.rampWalls) — 그 둘레의 높이 차는 옹벽으로 보지 않음 */
  ramps?: [number, number][][]
  /** 터널 면과 입구 (tunnels.ts) — 그 위 땅은 산 그대로 */
  tunnels?: { polys: Poly[]; portals: Portal[] }
  /** 하천 둘레를 단(둔치·제방·제방 도로)으로 세울 자료 — 2026-12-23 (riverGround.ts), 없으면 예전대로 */
  river?: Pick<RiverInput, 'walls' | 'fills' | 'spots' | 'contours' | 'decks' | 'spans'>
  /** 물 가운데 연못·저수지: 둘레에 고수부지·제방 단을 세우지 않음 (2026-12-23) */
  ponds?: Poly[]
}

export interface ShapeResult {
  grid: TerrainGrid
  /** 물 높이 (해발). 물 면 근처가 아니면 null */
  waterLevel: (x: number, y: number) => number | null
  /** 같은 물 높이의 자료 (일꾼에 넘길 때 — samplers.ts), 물이 없으면 null */
  water: WaterData | null
  /** 하천 둘레를 단으로 다시 세워 높이를 믿을 수 있는 자리인지 (모형 좌표) */
  stepped: (x: number, y: number) => boolean
  /** 하천 둘레의 잔디(고수부지, 하천경계 밖) 자리와 제방 비탈 (모형 좌표) */
  riverside: { berm: Poly[]; levee: Poly[] }
  stats: { roadCells: number; waterCells: number; hdCells: number; hdOffset: number | null; pads: number; padsSkipped: number }
}

const MARGIN = 40
const WATER_DEPTH = 0.6
const BLEND = 4
/** 건물 자리: 둘레·안 땅 높이 차가 이보다 크면 그대로(m, 반 층) · 판 밖 이음 폭(m) · 이보다 큰 칸이면 안 함(m) */
const PAD_MAX_DROP = 1.5
const PAD_BLEND = 3
const PAD_MAX_CELL = 4

/** 그려진 벽에서 이 안의 높이 차만 그 벽으로 봄(m) */
const WALL_NEAR = 6
/** 접속 경사로 옆벽 둘레로 볼 거리(m) */
const RAMP_SIDE = 16

/** 옹벽으로 볼 높이 차: 옆 칸과 이만큼 넘게 다르면 이어진 길이 아님 (1m와 칸의 절반 중 큰 값 — 도로에는 없는 50% 비탈) */
const cliff = (cell: number) => Math.max(1, cell * 0.5)

/**
 * 옹벽 둘레의 도로 평균: 같은 무게(네모 평균 두 번 = 세모)로, 벽을 넘지 않고 길로 이어지는 칸만 더함.
 * 벽이 가까이 없는 칸은 돌려주지 않음(넓은 평균 그대로). 도로 밖 칸은 벽을 넘지 않고 닿는 가장 가까운 도로 칸의 값, 없으면 null(땅 그대로)
 */
export function splitLevels(q: { W: number; H: number; cell: number; z: Float32Array; road: Uint8Array; rr: number; w: Float32Array; v: Float32Array; blend: number; /** 중심선이 지나는 칸 둘레 */ open?: Uint8Array; /** 지도에 옹벽·석축이 그려진 둘레 (없으면 모든 높이 차를 벽으로 봄) */ drawn?: Uint8Array; /** 다리 교대 둘레 — 중심선이 지나도 높이 차는 끊음 (위는 상판으로 이어지고 아래는 밑길) */ ends?: Uint8Array; /** 두 이웃 칸 사이에 확인된 옹벽이 있는지 */ hard?: (i: number, j: number) => boolean }): Map<number, number | null> {
  const { W, H, cell, z, road, rr, w, v } = q
  const N = W * H
  const lim = cliff(cell)
  const cut = (i: number, j: number) => !!q.hard?.(i, j) || (!(Math.abs(z[i] - z[j]) <= lim) && (!!(q.ends?.[i] || q.ends?.[j]) || (!(q.open?.[i] && q.open[j]) && !(q.drawn && !q.drawn[i] && !q.drawn[j]))))
  /** 도로에 맞닿은 벽 (벽 너머가 곧 도로가 아니어도 — 벽과 낮은 길 사이에 좁은 띠가 있는 곳) */
  const at: number[] = []
  const wall = (i: number, j: number) => (road[i] || road[j]) && Number.isFinite(z[i]) && Number.isFinite(z[j]) && cut(i, j)
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const i = r * W + c
      if ((c + 1 < W && wall(i, i + 1)) || (r + 1 < H && wall(i, i + W))) at.push(i)
    }
  const out = new Map<number, number | null>()
  if (!at.length) return out
  // 벽이 평균 범위 안에 드는 칸
  const R = 2 * rr
  const reach = new Uint8Array(N)
  for (const i of at) {
    const [c0, r0] = [i % W, Math.floor(i / W)]
    for (let r = Math.max(0, r0 - R); r <= Math.min(H - 1, r0 + R + 1); r++) reach.fill(1, r * W + Math.max(0, c0 - R), r * W + Math.min(W, c0 + R + 2))
  }
  const seen = new Int32Array(N).fill(-1)
  const queue = new Int32Array((2 * R + 1) ** 2)
  /** 거기까지 걸어간 칸 수 */
  const walk = new Int32Array((2 * R + 1) ** 2)
  for (let i = 0; i < N; i++) {
    if (!reach[i] || !road[i] || !Number.isFinite(z[i])) continue
    const [c0, r0] = [i % W, Math.floor(i / W)]
    let [n, sw, sv] = [1, 0, 0]
    queue[0] = i
    walk[0] = 0
    seen[i] = i
    for (let t = 0; t < n; t++) {
      const j = queue[t]
      const [c, r] = [j % W, Math.floor(j / W)]
      // 벽을 돌아서 닿는 칸은 돌아간 만큼 덜 침 (벽이 끝나는 곳에서 평균이 한 칸 만에 바뀌어 턱이 지지 않게)
      const [dc, dr] = [Math.abs(c - c0), Math.abs(r - r0)]
      const k = (R + 1 - dc) * (R + 1 - dr) * Math.max(0, 1 - (walk[t] - dc - dr) / R)
      sw += w[j] * k
      sv += v[j] * k
      for (const m of [c > 0 ? j - 1 : -1, c + 1 < W ? j + 1 : -1, r > 0 ? j - W : -1, r + 1 < H ? j + W : -1]) {
        if (m < 0 || seen[m] === i || !road[m] || Math.abs((m % W) - c0) > R || Math.abs(Math.floor(m / W) - r0) > R || cut(j, m)) continue
        seen[m] = i
        walk[n] = walk[t] + 1
        queue[n++] = m
      }
    }
    if (sw > 0) out.set(i, sv / sw)
  }
  // 도로 밖 (벽 둘레)
  const step = Math.ceil(q.blend / cell)
  let rim = [...out.keys()]
  const from = new Map<number, number>(rim.map((i) => [i, out.get(i) as number]))
  for (let t = 0; t < step; t++) {
    const next: number[] = []
    for (const j of rim) {
      const [c, r] = [j % W, Math.floor(j / W)]
      for (const m of [c > 0 ? j - 1 : -1, c + 1 < W ? j + 1 : -1, r > 0 ? j - W : -1, r + 1 < H ? j + W : -1]) {
        if (m < 0 || road[m] || from.has(m) || !reach[m] || cut(j, m)) continue
        from.set(m, from.get(j)!)
        next.push(m)
      }
    }
    rim = next
  }
  for (let i = 0; i < N; i++) if (reach[i] && !road[i]) out.set(i, from.get(i) ?? null)
  return out
}

/**
 * 차도 중심선이 가로지르는 높이 차 둘레 (도로 폭만큼). 등고선으로 만든 지형은 길을 가로질러 3~5m가 뚝 떨어지는 데가 있는데,
 * 찻길 위에 벽이 설 수는 없음 → 옹벽으로 보지 않음 (2026-12-26 여수 봉강동·광양 검단교: 도로가 절벽으로 끊겼음)
 */
export function laneBreaks(q: { W: number; H: number; cell: number; z: Float32Array; lanes: { pts: [number, number][]; w: number }[]; col: (x: number) => number; row: (y: number) => number; /** 다리 교대 둘레 — 상판으로 이어지는 자리라 턱이 아님 */ ends?: Uint8Array }): Uint8Array {
  const { W, H, cell, z } = q
  const out = new Uint8Array(W * H)
  const lim = cliff(cell)
  for (const { pts, w } of q.lanes)
    for (let k = 0; k + 1 < pts.length; k++) {
      const [[ax, ay], [bx, by]] = [pts[k], pts[k + 1]]
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (cell / 2)))
      let last = -1
      for (let t = 0; t <= n; t++) {
        const c = Math.round(q.col(ax + ((bx - ax) * t) / n))
        const r = Math.round(q.row(ay + ((by - ay) * t) / n))
        const i = c >= 0 && r >= 0 && c < W && r < H ? r * W + c : -1
        if (i >= 0 && last >= 0 && i !== last && Math.abs(z[i] - z[last]) > lim && !q.ends?.[i] && !q.ends?.[last]) {
          const R = Math.ceil((w / 2 + 2 * cell) / cell)
          for (let y = Math.max(0, r - R); y <= Math.min(H - 1, r + R); y++) for (let x = Math.max(0, c - R); x <= Math.min(W - 1, c + R); x++) if ((x - c) ** 2 + (y - r) ** 2 <= R * R) out[y * W + x] = 1
        }
        last = i
      }
    }
  return out
}

/** 가로·세로 상자 흐림 (밖은 0) — 무게를 같이 흐려 나누면 정규화된 평균 */
function boxBlur(src: Float32Array, W: number, H: number, rad: number): Float32Array {
  const tmp = new Float32Array(W * H)
  const out = new Float32Array(W * H)
  for (let r = 0; r < H; r++) {
    let s = 0
    const o = r * W
    for (let c = 0; c <= Math.min(rad, W - 1); c++) s += src[o + c]
    for (let c = 0; c < W; c++) {
      tmp[o + c] = s
      const add = c + rad + 1
      const sub = c - rad
      if (add < W) s += src[o + add]
      if (sub >= 0) s -= src[o + sub]
    }
  }
  for (let c = 0; c < W; c++) {
    let s = 0
    for (let r = 0; r <= Math.min(rad, H - 1); r++) s += tmp[r * W + c]
    for (let r = 0; r < H; r++) {
      out[r * W + c] = s
      const add = r + rad + 1
      const sub = r - rad
      if (add < H) s += tmp[add * W + c]
      if (sub >= 0) s -= tmp[sub * W + c]
    }
  }
  return out
}

/** 가로·세로 상자 안 최솟값(mode 1) 또는 최댓값(mode -1) */
/** 칸 모양 고리의 계단을 고르게 (둘레 점과 세 번 평균) */
function smoothRing(r: [number, number][]): [number, number][] {
  for (let t = 0; t < 3; t++)
    r = r.map((q, i) => {
      const [a, b] = [r[(i + r.length - 1) % r.length], r[(i + 1) % r.length]]
      return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4]
    })
  return r
}

/** 길 위 표고점: 이만큼(m) 떨어진 길까지 높이를 맞추고, 이보다 크게 어긋나면 다른 층(지하차도·고가)의 것으로 봄 */
const MARK_REACH = 60
const MARK_MAX = 3

function rankFilter(src: Float32Array, W: number, H: number, rad: number, mode: 1 | -1): Float32Array {
  const tmp = new Float32Array(W * H)
  const out = new Float32Array(W * H)
  const pick = mode === 1 ? Math.min : Math.max
  const init = mode === 1 ? Infinity : -Infinity
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      let m = init
      for (let k = Math.max(0, c - rad); k <= Math.min(W - 1, c + rad); k++) m = pick(m, src[r * W + k])
      tmp[r * W + c] = m
    }
  for (let c = 0; c < W; c++)
    for (let r = 0; r < H; r++) {
      let m = init
      for (let k = Math.max(0, r - rad); k <= Math.min(H - 1, r + rad); k++) m = pick(m, tmp[k * W + c])
      out[r * W + c] = m
    }
  return out
}

export function shapeGround(g: TerrainGrid, inp: ShapeInput): ShapeResult {
  const { X0, Y0, half } = inp
  const cell = g.cell
  const c0 = Math.max(0, Math.floor((X0 - half - MARGIN - g.x0) / cell))
  const c1 = Math.min(g.nx - 1, Math.ceil((X0 + half + MARGIN - g.x0) / cell))
  const r0 = Math.max(0, Math.floor((g.y0 - (Y0 + half + MARGIN)) / cell))
  const r1 = Math.min(g.ny - 1, Math.ceil((g.y0 - (Y0 - half - MARGIN)) / cell))
  const W = c1 - c0 + 1
  const H = r1 - r0 + 1
  // 늘 사본 (모형 만들기에서 다리 밑을 파는 등 고쳐 써도 지형 캐시가 바뀌지 않게)
  const none: ShapeResult = { grid: { ...g, z: g.z.slice() }, waterLevel: () => null, water: null, stepped: () => false, riverside: { berm: [], levee: [] }, stats: { roadCells: 0, waterCells: 0, hdCells: 0, hdOffset: null, pads: 0, padsSkipped: 0 } }
  if (W < 3 || H < 3) return none
  const N = W * H
  // 칸 가운데 (모형 좌표)
  const ly = (r: number) => g.y0 - (r0 + r + 0.5) * cell - Y0
  const colOf = (x: number) => (x + X0 - g.x0) / cell - 0.5 - c0
  const rowOf = (y: number) => (g.y0 - Y0 - y) / cell - 0.5 - r0
  const Z0 = new Float32Array(N)
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) Z0[r * W + c] = g.z[(r0 + r) * g.nx + c0 + c]
  const Z = Z0.slice()

  /** 면 → 칸 (칸 가운데가 안에 있으면 val, 홀짝 규칙이라 구멍도 바르게) */
  const raster = (polys: Poly[], mask: Uint8Array | Int32Array, val: number) => {
    for (const p of polys) {
      const rings = [p.outer, ...p.holes]
      let ymin = Infinity
      let ymax = -Infinity
      for (const [, y] of p.outer) {
        if (y < ymin) ymin = y
        if (y > ymax) ymax = y
      }
      const ra = Math.max(0, Math.ceil(rowOf(ymax)))
      const rb = Math.min(H - 1, Math.floor(rowOf(ymin)))
      for (let r = ra; r <= rb; r++) {
        const y = ly(r)
        const xs: number[] = []
        for (const ring of rings)
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [ax, ay] = ring[j]
            const [bx, by] = ring[i]
            if (ay > y !== by > y) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay))
          }
        xs.sort((a, b) => a - b)
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const ca = Math.max(0, Math.ceil(colOf(xs[k])))
          const cb = Math.min(W - 1, Math.floor(colOf(xs[k + 1])))
          for (let c = ca; c <= cb; c++) mask[r * W + c] = val
        }
      }
    }
  }

  // ── 물
  const mW = new Uint8Array(N)
  raster(inp.water, mW, 1)

  // 정밀도로지도 노면 높이와 지형의 기준 차이 (도로 칸에서 잰 차이의 가운뎃값)
  const mRoad = new Uint8Array(N)
  raster(inp.roads, mRoad, 1)
  raster(inp.noRoad, mRoad, 0)
  let hdOffset: number | null = null
  const hdCell = (p: { x: number; y: number }) => {
    const c = Math.round(colOf(p.x))
    const r = Math.round(rowOf(p.y))
    if (c < 0 || r < 0 || c >= W || r >= H) return -1
    const i = r * W + c
    return mRoad[i] && !mW[i] && Number.isFinite(Z0[i]) ? i : -1
  }
  {
    const diffs = inp.hd.flatMap((p) => {
      const i = hdCell(p)
      return i < 0 ? [] : [p.z - Z0[i]]
    })
    if (diffs.length >= 20) hdOffset = diffs.sort((a, b) => a - b)[Math.floor(diffs.length / 2)]
  }

  /** m 안 가장 높은 단 (제방 마루) */
  const crown = (m: number) => {
    const q = new Float32Array(N).fill(-Infinity)
    for (let i = 0; i < N; i++) if (keep[i] > 0.5 && !mW[i]) q[i] = Z0[i]
    return rankFilter(q, W, H, Math.max(1, Math.round(m / cell)), -1)
  }
  // ── 하천 둘레를 단으로 (riverGround.ts) — 고친 곳은 아래의 넓은 평균(둔치·도로)이 단을 뭉개지 않게 그 몫만큼 뺌
  const keep = new Float32Array(N)
  let levee: Poly[] = []
  let walled: { tE: Float32Array; tS: Float32Array } | null = null
  let river: Uint8Array | null = null
  let tops: RiverGround['tops'] = []
  /** 모형 범위 밖 칸 */
  const beyond = (i: number) => Math.abs(g.x0 - X0 + (c0 + (i % W) + 0.5) * cell) > half || Math.abs(ly(Math.floor(i / W))) > half
  if (inp.river && cell <= 5) {
    const mB = new Uint8Array(N)
    if (inp.banks?.length) raster(inp.banks, mB, 1)
    const mP = new Uint8Array(N)
    if (inp.ponds?.length) raster(inp.ponds, mP, 1)
    river = riverCells({ W, H, cell, water: mW, banks: mB, ponds: mP, edge: (i) => beyond(i) || beyond(i + 1) || beyond(i - 1) || beyond(i + W) || beyond(i - W) })
    const off = hdOffset
    const rg = riverGround({
      W,
      H,
      cell,
      ox: g.x0 - X0 + (c0 + 0.5) * cell,
      oy: ly(0),
      Z0,
      water: mW,
      river,
      ...inp.river,
      hd:
        off === null
          ? []
          : inp.hd.flatMap((p) => {
              const i = hdCell(p)
              return i < 0 || Math.abs(p.z - off - Z0[i]) > 4 ? [] : [{ x: p.x, y: p.y, z: p.z - off }]
            }),
    })
    if (rg) {
      Z0.set(rg.Z)
      Z.set(rg.Z)
      keep.set(rg.w)
      levee = rg.slopes
      tops = rg.tops
      walled = rg
    }
  }
  let waterCells = 0
  for (let i = 0; i < N; i++) if (mW[i] && Number.isFinite(Z0[i])) waterCells++
  const level = new Float32Array(N).fill(NaN)
  if (waterCells) {
    // 물 높이 = 가까운(40m) 물가 땅(물 면 바로 바깥 칸) 중 가장 낮은 곳 — 2026-11-16 고침: 수치지도에는 하천 바닥 등고선이 없어
    // 물 면 안 지형이 둑 높이로 메워져 있어(광암교: 물 0.1~0.5m, 바로 옆 둔치·도로 -1.7~-2.1m) 물 안 가장 낮은 땅을 쓰면 물이 둔치보다 높았음
    const rad = Math.max(1, Math.round(40 / cell))
    const a = new Float32Array(N).fill(Infinity)
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++) {
        const i = r * W + c
        if (mW[i] || !Number.isFinite(Z0[i])) continue
        // 물 칸과 맞닿은 물가 칸
        if ((c > 0 && mW[i - 1]) || (c + 1 < W && mW[i + 1]) || (r > 0 && mW[i - W]) || (r + 1 < H && mW[i + W])) a[i] = Z0[i]
      }
    const b = new Float32Array(N).fill(Infinity)
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++) {
        let m = Infinity
        for (let k = Math.max(0, c - rad); k <= Math.min(W - 1, c + rad); k++) m = Math.min(m, a[r * W + k])
        b[r * W + c] = m
      }
    const lo = new Float32Array(N).fill(Infinity)
    for (let c = 0; c < W; c++)
      for (let r = 0; r < H; r++) {
        let m = Infinity
        for (let k = Math.max(0, r - rad); k <= Math.min(H - 1, r + rad); k++) m = Math.min(m, b[k * W + c])
        lo[r * W + c] = m
      }
    // 하천 깊이 강조 (2026-11-17): 사용자가 막대로 0~150% 조절, 0이면 아래 깊이 어림을 건너뜀
    const depthK = Math.max(0, Math.min(1.5, inp.depthScale ?? 1))
    // 하천 깊이 어림 (2026-11-16 사용자 결정): 수치지도에는 하천 바닥 높이가 없어(물 면 약 15만㎡ 안에 표고점 998개 중 7개)
    // 물가 땅이 둑 높이에 가깝게 나와 도로와 물 높이 차가 1~2.5m뿐이었음(실제 도심 하천은 둑 위 도로가 물보다 4~6m 높음) → 다리 밑이 낮아 교각도 안 섰음.
    // 물 높이를 '둑 마루(하천경계 바로 바깥 칸, 둔치 자료가 없으면 물가 칸)의 둘레 평균 - 깊이'보다 높지 않게:
    // 깊이 = 1.5m + 물 폭 × 0.06 (물 폭 10m 2.1m · 30m 3.3m · 50m 이상 4.5m), 둔치 자료가 없으면 그 절반. 지금 물 높이보다 6m 넘게 낮추지는 않음
    {
      const mB0 = new Uint8Array(N)
      if (inp.banks?.length) raster(inp.banks, mB0, 1)
      const levees = crown(70)
      const crest = new Float32Array(N).fill(Infinity)
      /** 단으로 다시 푼 곳의 둔치 높이 (하천경계 바로 밖) */
      const shelfW = new Float32Array(N)
      const shelfV = new Float32Array(N)
      let crestN = 0
      for (let r = 0; r < H; r++)
        for (let c = 0; c < W; c++) {
          const i = r * W + c
          if (mW[i] || mB0[i] || !Number.isFinite(Z0[i])) continue
          if ((c > 0 && mB0[i - 1]) || (c + 1 < W && mB0[i + 1]) || (r > 0 && mB0[i - W]) || (r + 1 < H && mB0[i + W])) {
            // 단으로 다시 푼 곳: 하천경계 바로 밖은 둔치라, 70m 안 가장 높은 단(제방 마루)에서 깊이를 잼
            crest[i] = keep[i] > 0.5 ? levees[i] : Z0[i]
            if (keep[i] > 0.5) {
              shelfW[i] = 1
              shelfV[i] = Z0[i]
            }
            crestN++
          }
        }
      const hasBanks = crestN > 0
      // 둑 마루 높이 = 60m 안 둑 마루 칸들의 평균 (가장 낮은 곳을 쓰면 둑 바깥 낮은 땅이 섞여 너무 깊어졌음)
      const src = hasBanks ? crest : a
      const cw = new Float32Array(N)
      const cv = new Float32Array(N)
      for (let i = 0; i < N; i++)
        if (Number.isFinite(src[i])) {
          cw[i] = 1
          cv[i] = src[i]
        }
      const cr = Math.max(1, Math.round(30 / cell))
      const cbw = boxBlur(boxBlur(cw, W, H, cr), W, H, cr)
      const cbv = boxBlur(boxBlur(cv, W, H, cr), W, H, cr)
      const crestMin = new Float32Array(N).fill(Infinity)
      for (let i = 0; i < N; i++) if (cbw[i] > 1e-6) crestMin[i] = cbv[i] / cbw[i]
      const sw = boxBlur(boxBlur(shelfW, W, H, cr), W, H, cr)
      const sv = boxBlur(boxBlur(shelfV, W, H, cr), W, H, cr)
      // 물 폭: 물 칸에서 물가까지 거리(칸, 3-4 거리 근사) → 30m 안 가장 큰 값 × 2
      const dIn = new Float32Array(N)
      for (let i = 0; i < N; i++) dIn[i] = mW[i] ? 1e9 : 0
      for (let r = 0; r < H; r++)
        for (let c = 0; c < W; c++) {
          const i = r * W + c
          if (!mW[i]) continue
          let m = dIn[i]
          if (c > 0) m = Math.min(m, dIn[i - 1] + 1)
          if (r > 0) m = Math.min(m, dIn[i - W] + 1)
          dIn[i] = m
        }
      for (let r = H - 1; r >= 0; r--)
        for (let c = W - 1; c >= 0; c--) {
          const i = r * W + c
          if (!mW[i]) continue
          let m = dIn[i]
          if (c + 1 < W) m = Math.min(m, dIn[i + 1] + 1)
          if (r + 1 < H) m = Math.min(m, dIn[i + W] + 1)
          dIn[i] = m
        }
      const halfW = rankFilter(dIn, W, H, Math.max(1, Math.round(30 / cell)), -1)
      for (let i = 0; i < N; i++) {
        if (!mW[i] || !Number.isFinite(lo[i]) || !Number.isFinite(crestMin[i])) continue
        const width = 2 * halfW[i] * cell
        const depth = Math.min(4.5, 1.5 + 0.06 * width) * (hasBanks ? 1 : 0.5) * depthK
        // 둔치가 물에 잠겨 보이지 않게, 물은 둔치보다 깊이의 1/3쯤(물 폭 30m 1.1m · 50m 이상 1.5m)은 낮게
        const shelf = sw[i] > 1e-6 ? sv[i] / sw[i] - depth / 3 : Infinity
        lo[i] = Math.max(lo[i] - 6 * depthK, Math.min(lo[i], crestMin[i] - depth, shelf))
      }
    }
    // 하천을 따라 고르게 (물 칸끼리만 평균)
    const w = new Float32Array(N)
    const v = new Float32Array(N)
    for (let i = 0; i < N; i++)
      if (mW[i] && Number.isFinite(lo[i])) {
        w[i] = 1
        v[i] = lo[i]
      }
    const rs = Math.max(1, Math.round(12 / cell))
    const bw = boxBlur(boxBlur(w, W, H, rs), W, H, rs)
    const bv = boxBlur(boxBlur(v, W, H, rs), W, H, rs)
    for (let i = 0; i < N; i++) if (mW[i] && bw[i] > 1e-6) level[i] = bv[i] / bw[i]
    // 넓은 하천 가운데(물가에서 40m 넘게)는 이웃 물 칸 값으로 채움
    for (let pass = 0; pass < 80; pass++) {
      const add: [number, number][] = []
      for (let r = 0; r < H; r++)
        for (let c = 0; c < W; c++) {
          const i = r * W + c
          if (!mW[i] || Number.isFinite(level[i])) continue
          let s2 = 0
          let n2 = 0
          if (c > 0 && Number.isFinite(level[i - 1])) (s2 += level[i - 1]), n2++
          if (c + 1 < W && Number.isFinite(level[i + 1])) (s2 += level[i + 1]), n2++
          if (r > 0 && Number.isFinite(level[i - W])) (s2 += level[i - W]), n2++
          if (r + 1 < H && Number.isFinite(level[i + W])) (s2 += level[i + W]), n2++
          if (n2) add.push([i, s2 / n2])
        }
      if (!add.length) break
      for (const [i, q] of add) level[i] = q
    }
    // 물 면 가장자리 꼭짓점도 값을 갖게 둘레 몇 칸 넓힘
    for (let pass = 0; pass < 3; pass++) {
      const add: [number, number][] = []
      for (let r = 0; r < H; r++)
        for (let c = 0; c < W; c++) {
          const i = r * W + c
          if (Number.isFinite(level[i])) continue
          let s = 0
          let n = 0
          for (const [dr, dc] of [
            [-1, 0],
            [1, 0],
            [0, -1],
            [0, 1],
          ]) {
            const rr = r + dr
            const cc = c + dc
            if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue
            const q = level[rr * W + cc]
            if (Number.isFinite(q)) {
              s += q
              n++
            }
          }
          if (n) add.push([i, s / n])
        }
      for (const [i, q] of add) level[i] = q
    }
    // 물 밑 땅 파기 — 물 면에 닿는 칸까지 한 칸 넓혀서 (좁은 물길은 칸 가운데가 물 면 밖이라 안 파여 땅이 물 위로 솟았음)
    const mWc = mW.slice()
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++) {
        const i = r * W + c
        if (mW[i]) continue
        if ((c > 0 && mW[i - 1]) || (c + 1 < W && mW[i + 1]) || (r > 0 && mW[i - W]) || (r + 1 < H && mW[i + W])) mWc[i] = 1
      }
    for (let i = 0; i < N; i++) if (mWc[i] && Number.isFinite(level[i]) && Number.isFinite(Z[i])) Z[i] = Math.min(Z[i], level[i] - (mW[i] ? (inp.waterCarve ?? WATER_DEPTH) : 0.2))
    // 둔치: 물가에서 둑 쪽으로 비탈(물 높이 + 0.4m + 거리 × 0.3)보다 높은 땅은 그 비탈까지 낮춤 — 2026-11-16: 물 면만 파서 물가가 절벽이 되고
    // 둔치를 얹은 삼각형 사이로 땅이 뾰족하게 솟았음. 하천 바닥이 둑 높이로 메워진 자료(수치지도)에서 둔치의 볼록한 곳도 걷어 냄
    if (inp.banks?.length) {
      const mB = new Uint8Array(N)
      raster(inp.banks, mB, 1)
      // 물 높이를 둔치 칸까지 넓히고, 물에서 떨어진 거리(칸)
      const lv = level.slice()
      const dw = new Float32Array(N).fill(Infinity)
      let front: number[] = []
      for (let i = 0; i < N; i++)
        if (mWc[i] && Number.isFinite(lv[i])) {
          dw[i] = 0
          front.push(i)
        }
      const maxPass = Math.ceil(60 / cell)
      for (let pass = 1; pass <= maxPass && front.length; pass++) {
        const next: number[] = []
        for (const i of front) {
          const r = Math.floor(i / W)
          const c = i - r * W
          for (const [dr, dc] of [
            [-1, 0],
            [1, 0],
            [0, -1],
            [0, 1],
          ]) {
            const rr = r + dr
            const cc = c + dc
            if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue
            const j = rr * W + cc
            if (!mB[j] || mWc[j] || dw[j] <= pass) continue
            dw[j] = pass
            lv[j] = lv[i]
            next.push(j)
          }
        }
        front = next
      }
      for (let i = 0; i < N; i++) {
        if (!mB[i] || mWc[i] || !Number.isFinite(dw[i]) || !Number.isFinite(lv[i]) || !Number.isFinite(Z[i])) continue
        Z[i] = Math.min(Z[i], lv[i] + (inp.bankStep ?? 0.4) + dw[i] * cell * ((inp.bankSlope ?? 30) / 100))
      }
    }
  }

  // ── 둔치·공원·녹지 부드럽게 (2026-12-03 사용자 요청: 2m 삼각형 면·제방 단 선 때문에 울퉁불퉁): 반경 softR 안 땅 높이 평균.
  //    물 칸은 평균에 넣지 않음(물가가 물 쪽으로 끌려 내려가지 않게), 도로는 아래에서 다시 고름
  if ((inp.softR ?? 0) > 0 && inp.soften?.length) {
    const mS = new Uint8Array(N)
    raster(inp.soften, mS, 1)
    const rr = Math.max(1, Math.round((inp.softR ?? 0) / cell / 2))
    const w = new Float32Array(N)
    const v = new Float32Array(N)
    for (let i = 0; i < N; i++)
      if (!mW[i] && Number.isFinite(Z[i])) {
        w[i] = 1
        v[i] = Z[i]
      }
    const bw = boxBlur(boxBlur(w, W, H, rr), W, H, rr)
    const bv = boxBlur(boxBlur(v, W, H, rr), W, H, rr)
    for (let i = 0; i < N; i++) if (mS[i] && !mW[i] && Number.isFinite(Z[i]) && bw[i] > 1e-6) Z[i] = Z[i] * keep[i] + (bv[i] / bw[i]) * (1 - keep[i])
  }

  // ── 물가 (2026-12-23): 칸 단위로 파면 물가가 톱니가 됨 → 물 면 가장자리에서 잰 실제 거리로 두 칸 반 폭의 비탈을 만들어 물가 선이 곧게
  //    (물가 바로 위가 2.5m 넘게 높은 곳 = 벽은 그대로)
  if (waterCells) {
    const reach = cell * 2.5
    const d2 = new Float32Array(N).fill(Infinity)
    const rc = Math.ceil(reach / cell)
    for (const p of inp.water)
      for (const ring of [p.outer, ...p.holes])
        ring.forEach(([ax, ay], k) => {
          const [bx, by] = ring[(k + 1) % ring.length]
          const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (cell / 4)))
          for (let t = 0; t < n; t++) {
            const fc = colOf(ax + ((bx - ax) * t) / n)
            const fr = rowOf(ay + ((by - ay) * t) / n)
            for (let r = Math.max(0, Math.round(fr) - rc); r <= Math.min(H - 1, Math.round(fr) + rc); r++)
              for (let c = Math.max(0, Math.round(fc) - rc); c <= Math.min(W - 1, Math.round(fc) + rc); c++) d2[r * W + c] = Math.min(d2[r * W + c], (r - fr) ** 2 + (c - fc) ** 2)
          }
        })
    const deep = inp.waterCarve ?? WATER_DEPTH
    const dry = new Float32Array(N).fill(-Infinity)
    for (let i = 0; i < N; i++) if (!mW[i] && Number.isFinite(Z[i])) dry[i] = Z[i]
    const shelf = rankFilter(dry, W, H, 2, -1)
    for (let i = 0; i < N; i++) {
      const s = Math.sqrt(d2[i]) * cell
      if (s > reach || !Number.isFinite(level[i]) || !Number.isFinite(Z[i]) || (mRoad[i] && !mW[i])) continue
      if (mW[i]) Z[i] = level[i] - Math.min(deep, 0.05 + s)
      else if (shelf[i] - level[i] < 2.5) Z[i] = level[i] + 0.05 + (Math.max(shelf[i] - level[i], 0.2) - 0.05) * (s / reach)
    }
  }

  // 확인된 옹벽: 이웃 칸을 이은 선이 옹벽을 건너면 끊음
  const bars = new Map<number, [XY, XY][]>()
  for (const s of inp.split ?? []) {
    const n = Math.max(1, Math.ceil(Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]) / (cell / 2)))
    const put = new Set<number>()
    for (let t = 0; t <= n; t++) {
      const [c, r] = [Math.round(colOf(s[0][0] + ((s[1][0] - s[0][0]) * t) / n)), Math.round(rowOf(s[0][1] + ((s[1][1] - s[0][1]) * t) / n))]
      for (let y = Math.max(0, r - 1); y <= Math.min(H - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(W - 1, c + 1); x++) put.add(y * W + x)
    }
    for (const i of put) bars.get(i)?.push(s) ?? bars.set(i, [s])
  }
  const mid = (i: number): XY => [g.x0 + (c0 + (i % W) + 0.5) * cell - X0, ly(Math.floor(i / W))]
  const hard = bars.size ? (i: number, j: number) => !!bars.get(i)?.some(([p, q]) => hits(mid(i), mid(j), p, q)) : undefined

  // 하천 단은 등고선에 맞춰, 둑 위 본선의 가장자리를 1m 넘게 끌어내렸음 (2026-12-27 무진교 서쪽) → 푼 높이로 되돌림
  if (inp.solved?.size)
    for (let i = 0; i < N; i++) {
      const k = (r0 + Math.floor(i / W)) * g.nx + c0 + (i % W)
      if (!mW[i] && inp.solved.has(k) && Number.isFinite(g.z[k])) Z[i] = g.z[k]
    }
  // ── 도로
  const mR = new Uint8Array(N)
  raster(inp.roads, mR, 1)
  raster(inp.noRoad, mR, 0)
  let roadCells = 0
  for (let i = 0; i < N; i++) {
    if (mW[i]) mR[i] = 0
    if (mR[i] && Number.isFinite(Z0[i])) roadCells++
  }
  const field: Cells = { W, H, cell, z: Z, x: (c) => (c + 0.5 + c0) * cell + g.x0 - X0, y: (r) => g.y0 - Y0 - (r + 0.5 + r0) * cell, col: colOf, row: rowOf }
  if (inp.tunnels) clearFront(field, inp.tunnels.portals, (i) => !!mR[i])
  /** 길을 따라 고르느라 바뀐 높이 — 둔치 잔디는 고르기 전 땅으로 가림 (둑길 높이가 바뀌면 잔디가 딸려 줄거나 번짐, 2026-12-27 외남천교) */
  let paved: Float32Array | null = null
  let hdCells = 0
  if (roadCells) {
    // 정밀도로지도 노면 높이: 지형과의 기준 차이를 빼고 칸마다 평균
    const hdSum = new Float32Array(N)
    const hdCnt = new Uint16Array(N)
    if (hdOffset !== null) {
      for (const p of inp.hd) {
        const i = hdCell(p)
        if (i < 0) continue
        const z = p.z - hdOffset
        if (Math.abs(z - Z0[i]) > 2.5) continue
        hdSum[i] += z
        hdCnt[i]++
      }
      for (let i = 0; i < N; i++) if (hdCnt[i]) hdCells++
    }
    const w = new Float32Array(N)
    const v = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      if (!mR[i]) continue
      if (hdCnt[i]) {
        w[i] = 6
        v[i] = (hdSum[i] / hdCnt[i]) * 6
      } else if (Number.isFinite(Z[i])) {
        w[i] = 1
        v[i] = Z[i]
      }
    }
    const rr = Math.max(1, Math.round(9 / cell))
    const bw = boxBlur(boxBlur(w, W, H, rr), W, H, rr)
    const bv = boxBlur(boxBlur(v, W, H, rr), W, H, rr)
    // 도로 밖 칸까지의 거리 (칸, 3-4 거리 근사)
    const INF = 1e9
    const dist = new Float32Array(N).fill(INF)
    for (let i = 0; i < N; i++) if (mR[i]) dist[i] = 0
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++) {
        const i = r * W + c
        if (c > 0) dist[i] = Math.min(dist[i], dist[i - 1] + 1)
        if (r > 0) dist[i] = Math.min(dist[i], dist[i - W] + 1)
        if (r > 0 && c > 0) dist[i] = Math.min(dist[i], dist[i - W - 1] + 1.414)
        if (r > 0 && c + 1 < W) dist[i] = Math.min(dist[i], dist[i - W + 1] + 1.414)
      }
    for (let r = H - 1; r >= 0; r--)
      for (let c = W - 1; c >= 0; c--) {
        const i = r * W + c
        if (c + 1 < W) dist[i] = Math.min(dist[i], dist[i + 1] + 1)
        if (r + 1 < H) dist[i] = Math.min(dist[i], dist[i + W] + 1)
        if (r + 1 < H && c + 1 < W) dist[i] = Math.min(dist[i], dist[i + W + 1] + 1.414)
        if (r + 1 < H && c > 0) dist[i] = Math.min(dist[i], dist[i + W - 1] + 1.414)
      }
    const blend = Math.max(cell, BLEND)
    // 옹벽을 사이에 둔 위아래 길은 저마다 평균 (2026-12-26 무진대로 유덕교 앞: 둑 위 길이 옆의 낮은 길과 섞여 1m 내려앉고, 낮은 길은 벽 쪽이 솟았음)
    // 지도에 벽이 그려진 둘레만: 등고선이 촘촘해 뚝 떨어지는 땅까지 벽으로 보면 교차로에 톱니가 섬 (2026-12-27 여수 봉강교)
    const drawn = new Uint8Array(N)
    const near = Math.ceil(WALL_NEAR / cell)
    const ends = new Uint8Array(N)
    for (const { pts, kind } of [...(inp.river?.walls ?? []), ...(inp.ends ?? []).map((pts) => ({ pts, kind: '교대' }))]) {
      if (/제방/.test(kind)) continue
      const to = kind === '교대' ? ends : drawn
      for (let k = 1; k < pts.length; k++) {
        const [[ax, ay], [bx, by]] = [pts[k - 1], pts[k]]
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / cell))
        for (let t = 0; t <= n; t++) {
          const [c, r] = [Math.round(colOf(ax + ((bx - ax) * t) / n)), Math.round(rowOf(ay + ((by - ay) * t) / n))]
          for (let y = Math.max(0, r - near); y <= Math.min(H - 1, r + near); y++) for (let x = Math.max(0, c - near); x <= Math.min(W - 1, c + near); x++) to[y * W + x] = 1
        }
      }
    }
    let open = inp.lanes && laneBreaks({ W, H, cell, z: Z, lanes: inp.lanes, col: colOf, row: rowOf, ends })
    if (inp.ramps?.length) {
      open ??= new Uint8Array(N)
      const R = Math.ceil(RAMP_SIDE / cell)
      for (const [a, b] of inp.ramps) {
        const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / cell))
        for (let t = 0; t <= n; t++) {
          const [c, r] = [Math.round(colOf(a[0] + ((b[0] - a[0]) * t) / n)), Math.round(rowOf(a[1] + ((b[1] - a[1]) * t) / n))]
          for (let y = Math.max(0, r - R); y <= Math.min(H - 1, r + R); y++) for (let x = Math.max(0, c - R); x <= Math.min(W - 1, c + R); x++) if ((x - c) ** 2 + (y - r) ** 2 <= R * R) open[y * W + x] = 1
        }
      }
    }
    const side = splitLevels({ W, H, cell, z: Z, road: mR, rr, w, v, blend, open, drawn, ends, hard })
    for (let i = 0; i < N; i++) {
      if (bw[i] < 1e-6 || !Number.isFinite(Z[i]) || mW[i]) continue
      const own = side.get(i)
      if (own === null) continue
      const S = Z[i] * keep[i] + (own ?? bv[i] / bw[i]) * (1 - keep[i])
      if (mR[i]) {
        Z[i] = S
        continue
      }
      const d = dist[i] * cell
      if (d >= blend) continue
      const t = d / blend
      const k = t * t * (3 - 2 * t)
      Z[i] = S + (Z[i] - S) * k
    }
    // 길을 따라 고르기: 등고선으로 만든 땅은 찻길 위에도 턱이 짐 (상판에 닿는 끝은 상판을 만든 뒤 한 번 더 — siteModel)
    if (inp.lanes) {
      paved = Z.map((v) => -v)
      // 고가 위 중심선에서는 상판 밑 땅이 읽힘 → 기울기를 맞추느라 고가 끝 교차로까지 3~4m 끌려 내려갔음 (2026-12-27 여수 봉강교).
      // 상판 끝과 길은 상판을 만든 뒤 이음 (siteModel의 meetDecks)
      const mO = new Uint8Array(N)
      raster(inp.over ?? [], mO, 1)
      const prof = laneProfiles(inp.lanes, (x, y) => {
        const c = Math.round(colOf(x))
        const r = Math.round(rowOf(y))
        const i = c >= 0 && r >= 0 && c < W && r < H ? r * W + c : -1
        return i < 0 || !mR[i] || mO[i] ? null : { z: Z[i], fixed: keep[i] > 0.3 }
      })
      levelRoads(field, (i) => !!mR[i] && keep[i] <= 0.3, prof)
    }
    // 길 옆 비탈: 옹벽·건물·물·단으로 세운 하천 둘레 앞에서는 멈춤
    const stop = new Uint8Array(N)
    for (let i = 0; i < N; i++) if (mW[i] || keep[i] > 0.3) stop[i] = 1
    for (const p of inp.pads ?? []) raster(p, stop, 1)
    raster(inp.noRoad, stop, 1)
    if (inp.tunnels) {
      raster(inp.tunnels.polys, stop, 1)
      behindPortals(field, inp.tunnels.portals, stop)
    }
    for (const { pts, kind } of inp.river?.walls ?? []) {
      if (/제방/.test(kind)) continue
      pts.forEach(([ax, ay], k) => {
        if (!k) return
        const [bx, by] = pts[k - 1]
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (cell / 3)))
        for (let t = 0; t <= n; t++) {
          const c = Math.round(colOf(ax + ((bx - ax) * t) / n))
          const r = Math.round(rowOf(ay + ((by - ay) * t) / n))
          if (c >= 0 && r >= 0 && c < W && r < H) stop[r * W + c] = 1
        }
      })
    }
    roadside({ W, H, cell, z: Z }, mR, stop, { rings: inp.roads.flatMap((p) => [p.outer, ...p.holes]), col: colOf, row: rowOf })
    if (paved) for (let i = 0; i < N; i++) paved[i] += Z[i]
    if (inp.tunnels) coverPortals(field, inp.tunnels.portals, inp.tunnels.portals.map((p) => portalFloor(p, (x, y) => Z[Math.round(rowOf(y)) * W + Math.round(colOf(x))])))
  }

  // ── 단으로 세운 하천 둘레의 길 (2026-12-23): 나란한 제방 도로와 천변 도로가 섞이지 않게, 길 면으로 이어진 칸끼리만 평균
  //    (옹벽이 사이에 있으면 끊음 — 도로는 옹벽이 끝나는 데서도 차가 다닐 비탈로 이어지게)
  if (walled) {
    const { tE, tS } = walled as { tE: Float32Array; tS: Float32Array }
    const was = Z.slice()
    const span = new Uint8Array(N)
    raster(inp.river?.spans ?? [], span, 1)
    /** 다리 옆 변: 안쪽(상판 밑)이 바깥 길보다 한참 낮으면 이어진 길이 아님 (무진교 서쪽: 옆 다리 밑 땅이 섞여 가장자리 차로가 1m 꺼졌음) */
    const deckSide = (i: number, j: number) => span[i] !== span[j] && Math.abs(was[i] - was[j]) > 1.2
    /** 이웃 칸 i → j 사이 벽 높이 (길과 길 사이의 옹벽은 단 높이와 상관없이 막음 — 2026-12-27 무진교 서쪽: 7m 아래 옆길이 섞여 본선이 1m 꺼졌음) */
    const between = (i: number, j: number) => hard?.(i, j) || deckSide(i, j) ? Infinity : Math.abs(j === i + 1 ? tE[i] : j === i - 1 ? tE[j] : j > i ? tS[i] : tS[j])
    const path = mRoad.slice()
    for (const { pts, w } of inp.walks ?? [])
      pts.forEach(([ax, ay], k) => {
        const [bx, by] = pts[Math.min(k + 1, pts.length - 1)]
        const L = Math.hypot(bx - ax, by - ay)
        const n = Math.max(1, Math.ceil(L / (cell / 2)))
        for (let t = 0; t <= n; t++)
          for (const o of [-w / 2, 0, w / 2]) {
            const c = Math.round(colOf(ax + ((bx - ax) * t) / n - ((by - ay) / (L || 1)) * o))
            const r = Math.round(rowOf(ay + ((by - ay) * t) / n + ((bx - ax) / (L || 1)) * o))
            if (c >= 0 && r >= 0 && c < W && r < H) path[r * W + c] = 1
          }
      })
    const cells: number[] = []
    for (let i = 0; i < N; i++) if (path[i] && keep[i] > 0 && !mW[i] && Number.isFinite(Z[i]) && i % W > 0 && i % W < W - 1 && i >= W && i < N - W) cells.push(i)
    const next = new Float32Array(cells.length)
    // 다리에 닿는 자리(8m)는 그대로 — 다리 끝 높이가 거기서 정해짐
    const toSpan = chamfer(span, W, H)
    const held = Uint8Array.from(cells, (i) => (toSpan[i] * cell < 8 ? 1 : 0))
    for (let t = 0; t < Math.round((12 / cell) ** 2 * 4); t++) {
      cells.forEach((i, k) => {
        let s = Z[i]
        let n = 1
        for (const j of [i - 1, i + 1, i - W, i + W])
          if (path[j] && !mW[j] && between(i, j) < 0.5 && ((mRoad[i] && mRoad[j]) || Math.abs(Z[j] - Z[i]) < 0.3 * cell)) {
            s += Z[j]
            n++
          }
        next[k] = held[k] ? Z[i] : s / n
      })
      cells.forEach((i, k) => (Z[i] = next[k]))
    }
    // 길 위에 적힌 높이(표고점)는 지킴 (2026-12-23 사용자: "지금 도로인 곳까지 파여 있다"): 위에서 고르는 동안 다리 끝·천변 도로 쪽으로 끌려 1~2m 내려앉았음
    // → 어긋난 만큼을 길로 이어진 데까지만 거리에 따라 나눠 되돌림 (벽 너머 나란한 길로는 안 번짐)
    const marks = (inp.river?.spots ?? []).flatMap((p) => {
      const [c, r] = [Math.round(colOf(p.x)), Math.round(rowOf(p.y))]
      const i = r * W + c
      if (c < 1 || r < 1 || c >= W - 1 || r >= H - 1 || !mRoad[i] || mW[i] || keep[i] <= 0 || !Number.isFinite(Z[i]) || Math.abs(p.z - Z[i]) > MARK_MAX || inp.river!.decks.some((q) => inPoly([p.x, p.y], q))) return []
      const n = Math.round(MARK_REACH / cell)
      const near: { j: number; w: number }[] = []
      const seen = new Set([i])
      let rim = [i]
      for (let t = 0; rim.length && t <= n * 1.5; t++) {
        const next: number[] = []
        for (const j of rim) {
          const d = Math.hypot((j % W) - c, Math.floor(j / W) - r) / n
          if (d >= 1) continue
          near.push({ j, w: (1 - d * d) ** 2 })
          for (const k of [j - 1, j + 1, j - W, j + W])
            if (k >= 0 && k < N && !seen.has(k) && mRoad[k] && !mW[k] && keep[k] > 0 && Number.isFinite(Z[k]) && between(j, k) < 0.5) {
              seen.add(k)
              next.push(k)
            }
        }
        rim = next
      }
      return [{ i, z: p.z, near }]
    })
    for (let pass = 0; pass < 4 && marks.length; pass++) {
      const sum = new Map<number, { s: number; w: number }>()
      for (const { i, z, near } of marks) {
        const off = z - Z[i]
        for (const { j, w } of near) {
          const o = sum.get(j) ?? { s: 0, w: 0 }
          sum.set(j, { s: o.s + off * w, w: o.w + w })
        }
      }
      for (const [j, o] of sum) Z[j] += o.s / Math.max(1, o.w)
    }
    // 도로가 12%보다 가파르게 꺾인 데는 양쪽을 조금씩 옮겨 차가 다닐 비탈로 폄
    const steep = 0.12 * cell
    const lane = cells.flatMap((i) => [i + 1, i + W].flatMap((j) => (mRoad[i] && mRoad[j] && !mW[j] && keep[j] > 0 && between(i, j) < 0.5 ? [[i, j]] : [])))
    const fixed = new Uint8Array(N)
    cells.forEach((i, k) => (fixed[i] = held[k]))
    for (const { i } of marks) fixed[i] = 1
    for (let t = 0; t < 200; t++) {
      let worst = 0
      for (const [i, j] of lane) {
        const d = Z[j] - Z[i]
        const over = Math.abs(d) - steep
        if (over <= 0) continue
        worst = Math.max(worst, over)
        const [a, b] = [fixed[i] ? 0 : fixed[j] ? 1 : 0.5, fixed[j] ? 0 : fixed[i] ? 1 : 0.5]
        Z[i] += Math.sign(d) * over * a
        Z[j] -= Math.sign(d) * over * b
      }
      if (worst < 0.02) break
    }
    // 길이 옮겨 간 만큼 길 옆 몇 m의 땅도 따라감
    const move = new Float32Array(N)
    const got = new Uint8Array(N)
    for (const i of cells) {
      Z[i] = was[i] + (Z[i] - was[i]) * keep[i]
      move[i] = Z[i] - was[i]
      got[i] = 1
    }
    let rim = cells
    for (let t = Math.max(1, Math.round(6 / cell)), k = t; k > 0; k--) {
      const add = new Map<number, { s: number; n: number }>()
      for (const i of rim)
        for (const j of [i - 1, i + 1, i - W, i + W]) {
          if (j < 0 || j >= N || got[j] || path[j] || mW[j] || keep[j] <= 0 || !Number.isFinite(Z[j]) || between(i, j) >= 0.5) continue
          const o = add.get(j) ?? { s: 0, n: 0 }
          add.set(j, { s: o.s + move[i], n: o.n + 1 })
        }
      rim = []
      for (const [j, o] of add) {
        move[j] = ((o.s / o.n) * k) / (k + 1)
        Z[j] += move[j]
        got[j] = 1
        rim.push(j)
      }
    }
  }

  // ── 건물 자리 평평하게 (파일 머리 설명)
  let pads = 0
  let padsSkipped = 0
  if (inp.pads?.length && cell <= PAD_MAX_CELL) {
    const owner = new Int32Array(N).fill(-1)
    inp.pads.forEach((polys, k) => raster(polys, owner, k))
    const cellsOf = new Map<number, number[]>()
    for (let i = 0; i < N; i++) {
      const k = owner[i]
      if (k < 0 || mR[i] || mW[i] || !Number.isFinite(Z[i])) continue
      const a = cellsOf.get(k)
      if (a) a.push(i)
      else cellsOf.set(k, [i])
    }
    const bil = (x: number, y: number) => {
      const fc = colOf(x)
      const fr = rowOf(y)
      const c = Math.floor(fc)
      const r = Math.floor(fr)
      if (c < 0 || r < 0 || c + 1 >= W || r + 1 >= H) return NaN
      const u = fc - c
      const v = fr - r
      const i = r * W + c
      return (Z[i] * (1 - u) + Z[i + 1] * u) * (1 - v) + (Z[i + W] * (1 - u) + Z[i + W + 1] * u) * v
    }
    const padZ = new Float32Array(N).fill(NaN)
    inp.pads.forEach((polys, k) => {
      const cells = cellsOf.get(k)
      if (!cells?.length) return
      // 둘레 땅: 외곽선 위 1m마다
      const ring: number[] = []
      for (const p of polys)
        for (let i = 0, j = p.outer.length - 1; i < p.outer.length; j = i++) {
          const [ax, ay] = p.outer[j]
          const [bx, by] = p.outer[i]
          const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)))
          for (let t = 0; t < n; t++) {
            const z = bil(ax + ((bx - ax) * t) / n, ay + ((by - ay) * t) / n)
            if (Number.isFinite(z)) ring.push(z)
          }
        }
      if (!ring.length) return
      let lo = Infinity
      let hi = -Infinity
      for (const z of ring) {
        lo = Math.min(lo, z)
        hi = Math.max(hi, z)
      }
      for (const i of cells) {
        lo = Math.min(lo, Z[i])
        hi = Math.max(hi, Z[i])
      }
      if (hi - lo > PAD_MAX_DROP) {
        padsSkipped++
        return
      }
      ring.sort((a, b) => a - b)
      const level = ring[ring.length >> 1]
      for (const i of cells) padZ[i] = level
      pads++
    })
    if (pads) {
      // 판 밖 PAD_BLEND m: 가장 가까운 판 높이에서 원래 땅으로 (거리와 판 높이를 함께 옮김, 3-4 거리 근사)
      const dist = new Float32Array(N).fill(1e9)
      const near = new Float32Array(N).fill(NaN)
      for (let i = 0; i < N; i++)
        if (!Number.isNaN(padZ[i])) {
          dist[i] = 0
          near[i] = padZ[i]
        }
      const relax = (i: number, j: number, d: number) => {
        if (dist[j] + d < dist[i]) {
          dist[i] = dist[j] + d
          near[i] = near[j]
        }
      }
      for (let r = 0; r < H; r++)
        for (let c = 0; c < W; c++) {
          const i = r * W + c
          if (c > 0) relax(i, i - 1, 1)
          if (r > 0) relax(i, i - W, 1)
          if (r > 0 && c > 0) relax(i, i - W - 1, 1.414)
          if (r > 0 && c + 1 < W) relax(i, i - W + 1, 1.414)
        }
      for (let r = H - 1; r >= 0; r--)
        for (let c = W - 1; c >= 0; c--) {
          const i = r * W + c
          if (c + 1 < W) relax(i, i + 1, 1)
          if (r + 1 < H) relax(i, i + W, 1)
          if (r + 1 < H && c + 1 < W) relax(i, i + W + 1, 1.414)
          if (r + 1 < H && c > 0) relax(i, i + W - 1, 1.414)
        }
      for (let i = 0; i < N; i++) {
        if (!Number.isNaN(padZ[i])) {
          Z[i] = padZ[i]
          continue
        }
        if (mR[i] || mW[i] || owner[i] >= 0 || !Number.isFinite(Z[i]) || Number.isNaN(near[i])) continue
        const d = dist[i] * cell
        if (d >= PAD_BLEND) continue
        const t = d / PAD_BLEND
        const k = t * t * (3 - 2 * t)
        Z[i] = near[i] + (Z[i] - near[i]) * k
      }
    }
  }

  const z = g.z.slice()
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) z[(r0 + r) * g.nx + c0 + c] = Z[r * W + c]
  // 물 높이: 자료로 두고 계산식은 samplers.ts (colOf·rowOf와 같은 칸 위치)
  const water: WaterData | null = waterCells ? { level, W, H, cell, ox: X0 - g.x0, oy: g.y0 - Y0, c0, r0 } : null
  const berm: Poly[] = []
  if (river && (levee.length || keep.some((k) => k > 0.5))) {
    const span = new Uint8Array(N)
    raster(inp.river?.spans ?? [], span, 1)
    // 도로는 모형 범위에서 잘려 있으므로 범위 밖도 막힌 것으로 (시가지가 가장자리로 돌아 하천과 이어지지 않게)
    const wall = mRoad.slice()
    for (let i = 0; i < N; i++) if (beyond(i)) wall[i] = 1
    const house = new Uint8Array(N)
    for (const p of inp.pads ?? []) raster(p, house, 1)
    const lines = topCells({ W, H, cell, ox: g.x0 - X0 + (c0 + 0.5) * cell, oy: ly(0), Z, tops })
    const grass = bermCells({ W, H, cell, Z: paved ? Z.map((v, i) => v - paved![i]) : Z, keep, river, top: crown(WIDE), ridge: crown(70), tops: lines, stop: span, road: wall, house })
    // 둔치·물과 맞닿은 데는 두 칸 겹쳐 틈이 없게 (둔치·물이 위에 놓임), 가장자리는 부드럽게
    const near = chamfer(grass, W, H)
    const v = new Array<number>(N)
    for (let i = 0; i < N; i++) v[i] = grass[i] || ((river[i] || span[i]) && near[i] < 2.5) ? 1 : 0
    for (const mp of contours().size([W, H]).thresholds([0.5])(v))
      for (const rings of mp.coordinates) {
        const [outer, ...holes] = rings.filter((r) => r.length > 8).map((r) => smoothRing(r.slice(0, -1).map(([gx, gy]): [number, number] => [g.x0 - X0 + (c0 + gx) * cell, ly(gy - 0.5)])))
        if (outer) berm.push({ outer, holes })
      }
  }
  const stepped = (x: number, y: number) => {
    const c = Math.round(colOf(x))
    const r = Math.round(rowOf(y))
    return c >= 0 && r >= 0 && c < W && r < H && keep[r * W + c] > 0.5
  }
  return { grid: { ...g, z }, waterLevel: waterLevelFn(water), water, stepped, riverside: { berm, levee }, stats: { roadCells, waterCells, hdCells, hdOffset, pads, padsSkipped } }
}

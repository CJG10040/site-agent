// 분석에서 매스까지 (2026-12-31 사용자 결정 — 작은 판): 법규로 지을 수 있는 가장 큰 덩어리에서 분석이 가리키는 곳을 차례로 덜어 내
// 건폐율·용적률에 맞는 '출발 매스'를 만든다. 설계 제안이 아니라, 분석이 매스를 어디서 어떻게 바꾸는지 보이는 셈.
//  1) 법규 한계: 건축 가능 영역(src/law/envelope.ts)의 칸마다 높이
//  2) 해와 바람: 남쪽을 세 단쯤으로 낮춰(남쪽 경계에서 동지 정오 해 고도로) 겨울 해를 들이고, 여름 주풍 방향으로 바람길을 비움
//  3) 소음과 동선: 가장 넓은 길에 접한 변에서 물러나고, 역·정류장 쪽과 맞은편 길을 잇는 길을 냄
//  4) 건폐율에 맞을 때까지 비운 곳을 넓히고, 용적률에 맞게 위층을 자름
// 비우는 폭은 대지 크기에 맞춘 가정(대지 넓이의 제곱근 × 8%, 3~15m). 한 단계가 너무 많이 덜어 내면 건너뛰고 까닭을 적음.

import { dropCollinear, traceCells } from '../lib/massing'
import type { XY } from '../lib/network'
import { segPointDist } from '../lib/xy'
import type { EnvelopeResult, EnvSlab } from './envelope'

export interface MassInput {
  env: EnvelopeResult
  /** 대지 고리 (대지 중심 원점 m) */
  site: XY[][]
  siteArea: number
  floorH: number
  bcrPct?: number
  farPct?: number
  /** 동지 정오 해 고도(°) */
  winterAlt: number
  /** 여름 주풍이 불어오는 방위(°), 자료가 없으면 null */
  windFrom: number | null
  /** 소음이 큰 길에 접한 변 */
  noiseEdges: [XY, XY][]
  /** 가로질러 걷는 길의 두 끝, 정할 수 없으면 null */
  pass: [XY, XY] | null
}

export interface MassState {
  h: Float32Array
  slabs: EnvSlab[]
  footprint: number
  gfa: number
  floors: number
}

export interface MassSteps {
  steps: [MassState, MassState, MassState, MassState]
  /** 처음 비운 폭 → 건폐율에 맞춘 뒤의 폭 (m) */
  width: number
  finalWidth: number
  /** 남쪽 끝의 층수 (낮추지 않았으면 null) */
  southFloors: number | null
  did: { sun: boolean; wind: boolean; noise: boolean; pass: boolean }
  /** 건너뛴 규칙과 까닭 */
  skipped: string[]
  /** 건폐율에 맞추려고 한 것: 비운 곳을 넓힘 / (비운 곳이 없어) 가장자리를 고르게 물림 / 안 해도 됨 */
  fit: 'open' | 'edge' | null
  /** 상한까지 줄이지 못함 */
  overBcr: boolean
  overFar: boolean
  /** 바람길이 지나는 점 (대지 한가운데) */
  mid: XY
}

/** 처음 비우는 폭 (0.5m 단위) */
export const openWidth = (siteArea: number) => Math.round(Math.max(3, Math.min(15, Math.sqrt(siteArea) * 0.08)) * 2) / 2

/** 점에서 정남으로 가며 처음 만나는 대지 경계까지 거리 */
function southDist(p: XY, rings: XY[][]): number {
  let best = Infinity
  for (const ring of rings)
    for (let i = 0; i < ring.length - 1; i++) {
      const [ax, ay] = ring[i]
      const [bx, by] = ring[i + 1]
      if ((ax <= p[0] && bx > p[0]) || (bx <= p[0] && ax > p[0])) {
        const y = ay + ((p[0] - ax) / (bx - ax)) * (by - ay)
        if (y < p[1] && p[1] - y < best) best = p[1] - y
      }
    }
  return Number.isFinite(best) ? best : 0
}

export function massSteps(inp: MassInput): MassSteps | null {
  const { nx, ny, x0, y0, inside } = inp.env.grid
  const cell = inp.env.cell
  const A = cell * cell
  const fh = inp.floorH
  const n = nx * ny
  const pt = (k: number): XY => [x0 + ((k % nx) + 0.5) * cell, y0 + (Math.floor(k / nx) + 0.5) * cell]
  const fl = (v: number) => Math.floor(v / fh + 1e-4)

  const h1 = new Float32Array(n)
  for (let k = 0; k < n; k++) h1[k] = fl(inp.env.grid.h[k]) * fh
  const measure = (h: Float32Array) => {
    let cnt = 0
    let floors = 0
    let top = 0
    for (let k = 0; k < n; k++)
      if (h[k] > 0) {
        const f = Math.round(h[k] / fh)
        cnt++
        floors += f
        if (f > top) top = f
      }
    return { footprint: cnt * A, gfa: floors * A, floors: top }
  }
  const m1 = measure(h1)
  if (!m1.footprint) return null
  const maxFoot = inp.bcrPct ? (inp.siteArea * inp.bcrPct) / 100 : Infinity
  const maxGfa = inp.farPct ? (inp.siteArea * inp.farPct) / 100 : Infinity

  // 대지 한가운데 (바람길이 지나는 점)
  let cx = 0
  let cy = 0
  let cn = 0
  for (let k = 0; k < n; k++)
    if (inside[k]) {
      const p = pt(k)
      cx += p[0]
      cy += p[1]
      cn++
    }
  const mid: XY = cn ? [cx / cn, cy / cn] : [0, 0]

  const width = openWidth(inp.siteArea)
  const skipped: string[] = []
  const did = { sun: false, wind: false, noise: false, pass: false }

  // 칸마다 규칙까지의 거리 (폭을 넓힐 때 다시 쓰게 미리)
  const wind = inp.windFrom === null ? null : new Float32Array(n).fill(Infinity)
  const noise = inp.noiseEdges.length ? new Float32Array(n).fill(Infinity) : null
  const pass = inp.pass ? new Float32Array(n).fill(Infinity) : null
  const south = new Float32Array(n)
  const u: XY = [Math.sin(((inp.windFrom ?? 0) * Math.PI) / 180), Math.cos(((inp.windFrom ?? 0) * Math.PI) / 180)]
  for (let k = 0; k < n; k++) {
    if (h1[k] <= 0) continue
    const p = pt(k)
    south[k] = southDist(p, inp.site)
    if (wind) wind[k] = Math.abs((p[0] - mid[0]) * u[1] - (p[1] - mid[1]) * u[0])
    if (noise) noise[k] = Math.min(...inp.noiseEdges.map(([a, b]) => segPointDist(p, a, b)))
    if (pass && inp.pass) pass[k] = segPointDist(p, inp.pass[0], inp.pass[1])
  }

  // ── 해: 남쪽을 낮춤. 많이 낮출수록 해가 깊이 들지만 연면적이 줄어, 지을 수 있는 연면적의 80%는 남는 데까지
  let southFloors: number | null = null
  const sunCut = (h: Float32Array, base: number) => {
    const t = Math.tan((Math.max(5, inp.winterAlt) * Math.PI) / 180)
    // 층마다 계단이면 매스가 읽히지 않으므로 세 단쯤으로 묶음 (해가 드는 선 아래로만)
    const step = Math.max(1, Math.ceil((m1.floors - base) / 3))
    return h.map((v, k) => (v > 0 ? Math.min(v, (base + Math.floor(fl(south[k] * t) / step) * step) * fh) : 0)) as Float32Array
  }
  let h2: Float32Array = h1.slice()
  if (m1.floors >= 3) {
    for (const f of [0.4, 0.5, 0.6, 0.7, 0.8]) {
      const base = Math.max(1, Math.round(m1.floors * f))
      const t = sunCut(h1, base)
      const m = measure(t)
      if (m.gfa >= 0.8 * Math.min(m1.gfa, maxGfa) && m.gfa < m1.gfa * 0.995) {
        h2 = t
        southFloors = base
        did.sun = true
        break
      }
    }
    if (!did.sun) skipped.push('남쪽 낮추기 — 낮추면 연면적이 너무 줄거나, 이미 낮아 달라지지 않음')
  } else skipped.push(`남쪽 낮추기 — ${m1.floors}층까지라 낮출 층이 없음`)

  /** 폭 w로 비움 (끄면 그대로) */
  const open = (h: Float32Array, d: Float32Array | null, reach: number) => (d ? (h.map((v, k) => (d[k] < reach ? 0 : v)) as Float32Array) : h)
  // 한 번에 바닥이 절반(건폐율 상한이 더 작으면 그것의 90%) 아래로 줄면 건너뜀
  const floorArea = Math.min(m1.footprint * 0.5, maxFoot * 0.9)
  const tryOpen = (h: Float32Array, d: Float32Array | null, reach: number, name: string, key: 'wind' | 'noise' | 'pass'): Float32Array => {
    if (!d) return h
    const t = open(h, d, reach)
    const a = measure(t).footprint
    if (a < floorArea) {
      skipped.push(`${name} — 비우면 지을 바닥이 너무 작아짐`)
      return h
    }
    if (a < measure(h).footprint) did[key] = true
    return t
  }
  h2 = tryOpen(h2, wind, width / 2, '바람길', 'wind')
  let h3 = tryOpen(h2, noise, width, '넓은 길에서 물러나기', 'noise')
  h3 = tryOpen(h3, pass, width / 2, '가로지르는 길', 'pass')

  // ── 건폐율: 비운 곳을 넓힘 (한 규칙도 없으면 가장자리를 고르게 물림)
  let finalWidth = 0
  let h4 = dropSlivers(h3, nx, ny, A)
  const any = did.wind || did.noise || did.pass
  const edge = new Float32Array(n)
  if (!any) for (let k = 0; k < n; k++) if (h1[k] > 0) edge[k] = Math.min(...inp.site.flatMap((r) => r.slice(1).map((b, i) => segPointDist(pt(k), r[i], b))))
  if (any) finalWidth = width
  const before = measure(h4).footprint > maxFoot
  for (let w = any ? width : 0; measure(h4).footprint > maxFoot && w < width * 8; ) {
    w += any ? 0.5 : Math.min(0.5, cell)
    let t = southFloors ? sunCut(h1, southFloors) : h1
    if (did.wind) t = open(t, wind, w / 2)
    if (did.noise) t = open(t, noise, w)
    if (did.pass) t = open(t, pass, w / 2)
    if (!any) t = open(t, edge, w)
    const next = dropSlivers(t, nx, ny, A)
    if (!measure(next).footprint) break // 아주 작은 대지에서 다 사라지기 전에 멈춤
    h4 = next
    finalWidth = w
  }
  const overBcr = measure(h4).footprint > maxFoot
  // ── 용적률: 위층부터 자름
  let top = measure(h4).floors
  while (top > 1 && measure(h4).gfa > maxGfa) {
    top--
    h4 = h4.map((v) => Math.min(v, top * fh)) as Float32Array
  }

  const overFar = measure(h4).gfa > maxGfa

  const state = (h: Float32Array): MassState => ({ h, slabs: slabsOf(h, inp.env), ...measure(h) })
  return { steps: [state(h1), state(h2), state(h3), state(h4)], width, finalWidth, southFloors, did, skipped, fit: before ? (any ? 'open' : 'edge') : null, overBcr, overFar, mid }
}

/** 비우고 남은 자투리(바닥의 3%·30㎡보다 작은 조각)는 뺌 */
function dropSlivers(h: Float32Array, nx: number, ny: number, A: number): Float32Array {
  const seen = new Uint8Array(h.length)
  const parts: number[][] = []
  let total = 0
  for (let s = 0; s < h.length; s++) {
    if (seen[s] || h[s] <= 0) continue
    const part = [s]
    seen[s] = 1
    for (let q = 0; q < part.length; q++) {
      const k = part[q]
      const i = k % nx
      const j = (k - i) / nx
      for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        const m = b * nx + a
        if (a >= 0 && b >= 0 && a < nx && b < ny && !seen[m] && h[m] > 0) {
          seen[m] = 1
          part.push(m)
        }
      }
    }
    parts.push(part)
    total += part.length
  }
  const min = Math.max(30 / A, total * 0.03)
  const keep = parts.filter((p) => p.length >= min)
  if (!keep.length || keep.length === parts.length) return h
  const out = new Float32Array(h.length)
  for (const p of keep) for (const k of p) out[k] = h[k]
  return out
}

/** 칸 높이 → 층층 덩어리 (건축 가능 영역과 같은 모양) */
function slabsOf(h: Float32Array, env: EnvelopeResult): EnvSlab[] {
  const { nx, ny, x0, y0 } = env.grid
  const cell = env.cell
  const levels = [...new Set(Array.from(h).filter((v) => v > 0))].sort((a, b) => a - b)
  let prev = 0
  return levels.map((top) => {
    let cnt = 0
    for (let k = 0; k < h.length; k++) if (h[k] >= top - 1e-4) cnt++
    const rings = traceCells((i, j) => i >= 0 && j >= 0 && i < nx && j < ny && h[j * nx + i] >= top - 1e-4, nx, ny)
      .map((r) => dropCollinear(r).map(([i, j]) => [x0 + i * cell, y0 + j * cell] as XY))
      .filter((r) => r.length >= 3)
    const s = { bottom: prev, top, rings, area: cnt * cell * cell }
    prev = top
    return s
  })
}

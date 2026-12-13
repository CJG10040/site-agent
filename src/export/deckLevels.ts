// 다리·고가 위 것과 밑 것 가르기 (2026-12-13, 사용자 보고 '다리·고가 아래 산책로·차도가 꼬여 다리 위로 올라오고, 도로 표시가 다리 위에 그려짐').
// 예전엔 상판 면 안에 든 것은 무엇이든 상판 높이로 얹었음(roadAt) — 상판이 땅과 비슷하게 낮게 어림될 때는 덜 보였지만,
// 상판 높이를 실측에 맞추자(bridges.ts) 다리 밑을 지나는 길·인도·차선·횡단보도가 상판 위로 끌려 올라가 꼬였음.
//
// 가르는 법 (상판이 땅에서 2m 넘게 뜬 곳만 — 그보다 낮으면 밑에 지날 틈이 없어 상판 위):
//  1. 정밀도로지도 노면 높이가 3m 안에 있으면 그 높이가 땅 쪽인지 상판 쪽인지 (둘 다 있으면 다음으로)
//  2. 밑을 지나는 길목: 상판 옆변(다리 방향과 나란한 변) 바로 밖이 도로·인도이고 상판보다 2.5m 넘게 낮은 곳 → 다리 방향으로 그 폭(±2m)만큼 띠
//     띠 안의 선은 방향으로 — 다리 방향과 나란하면(상판 도로의 차선·연석) 위, 가로지르면 밑. 면·점은 밑
//  3. 고가차도에는 없는 것(인도·보도 면·횡단보도·정류장·신호등·교통섬·안전지대·과속방지턱)은 고가 밑 — 고가가 도로 위를 따라 놓이면
//     밑 도로가 옆변을 가로지르지 않고 나란히 지나 길목 띠가 없음 (남광주고가: 밑 도로 인도 7조각이 고가 위에 남았음)
//  0. (가장 먼저) 상판이 2m 넘게 뜬 테두리를 비스듬히 넘나드는 선·면은 밑 — 상판 위 것은 낮은 끝에서만 들고 남
//  4. 그 밖은 상판 위
// 물체 하나는 통째로 (꼭짓점·2m마다 잰 표의 다수결) — 한 선이 위·아래로 꺾이지 않게.

import { axisOf, deckAt, inPoly, type Deck } from './bridges'

type XY = [number, number]
interface Poly {
  outer: XY[]
  holes: XY[][]
}
type ZPt = { x: number; y: number; z: number }

/** 가르는 기준 */
export const LEVEL = {
  /** 상판이 땅에서 이만큼 넘게 떠야 밑에 무엇이 지날 수 있음 (m) */
  gap: 2,
  /** 옆변 밖 길이 상판보다 이만큼 넘게 낮으면 밑을 지나는 길목 (m) */
  openDrop: 2.5,
  /** 정밀도로지도 점을 볼 거리 (m) */
  hdR: 3,
  /** 길목 띠를 양쪽으로 넓히는 폭 (m) */
  bandPad: 2,
}

export interface DeckLevels {
  /** 밑을 지나는 길목 띠 (모형 좌표) */
  bands: { poly: XY[]; deck: Deck; u: XY }[]
  /** 선 (닫힌 고리면 closed) 이 다리·고가 밑인지. notOnOverpass = 고가차도 위에는 없는 종류 */
  lineUnder: (pts: XY[], closed?: boolean, notOnOverpass?: boolean) => boolean
  polyUnder: (p: Poly, notOnOverpass?: boolean) => boolean
  pointUnder: (x: number, y: number, notOnOverpass?: boolean) => boolean
}

function inRing([x, y]: XY, r: XY[]): boolean {
  let ins = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) ins = !ins
  return ins
}

/** 5m 칸 격자로 점 찾기 */
function pointGrid(pts: ZPt[], cell = 5) {
  const g = new Map<string, ZPt[]>()
  for (const p of pts) {
    const k = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`
    const l = g.get(k)
    if (l) l.push(p)
    else g.set(k, [p])
  }
  return (x: number, y: number, r: number): ZPt[] => {
    const out: ZPt[] = []
    const c0 = Math.floor((x - r) / cell)
    const c1 = Math.floor((x + r) / cell)
    const r0 = Math.floor((y - r) / cell)
    const r1 = Math.floor((y + r) / cell)
    for (let cx = c0; cx <= c1; cx++)
      for (let cy = r0; cy <= r1; cy++) for (const p of g.get(`${cx},${cy}`) ?? []) if ((p.x - x) ** 2 + (p.y - y) ** 2 <= r * r) out.push(p)
    return out
  }
}

/** 선을 2m마다 (꼭짓점 포함) */
function densify(pts: XY[], closed: boolean, step = 2): { p: XY; dir: XY }[] {
  const out: { p: XY; dir: XY }[] = []
  const n = closed ? pts.length : pts.length - 1
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (L < 1e-6) continue
    const dir: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
    const k = Math.max(1, Math.ceil(L / step))
    for (let j = 0; j < k; j++) out.push({ p: [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k], dir })
  }
  if (!closed && pts.length) {
    const a = pts[pts.length - 2] ?? pts[0]
    const b = pts[pts.length - 1]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    out.push({ p: b, dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] })
  }
  return out
}

/**
 * @param zAt 땅 높이 (모형)
 * @param onGround 땅의 도로·인도 면인지 (밑을 지나는 길목 찾기)
 * @param hdLow 정밀도로지도 한 층(또는 아래 층) 노면 높이, hdHigh 위 층 (모형 높이)
 */
export function deckLevels(decks: Deck[], zAt: (x: number, y: number) => number, onGround: (x: number, y: number) => boolean, hdLow: ZPt[] = [], hdHigh: ZPt[] = []): DeckLevels {
  const bands: DeckLevels['bands'] = []
  for (const dk of decks)
    for (const piece of dk.polys) {
      // 다리는 건너는 방향(Deck.u), 고가는 조각마다 긴 축 (Y자로 갈라져서)
      const ax = dk.kind === 'bridge' ? { c: dk.c, u: dk.u, v: dk.v } : axisOf(piece.outer, null)
      if (!ax) continue
      const { c, u, v } = ax
      const aOf = (p: XY) => (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1]
      const vOf = (p: XY) => (p[0] - c[0]) * v[0] + (p[1] - c[1]) * v[1]
      const o = piece.outer
      const opens: number[] = []
      let v0 = Infinity
      let v1 = -Infinity
      for (const q of o) {
        v0 = Math.min(v0, vOf(q))
        v1 = Math.max(v1, vOf(q))
      }
      for (let i = 0; i < o.length; i++) {
        const a = o[i]
        const b = o[(i + 1) % o.length]
        const L = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (L < 1e-6) continue
        // 바깥 방향 (반시계 고리의 오른쪽 — 시계 고리면 안쪽이라 아래 '밖' 검사에서 걸러짐)
        const n: XY = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]
        if (Math.abs(n[0] * u[0] + n[1] * u[1]) >= 0.5) continue
        for (let t = 0; t <= L; t += 2) {
          const ex = a[0] + ((b[0] - a[0]) * t) / L
          const ey = a[1] + ((b[1] - a[1]) * t) / L
          const out: XY = [ex + n[0] * 2.5, ey + n[1] * 2.5]
          const inn: XY = [ex - n[0], ey - n[1]]
          if (deckAt(decks, out[0], out[1]) || !inPoly(inn, piece) || !onGround(out[0], out[1])) continue
          if (dk.zTop(inn[0], inn[1]) - zAt(out[0], out[1]) > LEVEL.openDrop) opens.push(aOf(out))
        }
      }
      if (!opens.length) continue
      opens.sort((p, q) => p - q)
      let s = opens[0]
      let e = opens[0]
      const push = () => {
        const a0 = s - LEVEL.bandPad
        const a1 = e + LEVEL.bandPad
        const w0 = v0 - 5
        const w1 = v1 + 5
        const at = (aa: number, vv: number): XY => [c[0] + u[0] * aa + v[0] * vv, c[1] + u[1] * aa + v[1] * vv]
        bands.push({ poly: [at(a0, w0), at(a1, w0), at(a1, w1), at(a0, w1)], deck: dk, u })
      }
      for (const a of opens.slice(1)) {
        if (a - e > 5) {
          push()
          s = a
        }
        e = a
      }
      push()
    }
  const lowAt = pointGrid(hdLow)
  const highAt = pointGrid(hdHigh)
  /** 한 점의 표: 'deck' 위 · 'ground' 밑 · 'band' 길목 (방향으로) · null 상판 밖 */
  const vote = (x: number, y: number, noOver: boolean): { v: 'deck' | 'ground' | 'band'; u?: XY } | null => {
    const dk = deckAt(decks, x, y)
    if (!dk) return null
    const top = dk.zTop(x, y)
    const g = zAt(x, y)
    if (top - g <= LEVEL.gap) return { v: 'deck' }
    // 정밀도로지도: 땅 쪽 노면 / 상판 쪽 노면
    let lo = false
    let hi = false
    for (const q of [...lowAt(x, y, LEVEL.hdR), ...highAt(x, y, LEVEL.hdR)]) {
      if (Math.abs(q.z - g) < Math.abs(q.z - top)) lo = true
      else hi = true
    }
    if (lo && !hi) return { v: 'ground' }
    if (hi && !lo) return { v: 'deck' }
    if (noOver && dk.kind === 'overpass') return { v: 'ground' }
    const b = bands.find((bd) => bd.deck === dk && inRing([x, y], bd.poly))
    return b ? { v: 'band', u: b.u } : { v: 'deck' }
  }
  /** 조각마다 다리 방향 (다리는 건너는 방향, 고가는 조각 긴 축) */
  const axisMemo = new Map<Poly, XY | null>()
  const axisOfPiece = (dk: Deck, p: Poly): XY | null => {
    if (dk.kind === 'bridge') return dk.u
    if (!axisMemo.has(p)) axisMemo.set(p, axisOf(p.outer, null)?.u ?? null)
    return axisMemo.get(p)!
  }
  /** 가장 가까운 상판 변의 방향과 그 조각의 다리 방향 */
  const edgeDirNear = (dk: Deck, q: XY): { e: XY; u: XY | null } | null => {
    let best = Infinity
    let dir: { e: XY; u: XY | null } | null = null
    for (const p of dk.polys)
      for (const r of [p.outer, ...p.holes])
        for (let i = 0; i < r.length; i++) {
          const a = r[i]
          const b = r[(i + 1) % r.length]
          const dx = b[0] - a[0]
          const dy = b[1] - a[1]
          const L2 = dx * dx + dy * dy
          if (L2 < 1e-9) continue
          const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2))
          const d = Math.hypot(a[0] + dx * t - q[0], a[1] + dy * t - q[1])
          if (d < best) {
            best = d
            const L = Math.sqrt(L2)
            dir = { e: [dx / L, dy / L], u: axisOfPiece(dk, p) }
          }
        }
    return dir
  }
  /** 상판 면 밖으로 이만큼 넘게 뻗은 점이 있어야 테두리를 '지나는' 것 (다리 끝에 걸친 횡단보도·인도처럼 테두리에 걸치기만 한 것은 아님) */
  const reachOut = (samples: { p: XY }[]): boolean => {
    for (const s of samples) {
      const [x, y] = s.p
      if (deckAt(decks, x, y)) continue
      let near = false
      for (const dk of decks) {
        const [a, b, c, e] = dk.bbox
        if (x < a - 5 || x > c + 5 || y < b - 5 || y > e + 5) continue
        for (const [dx, dy] of [[5, 0], [-5, 0], [0, 5], [0, -5], [3.5, 3.5], [-3.5, 3.5], [3.5, -3.5], [-3.5, -3.5]])
          if (dk.polys.some((q) => inPoly([x + dx, y + dy], q))) {
            near = true
            break
          }
        if (near) break
      }
      if (!near) return true
    }
    return false
  }
  const crossings = (samples: { p: XY }[], closed: boolean): { high: number; low: number } => {
    let high = 0
    let low = 0
    if (!reachOut(samples)) return { high, low }
    const n = closed ? samples.length : samples.length - 1
    for (let i = 0; i < n; i++) {
      const a = samples[i].p
      const b = samples[(i + 1) % samples.length].p
      const da = deckAt(decks, a[0], a[1])
      const db = deckAt(decks, b[0], b[1])
      if (!!da === !!db) continue
      const dk = (da ?? db)!
      const q = da ? a : b
      const out = da ? b : a
      // 땅 높이는 바깥 점에서 (다리 밑은 파 두어 끝 가까이도 상판보다 2m 넘게 낮을 수 있음)
      if (dk.zTop(q[0], q[1]) - zAt(out[0], out[1]) <= LEVEL.gap) {
        low++
        continue
      }
      // 바깥이 땅의 도로·인도일 때만 (광운교: 다리 끝 횡단보도 모양이 상판 옆 물 위로 비어져 나와 밑으로 잘못 갔음)
      if (!onGround(out[0], out[1])) continue
      const L = Math.hypot(b[0] - a[0], b[1] - a[1])
      const ed = edgeDirNear(dk, q)
      if (!ed || L < 1e-6) continue
      // 끝 변(다리 방향과 직각에 가까운 변)을 넘는 것은 상판 길이 이어지는 곳 — 표로 치지 않음 (광운교 끝 횡단보도)
      if (ed.u && Math.abs(ed.e[0] * ed.u[0] + ed.e[1] * ed.u[1]) < 0.5) continue
      const e = ed.e
      if (Math.abs(((b[0] - a[0]) * e[1] - (b[1] - a[1]) * e[0]) / L) > 0.5) high++
    }
    return { high, low }
  }
  const tally = (samples: { p: XY; dir: XY | null }[], noOver = false, closed = false, cross = true): boolean => {
    if (cross) {
      const cr = crossings(samples, closed)
      if (cr.high > 0 && cr.high >= cr.low) return true
    }
    let g = 0
    let d = 0
    for (const s of samples) {
      const r = vote(s.p[0], s.p[1], noOver)
      if (!r) continue
      if (r.v === 'deck') d++
      else if (r.v === 'ground') g++
      else if (s.dir && r.u && Math.abs(s.dir[0] * r.u[0] + s.dir[1] * r.u[1]) > 0.7) d++
      else g++
    }
    return g > d
  }
  return {
    bands,
    lineUnder: (pts, closed = false, noOver = false) => tally(densify(pts, closed), noOver, closed),
    polyUnder: (p, noOver = false) => {
      const o = p.outer
      const cx = o.reduce((s, q) => s + q[0], 0) / o.length
      const cy = o.reduce((s, q) => s + q[1], 0) / o.length
      const ring = densify(o, true).map((s) => ({ p: s.p, dir: null }))
      const cr = crossings(ring, true)
      if (cr.high > 0 && cr.high >= cr.low) return true
      return tally([...ring, { p: [cx, cy], dir: null }], noOver, false, false)
    },
    pointUnder: (x, y, noOver = false) => tally([{ p: [x, y], dir: null }], noOver, false, false),
  }
}

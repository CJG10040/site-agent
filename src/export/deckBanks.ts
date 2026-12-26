// 다리·고가 면에서 옹벽 사이 둑길 떼어 내기 (2026-12-27 사용자 화면 — 무진대로 유촌교 네거리: 고가 동쪽 끝이 네거리 바닥까지 꺼졌음).
// 수치지도 1:1,000은 고가 면을 상판 끝에서 멈추지 않고, 옹벽 사이로 내려오는 둑길까지 한 면으로 그리기도 함.
// 그때 옹벽 '상단' 선이 둑길의 양옆을 따라가고, 상판이 끝나는 자리를 가로로 막음 → 그 선에서 면을 자르고, 양옆이 옹벽인 쪽은 땅 위 길로.

import { inPoly, type DeckSrc } from './bridges'
import type { Poly, XY } from './deckLevels'

/** 옹벽 선이 다리 면의 변에 붙었다고 볼 거리 (m) */
const ON = 1.5
/** 둑길의 양옆 가운데 옹벽인 몫 */
const WALLED = 0.75
/** 둑길로 볼 가장 짧은 길이 (m) */
const SHORT = 12
/** 상판 끝을 가로막는 선의 길이 (m) */
const CAP: [number, number] = [4, 70]

export interface BankWall {
  pts: XY[]
  kind: string
  top: boolean
}

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** 점에서 가장 가까운 변의 자리 */
function onRing(p: XY, r: XY[]): { d: number; k: number; q: XY } {
  let best = { d: Infinity, k: 0, q: p }
  r.forEach((a, k) => {
    const b = r[(k + 1) % r.length]
    const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * sx + (p[1] - a[1]) * sy) / (sx * sx + sy * sy || 1)))
    const q: XY = [a[0] + sx * t, a[1] + sy * t]
    const d = dist(p, q)
    if (d < best.d) best = { d, k, q }
  })
  return best
}

/** 고리를 두 자리에서 잘라 두 고리로 (첫 변 = 자른 선) */
function split(r: XY[], a: { k: number; q: XY }, b: { k: number; q: XY }): [XY[], XY[]] {
  const n = r.length
  const run = (from: { k: number; q: XY }, to: { k: number; q: XY }): XY[] => {
    const out: XY[] = [to.q, from.q]
    // (같은 변 위에서 앞으로 가면 사이에 꼭짓점이 없음)
    if (from.k !== to.k || dist(r[from.k], from.q) > dist(r[to.k], to.q)) for (let i = 1; i <= n; i++) {
      const k = (from.k + i) % n
      out.push(r[k])
      if (k === to.k) break
    }
    return out.filter((p, i) => i === 0 || dist(p, out[i - 1]) > 0.05)
  }
  return [run(a, b), run(b, a)]
}

const areaOf = (r: XY[]) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0)) / 2

/** 둑 위 표고점을 찾는 거리 (상판 끝에서, m)·둑으로 볼 높이 (옆 땅에서, m) */
const NEAR = 40
const RISE = 2.5

/**
 * @param spots 표고점 (해발), ground 지형 높이 (해발) — 둑 위가 옆 땅보다 높다는 것이 표고점으로 확인될 때만 떼어 냄.
 *   확인이 안 되면 그대로 둠: 고가 규칙이 경사로 높이를 어림해 주는데, 땅으로 돌리면 바닥에 깔림 (용동과선교·석현과선교)
 * @returns src = 둑길을 뺀 다리·고가, banks = 떼어 낸 둑길 면 (땅 위 도로)
 */
export function cutBanks(src: DeckSrc[], walls: BankWall[], spots: { x: number; y: number; z: number }[], ground: (x: number, y: number) => number): { src: DeckSrc[]; banks: Poly[] } {
  const firm = walls.filter((w) => w.top && w.pts.length > 1 && !/제방/.test(w.kind))
  const banks: Poly[] = []
  if (!firm.length) return { src, banks }
  const segs = firm.flatMap((w) => w.pts.slice(1).map((b, i) => ({ a: w.pts[i], b, box: [Math.min(w.pts[i][0], b[0]) - ON, Math.min(w.pts[i][1], b[1]) - ON, Math.max(w.pts[i][0], b[0]) + ON, Math.max(w.pts[i][1], b[1]) + ON] })))
  /** 그 자리에 나란한 옹벽이 있는지 */
  const walled = ([x, y]: XY, d: XY) =>
    segs.some(({ a, b, box }) => {
      if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) return false
      const L = dist(a, b)
      if (L < 0.3 || Math.abs(((b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1]) / L) < 0.85) return false
      return onRing([x, y], [a, b]).d < ON
    })
  /** 자른 선(첫 변)을 뺀 둘레 가운데 옹벽인 길이 */
  const share = (r: XY[]) => {
    let [all, on] = [0, 0]
    for (let i = 1; i < r.length; i++) {
      const [a, b] = [r[i], r[(i + 1) % r.length]]
      const L = dist(a, b)
      const n = Math.max(1, Math.ceil(L / 2))
      const d: XY = [(b[0] - a[0]) / (L || 1), (b[1] - a[1]) / (L || 1)]
      for (let t = 0; t < n; t++) {
        all += L / n
        if (walled([a[0] + ((b[0] - a[0]) * (t + 0.5)) / n, a[1] + ((b[1] - a[1]) * (t + 0.5)) / n], d)) on += L / n
      }
    }
    return { all, on, of: all ? on / all : 0 }
  }
  /** 자른 선 가까이의 둑 위 표고점이 둑 옆 땅보다 높은지 */
  const raised = (bank: XY[], a: XY, b: XY) => {
    const m: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const L = dist(a, b)
    const e: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
    return spots.some((s) => {
      if (Math.hypot(s.x - m[0], s.y - m[1]) > NEAR || !inPoly([s.x, s.y], { outer: bank, holes: [] })) return false
      const low = [-1, 1].flatMap((sg) => [8, 12, 16].map((d) => ground(s.x + e[0] * sg * (L / 2 + d), s.y + e[1] * sg * (L / 2 + d)))).filter(Number.isFinite).sort((p, q) => p - q)
      return low.length > 2 && s.z - low[low.length >> 1] > RISE
    })
  }
  /** 면 하나에서 둑길을 (양 끝까지 되풀이해) 떼어 냄 */
  const trim = (p: Poly): Poly => {
    let ring = p.outer
    for (let t = 0; t < 4; t++) {
      const near = (q: XY) => {
        const o = onRing(q, ring)
        return o.d < ON ? o : null
      }
      /** 면 속을 가로지르는 선: 옹벽이 꺾여 막은 변, 또는 마주 보는 두 옹벽의 끝을 이은 선 */
      const caps: [XY, XY][] = []
      const box = [Math.min(...ring.map((q) => q[0])) - ON, Math.min(...ring.map((q) => q[1])) - ON, Math.max(...ring.map((q) => q[0])) + ON, Math.max(...ring.map((q) => q[1])) + ON]
      const by = firm.filter((w) => w.pts.some((q) => q[0] > box[0] && q[0] < box[2] && q[1] > box[1] && q[1] < box[3]))
      for (const w of by) w.pts.slice(1).forEach((b, i) => caps.push([w.pts[i], b]))
      const tips = by.flatMap((w) => [w.pts[0], w.pts[w.pts.length - 1]].map((q) => ({ w, q }))).filter((e) => near(e.q))
      for (let i = 0; i < tips.length; i++) for (let j = i + 1; j < tips.length; j++) if (tips[i].w !== tips[j].w) caps.push([tips[i].q, tips[j].q])
      let best: { bank: XY[]; rest: XY[]; area: number } | null = null
      for (const [a, b] of caps) {
        const L = dist(a, b)
        if (L < CAP[0] || L > CAP[1]) continue
        const [A, B] = [near(a), near(b)]
        if (!A || !B) continue
        // (면 속을 지나야 함 — 변을 따라가는 옹벽은 아님)
        if (![0.25, 0.5, 0.75].every((s) => { const q: XY = [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]; return inPoly(q, { outer: ring, holes: [] }) && onRing(q, ring).d > Math.min(ON, L / 6) })) continue
        const parts = split(ring, A, B)
        for (const [bank, rest] of [parts, [parts[1], parts[0]]]) {
          if (bank.length < 3 || rest.length < 3) continue
          const [area, left] = [areaOf(bank), areaOf(rest)]
          if (left < 20 || area < L * SHORT) continue
          const s = share(bank)
          if (s.of < WALLED || s.on < 2 * SHORT || share(rest).of > 0.5) continue
          if ((!best || area > best.area) && raised(bank, a, b)) best = { bank, rest, area }
        }
      }
      if (!best) break
      banks.push({ outer: best.bank, holes: [] })
      ring = best.rest
    }
    return ring === p.outer ? p : { outer: ring, holes: p.holes.filter((h) => inPoly(h[0], { outer: ring, holes: [] })) }
  }
  return { src: src.map((s) => (s.deck === 'underpass' ? s : { ...s, polys: s.polys.map(trim) })), banks }
}

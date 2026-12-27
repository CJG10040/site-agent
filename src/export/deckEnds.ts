// 다리 끝 (2026-12-23 사용자: "다리와 만나는 지점이 어색한 경우가 좀 있네", "다리 아래와 이어지는 부분").
// 지형은 2~5m 칸이라, 상판 밑을 파내면 상판 밖 도로까지 한 칸 가까이 같이 꺼졌음 (제2광천교 남쪽 끝: 38m에 걸쳐 0.5~1.7m 턱, 교통섬이 조각남).
// 그걸 막으려고 이음 자리의 상판 밑 칸을 통째로 상판 높이까지 올렸더니, 그 칸이 다리 밑길 위로 뾰족하게 솟았음.
// → 석축·옹벽처럼(wallGround.ts) 땅 면을 상판 가장자리에서 정확히 꺾음: 밖은 도로·땅 높이 그대로, 안은 파낸 바닥까지 수직 벽 = 실제 다리의 교대.

import type { TerrainGrid } from '../lib/terrain'
import { deckAt, inPoly, type Deck } from './bridges'
import type { Poly, XY } from './deckLevels'
import { beyondEnd, underHalf } from './underBridge'
import type { WallRun } from './wallGround'

type ZFn = (x: number, y: number) => number

/** 상판 둘레의 이음점: 바로 밖(0.6m)이 도로이고 높이가 이어지는 곳 (2m마다) */
export interface Joint {
  x: number
  y: number
  /** 상판 윗면 높이 (모형 높이) */
  z: number
  /** 밑길이 다리만큼 넓어 밑길 옆에 든, 다리 위 길의 끝 */
  end?: boolean
}

/**
 * 밑길(나란히 들어가는 옆 차로까지) 옆 2m 안 — 다리 밑으로 드나드는 길이라 상판과 이어지지 않음
 * (1:5,000 제2광천교: 밑길의 다른 차로가 상판과 이어져 길이 다리 앞에서 솟아 입구가 막혔음)
 */
const byUnder = (dk: Deck, x: number, y: number, room = 2) =>
  !!dk.under?.some((u) => {
    const { d, half } = underHalf(u, x, y)
    return d < half + room
  })

/**
 * @param was 다리 밑을 파기 전 땅 — 파낸 뒤 땅으로 재면 칸이 걸쳐 같이 꺼진 도로를 '높이가 안 맞는 곳'으로 보아 이음에서 빠졌음
 * @param sure 옹벽 사이 둑길이 다리에 닿는 자리 (bankRoads.ts) — 밑길 하나가 모서리를 스쳐도 다리 위 길의 끝
 */
export function deckJoints(dk: Deck, decks: Deck[], was: ZFn, onRoad: (x: number, y: number) => boolean, sure: (x: number, y: number) => boolean = () => false): Joint[] {
  const inDeck = (x: number, y: number) => dk.polys.some((q) => inPoly([x, y], q))
  const out: Joint[] = []
  for (const { outer: o } of dk.polys)
    for (let i = 0; i < o.length; i++) {
      const [ax, ay] = o[i]
      const [bx, by] = o[(i + 1) % o.length]
      const len = Math.hypot(bx - ax, by - ay)
      if (len < 0.5) continue
      const nx = (by - ay) / len
      const ny = -(bx - ax) / len
      for (let t = 0.5; t < len; t += 2) {
        const x = ax + ((bx - ax) * t) / len
        const y = ay + ((by - ay) * t) / len
        const a: XY = [x + nx * 0.6, y + ny * 0.6]
        const b: XY = [x - nx * 0.6, y - ny * 0.6]
        const aIn = inDeck(a[0], a[1])
        if (aIn === inDeck(b[0], b[1])) continue
        const [pin, pout] = aIn ? [a, b] : [b, a]
        if (!onRoad(pout[0], pout[1]) || deckAt(decks, pout[0], pout[1])) continue
        // (밑길이 다리 길이만큼 넓으면 다리 위 길의 끝도 밑길 옆 2m에 듦 — 2026-12-26 유덕교 동쪽 끝에 교대가 빠져 틈이 보였음)
        const end = byUnder(dk, pout[0], pout[1])
        if (end && !beyondEnd(dk, pout[0], pout[1]) && !sure(pout[0], pout[1])) continue
        const zt = dk.zTop(pin[0], pin[1])
        // 다리 위 길이 드나드는 곳이 아니면(나란한 옆길 등) 높이가 거의 맞을 때만
        const open = !dk.joins || dk.joins.some((q) => Math.hypot(q.x - pout[0], q.y - pout[1]) < q.r)
        // 긴 축과 나란한 옆 변은 거의 같은 높이일 때만 (무진교 옆길: 오르막 옆 도로가 상판 높이로 끌려 올라가 흙이 뚫고 나왔음)
        const beside = Math.abs(((bx - ax) * dk.u[0] + (by - ay) * dk.u[1]) / len) > 0.9
        const near = dk.joins?.length && open
        const max = near ? 3 : beside ? 0.3 : open ? 3 : 1
        // (바로 밖은 지형 칸이 다리 밑 낮은 땅과 섞임 → 확실한 끝은 3m 밖의 높이로)
        const s = aIn ? -1 : 1
        const zw = sure(pout[0], pout[1]) ? Math.max(was(pout[0], pout[1]), was(x + nx * 3 * s, y + ny * 3 * s), sure(x + nx * 6 * s, y + ny * 6 * s) ? was(x + nx * 6 * s, y + ny * 6 * s) : -Infinity) : was(pout[0], pout[1])
        if (Math.abs(zt - zw) > max) continue
        out.push({ x: pout[0], y: pout[1], z: zt, ...(end ? { end } : {}) })
      }
    }
  return out
}

/**
 * 상판 밑을 파지 않았을 때의 땅 (해발 격자): 상판 가장자리 밖의 땅이 파낸 바닥에 끌려 내려가지 않은 높이를 재는 데 씀.
 * 이음점 옆은 상판 바로 아래, 밑길이 지나며 낮춘 자리는 그대로, 나머지는 원래 땅(상판보다 낮게).
 * @param raw 파기 전 땅, dug 다리 밑을 파고 이음까지 만든 땅(밑길을 고르기 전)
 */
export function lidGround(sg: TerrainGrid, raw: Float32Array, dug: Float32Array, decks: Deck[], joints: Map<Deck, Joint[]>, X0: number, Y0: number, z0: number): Float32Array {
  const out = sg.z.slice()
  for (const dk of decks) {
    if (dk.kind !== 'bridge') continue
    const js = joints.get(dk) ?? []
    const wide = js.some((j) => j.end)
    const [bx0, by0, bx1, by1] = dk.bbox
    for (let r = Math.max(0, Math.floor((sg.y0 - (by1 + Y0)) / sg.cell)); r <= Math.min(sg.ny - 1, Math.ceil((sg.y0 - (by0 + Y0)) / sg.cell)); r++)
      for (let c = Math.max(0, Math.floor((bx0 + X0 - sg.x0) / sg.cell)); c <= Math.min(sg.nx - 1, Math.ceil((bx1 + X0 - sg.x0) / sg.cell)); c++) {
        const k = r * sg.nx + c
        const [x, y] = [sg.x0 + (c + 0.5) * sg.cell - X0, sg.y0 - (r + 0.5) * sg.cell - Y0]
        if (!Number.isFinite(sg.z[k]) || !dk.polys.some((q) => inPoly([x, y], q))) continue
        // 밑길 자리는 낮춘 그대로 (밑길이 다리만큼 넓은 다리에서 다리 위 길의 끝에 바로 붙은 칸은 아님)
        if (byUnder(dk, x, y, 1.5) && !(wide && js.some((j) => Math.hypot(j.x - x, j.y - y) < sg.cell * 1.5))) continue
        let near = sg.cell * 1.5
        // 밑길 옆 비탈로 낮춘 자리도 그대로, 다만 바로 옆이 이음점이면 상판 끝은 도로 높이
        let z = sg.z[k] < dug[k] - 0.01 ? sg.z[k] : Math.min(raw[k], dk.zTop(x, y) + z0 - 0.1)
        for (const j of js) {
          const d = Math.hypot(j.x - x, j.y - y)
          if (d < near) [near, z] = [d, j.z + z0 - 0.05]
        }
        out[k] = Math.max(out[k], z)
      }
  }
  return out
}

/** 교대로 세우는 가장 작은 단차 (m) */
const MIN = 0.3
/** 교대 벽면이 상판 가장자리에서 안쪽으로 차지하는 폭 (m) */
const FACE = 0.12
/** 양옆 교대로 메울 틈 (m) */
const GAP = 10

/**
 * 상판 가장자리의 교대: 밖의 땅이 상판 밑 바닥보다 높은 둘레마다 수직 벽 한 구간.
 * @param joints 길이 이어지는 자리(deckJoints), lid 파지 않았을 때의 땅(lidGround), now 지금 땅
 * @param onRoad 다리 위로 이어지는 도로 면, taken 이미 지도의 옹벽·석축이 선 자리
 */
export function abutments(decks: Deck[], joints: Map<Deck, Joint[]>, lid: ZFn, now: ZFn, cell: number, onRoad: (x: number, y: number) => boolean, taken: (x: number, y: number) => boolean = () => false, /** 높이를 확실히 푼 넓은 본선 — 밑길이 그 밑에 묻혀 있어도 어귀가 아님 */ solid: (x: number, y: number) => boolean = () => false): WallRun[] {
  const out: WallRun[] = []
  const bridges = decks.filter((d) => d.kind === 'bridge')
  for (const dk of bridges) {
    const js = joints.get(dk) ?? []
    for (const { outer } of dk.polys) {
      const inside = (p: XY) => inPoly(p, { outer, holes: [] })
      // 둘레 1m마다 (꼭짓점 포함), 바깥 = 오른쪽
      const ring: { p: XY; n: XY }[] = []
      const dirs = outer.map((a, i): XY => {
        const b = outer[(i + 1) % outer.length]
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]
      })
      outer.forEach((a, i) => {
        const b = outer[(i + 1) % outer.length]
        const L = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (L < 0.05) return
        const m = dirs[(i + outer.length - 1) % outer.length]
        const s: XY = [m[0] + dirs[i][0], m[1] + dirs[i][1]]
        const S = Math.hypot(...s)
        const k = Math.max(1, Math.round(L))
        for (let t = 0; t < k; t++) ring.push({ p: [a[0] + ((b[0] - a[0]) * t) / k, a[1] + ((b[1] - a[1]) * t) / k], n: t || S < 0.2 ? dirs[i] : [s[0] / S, s[1] / S] })
      })
      if (ring.length < 4) continue
      const seg = ring.map(({ p, n }) => {
        const at = (d: number): XY => [p[0] - n[0] * d, p[1] - n[1] * d]
        const o = at(-0.3)
        // 길이 닿는 변에만: 그 밖(강가 비탈·지도의 옹벽 아래)은 바깥 높이를 믿을 수 없어 비탈이 텐트처럼 솟았음 (광천철교·남광주)
        const joined = js.some((j) => Math.hypot(j.x - p[0], j.y - p[1]) < 2.5 && (j.x - p[0]) * n[0] + (j.y - p[1]) * n[1] > 0.3)
        const road = onRoad(o[0], o[1]) && !byUnder(dk, o[0], o[1])
        // 다리로 이어지지 않는 나란한 옆길은 한 칸 밖 그 길의 높이에서 6% 비탈까지 (상판 밑 원래 땅이 높아도 길을 끌어 올리지 않게 — 무진교)
        const far = at(-cell)
        const free = !joined && onRoad(far[0], far[1]) ? now(far[0], far[1]) + 0.06 * cell : Infinity
        // 넓은 본선이 높이가 다른 옆 다리(경사로)에 바로 붙은 변: 본선 높이 그대로 벽 — 상판에 맞추면 본선 가장자리가 꺼짐 (무진교 서쪽)
        const bank = !joined && solid(far[0], far[1]) && Math.abs(now(far[0], far[1]) - dk.zTop(p[0], p[1])) < 2.5
        // 길이 이어지는 끝에서 한 칸 밖 길이 상판 높이면 가장자리도 그 높이 — 끝 변의 모서리 칸은 옆의 낮은 땅과 섞여 길에 삼각 구멍이 났음 (2026-12-27 무진교 경사로)
        const even = joined && onRoad(far[0], far[1]) && Math.abs(now(far[0], far[1]) - dk.zTop(p[0], p[1])) < 0.6
        const top = dk.zTop(p[0], p[1])
        const hi = bank ? now(far[0], far[1]) - 0.02 : Math.max(Math.min(lid(o[0], o[1]), free, top - 0.02), even ? top - 0.1 : -Infinity)
        let lo = Infinity
        for (const d of [0.4, cell * 0.5, cell]) {
          const q = at(d)
          if (inside(q)) lo = Math.min(lo, now(q[0], q[1]))
        }
        // (옆 상판과 맞닿은 변과 이미 벽이 있는 자리는 뺌)
        // 밑길 어귀: 바로 밖이 밑길이고 한 칸 밖 땅도 낮으면 둑이 아님 — 교대를 세우면 어귀의 길이 상판 높이로 솟았음 (2026-12-27 광천교·남원IC교)
        const mouth = !solid(o[0], o[1]) && byUnder(dk, o[0], o[1], 0) && hi - now(far[0], far[1]) > 1.2
        const free0 = !mouth && Number.isFinite(lo) && !taken(p[0], p[1]) && !bridges.some((b) => b !== dk && deckAt([b], o[0], o[1]))
        const ok = free0 && (joined || road || bank) && hi - lo > MIN
        return { p, z: dk.zTop(p[0], p[1]), top: at(0.02), foot: at(0.02 + FACE), hi, lo, up: n, ok, free: free0, even: even && ok }
      })
      const n = seg.length
      // 그 변이 끝나는 꼭짓점까지 (3m 안) 같은 높이 — 옆의 낮은 길과 섞인 마지막 1~2m에 틈이 남았음
      seg.forEach((a, i) => {
        if (!a.even) return
        for (const d of [1, -1])
          for (let k = 1; k <= 3; k++) {
            const s = seg[(i + d * k + n * 3) % n]
            if (s.even || !s.free || Math.max(s.hi, s.z - 0.1) - s.lo <= MIN) break
            const turn = s.up[0] * a.up[0] + s.up[1] * a.up[1]
            // 끝 변의 바깥쪽 길이 상판 높이일 때만, 그쪽으로만 올림 — 꼭짓점의 대각선 쪽은 옆의 낮은 길일 수 있음 (유촌교 동쪽: 밑길에 5m 혹)
            const q: XY = [s.p[0] + a.up[0] * cell, s.p[1] + a.up[1] * cell]
            if (turn < 0.3 || !onRoad(q[0], q[1]) || s.z - now(q[0], q[1]) > 2.5) break
            Object.assign(s, { hi: Math.max(s.hi, s.z - 0.1), up: a.up, ok: true })
            if (turn < 0.97) break
          }
      })
      // 곧은 끝 변에서 몇 m 끊긴 자리(중앙분리대·도로 면의 틈)는 양옆 교대로 메움 — 그 틈으로 흙이 흘러내렸음 (2026-12-27 유덕교 동쪽)
      for (let i = 0; i < n; i++) {
        if (seg[i].ok || !seg[(i + n - 1) % n].ok) continue
        const a = seg[(i + n - 1) % n]
        let k = 0
        while (k < GAP && !seg[(i + k) % n].ok && seg[(i + k) % n].free) k++
        const b = seg[(i + k) % n]
        if (!b.ok || k >= n - 1 || a.up[0] * b.up[0] + a.up[1] * b.up[1] < 0.97) continue
        for (let j = 0; j < k; j++) {
          const s = seg[(i + j) % n]
          const t = (j + 1) / (k + 1)
          Object.assign(s, { ok: true, hi: a.hi + (b.hi - a.hi) * t, lo: Math.min(s.lo, a.lo + (b.lo - a.lo) * t) })
        }
      }
      // 꺾인 모서리 한 점은 두 변의 바깥이 섞여 혼자 낮게 읽힘 → 양옆만큼 (계단 모양 다리 끝에 삼각 구멍이 났음)
      const his = seg.map((s) => s.hi)
      seg.forEach((s, i) => {
        const [a, b] = [(i + n - 1) % n, (i + 1) % n]
        if (s.ok && seg[a].ok && seg[b].ok) s.hi = Math.max(s.hi, Math.min(his[a], his[b]))
      })
      // 계단 모양 끝의 안쪽 구석: 큰 칸이 밑의 낮은 땅과 섞여 몇 m가 낮게 읽힘 → 양옆이 모두 상판 높이면 그 사이도 (상판에 구멍이 났음, 유촌3교 남쪽)
      const level = seg.map((s) => s.ok && s.hi > s.z - 0.35)
      for (let i = 0; i < n; i++) {
        if (!level[i] || level[(i + 1) % n]) continue
        let k = 1
        let run = 0
        for (; k < n && run <= GAP && !level[(i + k) % n] && seg[(i + k) % n].ok; k++) {
          const [a, b] = [seg[(i + k - 1) % n].p, seg[(i + k) % n].p]
          run += Math.hypot(b[0] - a[0], b[1] - a[1])
        }
        const b = seg[(i + k) % n]
        if (k >= n || run > GAP || !level[(i + k) % n]) continue
        const a = seg[i]
        for (let j = 1; j < k; j++) {
          const s = seg[(i + j) % n]
          s.hi = Math.max(s.hi, s.z + a.hi - a.z + ((b.hi - b.z - a.hi + a.z) * j) / k)
        }
      }
      const start = seg.findIndex((s) => !s.ok)
      for (let i = 0; i < n; ) {
        const at = (k: number) => seg[(start + k + n) % n]
        if (!at(i).ok) {
          i++
          continue
        }
        let j = i
        while (j + 1 < n && at(j + 1).ok) j++
        // 끝까지 빙 둘러 이어지면 처음 점으로 닫음
        const ks = Array.from({ length: j - i + 1 + (start < 0 ? 1 : 0) }, (_, k) => i + k)
        i = j + 1
        if (ks.length < 2) continue
        const list = ks.map(at)
        out.push({ wall: -1, kind: '교대', h: null, sort: 'concrete', top: list.map((s) => s.top), foot: list.map((s) => s.foot), hi: list.map((s) => s.hi), lo: list.map((s) => s.lo), up: list.map((s) => s.up) })
      }
    }
  }
  return out
}

/** 면에서 상판들 안에 든 몫 (0~1) */
export function insideShare(p: Poly, polys: Poly[]): number {
  const xs = p.outer.map((q) => q[0])
  const ys = p.outer.map((q) => q[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const step = Math.max(0.3, Math.sqrt(((x1 - x0) * (y1 - y0)) / 600))
  let [n, on] = [0, 0]
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let y = y0 + step / 2; y < y1; y += step) {
      if (!inPoly([x, y], p)) continue
      n++
      if (polys.some((q) => inPoly([x, y], q))) on++
    }
  return n ? on / n : 0
}

/** 상판 가장자리 밖으로 삐져나온 조각인지: 모든 점이 상판에서 3m 안이고, 바깥 땅이 상판보다 1m 넘게 낮은 것 */
export function hangsOff(p: Poly, decks: Deck[], zAt: ZFn): boolean {
  for (const dk of decks) {
    const [x0, y0, x1, y1] = dk.bbox
    if (p.outer.some(([x, y]) => x < x0 - 3 || x > x1 + 3 || y < y0 - 3 || y > y1 + 3)) continue
    const ds = p.outer.map(([x, y]) => ({ x, y, d: ringDist(dk.polys, x, y) }))
    if (ds.some((q) => q.d > 3)) continue
    // 상판에 닿은 점 말고 바깥 점들의 땅 (모두 닿았으면 몇 cm 실 조각이라 버림)
    const off = ds.filter((q) => q.d > 0.05)
    if (!off.length || off.filter((q) => dk.zTop(q.x, q.y) - zAt(q.x, q.y) > 1).length > off.length / 2) return true
  }
  return false
}

/** 상판 안이거나 가장자리에서 d(m) 안 */
export function nearDeck(dk: Deck, x: number, y: number, d: number): boolean {
  const [x0, y0, x1, y1] = dk.bbox
  if (x < x0 - d || x > x1 + d || y < y0 - d || y > y1 + d) return false
  return dk.polys.some((q) => inPoly([x, y], q)) || ringDist(dk.polys, x, y) < d
}

export function ringDist(polys: Poly[], x: number, y: number): number {
  let best = Infinity
  for (const { outer: r } of polys)
    r.forEach((a, i) => {
      const b = r[(i + 1) % r.length]
      const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
      const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / (sx * sx + sy * sy || 1)))
      best = Math.min(best, Math.hypot(a[0] + sx * t - x, a[1] + sy * t - y))
    })
  return best
}

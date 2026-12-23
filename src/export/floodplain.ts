// 하천 구역을 물과 둔치로 나눔 (2026-12-23 사용자 화면: 정밀 지도 없이 만든 모형에서 하천에 긴 기둥 줄무늬).
// 도시계획 하천 구역은 둑에서 둑까지라 그 안에 산책로·자전거길·둑길이 다 들어 있음. 예전엔 구역 전체를 물로 보아
// 그 길들이 모두 '물을 건너는 다리'가 되고, 한 덩어리로 합쳐져 다리 기둥이 강과 동네를 가로질렀음.
// 물의 실제 모양은 이 자료에 없으므로: 강을 따라 난 길은 둔치에 있다고 보고, 그 길과 가까운 쪽 둑 사이를 둔치로, 나머지를 물로 둔다.

import { difference, featureCollection, intersect, polygon as turfPolygon, union } from '@turf/turf'
import { contours } from 'd3-contour'
import type { Position } from 'geojson'
import { densifyLine } from './streetDetail'
import type { Poly, XY } from './siteModel'

/** 칸 (m) */
const CELL = 2
/** 이보다 작은 물 조각은 둔치로 (㎡) */
const POND_MIN = 400
/** 방향을 재는 앞뒤 거리 (칸 = 2m) */
const AHEAD = 3
/** 길이 강을 따라가는지는 앞뒤 이만큼의 다수로 (점 = 2m) */
const VOTE = 15

const close = (r: XY[]) => [...r, r[0]]
const turfOf = (p: Poly) => turfPolygon([close(p.outer), ...p.holes.map(close)])
const area = (r: XY[]) => {
  let s = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return s / 2
}
const orient = (r: XY[], ccw: boolean) => (area(r) > 0 === ccw ? r : [...r].reverse())
const polysOf = (g: { type: string; coordinates: unknown } | null | undefined): Poly[] =>
  (!g ? [] : g.type === 'Polygon' ? [g.coordinates as Position[][]] : g.type === 'MultiPolygon' ? (g.coordinates as Position[][][]) : [])
    .map((q) => q.map((r) => r.slice(0, -1).map(([x, y]) => [x, y] as XY)).filter((r) => r.length > 2))
    .filter((q) => q.length > 0)
    .map(([outer, ...holes]) => ({ outer: orient(outer, true), holes: holes.map((h) => orient(h, false)) }))

/**
 * @param zone 하천 구역 (모형 좌표, m). 모형 가장자리에서 잘린 강은 방향을 잘못 읽으므로 조금 넓게 넣고 결과를 자름
 * @param lines 길 중심선과 폭
 * @returns 강을 따라 난 길이 없으면 구역 그대로 물
 */
export function splitZone(zone: Poly[], lines: { pts: XY[]; w: number }[]): { water: Poly[]; banks: Poly[] } {
  const whole = { water: zone, banks: [] as Poly[] }
  const all = zone.flatMap((p) => p.outer)
  if (!all.length) return whole
  let [ax, ay, bx, by] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of all) [ax, ay, bx, by] = [Math.min(ax, x), Math.min(ay, y), Math.max(bx, x), Math.max(by, y)]
  const x0 = ax - CELL * 3
  const y0 = ay - CELL * 3
  const W = Math.ceil((bx - x0) / CELL) + 3
  const H = Math.ceil((by - y0) / CELL) + 3
  const inZone = new Uint8Array(W * H)
  for (const p of zone) {
    for (let r = 0; r < H; r++) {
      const y = y0 + (r + 0.5) * CELL
      const xs: number[] = []
      for (const ring of [p.outer, ...p.holes])
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, yi] = ring[i]
          const [xj, yj] = ring[j]
          if (yi > y !== yj > y) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi))
        }
      xs.sort((a, b) => a - b)
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let c = Math.max(0, Math.ceil((xs[k] - x0) / CELL - 0.5)); c < W && x0 + (c + 0.5) * CELL < xs[k + 1]; c++) inZone[r * W + c] = 1
    }
  }
  const at = (x: number, y: number) => {
    const c = Math.floor((x - x0) / CELL)
    const r = Math.floor((y - y0) / CELL)
    return c < 0 || r < 0 || c >= W || r >= H ? -1 : r * W + c
  }
  const inside = (x: number, y: number) => {
    const i = at(x, y)
    return i >= 0 && inZone[i] === 1
  }
  /** 이 방향으로 구역 끝까지 거리 */
  const reach = (x: number, y: number, dx: number, dy: number) => {
    let s = 0
    while (inside(x + dx * (s + CELL), y + dy * (s + CELL))) s += CELL
    return s
  }

  const bank = new Uint8Array(W * H)
  const mark = (x: number, y: number) => {
    const i = at(x, y)
    if (i >= 0) bank[i] = 1
  }
  let found = false
  for (const { pts, w } of lines) {
    const q = densifyLine(pts, CELL)
    if (q.length < 3) continue
    for (let i = 0; i < q.length; i++) {
      if (!inside(q[i][0], q[i][1])) continue
      let j = i
      while (j + 1 < q.length && inside(q[j + 1][0], q[j + 1][1])) j++
      const run: { x: number; y: number; u: XY; left: number; right: number; along: boolean }[] = []
      for (let k = i; k <= j; k++) {
        const a = q[Math.max(0, k - AHEAD)]
        const b = q[Math.min(q.length - 1, k + AHEAD)]
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        const u: XY = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
        const [x, y] = q[k]
        const left = reach(x, y, -u[1], u[0])
        const right = reach(x, y, u[1], -u[0])
        run.push({ x, y, u, left, right, along: reach(x, y, u[0], u[1]) + reach(x, y, -u[0], -u[1]) > left + right })
      }
      i = j
      // 구불구불한 자리에서 엇갈리지 않게 앞뒤 다수로
      const along = run.map((_, k) => {
        let n = 0
        let yes = 0
        for (let m = Math.max(0, k - VOTE); m <= Math.min(run.length - 1, k + VOTE); m++) {
          n++
          if (run[m].along) yes++
        }
        return yes * 2 > n
      })
      // 비스듬히 건너는 다리: 한쪽 둑 옆에서 강폭의 세 배 안에 반대쪽 둑 옆으로 넘어감
      const wide = run.map((s) => s.left + s.right).sort((a, b) => a - b)[run.length >> 1]
      const last = [-1, -1]
      run.forEach((s, k) => {
        const side = s.left / (s.left + s.right || 1)
        const now = side < 0.25 ? 0 : side > 0.75 ? 1 : -1
        if (now < 0) return
        const from = last[1 - now]
        // (둑에 닿는 양 끝 자락까지)
        if (from > last[now] && (k - from) * CELL < 3 * wide) along.fill(false, from * CELL < wide ? 0 : from, (run.length - k) * CELL < wide ? run.length : k + 1)
        last[now] = k
      })
      for (let a = 0; a < run.length; a++) {
        if (!along[a]) continue
        let b = a
        while (b + 1 < run.length && along[b + 1]) b++
        const part = run.slice(a, b + 1)
        a = b
        const sum = part.reduce((t, s) => t + s.left - s.right, 0)
        const near = part.map((s) => (sum < 0 ? s.left : s.right))
        // 샛강 어귀를 지나는 자리: 둑까지가 갑자기 멀어짐 → 둔치로 메우지 않음 (그 위는 다리)
        const usual = [...near].sort((p, r) => p - r)[near.length >> 1]
        part.forEach((s, k) => {
          if (near[k] > usual * 2.5 + 15) return
          found = true
          const [nx, ny] = sum < 0 ? [-s.u[1], s.u[0]] : [s.u[1], -s.u[0]]
          const out = w / 2 + 2
          for (let t = -out; t <= near[k] + CELL * 2; t += CELL / 2) mark(s.x + nx * t, s.y + ny * t)
          // 굽은 길 바깥쪽 틈
          for (let t = -out; t <= near[k] + CELL * 2; t += CELL / 2) mark(s.x + nx * t + (s.u[0] * CELL) / 2, s.y + ny * t + (s.u[1] * CELL) / 2)
        })
      }
    }
  }
  if (!found) return whole

  // 길과 둑 사이에 남은 작은 물 조각은 둔치로
  const seen = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i++) {
    if (!inZone[i] || bank[i] || seen[i]) continue
    const part = [i]
    seen[i] = 1
    for (let k = 0; k < part.length; k++) {
      const c = part[k]
      for (const n of [c - 1, c + 1, c - W, c + W])
        if (inZone[n] && !bank[n] && !seen[n]) {
          seen[n] = 1
          part.push(n)
        }
    }
    if (part.length * CELL * CELL < POND_MIN) for (const c of part) bank[c] = 1
  }
  // 물가를 매끈하게: 칸을 뭉갠 뒤 반값 선. 구역 밖 칸은 옆 둔치를 이어받아 둑 쪽으로는 뭉개지지 않음
  let v = new Float32Array(W * H)
  for (let i = 0; i < W * H; i++) v[i] = bank[i]
  for (let pass = 0; pass < 2; pass++) {
    const o = new Float32Array(W * H)
    for (let r = 1; r < H - 1; r++)
      for (let c = 1; c < W - 1; c++) {
        let s = 0
        let n = 0
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            const k = (r + dr) * W + c + dc
            if (!inZone[k] && !v[k]) continue
            s += v[k]
            n++
          }
        o[r * W + c] = n ? s / n : 0
      }
    v = o
  }
  const strips: Poly[] = []
  for (const mp of contours().size([W, H]).thresholds([0.5])(v as unknown as number[]))
    for (const poly of mp.coordinates) {
      const rings = poly.map((ring) => thin(ring.slice(0, -1).map(([gx, gy]) => [x0 + gx * CELL, y0 + gy * CELL] as XY), 0.4)).filter((r) => r.length > 2)
      if (rings.length) strips.push({ outer: orient(rings[0], true), holes: rings.slice(1).map((h) => orient(h, false)) })
    }
  if (!strips.length) return whole
  try {
    const cut = strips.length > 1 ? union(featureCollection(strips.map(turfOf))) : turfOf(strips[0])
    if (!cut) return whole
    const water: Poly[] = []
    const banks: Poly[] = []
    for (const p of zone) {
      water.push(...polysOf(difference(featureCollection([turfOf(p), cut as ReturnType<typeof turfOf>]))?.geometry).filter((q) => Math.abs(area(q.outer)) > POND_MIN / 4))
      banks.push(...polysOf(intersect(featureCollection([turfOf(p), cut as ReturnType<typeof turfOf>]))?.geometry).filter((q) => Math.abs(area(q.outer)) > 10))
    }
    return { water, banks }
  } catch {
    return whole
  }
}

/** 곧은 점 빼기 (eps m 안) */
function thin(r: XY[], eps: number): XY[] {
  const go = (a: number, b: number, out: XY[]) => {
    const [ax, ay] = r[a]
    const [bx, by] = r[b % r.length]
    const l = Math.hypot(bx - ax, by - ay)
    let far = 0
    let k = -1
    for (let i = a + 1; i < b; i++) {
      const [x, y] = r[i]
      const d = l < 1e-9 ? Math.hypot(x - ax, y - ay) : Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / l
      if (d > far) [far, k] = [d, i]
    }
    if (far > eps) {
      go(a, k, out)
      go(k, b, out)
    } else out.push(r[a])
  }
  const out: XY[] = []
  if (r.length < 4) return r
  const mid = r.length >> 1
  go(0, mid, out)
  go(mid, r.length, out)
  return out
}

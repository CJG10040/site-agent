// 고가끼리 위아래로 엇갈리는 곳 알아보기 (2026-12-22 사용자: 동운고가 북쪽 고리는 본선 위로 지나감 — '이 고가뿐만 아니라 다른 곳에서도').
// 수치지도는 층이 다른 고가 길을 서로 겹쳐 그림. 그래서 두 조각이 겹치고, 둘 다 겹친 자리의 양쪽으로 계속 이어지면(서로를 가로지르면)
// 층이 다른 길로 봄. 조각이 겹친 자리에서 잘려 있으면 도로중심선이 교차점(끝점) 없이 엇갈리는지로도 봄.
// 옆으로 붙은 조각·합류하는 램프·같은 고가를 두 번 그린 조각은 양쪽으로 이어지지 않거나 거의 다 겹치므로 아님.

export type XY = [number, number]
export interface Poly {
  outer: XY[]
  holes: XY[][]
}

export function inRing([x, y]: XY, r: XY[]): boolean {
  let inside = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside
  return inside
}

export const inPoly = (p: XY, poly: Poly) => inRing(p, poly.outer) && !poly.holes.some((h) => inRing(p, h))

type Box = [number, number, number, number]
const boxOf = (r: XY[]): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of r) {
    b[0] = Math.min(b[0], x)
    b[1] = Math.min(b[1], y)
    b[2] = Math.max(b[2], x)
    b[3] = Math.max(b[3], y)
  }
  return b
}

/** 조각 a에서 b를 뺀 나머지가 몇 덩이로 나뉘는지 (폭 3m가 안 되는 부스러기는 세지 않음) */
function partsWithout(a: Poly, b: Poly): number {
  const [x0, y0, x1, y1] = boxOf(a.outer)
  const W = Math.ceil(x1 - x0) + 2
  const H = Math.ceil(y1 - y0) + 2
  const on = new Uint8Array(W * H)
  for (let r = 1; r < H - 1; r++)
    for (let c = 1; c < W - 1; c++) {
      const p: XY = [x0 + c - 0.5, y0 + r - 0.5]
      if (inPoly(p, a) && !inPoly(p, b)) on[r * W + c] = 1
    }
  const seen = new Uint8Array(W * H)
  let n = 0
  for (let s = 0; s < on.length; s++) {
    if (!on[s] || seen[s]) continue
    const q = [s]
    seen[s] = 1
    let thick = 0
    for (let k = 0; k < q.length; k++) {
      const i = q[k]
      let all = true
      for (const dr of [-W, 0, W])
        for (const dc of [-1, 0, 1]) {
          const j = i + dr + dc
          if (!on[j]) {
            all = false
            continue
          }
          if (dr && dc) continue
          if (!seen[j]) {
            seen[j] = 1
            q.push(j)
          }
        }
      if (all) thick++
    }
    if (thick >= 8) n++
  }
  return n
}

/** 두 선이 끝점(교차점) 없이 엇갈리는 자리들과, 그 자리에서 각 선을 따라 앞뒤로 간 점들 */
function crossPoints(lines: XY[][]): { x: XY; a: [XY[], XY[]]; b: [XY[], XY[]] }[] {
  const boxes = lines.map(boxOf)
  const out: { x: XY; a: [XY[], XY[]]; b: [XY[], XY[]] }[] = []
  const walk = (l: XY[], seg: number, x: XY, dir: 1 | -1): XY[] => {
    const pts: XY[] = []
    let at = x
    let i = dir > 0 ? seg + 1 : seg
    let gone = 0
    let next = 4
    while (i >= 0 && i < l.length && next <= 32) {
      const d = Math.hypot(l[i][0] - at[0], l[i][1] - at[1])
      if (gone + d >= next) {
        const t = (next - gone) / d
        at = [at[0] + (l[i][0] - at[0]) * t, at[1] + (l[i][1] - at[1]) * t]
        pts.push(at)
        gone = next
        next += 4
      } else {
        gone += d
        at = l[i]
        i += dir
      }
    }
    return pts
  }
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
      const [p, q] = [boxes[i], boxes[j]]
      if (p[0] > q[2] || p[2] < q[0] || p[1] > q[3] || p[3] < q[1]) continue
      const [a, b] = [lines[i], lines[j]]
      const ends = [a[0], a[a.length - 1], b[0], b[b.length - 1]]
      let last: XY | null = null
      for (let s = 0; s + 1 < a.length; s++)
        for (let t = 0; t + 1 < b.length; t++) {
          const [rx, ry] = [a[s + 1][0] - a[s][0], a[s + 1][1] - a[s][1]]
          const [sx, sy] = [b[t + 1][0] - b[t][0], b[t + 1][1] - b[t][1]]
          const den = rx * sy - ry * sx
          if (Math.abs(den) < 1e-9) continue
          const [dx, dy] = [b[t][0] - a[s][0], b[t][1] - a[s][1]]
          const u = (dx * sy - dy * sx) / den
          const v = (dx * ry - dy * rx) / den
          // 엇갈리는 자리에 꼭짓점을 찍어 둔 선도 있어 끝을 포함
          if (u < -1e-6 || u > 1 + 1e-6 || v < -1e-6 || v > 1 + 1e-6) continue
          const x: XY = [a[s][0] + u * rx, a[s][1] + u * ry]
          if (last && Math.hypot(x[0] - last[0], x[1] - last[1]) < 1) continue
          if (ends.some((e) => Math.hypot(e[0] - x[0], e[1] - x[1]) < 1.5)) continue
          last = x
          out.push({ x, a: [walk(a, s, x, -1), walk(a, s, x, 1)], b: [walk(b, t, x, -1), walk(b, t, x, 1)] })
        }
    }
  return out
}

/** 위아래로 엇갈리는 조각 짝 (조각 번호) */
export function crossingPairs(pieces: Poly[], lines: XY[][] = []): [number, number][] {
  const boxes = pieces.map((p) => boxOf(p.outer))
  const near = (b: Box) => boxes.some((q) => b[0] <= q[2] && b[2] >= q[0] && b[1] <= q[3] && b[3] >= q[1])
  let xs: ReturnType<typeof crossPoints> | null = null
  const out: [number, number][] = []
  for (let i = 0; i < pieces.length; i++)
    for (let j = i + 1; j < pieces.length; j++) {
      const [p, q] = [boxes[i], boxes[j]]
      const [x0, y0, x1, y1] = [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.min(p[2], q[2]), Math.min(p[3], q[3])]
      if (x1 <= x0 || y1 <= y0) continue
      const [a, b] = [pieces[i], pieces[j]]
      let n = 0
      for (let x = x0 + 0.5; x < x1; x++) for (let y = y0 + 0.5; y < y1; y++) if (inPoly([x, y], a) && inPoly([x, y], b)) n++
      if (n < 4) continue
      // 거의 다 겹치면 같은 길을 두 번 그린 것
      const whole = (r: Poly, bx: Box) => {
        let m = 0
        for (let x = bx[0] + 0.5; x < bx[2]; x++) for (let y = bx[1] + 0.5; y < bx[3]; y++) if (inPoly([x, y], r)) m++
        return m
      }
      if (n > 0.6 * Math.min(whole(a, p), whole(b, q))) continue
      if (n >= 15 && partsWithout(a, b) >= 2 && partsWithout(b, a) >= 2) {
        out.push([i, j])
        continue
      }
      // 조각이 겹친 자리에서 잘린 때: 중심선이 교차점 없이 엇갈리고, 두 선 모두 앞뒤로 고가 위에 이어지는지
      xs ??= crossPoints(lines.filter((l) => l.length > 1 && near(boxOf(l))))
      const on = (pts: XY[], not: Poly) => pts.some((v) => !inPoly(v, not) && pieces.some((r) => r !== not && inPoly(v, r)))
      const both = (l: [XY[], XY[]], not: Poly) => on(l[0], not) && on(l[1], not)
      if (xs.some((c) => c.x[0] > x0 - 8 && c.x[0] < x1 + 8 && c.x[1] > y0 - 8 && c.x[1] < y1 + 8 && ((both(c.a, b) && both(c.b, a)) || (both(c.b, b) && both(c.a, a))))) out.push([i, j])
    }
  return out
}

/** 엇갈리는 조각이 한 층에 섞이지 않게 층을 나눔 (넓은 조각부터 맨 앞 층에) — 층 번호는 높이 순서가 아님 */
export function layersOf(areas: number[], pairs: [number, number][]): number[] {
  const layer = areas.map(() => 0)
  const order = areas.map((_, i) => i).sort((a, b) => areas[b] - areas[a])
  const done = new Set<number>()
  for (const i of order) {
    const used = new Set(pairs.flatMap(([a, b]) => (a === i && done.has(b) ? [layer[b]] : b === i && done.has(a) ? [layer[a]] : [])))
    while (used.has(layer[i])) layer[i]++
    done.add(i)
  }
  return layer
}

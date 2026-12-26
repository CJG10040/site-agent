// 다리·고가 상판을 따라 그린 등고선 거르기 (2026-12-26).
//  1:1,000·1:5,000 수치지도의 등고선은 다리 상판까지 담긴 높이 자료에서 뽑은 것이 있어, 상판 옆 변에 바짝 붙어 몇 줄씩(20·25·30m) 나란히 감.
//  땅 등고선이 아닌데 그대로 쓰면 다리 옆 강바닥·다리 끝 도로가 상판 높이로 솟음
//  (광주 무진대로·유촌교 둘레 300m에 약 2km — 유촌1교 끝 네거리 지도 23.0m가 26.3m로. 유스퀘어 둘레는 39m뿐이라 안 보였음).
//  → 상판 옆 변에서 HUG 안을 나란히 가는 토막 중 상판 폭보다 길게 이어지는 것과, 거기서 이어져 상판 위를 건너는 토막을 뺌.
//    상판 폭보다 짧은 것(교대 앞면을 따라가는 진짜 땅 등고선)과 다리 밑을 가로지르는 등고선은 그대로.

export type XY = [number, number]

/** 상판 변에 붙었다고 볼 거리(m) */
const HUG = 1.8
/** 나란한지 (cos 18°) */
const ALONG = 0.95
/** 끊겨도 이어진 것으로 볼 틈(m) */
const GAP = 4
/** 이보다 짧게 붙은 것은 그대로(m) */
const SHORT = 10

interface DeckShape {
  rings: XY[][]
  box: [number, number, number, number]
  /** 상판 폭 어림(m) */
  w: number
}

function shape(rings: XY[][]): DeckShape {
  const r = rings[0]
  let [a, len] = [0, 0]
  const box: DeckShape['box'] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < r.length; i++) {
    const [p, q] = [r[i], r[(i + 1) % r.length]]
    a += p[0] * q[1] - q[0] * p[1]
    len += Math.hypot(q[0] - p[0], q[1] - p[1])
    box[0] = Math.min(box[0], p[0] - HUG)
    box[1] = Math.min(box[1], p[1] - HUG)
    box[2] = Math.max(box[2], p[0] + HUG)
    box[3] = Math.max(box[3], p[1] + HUG)
  }
  // 직사각형으로 볼 때 L + W = 둘레의 반, L × W = 넓이
  const s = len / 2
  return { rings, box, w: (s - Math.sqrt(Math.max(0, s * s - 2 * Math.abs(a)))) / 2 }
}

/** 0 = 상판과 상관없음, 1 = 상판 안, 2 = 상판 변에 붙어 나란히 */
function touch(d: DeckShape, x: number, y: number, ux: number, uy: number): 0 | 1 | 2 {
  if (x < d.box[0] || x > d.box[2] || y < d.box[1] || y > d.box[3]) return 0
  let inn = false
  for (const r of d.rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [[ax, ay], [bx, by]] = [r[i], r[j]]
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inn = !inn
      const [vx, vy] = [bx - ax, by - ay]
      const l2 = vx * vx + vy * vy
      if (l2 < 1e-6) continue
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2))
      if (Math.hypot(x - ax - t * vx, y - ay - t * vy) < HUG && Math.abs(ux * vx + uy * vy) / Math.sqrt(l2) > ALONG) return 2
    }
  return inn ? 1 : 0
}

/** 등고선(m 좌표)에서 상판을 따라 그린 토막을 뺀 나머지. 뺄 것이 없으면 받은 선 그대로 */
export function deckContourCutter(decks: XY[][][]): (pts: XY[]) => XY[][] {
  const shapes = decks.filter((r) => r[0]?.length >= 3).map(shape)
  return (pts) => {
    if (!shapes.length || pts.length < 2) return [pts]
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
    }
    const near = shapes.filter(({ box: b }) => b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0)
    if (!near.length) return [pts]
    // 2m마다 끊어 토막마다 상판과의 관계를 봄
    const segs: { a: XY; b: XY; len: number; on: 0 | 1 | 2; w: number; last: boolean }[] = []
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (!len) continue
      const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
      const n = Math.max(1, Math.ceil(len / 2))
      for (let k = 0; k < n; k++) {
        const [s, e] = [k / n, (k + 1) / n]
        const [mx, my] = [a[0] + (b[0] - a[0]) * ((s + e) / 2), a[1] + (b[1] - a[1]) * ((s + e) / 2)]
        let on: 0 | 1 | 2 = 0
        let w = 0
        for (const d of near) {
          const t = touch(d, mx, my, ux, uy)
          if (t > on) [on, w] = [t, d.w]
        }
        segs.push({ a: [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s], b: [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e], len: len / n, on, w, last: k === n - 1 })
      }
    }
    // 상판에 닿은 채 이어지는 토막 묶음마다 변에 붙은 길이를 잼
    const drop = new Uint8Array(segs.length)
    for (let i = 0; i < segs.length; i++) {
      if (!segs[i].on) continue
      let [end, hug, w, gap] = [i, 0, 0, 0]
      for (let j = i; j < segs.length && gap <= GAP; j++) {
        if (!segs[j].on) {
          gap += segs[j].len
          continue
        }
        ;[end, gap] = [j, 0]
        if (segs[j].on === 2) [hug, w] = [hug + segs[j].len, Math.max(w, segs[j].w)]
      }
      // (상판 끝을 가로질러 가는 진짜 등고선은 폭 + 양쪽 모퉁이만큼만 붙음)
      if (hug > Math.max(SHORT, w * 1.1 + 2 * HUG + 2)) drop.fill(1, i, end + 1)
      i = end
    }
    if (!drop.includes(1)) return [pts]
    const out: XY[][] = []
    let cur: XY[] | null = null
    segs.forEach((s, i) => {
      if (drop[i]) {
        cur = null
        return
      }
      if (!cur) out.push((cur = [s.a]))
      // (끊은 점은 끝에서만 남기고 원래 꼭짓점을 그대로 씀)
      if (s.last || i + 1 === segs.length || drop[i + 1]) cur.push(s.b)
    })
    return out.filter((l) => l.length >= 2)
  }
}

/** 등고선을 거를 면인지: 다리·고가는 모두, 지하차도는 긴 것만 (구덩이 둘레를 따라 그린 등고선 — 짧은 것은 산·둑 밑 통로라 둘레가 진짜 비탈) */
export function drawsContours(deck: 'bridge' | 'overpass' | 'underpass', rings: XY[][]): boolean {
  if (deck !== 'underpass') return true
  const r = rings[0] ?? []
  return r.reduce((t, p, i) => t + Math.hypot(r[(i + 1) % r.length][0] - p[0], r[(i + 1) % r.length][1] - p[1]), 0) > 150
}

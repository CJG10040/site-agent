// 신호등·표지판 기둥 (2026-12-23 사용자: 신호등 가로대의 표지판마다 땅까지 기둥이 섬)
// 정밀도로지도에 지주가 빠진 신호등·표지판은 제자리에 기둥을 세우지 않고:
//  - 다른 기둥 바로 옆이면 그 기둥에 붙임
//  - 도로 위 높이(HUNG)면 가로대에 매닮 — 가까운 가로대의 연장선 위면 그 가로대, 아니면 이웃끼리 묶어 길가에 기둥 하나 + 가로대
//  - 그 밖(보도 위 낮은 표지판)만 제자리에 기둥

import type { XY } from './siteModel'

export interface Pole {
  x: number
  y: number
  top: number
  arms: { to: XY; h: number }[]
  kinds: Set<'signal' | 'sign'>
}
/** 지주를 모르는 신호등·표지판: bar = 매달릴 가로대 높이, low = 물체 아래 끝, top = 윗끝, axis = 판의 가로 방향(= 가로대 방향) */
export interface Loose {
  at: XY
  low: number
  top: number
  bar: number
  axis: XY
  kind: 'signal' | 'sign'
}

/** 이 높이보다 위에 달린 것은 도로 위에 매달린 것 (m) */
const HUNG = 4.2
/** 가로대 연장선에서 이만큼 안, 끝 너머 REACH m까지 같은 가로대로 봄 */
const OFF = 1.2
const REACH = 8
/** 한 가로대로 묶는 이웃 사이 거리, 길가를 찾는 거리 */
const GROUP = 6
const SIDE = 25

/** 가로대(기둥 → 끝)의 연장선에 있는지: 옆으로 벗어난 거리 (아니면 Infinity) */
function offArm(p: Pole, to: XY, q: XY): number {
  const [sx, sy] = [to[0] - p.x, to[1] - p.y]
  const L = Math.hypot(sx, sy)
  if (L < 1) return Infinity
  const t = ((q[0] - p.x) * sx + (q[1] - p.y) * sy) / L
  if (t < 0 || t > L + REACH) return Infinity
  return Math.abs((q[0] - p.x) * sy - (q[1] - p.y) * sx) / L
}

/** onStreet: 차도 위인지 (보도·길 밖이면 거짓) */
export function hangLoose(poles: Map<string, Pole>, loose: Loose[], poleH: number, onStreet: (x: number, y: number) => boolean): void {
  const put = (p: Pole, s: Loose) => {
    p.kinds.add(s.kind)
    p.top = Math.max(p.top, s.top)
    if (Math.hypot(s.at[0] - p.x, s.at[1] - p.y) > 1) p.arms.push({ to: s.at, h: s.bar })
  }
  const stand = (at: XY): Pole => {
    const p: Pole = { x: at[0], y: at[1], top: poleH, arms: [], kinds: new Set() }
    poles.set(`loose@${at[0].toFixed(1)},${at[1].toFixed(1)}`, p)
    return p
  }
  const near = (q: XY, r: number) => {
    let best: Pole | null = null
    for (const p of poles.values()) {
      const e = Math.hypot(p.x - q[0], p.y - q[1])
      if (e < r) [best, r] = [p, e]
    }
    return best
  }
  const hung: Loose[] = []
  for (const s of loose) {
    const p = near(s.at, 0.8)
    if (p) put(p, s)
    else if (s.low > HUNG) hung.push(s)
    else put(stand(s.at), s)
  }
  // 이미 있는 가로대에
  const rest = hung.filter((s) => {
    let best: Pole | null = null
    let far = OFF
    for (const p of poles.values())
      for (const a of p.arms) {
        const e = offArm(p, a.to, s.at)
        if (e < far) [best, far] = [p, e]
      }
    if (best) put(best, s)
    return !best
  })
  // 이웃끼리 묶음
  while (rest.length) {
    const g = [rest.pop()!]
    for (let k = 0; k < g.length; k++)
      for (let i = rest.length - 1; i >= 0; i--) if (Math.hypot(rest[i].at[0] - g[k].at[0], rest[i].at[1] - g[k].at[1]) < GROUP) g.push(...rest.splice(i, 1))
    // 가로대 방향: 가장 먼 두 개, 한자리에 모였으면 판의 가로 방향
    let [a, b] = [g[0], g[0]]
    for (const p of g) for (const q of g) if (Math.hypot(p.at[0] - q.at[0], p.at[1] - q.at[1]) > Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])) [a, b] = [p, q]
    const L = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1])
    const u: XY = L > 1.5 ? [(b.at[0] - a.at[0]) / L, (b.at[1] - a.at[1]) / L] : a.axis
    // 양쪽으로 나가 먼저 만나는 길가
    let foot: XY | null = null
    for (let t = 0.5; t <= SIDE && !foot; t += 0.5)
      for (const q of [[b.at[0] + u[0] * t, b.at[1] + u[1] * t], [a.at[0] - u[0] * t, a.at[1] - u[1] * t]] as XY[]) if (!foot && !onStreet(q[0], q[1])) foot = [q[0], q[1]]
    const p = foot ? (near(foot, 3) ?? stand([foot[0], foot[1]])) : stand(a.at)
    for (const s of g) put(p, s)
  }
}

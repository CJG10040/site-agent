// 옹벽에 붙은 선(차선·난간·담장)을 한쪽에 두기 (2026-12-27 유덕교: 옹벽 바로 밑 난간과 차선이 7m 벽을 타고 올라갔음).
// 지도의 선은 옹벽 선과 몇십 cm로 붙거나 살짝 넘나들어, 그대로 얹으면 점마다 위 높이와 아래 높이를 번갈아 읽음
// → 그 선이 주로 있는 쪽으로 GAP m 떼어 놓음. 옹벽을 정말로 가로지르는 선은 그대로.

import type { XY } from './deckLevels'

/** 옹벽 선에서 이만큼 안이면 붙은 것으로 (m) */
const NEAR = 0.9
/** 떼어 놓는 거리 (m) */
const GAP = 0.6

/**
 * @param walls 위아래 도로를 나누는 옹벽의 선분
 * @param heightAt 그 자리 높이 — 선이 옹벽 위에 그대로 겹치면 위쪽 길의 난간으로 봄
 */
export function wallSider(walls: [XY, XY][], heightAt: (x: number, y: number) => number): (pts: XY[]) => XY[] {
  if (!walls.length) return (pts) => pts
  const cells = new Map<string, [XY, XY][]>()
  const S = 10
  for (const w of walls) {
    const [a, b] = w
    for (let u = Math.floor((Math.min(a[0], b[0]) - 2) / S); u <= Math.floor((Math.max(a[0], b[0]) + 2) / S); u++)
      for (let v = Math.floor((Math.min(a[1], b[1]) - 2) / S); v <= Math.floor((Math.max(a[1], b[1]) + 2) / S); v++) {
        const k = `${u},${v}`
        cells.get(k)?.push(w) ?? cells.set(k, [w])
      }
  }
  /** 가장 가까운 옹벽: 발, 왼쪽 법선, 왼쪽으로 떨어진 거리 */
  const look = ([x, y]: XY, max: number) => {
    let best: { q: XY; n: XY; off: number } | null = null
    let far = max
    for (const [a, b] of cells.get(`${Math.floor(x / S)},${Math.floor(y / S)}`) ?? []) {
      const [sx, sy] = [b[0] - a[0], b[1] - a[1]]
      const L = Math.hypot(sx, sy)
      if (L < 0.05) continue
      const t = ((x - a[0]) * sx + (y - a[1]) * sy) / (L * L)
      if (t < 0 || t > 1) continue
      const n: XY = [-sy / L, sx / L]
      const off = (x - a[0]) * n[0] + (y - a[1]) * n[1]
      if (Math.abs(off) < far) [far, best] = [Math.abs(off), { q: [a[0] + sx * t, a[1] + sy * t], n, off }]
    }
    return best
  }
  return (pts) => {
    if (!pts.some((p) => look(p, 6))) return pts
    // 2m마다 점을 둠 (긴 변의 가운데가 옹벽을 넘지 않게)
    const seq: XY[] = [pts[0]]
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]]
      const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2))
      for (let t = 1; t <= k; t++) seq.push([a[0] + ((b[0] - a[0]) * t) / k, a[1] + ((b[1] - a[1]) * t) / k])
    }
    const at = seq.map((p) => look(p, 2))
    const out = seq.slice()
    for (let i = 0; i < seq.length; i++) {
      if (!at[i] || Math.abs(at[i]!.off) > NEAR) continue
      let j = i
      while (j + 1 < seq.length && at[j + 1] && Math.abs(at[j + 1]!.off) <= NEAR) j++
      // 옹벽 선은 방향이 제각각이라 첫 점의 법선에 맞춰 셈
      const n0 = at[i]!.n
      const signed = (k: number) => at[k]!.off * (at[k]!.n[0] * n0[0] + at[k]!.n[1] * n0[1] < 0 ? -1 : 1)
      const ends = [i - 1, i - 3, i - 5, j + 1, j + 3, j + 5].map((k) => {
        const p = seq[k]
        const q = p && look(p, 6)
        return q ? q.off * (q.n[0] * n0[0] + q.n[1] * n0[1] < 0 ? -1 : 1) : 0
      })
      const [before, after] = [ends.slice(0, 3).find((v) => Math.abs(v) > NEAR) ?? 0, ends.slice(3).find((v) => Math.abs(v) > NEAR) ?? 0]
      // 짧게 스치며 반대쪽으로 넘어가는 선은 정말로 가로지르는 것
      const crosses = before * after < 0 && j - i < 5
      if (!crosses) {
        let sum = (before + after) * 2
        for (let k = i; k <= j; k++) sum += signed(k)
        const mean = sum / (j - i + 1)
        let side = Math.sign(sum)
        if (Math.abs(mean) < 0.12) {
          const m = seq[(i + j) >> 1]
          side = heightAt(m[0] + n0[0] * 2.5, m[1] + n0[1] * 2.5) >= heightAt(m[0] - n0[0] * 2.5, m[1] - n0[1] * 2.5) ? 1 : -1
        }
        for (let k = i; k <= j; k++) {
          const w = at[k]!
          const flip = w.n[0] * n0[0] + w.n[1] * n0[1] < 0 ? -1 : 1
          if (signed(k) * side < GAP) out[k] = [w.q[0] + w.n[0] * flip * side * GAP, w.q[1] + w.n[1] * flip * side * GAP]
        }
      }
      i = j
    }
    return out
  }
}

// 옹벽·석축을 세운 면으로 (미리보기·라이노 공통, 2026-12-22): 벽 위·아래 = 선 양옆의 땅 높이.
// 선 바로 위는 단차 한가운데라 칸마다 들쭉날쭉해 양옆 3m(칸이 크면 1.5칸)에서 잼.

import { densify, type SiteModel, type XY } from './siteModel'

export interface WallFace {
  pts: XY[]
  lo: number[]
  hi: number[]
}

/** 세워 그릴 옹벽인지 (수치지도 '상단' 선이고 높이 20cm 이상) — 아니면 땅에 얹은 선으로 */
export const isWallFace = (w: SiteModel['walls'][number]) => w.top && (w.h ?? 0) >= 0.2

export function wallFace(m: Pick<SiteModel, 'terrain' | 'zAt'>, line: XY[]): WallFace {
  const pts = densify(line, 2, false)
  const off = Math.max(3, (m.terrain?.cell ?? 2) * 1.5)
  const lo: number[] = []
  const hi: number[] = []
  pts.forEach(([x, y], i) => {
    const [ax, ay] = pts[Math.max(0, i - 1)]
    const [bx, by] = pts[Math.min(pts.length - 1, i + 1)]
    const L = Math.hypot(bx - ax, by - ay) || 1
    const nx = -(by - ay) / L
    const ny = (bx - ax) / L
    const za = m.zAt(x + nx * off, y + ny * off)
    const zb = m.zAt(x - nx * off, y - ny * off)
    const l = Math.min(za, zb)
    lo.push(l - 0.1)
    hi.push(Math.max(l + 0.2, za, zb))
  })
  return { pts, lo, hi }
}

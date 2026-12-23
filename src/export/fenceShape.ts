// 담장·철책을 종류별 모양으로 (2026-12-23 사용자 요청: 종류별로 다르게). 거리사진으로 본 모습을 따름:
//   담장·담 = 두께 있는 벽 + 갓돌 / 판자담 = 얇은 판 + 기둥 / 철책 = 기둥·가로대·세로살 / 가드펜스 = 허리 높이 세로살 난간 /
//   울타리 = 나무 기둥 + 가로대 / 가드레일 = 기둥 + 띠 / 소음방지책 = 높은 판 / 문주 = 기둥.
// 미리보기·라이노 파일·예상 크기가 모두 이 도형을 씀 (한 줄 = 메시 하나).

import type { ModelDims } from './modelDims'
import type { XY } from './siteModel'
import { densifyLine } from './streetDetail'

export type FenceSort = 'wall' | 'panel' | 'iron' | 'guard' | 'wood' | 'rail' | 'block' | 'noise' | 'gate'

/** 지도에 적힌 이름·재질 → 모양 */
export function fenceSort(kind: string, material = ''): FenceSort {
  const hard = /콘크리트|돌|벽돌/.test(material)
  if (/문주/.test(kind)) return 'gate'
  if (/소음|방음/.test(kind)) return 'noise'
  if (/판자/.test(kind)) return 'panel'
  if (/레일/.test(kind)) return hard ? 'block' : 'rail'
  if (/가드|난간/.test(kind)) return hard ? 'block' : 'guard'
  if (/철책|철조|펜스/.test(kind)) return 'iron'
  if (/울타리/.test(kind)) return material === '철' ? 'iron' : hard ? 'wall' : 'wood'
  return 'wall'
}

/** 라이노 레이어 (to3dm LAYERS) */
export const FENCE_LAYER: Record<FenceSort, 'fence' | 'fencePanel' | 'fenceIron' | 'fenceWood' | 'guardrail' | 'noiseWall' | 'gatePost'> = {
  wall: 'fence',
  panel: 'fencePanel',
  iron: 'fenceIron',
  guard: 'fenceIron',
  wood: 'fenceWood',
  rail: 'guardrail',
  block: 'guardrail',
  noise: 'noiseWall',
  gate: 'gatePost',
}

type FenceDims = Pick<ModelDims, 'fenceWall' | 'fenceGuard' | 'fenceIron' | 'fencePed' | 'fencePanel' | 'fenceWood' | 'fenceNoise' | 'gateH'>

export const fenceHeight = (s: FenceSort, dm: FenceDims): number =>
  s === 'wall' ? dm.fenceWall : s === 'panel' ? dm.fencePanel : s === 'iron' ? dm.fenceIron : s === 'guard' ? dm.fencePed : s === 'wood' ? dm.fenceWood : s === 'noise' ? dm.fenceNoise : s === 'gate' ? dm.gateH : dm.fenceGuard

/** 사각형 면 모음: 꼭짓점(x, y, z를 이은 것)과 사각형 꼭짓점 번호 (세모는 끝 번호를 한 번 더) */
export interface FenceMesh {
  v: number[]
  q: number[]
}

/** 비탈에서 밑이 뜨지 않게 묻는 깊이 (m) */
const DEEP = 0.3
/** 세로살 간격·폭 (m) */
const BAR_GAP = 0.15
const BAR_W = 0.024
/** 이보다 넓은 '문주'는 기둥이 아니라 대문채 윤곽 (㎡) */
const GATE_MAX = 12

const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]]
const unit = (a: XY): XY => {
  const l = Math.hypot(a[0], a[1]) || 1
  return [a[0] / l, a[1] / l]
}

/** 곧고 땅이 고른 데서는 점을 뺌 (어긋남 2cm까지) */
function slim(p: XY[], z: number[]): number[] {
  const keep = [0, p.length - 1]
  const todo: [number, number][] = [[0, p.length - 1]]
  while (todo.length) {
    const [i, j] = todo.pop()!
    const v = [p[j][0] - p[i][0], p[j][1] - p[i][1], z[j] - z[i]]
    const L2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2
    let far = 0.02 ** 2
    let at = -1
    for (let k = i + 1; k < j; k++) {
      const w = [p[k][0] - p[i][0], p[k][1] - p[i][1], z[k] - z[i]]
      const t = L2 ? Math.max(0, Math.min(1, (w[0] * v[0] + w[1] * v[1] + w[2] * v[2]) / L2)) : 0
      const d = (w[0] - v[0] * t) ** 2 + (w[1] - v[1] * t) ** 2 + (w[2] - v[2] * t) ** 2
      if (d > far) [far, at] = [d, k]
    }
    if (at < 0) continue
    keep.push(at)
    todo.push([i, at], [at, j])
  }
  return keep.sort((a, b) => a - b)
}

/** 선을 따라 만든 자리: 땅이 굽는 데(3m마다 재 봄)와 꺾이는 점, 점마다 땅 높이와 양옆으로 벌리는 방향(모서리에서 두께가 줄지 않게 늘림) */
interface Path {
  p: XY[]
  z: number[]
  s: number[]
  side: XY[]
  closed: boolean
}

function pathOf(pts: XY[], zOf: (x: number, y: number) => number): Path | null {
  const src = pts.filter((q, i) => !i || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.01)
  if (src.length < 2) return null
  const all = densifyLine(src, 3)
  const zs = all.map(([x, y]) => zOf(x, y))
  const keep = slim(all, zs)
  const p = keep.map((i) => all[i])
  const n = p.length
  const closed = n > 3 && Math.hypot(p[0][0] - p[n - 1][0], p[0][1] - p[n - 1][1]) < 0.02
  const dir = p.slice(1).map((q, i) => unit(sub(q, p[i])))
  const s = [0]
  for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]))
  const side = p.map((_, i): XY => {
    const a = i ? dir[i - 1] : closed ? dir[n - 2] : dir[0]
    const b = i < n - 1 ? dir[i] : closed ? dir[0] : dir[n - 2]
    const m = unit([-(a[1] + b[1]), a[0] + b[0]])
    const k = 1 / Math.max(0.5, m[0] * -b[1] + m[1] * b[0])
    return Math.abs(a[0] + b[0]) + Math.abs(a[1] + b[1]) < 1e-6 ? [-b[1], b[0]] : [m[0] * k, m[1] * k]
  })
  return { p, z: keep.map((i) => zs[i]), s, side, closed }
}

/** 선을 따라 세운 막대: 반폭 hw, 땅 위 lo~hi. 옆면 둘·윗면·양 끝 (top = false면 윗면이 가려져 뺌) */
function sweep(o: FenceMesh, t: Path, hw: number, lo: number, hi: number, top = true) {
  const n = t.p.length
  const at = (i: number, k: number, h: number) => [t.p[i][0] + t.side[i][0] * k, t.p[i][1] + t.side[i][1] * k, t.z[i] + h]
  const strip = (a: (i: number) => number[], b: (i: number) => number[]) => {
    const base = o.v.length / 3
    for (let i = 0; i < n; i++) o.v.push(...a(i), ...b(i))
    for (let i = 0; i + 1 < n; i++) o.q.push(base + 2 * i, base + 2 * i + 2, base + 2 * i + 3, base + 2 * i + 1)
  }
  strip((i) => at(i, -hw, lo), (i) => at(i, -hw, hi))
  strip((i) => at(i, hw, hi), (i) => at(i, hw, lo))
  if (top) strip((i) => at(i, -hw, hi), (i) => at(i, hw, hi))
  if (t.closed) return
  for (const [i, k] of [[0, -1], [n - 1, 1]]) {
    const base = o.v.length / 3
    o.v.push(...at(i, -hw * k, lo), ...at(i, hw * k, lo), ...at(i, hw * k, hi), ...at(i, -hw * k, hi))
    o.q.push(base, base + 1, base + 2, base + 3)
  }
}

/** 선 위 거리 s의 자리·땅 높이·방향 */
function along(t: Path, s: number, from: number): { i: number; p: XY; z: number; d: XY } {
  let i = from
  while (i + 2 < t.p.length && t.s[i + 1] < s) i++
  const l = t.s[i + 1] - t.s[i] || 1
  const k = Math.max(0, Math.min(1, (s - t.s[i]) / l))
  const [a, b] = [t.p[i], t.p[i + 1]]
  return { i, p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], z: t.z[i] + (t.z[i + 1] - t.z[i]) * k, d: unit(sub(b, a)) }
}

/** 고른 간격으로 나눈 자리 (양 끝 포함, 닫힌 선은 끝을 뺌) */
function* every(t: Path, gap: number, inner = false) {
  const L = t.s[t.s.length - 1]
  const n = Math.max(1, Math.round(L / gap))
  let i = 0
  for (let k = inner ? 1 : 0; k < (t.closed || inner ? n : n + 1); k++) {
    const q = along(t, (L * k) / n, i)
    i = q.i
    yield q
  }
}

/** 기둥: 한 변 w, 땅 위 h */
function posts(o: FenceMesh, t: Path, gap: number, w: number, h: number) {
  const r = w / 2
  for (const { p, z, d } of every(t, gap)) {
    const base = o.v.length / 3
    for (const e of [-DEEP, h])
      for (const [a, b] of [[-r, -r], [r, -r], [r, r], [-r, r]]) o.v.push(p[0] + d[0] * a - d[1] * b, p[1] + d[1] * a + d[0] * b, z + e)
    o.q.push(base + 4, base + 5, base + 6, base + 7)
    for (let k = 0; k < 4; k++) o.q.push(base + k, base + ((k + 1) % 4), base + 4 + ((k + 1) % 4), base + 4 + k)
  }
}

/** 세로살: 살마다 얇은 면 하나 */
function bars(o: FenceMesh, t: Path, lo: number, hi: number) {
  for (const { p, z, d } of every(t, BAR_GAP, true)) {
    const [x, y] = [(d[0] * BAR_W) / 2, (d[1] * BAR_W) / 2]
    const base = o.v.length / 3
    o.v.push(p[0] - x, p[1] - y, z + lo, p[0] + x, p[1] + y, z + lo, p[0] + x, p[1] + y, z + hi, p[0] - x, p[1] - y, z + hi)
    o.q.push(base, base + 1, base + 2, base + 3)
  }
}

const ringSize = (r: XY[]) => {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return a / 2
}

/** 닫힌 윤곽을 통째로 세운 기둥 (문주) */
function pillar(o: FenceMesh, ring: XY[], z: number, h: number) {
  const n = ring.length
  for (let i = 0; i < n; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % n]]
    const base = o.v.length / 3
    o.v.push(a[0], a[1], z - DEEP, b[0], b[1], z - DEEP, b[0], b[1], z + h, a[0], a[1], z + h)
    o.q.push(base, base + 1, base + 2, base + 3)
  }
  const base = o.v.length / 3
  for (const [x, y] of ring) o.v.push(x, y, z + h)
  for (let i = 1; i + 1 < n; i++) o.q.push(base, base + i, base + i + 1, base + i + 1)
}

/** 담장 한 줄의 도형 (zOf = 땅이나 상판 높이) */
export function fenceMesh(w: { pts: XY[]; kind: string; material?: string }, dm: FenceDims, zOf: (x: number, y: number) => number): FenceMesh {
  const o: FenceMesh = { v: [], q: [] }
  const sort = fenceSort(w.kind, w.material)
  const h = fenceHeight(sort, dm)
  const t = pathOf(w.pts, zOf)
  if (!t) return o
  if (sort === 'gate' && t.closed) {
    let ring = w.pts.slice(0, -1).filter((q, i) => !i || Math.hypot(q[0] - w.pts[i - 1][0], q[1] - w.pts[i - 1][1]) > 0.01)
    const a = ringSize(ring)
    if (ring.length > 2 && Math.abs(a) <= GATE_MAX) {
      if (a < 0) ring = ring.reverse()
      pillar(o, ring, Math.min(...t.z), h)
      return o
    }
  }
  if (sort === 'wall' || sort === 'gate') {
    // 벽 20cm + 갓돌 (양옆으로 4cm 내밈, 두께 8cm)
    sweep(o, t, 0.1, -DEEP, h - 0.04, false)
    sweep(o, t, 0.14, h - 0.08, h)
  } else if (sort === 'block') sweep(o, t, 0.125, -DEEP, h)
  else if (sort === 'panel') {
    sweep(o, t, 0.02, -DEEP, h)
    posts(o, t, 2, 0.08, h + 0.04)
  } else if (sort === 'noise') {
    sweep(o, t, 0.06, -DEEP, h)
    posts(o, t, 4, 0.18, h + 0.05)
  } else if (sort === 'wood') {
    posts(o, t, 2, 0.1, h)
    for (const k of [0.45, 0.85]) sweep(o, t, 0.025, h * k - 0.05, h * k + 0.05)
  } else if (sort === 'rail') {
    // 띠는 높이 0.8m일 때 땅 위 0.45~0.75m
    posts(o, t, 2, 0.1, h)
    sweep(o, t, 0.05, h * 0.56, h * 0.94)
  } else {
    // 철책: 살이 윗가로대 위로 조금 나옴 / 가드펜스: 살이 두 가로대 사이
    const iron = sort === 'iron'
    const top = iron ? h - 0.15 : h - 0.03
    posts(o, t, 2, 0.06, h)
    sweep(o, t, 0.025, top - 0.03, top + 0.03)
    sweep(o, t, 0.02, 0.1, 0.14)
    bars(o, t, 0.12, iron ? h - 0.03 : top)
  }
  return o
}

// 길 연결과 높이 (2026-12-22 ⑩ 모형 리뉴얼 첫 판) — 도로중심선으로 길마다 층과 매끈한 높이를 정한다.
//
// 예전 방식(bridges.ts·groundShape.ts의 도로)은 땅 높이 격자 하나를 도로와 같이 쓰고 '상판 발자국 안이면 모두 상판 높이'로 얹어서
// 다리 밑 길이 들려 올라가고(무진교 8m) 상판이 땅 굴곡을 따라 출렁였음. 여기서는
//  1) 중심선을 이어 길 연결(교차점을 함께 쓰는 선)을 만들고
//  2) 고가·다리·지하차도 면마다 '그 위(속)를 길이 방향으로 지나는 길'과 '옆에서 들어와 밑(위)을 지나는 길'을 나눔 — 수치지도 중심선은
//     위아래로 지나는 길끼리 교차점이 없고, 고가 위 길·옆길·밑 길이 따로 그려져 있음
//  3) 모든 길의 높이를 한꺼번에 풂: 자료(정밀도로지도 노면 실측 > 지형)에 맞추되 꺾임이 작게, 오르막 한도 안에서, 위아래로 지나는 곳은 밑 높이를 지킴.
// 순수 계산(화면·자료 읽기 없음) — tests/roadNet.test.ts.

export type XY = [number, number]
interface Poly {
  outer: XY[]
  holes: XY[][]
}

export interface NetLine {
  pts: XY[]
  /** 도로 폭 (m), 모르면 null */
  width: number | null
  lanes: number | null
  rail?: boolean
}

export interface NetDeckIn {
  polys: Poly[]
  deck: 'bridge' | 'overpass' | 'underpass'
  /** 상판(지하차도는 덮개) 두께 */
  thick: number
  /** 밑 높이 (고가·지하차도: 자료 또는 어림) */
  clear: number
  /** 철교 — 선로만 위로 지남 */
  rail?: boolean
}

export interface NetInput {
  half: number
  lines: NetLine[]
  decks: NetDeckIn[]
  /** 땅 높이 (모형 높이), 자료 없으면 null */
  ground: (x: number, y: number) => number | null
  /** 물 높이 (모형 높이), 물이 아니면 null */
  water: (x: number, y: number) => number | null
  /** 정밀도로지도 노면 높이 (모형 높이로 맞춘 것): 한 층뿐이거나 아래 층 / 위 층 */
  hd?: { x: number; y: number; z: number }[]
  hdUp?: { x: number; y: number; z: number }[]
  /** 고가·지하차도 오르막 한도 (0.06 = 6%) */
  grade: number
  /** 다리 밑과 물 사이 여유 */
  waterClear: number
  /** 표본 간격 (m) */
  step?: number
}

/** 길 한 줄 (교차점에서 교차점까지) */
export interface NetEdge {
  pts: XY[]
  z: number[]
  /** 점마다 층: -1 = 땅, k = decks[k]의 위(지하차도는 속) */
  lv: number[]
  /** 반폭 (m) */
  hw: number
  lanes: number | null
  rail: boolean
  /** 끝 교차점 번호 */
  a: number
  b: number
  /** 넣은 선의 번호 */
  src: number
}

/** 상판(지하차도 바닥)을 지나는 길 토막 — 상판 높이는 이 줄의 높이 */
export interface CarryLine {
  pts: XY[]
  z: number[]
  hw: number
}

export interface Crossing {
  deck: number
  /** 밑(지하차도는 위)을 지나는 길·선로 */
  edge: number
  at: XY
  rail: boolean
  /** 지나는 길의 방향 */
  dir: XY
  hw: number
}

export interface RoadNet {
  edges: NetEdge[]
  /** 면마다 위(속)를 지나는 길 토막 */
  carry: CarryLine[][]
  /** 면마다 길이 드나드는 끝 (길이 땅과 이어지는 곳): 위치·바깥 방향 */
  caps: { at: XY; out: XY; hw: number }[][]
  crossings: Crossing[]
  stats: { edges: number; samples: number; hd: number }
}

/** 차가 지나는 밑 높이(m): 도로 위 4.7 · 다리 밑 둔치 길 3.2 · 걷는 길 2.6 · 선로 위 6.6 */
const CLEAR_ROAD = 4.7
const CLEAR_LOW = 3.2
const CLEAR_PATH = 2.6
const CLEAR_RAIL = 6.6

// ───────────────────────── 도형 도우미 ─────────────────────────

function inRing(x: number, y: number, r: XY[]): boolean {
  let inside = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside
  return inside
}

/** 면 묶음 안인지 (둘레 상자로 먼저 거름) */
export function areaTest(polys: Poly[]): { has: (x: number, y: number) => boolean; box: [number, number, number, number] } {
  const items = polys.map((p) => {
    let a = Infinity
    let b = Infinity
    let c = -Infinity
    let d = -Infinity
    for (const [x, y] of p.outer) {
      a = Math.min(a, x)
      b = Math.min(b, y)
      c = Math.max(c, x)
      d = Math.max(d, y)
    }
    return { p, a, b, c, d }
  })
  const box: [number, number, number, number] = [Math.min(...items.map((i) => i.a)), Math.min(...items.map((i) => i.b)), Math.max(...items.map((i) => i.c)), Math.max(...items.map((i) => i.d))]
  return {
    box,
    has: (x, y) => items.some((i) => x >= i.a && x <= i.c && y >= i.b && y <= i.d && inRing(x, y, i.p.outer) && !i.p.holes.some((h) => inRing(x, y, h))),
  }
}

const unit = (a: XY, b: XY): XY => {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
}

/** 선분 a–b와 c–d가 만나는 곳 (0~1, 0~1), 안 만나면 null */
function segHit(a: XY, b: XY, c: XY, d: XY): [number, number] | null {
  const rx = b[0] - a[0]
  const ry = b[1] - a[1]
  const sx = d[0] - c[0]
  const sy = d[1] - c[1]
  const den = rx * sy - ry * sx
  if (Math.abs(den) < 1e-12) return null
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null
}

// ───────────────────────── 길 연결 ─────────────────────────

/** 선을 step 간격 점으로 (끝점은 그대로) */
export function resample(pts: XY[], step: number): XY[] {
  let L = 0
  const at = [0]
  for (let i = 1; i < pts.length; i++) at.push((L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])))
  if (L < 1e-6) return [pts[0]]
  const n = Math.max(1, Math.round(L / step))
  const out: XY[] = [pts[0]]
  let k = 1
  for (let i = 1; i < n; i++) {
    const s = (L * i) / n
    while (k < pts.length - 1 && at[k] < s) k++
    const t = (s - at[k - 1]) / (at[k] - at[k - 1] || 1)
    out.push([pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t])
  }
  out.push(pts[pts.length - 1])
  return out
}

/** 폭 → 반폭 (모르면 차로 수, 그것도 모르면 4m 길) */
const halfWidth = (l: NetLine) => (l.rail ? 2.5 : (l.width && l.width > 1 ? l.width : l.lanes ? l.lanes * 3.25 + 1 : 4) / 2)

function buildEdges(lines: NetLine[], step: number, lim: number): { edges: NetEdge[]; nodes: XY[] } {
  const nodes: XY[] = []
  const cell = new Map<string, number[]>()
  const nodeOf = (p: XY): number => {
    const cx = Math.floor(p[0])
    const cy = Math.floor(p[1])
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cy - 1; j <= cy + 1; j++) for (const k of cell.get(`${i},${j}`) ?? []) if (Math.hypot(nodes[k][0] - p[0], nodes[k][1] - p[1]) < 0.7) return k
    nodes.push(p)
    const key = `${cx},${cy}`
    const a = cell.get(key)
    if (a) a.push(nodes.length - 1)
    else cell.set(key, [nodes.length - 1])
    return nodes.length - 1
  }
  const edges: NetEdge[] = []
  lines.forEach((l, src) => {
    if (l.pts.length < 2 || !l.pts.some(([x, y]) => Math.abs(x) <= lim && Math.abs(y) <= lim)) return
    const pts = resample(l.pts, step)
    if (pts.length < 2) return
    // 범위 밖으로 멀리 나가는 점은 뺌 (이어진 안쪽 토막만)
    let run: XY[] = []
    const flush = () => {
      if (run.length >= 2) {
        // 철도와 도로는 교차점을 함께 쓰지 않음 (건널목이 아닌 한 서로 다른 높이)
        const a = l.rail ? -1 : nodeOf(run[0])
        const b = l.rail ? -1 : nodeOf(run[run.length - 1])
        edges.push({ pts: run, z: new Array<number>(run.length).fill(0), lv: new Array<number>(run.length).fill(-1), hw: halfWidth(l), lanes: l.lanes, rail: !!l.rail, a, b, src })
      }
      run = []
    }
    for (const p of pts) {
      if (Math.abs(p[0]) <= lim && Math.abs(p[1]) <= lim) run.push(p)
      else flush()
    }
    flush()
  })
  return { edges, nodes }
}

// ───────────────────────── 층 나누기 ─────────────────────────

/** 면 안의 길 토막: 길 e의 점 i0~i1이 면 안 */
interface Piece {
  e: number
  i0: number
  i1: number
}
/** 면 안에서 곧게 이어지는 토막들 (교차점에서 가장 곧은 짝끼리) */
interface Chain {
  /** 순서대로: 토막과 뒤집힘 */
  items: { p: number; rev: boolean }[]
  pts: XY[]
  /** 양 끝이 무엇인지: out = 면 밖으로 나감(at = 경계), node = 면 안 교차점, dead = 막힘 */
  ends: [ChainEnd, ChainEnd]
  len: number
  wet: number
  hw: number
}
type ChainEnd = { t: 'out' | 'node' | 'dead'; at: XY; node: number; cap: boolean }

function chainsIn(edges: NetEdge[], strict: ReturnType<typeof areaTest>, tol: number, use: (e: NetEdge) => boolean, water: NetInput['water'], lim: number): { pieces: Piece[]; chains: Chain[] } {
  // tol: 면 가장자리에서 이만큼 벗어난 길도 면 안으로 (갈래 사이 틈으로 살짝 나간 중심선이 끊기지 않게)
  const area = !tol
    ? strict
    : { box: strict.box, has: (x: number, y: number) => strict.has(x, y) || [0, 1, 2, 3, 4, 5, 6, 7].some((i) => strict.has(x + tol * Math.cos((i * Math.PI) / 4), y + tol * Math.sin((i * Math.PI) / 4))) }
  const [bx0, by0, bx1, by1] = area.box
  const pieces: Piece[] = []
  edges.forEach((e, k) => {
    if (!use(e)) return
    if (!e.pts.some(([x, y]) => x >= bx0 - 5 && x <= bx1 + 5 && y >= by0 - 5 && y <= by1 + 5)) return
    let i0 = -1
    for (let i = 0; i < e.pts.length; i++) {
      const on = area.has(e.pts[i][0], e.pts[i][1])
      if (on && i0 < 0) i0 = i
      if (i0 >= 0 && (!on || i === e.pts.length - 1)) {
        const i1 = on ? i : i - 1
        // 끝점 하나만 걸친 토막은 뺌 (면 끝에 닿은 옆길)
        if (i1 > i0 || (i0 > 0 && i1 < e.pts.length - 1)) pieces.push({ e: k, i0, i1 })
        i0 = -1
      }
    }
  })
  // 토막의 두 끝: 길의 끝점이면 교차점, 아니면 면 밖으로 나감
  type PE = { p: number; end: 0 | 1 }
  const at = (q: PE): XY => edges[pieces[q.p].e].pts[q.end ? pieces[q.p].i1 : pieces[q.p].i0]
  const nodeOf = (q: PE): number => {
    const pc = pieces[q.p]
    const e = edges[pc.e]
    if (q.end === 0 && pc.i0 === 0) return e.a
    if (q.end === 1 && pc.i1 === e.pts.length - 1) return e.b
    return -2
  }
  /** 끝에서 안쪽으로 약 8m 방향 */
  const inward = (q: PE): XY => {
    const pc = pieces[q.p]
    const e = edges[pc.e]
    const i = q.end ? pc.i1 : pc.i0
    const s = q.end ? -1 : 1
    let j = i
    let L = 0
    while (j + s >= 0 && j + s < e.pts.length && L < 8) {
      L += Math.hypot(e.pts[j + s][0] - e.pts[j][0], e.pts[j + s][1] - e.pts[j][1])
      j += s
    }
    return unit(e.pts[i], e.pts[j])
  }
  const byNode = new Map<number, PE[]>()
  pieces.forEach((_, p) =>
    ([0, 1] as const).forEach((end) => {
      const n = nodeOf({ p, end })
      if (n < 0) return
      const a = byNode.get(n)
      if (a) a.push({ p, end })
      else byNode.set(n, [{ p, end }])
    }),
  )
  // 교차점마다 곧은 짝 (방향 차 45° 안, 가장 곧은 것부터 — 폭이 비슷한 길끼리 먼저)
  const mate = new Map<string, PE>()
  const key = (q: PE) => `${q.p}_${q.end}`
  for (const list of byNode.values()) {
    const cand: { a: PE; b: PE; s: number }[] = []
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        if (list[i].p === list[j].p) continue
        const u = inward(list[i])
        const v = inward(list[j])
        const dot = -(u[0] * v[0] + u[1] * v[1])
        if (dot < 0.7) continue
        const wa = edges[pieces[list[i].p].e].hw
        const wb = edges[pieces[list[j].p].e].hw
        cand.push({ a: list[i], b: list[j], s: dot - 0.15 * Math.abs(Math.log(wa / wb)) })
      }
    cand.sort((p, q) => q.s - p.s)
    for (const c of cand) {
      if (mate.has(key(c.a)) || mate.has(key(c.b))) continue
      mate.set(key(c.a), c.b)
      mate.set(key(c.b), c.a)
    }
  }
  const chains: Chain[] = []
  const done = new Set<number>()
  for (let s = 0; s < pieces.length; s++) {
    if (done.has(s)) continue
    // 머리 찾기
    let head: PE = { p: s, end: 0 }
    const guard = new Set([s])
    for (;;) {
      const m = mate.get(key(head))
      if (!m || guard.has(m.p)) break
      guard.add(m.p)
      head = { p: m.p, end: m.end ? 0 : 1 }
    }
    const items: Chain['items'] = []
    const pts: XY[] = []
    let hw = 0
    let cur: PE | null = head
    let tail: PE = head
    while (cur && !done.has(cur.p)) {
      done.add(cur.p)
      const pc = pieces[cur.p]
      const e = edges[pc.e]
      const seq = e.pts.slice(pc.i0, pc.i1 + 1)
      if (cur.end) seq.reverse()
      items.push({ p: cur.p, rev: cur.end === 1 })
      for (const q of seq) if (!pts.length || Math.hypot(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]) > 0.05) pts.push(q)
      hw = Math.max(hw, e.hw)
      tail = { p: cur.p, end: cur.end ? 0 : 1 }
      cur = mate.get(key(tail)) ?? null
    }
    let len = 0
    let wet = 0
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
      len += d
      if (water((pts[i][0] + pts[i - 1][0]) / 2, (pts[i][1] + pts[i - 1][1]) / 2) !== null) wet += d
    }
    const endOf = (q: PE): ChainEnd => {
      const n = nodeOf(q)
      const p = at(q)
      const u = inward(q)
      // 계산 범위 끝에서 잘린 길: 면이 더 이어지므로 드나드는 끝으로 봄
      if (Math.max(Math.abs(p[0]), Math.abs(p[1])) > lim - 9) return { t: 'out', at: p, node: n, cap: true }
      // 면 밖으로 2.5m 나간 곳도 면 안이면 안쪽 교차점, 아니면 경계로 나가는 끝
      const outside = !area.has(p[0] - u[0] * (2.5 + tol), p[1] - u[1] * (2.5 + tol))
      if (n === -2 || outside) return { t: 'out', at: p, node: n, cap: isCap(strict, p, u) }
      return { t: (byNode.get(n)?.length ?? 0) > 1 ? 'node' : 'dead', at: p, node: n, cap: false }
    }
    chains.push({ items, pts, ends: [endOf(head), endOf(tail)], len, wet, hw })
  }
  return { pieces, chains }
}

/** 면의 끝(길이 방향)으로 드나드는지: 들어가는 쪽으로 뻗은 길이가 옆으로 뻗은 폭보다 긴지 */
function isCap(area: ReturnType<typeof areaTest>, p: XY, u: XY): boolean {
  const ray = (ox: number, oy: number, dx: number, dy: number, max: number) => {
    let miss = 0
    let last = 0
    for (let t = 1; t <= max; t++) {
      if (area.has(ox + dx * t, oy + dy * t)) {
        last = t
        miss = 0
      } else if (++miss > 2) break
    }
    return last
  }
  const F = ray(p[0], p[1], u[0], u[1], 80)
  const d = Math.min(6, F / 2)
  const qx = p[0] + u[0] * d
  const qy = p[1] + u[1] * d
  const side = ray(qx, qy, -u[1], u[0], 80) + ray(qx, qy, u[1], -u[0], 80)
  return F >= 0.9 * side || (F >= 60 && side < 45)
}

/** 면마다 위(속)를 지나는 길을 고른다 → 점마다 층 */
function assignLevels(edges: NetEdge[], decks: NetDeckIn[], water: NetInput['water'], lim: number): void {
  const waterOn = water
  // 다리를 먼저 (고가 끝이 다리에 붙는 곳) — 이미 다른 면을 지나는 길 점은 그대로
  const order = decks.map((_, i) => i).sort((a, b) => (decks[a].deck === 'bridge' ? 0 : 1) - (decks[b].deck === 'bridge' ? 0 : 1))
  for (const k of order) {
    const dk = decks[k]
    if (!dk.polys.length) continue
    const area = areaTest(dk.polys)
    const { pieces, chains } = chainsIn(edges, area, dk.deck === 'overpass' ? 2.2 : 0, (e) => e.rail === !!dk.rail, waterOn, lim)
    if (!chains.length) continue
    const carry = new Set<number>()
    if (dk.deck === 'bridge') {
      // 다리: 물을 건너는 길 · 가장 길게(넓게) 지나는 길, 그와 나란한 길
      let best = 0
      const score = (c: Chain) => c.wet * 3 + c.len + c.hw * 2
      chains.forEach((c, i) => {
        if (score(c) > score(chains[best])) best = i
      })
      const main = chains[best]
      const dir = unit(main.pts[0], main.pts[main.pts.length - 1])
      chains.forEach((c, i) => {
        const u = unit(c.pts[0], c.pts[c.pts.length - 1])
        const par = Math.abs(u[0] * dir[0] + u[1] * dir[1])
        if (i === best || (c.wet >= 6 && par > 0.8) || (par >= 0.94 && c.len >= 0.5 * main.len)) carry.add(i)
      })
    } else {
      // 고가·지하차도: 끝(길이 방향)으로 드나드는 길, 그리고 그 길들 사이를 잇는 램프. 옆에서 들어온 길은 땅
      const nodeOn = new Map<number, number[]>()
      chains.forEach((c, i) =>
        c.items.forEach(({ p }) => {
          const pc = pieces[p]
          const e = edges[pc.e]
          for (const n of [pc.i0 === 0 ? e.a : -1, pc.i1 === e.pts.length - 1 ? e.b : -1]) if (n >= 0) nodeOn.set(n, [...(nodeOn.get(n) ?? []), i])
        }),
      )
      const side = chains.map((c) => c.ends.some((e) => e.t === 'out' && !e.cap))
      const joins = (e: ChainEnd, i: number, set: (j: number) => boolean) => e.t === 'node' && (nodeOn.get(e.node) ?? []).some((j) => j !== i && set(j))
      chains.forEach((c, i) => {
        if (!side[i] && c.ends.every((e) => e.cap)) carry.add(i)
      })
      for (let pass = 0; pass < 6; pass++) {
        const n0 = carry.size
        chains.forEach((c, i) => {
          if (carry.has(i) || side[i]) return
          const caps = c.ends.filter((e) => e.cap).length
          const on = c.ends.filter((e) => joins(e, i, (j) => carry.has(j))).length
          const low = c.ends.some((e) => joins(e, i, (j) => side[j]))
          if (caps + on >= 2 && (caps > 0 || !low)) carry.add(i)
          // 끝에서 들어와 면 안에서 막히거나 땅 길에 닿는 긴 길 (연결이 끊긴 자료)
          else if (pass > 1 && caps === 1 && c.len > 40 && !carry.size) carry.add(i)
        })
        if (carry.size === n0 && pass > 1) break
      }
    }
    for (const i of carry)
      for (const { p } of chains[i].items) {
        const pc = pieces[p]
        const e = edges[pc.e]
        for (let q = pc.i0; q <= pc.i1; q++) if (e.lv[q] < 0) e.lv[q] = k
      }
  }
}

// ───────────────────────── 높이 풀기 ─────────────────────────

/** 대칭 양정부호 희소 방정식: 구조를 한 번 정리해 두고(가장 이웃이 적은 것부터 소거) 값만 바꿔 여러 번 풂 */
class Sparse {
  private order: Int32Array
  /** 소거 순서로 열마다: 아래쪽 행 번호들 */
  private col: Int32Array[]
  private upd: Int32Array[]
  private pos: Map<number, number>[]
  private n: number
  diag: Float64Array
  off: Float64Array[]
  constructor(n: number, pairs: [number, number][]) {
    this.n = n
    const adj: Set<number>[] = Array.from({ length: n }, () => new Set<number>())
    for (const [a, b] of pairs)
      if (a !== b) {
        adj[a].add(b)
        adj[b].add(a)
      }
    const buckets: number[][] = []
    const put = (i: number) => (buckets[adj[i].size] ??= []).push(i)
    for (let i = 0; i < n; i++) put(i)
    const gone = new Uint8Array(n)
    this.order = new Int32Array(n)
    const cols: number[][] = []
    let d = 0
    for (let k = 0; k < n; k++) {
      d = Math.max(0, d - 1)
      let v = -1
      for (;;) {
        const b = buckets[d]
        if (!b || !b.length) {
          d++
          continue
        }
        const c = b.pop()!
        if (!gone[c] && adj[c].size === d) {
          v = c
          break
        }
      }
      gone[v] = 1
      this.order[k] = v
      const nb = [...adj[v]]
      cols.push(nb)
      for (const a of nb) adj[a].delete(v)
      for (let i = 0; i < nb.length; i++)
        for (let j = i + 1; j < nb.length; j++) {
          adj[nb[i]].add(nb[j])
          adj[nb[j]].add(nb[i])
        }
      for (const a of nb) put(a)
      adj[v].clear()
    }
    const rank = new Int32Array(n)
    for (let k = 0; k < n; k++) rank[this.order[k]] = k
    this.col = cols.map((c) => Int32Array.from(c.map((v) => rank[v]).sort((a, b) => a - b)))
    this.pos = this.col.map((c) => new Map(Array.from(c, (r, i) => [r, i] as [number, number])))
    this.upd = this.col.map((c) => {
      const u = new Int32Array((c.length * (c.length - 1)) / 2)
      let t = 0
      for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) u[t++] = this.pos[c[i]].get(c[j])!
      return u
    })
    this.rank = rank
    this.diag = new Float64Array(n)
    this.off = this.col.map((c) => new Float64Array(c.length))
  }
  private rank: Int32Array
  clear() {
    this.diag.fill(0)
    for (const o of this.off) o.fill(0)
  }
  add(a: number, b: number, v: number) {
    let i = this.rank[a]
    let j = this.rank[b]
    if (i === j) {
      this.diag[i] += v
      return
    }
    if (i > j) [i, j] = [j, i]
    this.off[i][this.pos[i].get(j)!] += v
  }
  /** (값은 덮어씀) */
  solve(rhs: Float64Array): Float64Array {
    const { n, diag, off, col, upd, order } = this
    const y = new Float64Array(n)
    for (let k = 0; k < n; k++) y[k] = rhs[order[k]]
    for (let k = 0; k < n; k++) {
      const dk = diag[k]
      const c = col[k]
      const o = off[k]
      const u = upd[k]
      let t = 0
      for (let i = 0; i < c.length; i++) {
        const l = o[i] / dk
        diag[c[i]] -= l * o[i]
        const oi = off[c[i]]
        for (let j = i + 1; j < c.length; j++) oi[u[t++]] -= l * o[j]
        y[c[i]] -= l * y[k]
      }
    }
    for (let k = n - 1; k >= 0; k--) {
      let s = y[k]
      const c = col[k]
      for (let i = 0; i < c.length; i++) s -= off[k][i] * y[c[i]]
      y[k] = s / diag[k]
    }
    const x = new Float64Array(n)
    for (let k = 0; k < n; k++) x[order[k]] = y[k]
    return x
  }
}

export function buildRoadNet(inp: NetInput): RoadNet {
  const step = inp.step ?? 4
  const lim = inp.half + 60
  const { edges, nodes } = buildEdges(inp.lines, step, lim)
  assignLevels(edges, inp.decks, inp.water, lim)
  const areas = inp.decks.map((d) => (d.polys.length ? areaTest(d.polys) : null))

  // ── 변수: 점마다 하나, 교차점은 함께 — 면 안쪽(2m 넘게) 교차점은 층마다 따로
  let nv = 0
  const nodeVar = new Map<string, number>()
  const deepIn = (k: number, p: XY) => {
    const a = areas[k]
    return !!a && [0, 1, 2, 3, 4, 5, 6, 7].every((i) => a.has(p[0] + 2 * Math.cos((i * Math.PI) / 4), p[1] + 2 * Math.sin((i * Math.PI) / 4)))
  }
  const vars = edges.map((e) =>
    e.pts.map((_, i) => {
      const nd = i === 0 ? e.a : i === e.pts.length - 1 ? e.b : -1
      if (nd < 0) return nv++
      const lv = e.lv[i]
      const key = lv >= 0 && deepIn(lv, nodes[nd]) ? `${nd}_${lv}` : `${nd}`
      let v = nodeVar.get(key)
      if (v === undefined) {
        v = nv++
        nodeVar.set(key, v)
      }
      return v
    }),
  )

  // ── 자료: 땅(폭 방향 다섯 점의 가운뎃값) · 정밀도로지도 노면
  const target = new Float64Array(nv)
  const wt = new Float64Array(nv)
  const isHd = new Uint8Array(nv)
  const put = (v: number, z: number, w: number) => {
    target[v] = (target[v] * wt[v] + z * w) / (wt[v] + w)
    wt[v] += w
  }
  const seg = (e: NetEdge, i: number) => {
    const p = e.pts[i]
    const a = i > 0 ? Math.hypot(p[0] - e.pts[i - 1][0], p[1] - e.pts[i - 1][1]) : 0
    const b = i + 1 < e.pts.length ? Math.hypot(p[0] - e.pts[i + 1][0], p[1] - e.pts[i + 1][1]) : 0
    return (a + b) / 2
  }
  const dirAt = (e: NetEdge, i: number) => unit(e.pts[Math.max(0, i - 1)], e.pts[Math.min(e.pts.length - 1, i + 1)])
  edges.forEach((e, k) =>
    e.pts.forEach((p, i) => {
      if (e.lv[i] >= 0 || inp.water(p[0], p[1]) !== null) return
      const u = dirAt(e, i)
      const zs: number[] = []
      for (const t of [-0.7, -0.35, 0, 0.35, 0.7]) {
        const z = inp.ground(p[0] - u[1] * e.hw * t, p[1] + u[0] * e.hw * t)
        if (z !== null) zs.push(z)
      }
      if (!zs.length) return
      zs.sort((a, b) => a - b)
      put(vars[k][i], zs[zs.length >> 1], Math.max(0.5, seg(e, i)))
    }),
  )
  // 정밀도로지도: 가까운 길(반폭 + 2m 안)의 가까운 점에 — 위 층 점은 상판 길에만, 한 층뿐인 점은 면 안이면 상판 길 먼저
  const near = new Map<string, { k: number; i: number }[]>()
  const G = 12
  edges.forEach((e, k) =>
    e.pts.forEach((p, i) => {
      if (e.rail) return
      const key = `${Math.floor(p[0] / G)},${Math.floor(p[1] / G)}`
      const a = near.get(key)
      if (a) a.push({ k, i })
      else near.set(key, [{ k, i }])
    }),
  )
  const pick = (x: number, y: number, ok: (lv: number) => boolean) => {
    let best: { k: number; i: number } | null = null
    let bd = Infinity
    const cx = Math.floor(x / G)
    const cy = Math.floor(y / G)
    for (let i = cx - 2; i <= cx + 2; i++)
      for (let j = cy - 2; j <= cy + 2; j++)
        for (const q of near.get(`${i},${j}`) ?? []) {
          const e = edges[q.k]
          if (!ok(e.lv[q.i])) continue
          const d = Math.hypot(e.pts[q.i][0] - x, e.pts[q.i][1] - y)
          // 폭으로 나눈 거리 — 넓은 길의 바깥 차로가 옆 골목에 붙지 않게
          if (d > e.hw + 3) continue
          const s = d / (e.hw + 1)
          if (s < bd) {
            bd = s
            best = q
          }
        }
    return best
  }
  const hdOf = new Map<number, number[]>()
  const addHd = (x: number, y: number, z: number, ok: (lv: number) => boolean) => {
    const q = pick(x, y, ok)
    if (!q) return
    const v = vars[q.k][q.i]
    const a = hdOf.get(v)
    if (a) a.push(z)
    else hdOf.set(v, [z])
  }
  for (const p of inp.hdUp ?? []) addHd(p.x, p.y, p.z, (lv) => lv >= 0 && inp.decks[lv].deck !== 'underpass')
  const upCells = new Set((inp.hdUp ?? []).map((p) => `${Math.round(p.x / 5)},${Math.round(p.y / 5)}`))
  for (const p of inp.hd ?? []) {
    const twin = upCells.has(`${Math.round(p.x / 5)},${Math.round(p.y / 5)}`)
    const over = areas.findIndex((a, k) => !!a && inp.decks[k].deck !== 'underpass' && a.has(p.x, p.y))
    const under = areas.findIndex((a, k) => !!a && inp.decks[k].deck === 'underpass' && a.has(p.x, p.y))
    if (under >= 0) {
      // 지하차도 면 안: 땅보다 1.5m 넘게 낮으면 지하 길, 땅과 비슷하면 위를 지나는 길
      const g = inp.ground(p.x, p.y)
      if (g !== null && g - p.z > 1.5) addHd(p.x, p.y, p.z, (lv) => lv === under)
      else if (g !== null && Math.abs(g - p.z) < 0.8) addHd(p.x, p.y, p.z, (lv) => lv < 0)
    } else if (twin) addHd(p.x, p.y, p.z, (lv) => lv < 0)
    else if (over >= 0) {
      // 상판 면 안의 한 층뿐인 점: 상판 길이 가까우면 상판, 땅보다 1.5m 넘게 높지 않으면 밑 길일 수도 — 땅에서 뜬 만큼으로 가름
      const g = inp.ground(p.x, p.y)
      const low = pick(p.x, p.y, (lv) => lv < 0)
      const hi = pick(p.x, p.y, (lv) => lv === over)
      if (hi && (!low || inp.decks[over].deck === 'bridge' || (g !== null && p.z - g > 1.5))) addHd(p.x, p.y, p.z, (lv) => lv === over)
      else addHd(p.x, p.y, p.z, (lv) => lv < 0)
    } else addHd(p.x, p.y, p.z, (lv) => lv < 0)
  }
  for (const [v, zs] of hdOf) {
    zs.sort((a, b) => a - b)
    // 실측이 있으면 땅 자료는 쓰지 않음
    target[v] = zs[zs.length >> 1]
    wt[v] = 25 * step
    isHd[v] = 1
  }

  // ── 매끈함: 길을 따라 세 점의 꺾임, 교차점에서는 곧게 이어지는 길끼리
  const trip: { v: [number, number, number]; h1: number; h2: number; lam: number }[] = []
  const lenOf = (a: XY, b: XY) => Math.max(0.3, Math.hypot(a[0] - b[0], a[1] - b[1]))
  /** 매끈하게 고르는 길이(m): 선로 45 · 넓은 길 24 · 골목 13 · 상판 40 */
  const soft = (e: NetEdge, i: number) => (e.rail ? 45 : e.lv[i] >= 0 ? 40 : e.hw >= 7 ? 24 : e.hw >= 3.5 ? 17 : 13)
  edges.forEach((e, k) => {
    for (let i = 1; i + 1 < e.pts.length; i++) trip.push({ v: [vars[k][i - 1], vars[k][i], vars[k][i + 1]], h1: lenOf(e.pts[i - 1], e.pts[i]), h2: lenOf(e.pts[i], e.pts[i + 1]), lam: soft(e, i) ** 4 })
  })
  const ends = new Map<number, { k: number; end: 0 | 1 }[]>()
  edges.forEach((e, k) =>
    ([0, 1] as const).forEach((end) => {
      const v = vars[k][end ? e.pts.length - 1 : 0]
      const a = ends.get(v)
      if (a) a.push({ k, end })
      else ends.set(v, [{ k, end }])
    }),
  )
  const step1 = (k: number, end: 0 | 1) => {
    const e = edges[k]
    const i = end ? e.pts.length - 1 : 0
    const j = end ? i - 1 : 1
    return { v: vars[k][j], u: unit(e.pts[i], e.pts[Math.min(e.pts.length - 1, Math.max(0, end ? i - 2 : 2))]), h: lenOf(e.pts[i], e.pts[j]), lam: soft(e, i) ** 4 }
  }
  for (const [v, list] of ends) {
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = step1(list[i].k, list[i].end)
        const b = step1(list[j].k, list[j].end)
        const dot = -(a.u[0] * b.u[0] + a.u[1] * b.u[1])
        if (dot < 0.82 || a.v === b.v) continue
        trip.push({ v: [a.v, v, b.v], h1: a.h, h2: b.h, lam: Math.min(a.lam, b.lam) })
      }
  }

  // ── 위아래로 지나는 곳
  const crossings: Crossing[] = []
  type Cx = Crossing & { carryE: number; ci: number; ct: number; ei: number; et: number }
  const cxs: Cx[] = []
  {
    const cells = new Map<string, { k: number; i: number }[]>()
    const S = 20
    edges.forEach((e, k) => {
      for (let i = 0; i + 1 < e.pts.length; i++) {
        const c0 = Math.floor(Math.min(e.pts[i][0], e.pts[i + 1][0]) / S)
        const c1 = Math.floor(Math.max(e.pts[i][0], e.pts[i + 1][0]) / S)
        const r0 = Math.floor(Math.min(e.pts[i][1], e.pts[i + 1][1]) / S)
        const r1 = Math.floor(Math.max(e.pts[i][1], e.pts[i + 1][1]) / S)
        for (let c = c0; c <= c1; c++)
          for (let r = r0; r <= r1; r++) {
            const a = cells.get(`${c},${r}`)
            if (a) a.push({ k, i })
            else cells.set(`${c},${r}`, [{ k, i }])
          }
      }
    })
    edges.forEach((e, k) => {
      for (let i = 0; i + 1 < e.pts.length; i++) {
        const lv = Math.max(e.lv[i], e.lv[i + 1])
        if (lv < 0) continue
        const seen = new Set<string>()
        for (let c = Math.floor(Math.min(e.pts[i][0], e.pts[i + 1][0]) / S); c <= Math.floor(Math.max(e.pts[i][0], e.pts[i + 1][0]) / S); c++)
          for (let r = Math.floor(Math.min(e.pts[i][1], e.pts[i + 1][1]) / S); r <= Math.floor(Math.max(e.pts[i][1], e.pts[i + 1][1]) / S); r++)
            for (const q of cells.get(`${c},${r}`) ?? []) {
              if (q.k === k || seen.has(`${q.k}_${q.i}`)) continue
              seen.add(`${q.k}_${q.i}`)
              const o = edges[q.k]
              if (o.lv[q.i] === lv || o.lv[q.i + 1] === lv) continue
              const h = segHit(e.pts[i], e.pts[i + 1], o.pts[q.i], o.pts[q.i + 1])
              if (!h) continue
              // 끝점을 함께 쓰는 길(이어지는 길)은 겹침이 아님
              if ([vars[k][i], vars[k][i + 1]].some((v) => v === vars[q.k][q.i] || v === vars[q.k][q.i + 1])) continue
              const x: XY = [e.pts[i][0] + (e.pts[i + 1][0] - e.pts[i][0]) * h[0], e.pts[i][1] + (e.pts[i + 1][1] - e.pts[i][1]) * h[0]]
              cxs.push({ deck: lv, edge: q.k, at: x, rail: o.rail, dir: unit(o.pts[q.i], o.pts[q.i + 1]), hw: o.hw, carryE: k, ci: i, ct: h[0], ei: q.i, et: h[1] })
            }
      }
    })
    for (const c of cxs) crossings.push({ deck: c.deck, edge: c.edge, at: c.at, rail: c.rail, dir: c.dir, hw: c.hw })
  }

  // ── 상판·지하 길의 바탕 목표: 끝에서 오르막 한도로 올라(내려) 밑 높이까지 — 아주 약하게(위아래로 지나는 길이 없는 구간이 처지지 않게)
  const capDist = new Float64Array(nv).fill(Infinity)
  {
    // 층 길을 따라 끝(땅 길과 이어지는 점)에서 잰 거리
    const adj = new Map<number, { v: number; h: number }[]>()
    const link = (a: number, b: number, h: number) => {
      ;(adj.get(a) ?? adj.set(a, []).get(a)!).push({ v: b, h })
      ;(adj.get(b) ?? adj.set(b, []).get(b)!).push({ v: a, h })
    }
    const ground = new Set<number>()
    edges.forEach((e, k) => {
      for (let i = 0; i < e.pts.length; i++) {
        if (e.lv[i] < 0) ground.add(vars[k][i])
        if (i && (e.lv[i] >= 0 || e.lv[i - 1] >= 0)) link(vars[k][i - 1], vars[k][i], lenOf(e.pts[i - 1], e.pts[i]))
      }
    })
    const q: { v: number; d: number }[] = []
    for (const v of adj.keys())
      if (ground.has(v)) {
        capDist[v] = 0
        q.push({ v, d: 0 })
      }
    // 짧은 그래프라 단순한 완화로 충분
    for (let head = 0; head < q.length; head++) {
      const { v, d } = q[head]
      if (d > capDist[v]) continue
      for (const n of adj.get(v) ?? [])
        if (d + n.h < capDist[n.v] - 1e-9) {
          capDist[n.v] = d + n.h
          q.push({ v: n.v, d: d + n.h })
        }
    }
  }
  const hintW = new Float64Array(nv)
  const hintZ = new Float64Array(nv)
  edges.forEach((e, k) =>
    e.pts.forEach((p, i) => {
      const lv = e.lv[i]
      if (lv < 0 || e.rail) return
      const dk = inp.decks[lv]
      const g = inp.ground(p[0], p[1])
      if (g === null || dk.deck === 'bridge') return
      const rise = Math.min(dk.clear + dk.thick, Math.max(0, capDist[vars[k][i]] - 10) * inp.grade * 0.9)
      hintZ[vars[k][i]] = dk.deck === 'overpass' ? g + rise : g - rise
      hintW[vars[k][i]] = 0.02 * step
    }),
  )

  // ── 풀기: 자료 무게를 어긋난 만큼 줄이고(튀는 땅 자료), 오르막 한도·밑 높이를 어긴 곳만 벌점 → 되풀이
  const segs: { a: number; b: number; h: number; g: number }[] = []
  edges.forEach((e, k) => {
    for (let i = 1; i < e.pts.length; i++) {
      const lv = Math.max(e.lv[i], e.lv[i - 1])
      const g = e.rail ? 0.03 : lv >= 0 && inp.decks[lv].deck !== 'bridge' ? inp.grade : lv >= 0 ? Math.max(0.05, inp.grade) : e.hw >= 7 ? 0.09 : e.hw >= 4 ? 0.13 : 0.2
      segs.push({ a: vars[k][i - 1], b: vars[k][i], h: lenOf(e.pts[i - 1], e.pts[i]), g })
    }
  })
  const pairs: [number, number][] = []
  for (const t of trip) pairs.push([t.v[0], t.v[1]], [t.v[1], t.v[2]], [t.v[0], t.v[2]])
  for (const s of segs) pairs.push([s.a, s.b])
  const M = new Sparse(nv, pairs)
  let z: Float64Array = Float64Array.from(target)
  // 자료가 하나도 없는 점은 이웃에서 — 아주 약한 바탕(가까운 땅)
  const base = new Float64Array(nv)
  edges.forEach((e, k) => e.pts.forEach((p, i) => (base[vars[k][i]] = inp.ground(p[0], p[1]) ?? 0)))
  const limits = new Map<number, { z: number; w: number }>()
  const passes = nv > 60000 ? 5 : 9
  for (let pass = 0; pass < passes; pass++) {
    M.clear()
    const rhs = new Float64Array(nv)
    const data = (v: number, t: number, w: number) => {
      M.add(v, v, w)
      rhs[v] += w * t
    }
    for (let v = 0; v < nv; v++) {
      data(v, base[v], 1e-5)
      if (hintW[v]) data(v, hintZ[v], hintW[v])
      if (!wt[v]) continue
      const r = pass ? Math.abs(z[v] - target[v]) : 0
      const lim2 = isHd[v] ? 0.3 : 0.5
      data(v, target[v], r > lim2 ? (wt[v] * lim2) / r : wt[v])
    }
    for (const [v, l] of limits) data(v, l.z, l.w)
    for (const t of trip) {
      const { h1, h2 } = t
      const k = 2 / (h1 + h2)
      const c = [k / h1, -k / h1 - k / h2, k / h2]
      const w = (t.lam * (h1 + h2)) / 2
      for (let i = 0; i < 3; i++) for (let j = i; j < 3; j++) M.add(t.v[i], t.v[j], w * c[i] * c[j] * (i !== j && t.v[i] === t.v[j] ? 2 : 1))
    }
    for (const s of segs) {
      // 아주 약한 이어짐 + 오르막 한도를 넘은 곳은 한도 쪽으로
      let w = 1e-4 / s.h
      let dz = 0
      if (pass) {
        const g = (z[s.b] - z[s.a]) / s.h
        if (Math.abs(g) > s.g) {
          const over = 4000 / s.h
          dz = (over * Math.sign(g) * s.g * s.h) / (w + over)
          w += over
        }
      }
      if (s.a === s.b) continue
      M.add(s.a, s.a, w)
      M.add(s.b, s.b, w)
      M.add(s.a, s.b, -w)
      rhs[s.b] += w * dz
      rhs[s.a] -= w * dz
    }
    z = M.solve(rhs)
    // 위아래로 지나는 곳: 고가는 올리고, 지하차도는 내리고, 다리 밑 길은 길을 내림 (실측이 있는 점은 그대로)
    const want = (v: number, t: number, up: boolean) => {
      if (isHd[v]) return
      const gap = up ? t - z[v] : z[v] - t
      const old = limits.get(v)
      if (gap > 0.02 || (old && gap > -0.02)) limits.set(v, { z: up ? Math.max(t, old?.z ?? -Infinity) : Math.min(t, old?.z ?? Infinity), w: 4000 })
      // 저절로 넉넉해졌으면 풂 (조건이 반대로 당기지 않게)
      else if (old && gap < -0.05) limits.delete(v)
    }
    for (const c of cxs) {
      const dk = inp.decks[c.deck]
      const cv = vars[c.carryE]
      const ov = vars[c.edge]
      const zc = z[cv[c.ci]] * (1 - c.ct) + z[cv[c.ci + 1]] * c.ct
      const zo = z[ov[c.ei]] * (1 - c.et) + z[ov[c.ei + 1]] * c.et
      const olv = Math.max(edges[c.edge].lv[c.ei], edges[c.edge].lv[c.ei + 1])
      if (olv >= 0 && inp.decks[olv].deck !== 'bridge' && dk.deck === 'bridge') continue
      if (dk.deck === 'underpass') {
        const t = zo - (c.rail ? dk.thick + CLEAR_ROAD : dk.thick + Math.max(dk.clear, CLEAR_ROAD - 0.2))
        for (const i of [c.ci, c.ci + 1]) want(cv[i], t, false)
      } else if (dk.deck === 'overpass' || c.rail) {
        const t = zo + dk.thick + (c.rail ? CLEAR_RAIL : Math.max(CLEAR_ROAD, dk.clear - 0.3))
        for (const i of [c.ci, c.ci + 1]) want(cv[i], t, true)
      } else {
        const t = zc - dk.thick - (c.hw < 2.5 ? CLEAR_PATH : CLEAR_LOW)
        for (const i of [c.ei, c.ei + 1]) want(ov[i], t, false)
      }
    }
    // 물 위: 상판 밑이 물에서 waterClear 뜨게
    edges.forEach((e, k) =>
      e.pts.forEach((p, i) => {
        if (e.lv[i] < 0) return
        const dk = inp.decks[e.lv[i]]
        if (dk.deck === 'underpass') return
        const w = inp.water(p[0], p[1])
        if (w !== null) want(vars[k][i], w + inp.waterClear + dk.thick, true)
      }),
    )
  }
  edges.forEach((e, k) => e.pts.forEach((_, i) => (e.z[i] = z[vars[k][i]])))

  // ── 면마다 지나는 길 토막 + 끝
  const carry: CarryLine[][] = inp.decks.map(() => [])
  const caps: RoadNet['caps'] = inp.decks.map(() => [])
  for (const e of edges) {
    let i0 = -1
    for (let i = 0; i <= e.pts.length; i++) {
      const lv = i < e.pts.length ? e.lv[i] : -1
      if (i0 >= 0 && lv !== e.lv[i0]) {
        const k = e.lv[i0]
        // 면 밖 한 점까지 (끝 높이가 이어지게)
        const a = Math.max(0, i0 - 1)
        const b = Math.min(e.pts.length - 1, i)
        carry[k].push({ pts: e.pts.slice(a, b + 1), z: e.z.slice(a, b + 1), hw: e.hw })
        i0 = -1
      }
      if (i0 < 0 && lv >= 0) i0 = i
    }
  }
  // 끝: 층 길이 땅 길로 바뀌는 곳 — 같은 길 안에서, 또는 함께 쓰는 교차점에서
  const varLv = new Map<number, Set<number>>()
  edges.forEach((e, k) =>
    e.pts.forEach((_, i) => {
      const s = varLv.get(vars[k][i]) ?? varLv.set(vars[k][i], new Set()).get(vars[k][i])!
      s.add(e.lv[i])
    }),
  )
  edges.forEach((e, k) => {
    for (let i = 0; i < e.pts.length; i++) {
      const lv = e.lv[i]
      if (lv < 0) continue
      for (const s of [-1, 1]) {
        const j = i + s
        const inside = j >= 0 && j < e.pts.length
        if (inside ? e.lv[j] >= 0 : !(varLv.get(vars[k][i])?.has(-1) ?? false)) continue
        const back = Math.min(e.pts.length - 1, Math.max(0, i - 2 * s))
        const out = back === i ? unit(e.pts[i], e.pts[inside ? j : i]) : unit(e.pts[back], e.pts[i])
        // 면 경계까지 (0.25m씩)
        const a = areas[lv]!
        let at: XY = e.pts[i]
        for (let t = 0; t < step + 3; t += 0.25) {
          const q: XY = [e.pts[i][0] + out[0] * t, e.pts[i][1] + out[1] * t]
          if (!a.has(q[0], q[1])) break
          at = q
        }
        caps[lv].push({ at, out, hw: e.hw })
      }
    }
  })
  return { edges, carry, caps, crossings, stats: { edges: edges.length, samples: nv, hd: hdOf.size } }
}

// ───────────────────────── 길 높이 재기 ─────────────────────────

/** 길 토막들의 높이를 이 자리에서: 토막마다 가장 가까운 곳의 높이를 거리로 섞음 (한 줄이면 폭 방향으로 평평) */
export function lineHeight(lines: { pts: XY[]; z: number[] }[]): (x: number, y: number) => number {
  // 선분 표 (빠르게)
  const L = lines.filter((l) => l.pts.length >= 2)
  return (x, y) => {
    let sw = 0
    let sz = 0
    for (const l of L) {
      let bd = Infinity
      let bz = 0
      for (let i = 0; i + 1 < l.pts.length; i++) {
        const [ax, ay] = l.pts[i]
        const dx = l.pts[i + 1][0] - ax
        const dy = l.pts[i + 1][1] - ay
        const L2 = dx * dx + dy * dy
        let t = L2 ? ((x - ax) * dx + (y - ay) * dy) / L2 : 0
        t = t < 0 ? 0 : t > 1 ? 1 : t
        const d = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2
        if (d < bd) {
          bd = d
          bz = l.z[i] + (l.z[i + 1] - l.z[i]) * t
        }
      }
      const w = 1 / (bd + 0.5) ** 2
      sw += w
      sz += w * bz
    }
    return sw ? sz / sw : 0
  }
}

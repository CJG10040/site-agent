// 손그림 느낌 (종합 다이어그램 2판 12-E, 2026-12-12): 기호의 선만 살짝 흔들고 끝을 조금 겹치게 한다.
// 사용자 결정: 손그림은 기호 선만(바탕 지도와 글씨는 반듯하게) · 정도는 '살짝, 연필 스케치'.
// 같은 그림이면 늘 같은 모양이 되도록 난수 씨앗을 기호 id(와 요소 차례)로 고정한다 —
// 편집 화면·SVG·PNG·리포트·보드·패널 모드가 모두 같은 함수에 같은 입력을 넣으므로 같은 선이 나온다.
// 새 패키지(roughjs 등)는 들이지 않음: SVG 조각의 도형 요소(path·polygon·polyline·line·circle·ellipse·rect)를
// 점 목록으로 펴서 흔든 뒤 <path>로 바꿔 쓰고, 글자(<text>)와 편집 화면 전용 요소(data-ui)는 그대로 둔다.

type P = [number, number]
interface Sub {
  pts: P[]
  closed: boolean
}

// ───────────────────────── 고정 난수 ─────────────────────────

/** 문자열 → 32비트 씨앗 (FNV-1a) */
export function hashSeed(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** 씨앗이 같으면 늘 같은 수열 (mulberry32) */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ───────────────────────── SVG 경로 → 점 ─────────────────────────

const NUM = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi

function arcPoints(p0: P, rx: number, ry: number, phiDeg: number, large: boolean, sweep: boolean, p1: P): P[] {
  // SVG 호(끝점 표기) → 중심 표기 (W3C SVG 부록 F.6)
  if (rx === 0 || ry === 0 || (p0[0] === p1[0] && p0[1] === p1[1])) return [p1]
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const phi = (phiDeg * Math.PI) / 180
  const cs = Math.cos(phi)
  const sn = Math.sin(phi)
  const dx = (p0[0] - p1[0]) / 2
  const dy = (p0[1] - p1[1]) / 2
  const x1 = cs * dx + sn * dy
  const y1 = -sn * dx + cs * dy
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
  if (lam > 1) {
    rx *= Math.sqrt(lam)
    ry *= Math.sqrt(lam)
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (den || 1)))
  const cx1 = (k * rx * y1) / ry
  const cy1 = (-k * ry * x1) / rx
  const cx = cs * cx1 - sn * cy1 + (p0[0] + p1[0]) / 2
  const cy = sn * cx1 + cs * cy1 + (p0[1] + p1[1]) / 2
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    return a
  }
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
  if (!sweep && dt > 0) dt -= 2 * Math.PI
  if (sweep && dt < 0) dt += 2 * Math.PI
  const n = Math.max(2, Math.ceil((Math.abs(dt) * Math.max(rx, ry)) / 6))
  const out: P[] = []
  for (let i = 1; i <= n; i++) {
    const t = t1 + (dt * i) / n
    const ex = rx * Math.cos(t)
    const ey = ry * Math.sin(t)
    out.push([cs * ex - sn * ey + cx, sn * ex + cs * ey + cy])
  }
  out[out.length - 1] = p1
  return out
}

function bezier(p0: P, c1: P, c2: P, p1: P): P[] {
  const L = Math.hypot(c1[0] - p0[0], c1[1] - p0[1]) + Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) + Math.hypot(p1[0] - c2[0], p1[1] - c2[1])
  const n = Math.max(2, Math.ceil(L / 6))
  const out: P[] = []
  for (let i = 1; i <= n; i++) {
    const t = i / n
    const u = 1 - t
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p1[0],
      u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p1[1],
    ])
  }
  return out
}

/** path d → 하위 경로(점 목록) */
export function pathToSubs(d: string): Sub[] {
  const subs: Sub[] = []
  const toks = d.match(/[a-df-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []
  let i = 0
  let cmd = ''
  let cur: P = [0, 0]
  let start: P = [0, 0]
  let lastC: P | null = null
  let lastQ: P | null = null
  let sub: Sub | null = null
  const num = () => Number(toks[i++])
  const isNum = () => i < toks.length && !/^[a-z]$/i.test(toks[i])
  const begin = (p: P) => {
    sub = { pts: [p], closed: false }
    subs.push(sub)
  }
  const push = (pts: P[]) => {
    if (!sub) begin(cur)
    sub!.pts.push(...pts)
  }
  while (i < toks.length) {
    if (/^[a-z]$/i.test(toks[i])) cmd = toks[i++]
    else if (!cmd) {
      i++
      continue
    }
    const rel = cmd === cmd.toLowerCase()
    const C = cmd.toUpperCase()
    const ox = rel ? cur[0] : 0
    const oy = rel ? cur[1] : 0
    if (C === 'Z') {
      if (sub) (sub as Sub).closed = true
      cur = start
      sub = null
      lastC = lastQ = null
      continue
    }
    if (!isNum()) continue
    if (C === 'M') {
      cur = [ox + num(), oy + num()]
      start = cur
      begin(cur)
      cmd = rel ? 'l' : 'L'
      lastC = lastQ = null
    } else if (C === 'L') {
      cur = [ox + num(), oy + num()]
      push([cur])
      lastC = lastQ = null
    } else if (C === 'H') {
      cur = [ox + num(), cur[1]]
      push([cur])
      lastC = lastQ = null
    } else if (C === 'V') {
      cur = [cur[0], oy + num()]
      push([cur])
      lastC = lastQ = null
    } else if (C === 'C') {
      const c1: P = [ox + num(), oy + num()]
      const c2: P = [ox + num(), oy + num()]
      const p: P = [ox + num(), oy + num()]
      push(bezier(cur, c1, c2, p))
      lastC = c2
      lastQ = null
      cur = p
    } else if (C === 'S') {
      const c1: P = lastC ? [2 * cur[0] - lastC[0], 2 * cur[1] - lastC[1]] : cur
      const c2: P = [ox + num(), oy + num()]
      const p: P = [ox + num(), oy + num()]
      push(bezier(cur, c1, c2, p))
      lastC = c2
      lastQ = null
      cur = p
    } else if (C === 'Q' || C === 'T') {
      const q: P = C === 'Q' ? [ox + num(), oy + num()] : lastQ ? [2 * cur[0] - lastQ[0], 2 * cur[1] - lastQ[1]] : cur
      const p: P = [ox + num(), oy + num()]
      const c1: P = [cur[0] + (2 / 3) * (q[0] - cur[0]), cur[1] + (2 / 3) * (q[1] - cur[1])]
      const c2: P = [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])]
      push(bezier(cur, c1, c2, p))
      lastQ = q
      lastC = null
      cur = p
    } else if (C === 'A') {
      const rx = num()
      const ry = num()
      const rot = num()
      const large = num() !== 0
      const sweep = num() !== 0
      const p: P = [ox + num(), oy + num()]
      push(arcPoints(cur, rx, ry, rot, large, sweep, p))
      lastC = lastQ = null
      cur = p
    } else i++
  }
  return subs.filter((s) => s.pts.length >= 2)
}

function ellipsePts(cx: number, cy: number, rx: number, ry: number): P[] {
  const n = Math.max(10, Math.min(72, Math.ceil((2 * Math.PI * Math.max(rx, ry)) / 5)))
  const out: P[] = []
  for (let i = 0; i < n; i++) {
    const t = (i / n) * 2 * Math.PI - Math.PI / 2
    out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)])
  }
  return out
}

// ───────────────────────── 흔들기 ─────────────────────────

export interface SketchOpts {
  /** 흔들림 크기 (도판 단위 px) — '살짝' 1.4 */
  amp?: number
  /** 끝을 겹쳐 그리는 길이 */
  overshoot?: number
}

const f1 = (n: number) => (Math.round(n * 10) / 10).toString()

function perimeter(pts: P[], closed: boolean): number {
  let L = 0
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  if (closed && pts.length > 2) L += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1])
  return L
}

/** 점 목록 하나를 흔든다: 길이를 따라 부드럽게 굽은 옆 흔들림 + 열린 선은 양 끝을 조금 지나치게 */
function roughSub(sub: Sub, rnd: () => number, o: Required<SketchOpts>): string {
  const src = sub.closed ? [...sub.pts, sub.pts[0]] : sub.pts
  const L = perimeter(sub.pts, sub.closed)
  if (L < 0.5) return ''
  // 작은 도형(화살촉·작은 점)은 덜 흔듦
  const amp = Math.min(o.amp, L / 28)
  // 두 겹의 사인 물결 (파장 60~140px · 18~30px) — 위상은 고정 난수
  const w1 = 60 + rnd() * 80
  const w2 = 18 + rnd() * 12
  const ph1 = rnd() * Math.PI * 2
  const ph2 = rnd() * Math.PI * 2
  const a1 = amp * (0.75 + rnd() * 0.25)
  const a2 = amp * 0.3
  const wob = (s: number) => a1 * Math.sin((2 * Math.PI * s) / w1 + ph1) + a2 * Math.sin((2 * Math.PI * s) / w2 + ph2)
  const out: P[] = []
  let s = 0
  for (let i = 0; i < src.length - 1; i++) {
    const a = src[i]
    const b = src[i + 1]
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (seg < 1e-6) continue
    const tx = (b[0] - a[0]) / seg
    const ty = (b[1] - a[1]) / seg
    const n = Math.max(1, Math.ceil(seg / 9))
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n
      const d = wob(s + seg * t)
      out.push([a[0] + (b[0] - a[0]) * t - ty * d, a[1] + (b[1] - a[1]) * t + tx * d])
    }
    s += seg
  }
  if (out.length < 2) return ''
  if (!sub.closed && L > 12) {
    // 끝을 조금 지나쳐 그음 (손으로 그은 선의 끝이 겹치는 느낌)
    const ext = Math.min(o.overshoot, L * 0.06)
    const e0 = rnd() * ext
    const e1 = rnd() * ext
    const [p0, p1] = [out[0], out[1]]
    const l0 = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) || 1
    out[0] = [p0[0] + ((p0[0] - p1[0]) / l0) * e0, p0[1] + ((p0[1] - p1[1]) / l0) * e0]
    const [q0, q1] = [out[out.length - 1], out[out.length - 2]]
    const l1 = Math.hypot(q0[0] - q1[0], q0[1] - q1[1]) || 1
    out[out.length - 1] = [q0[0] + ((q0[0] - q1[0]) / l1) * e1, q0[1] + ((q0[1] - q1[1]) / l1) * e1]
  }
  return `M${out.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}${sub.closed ? 'Z' : ''}`
}

// ───────────────────────── SVG 조각 ─────────────────────────

const GEOM_ATTRS: Record<string, string[]> = {
  path: ['d'],
  polygon: ['points'],
  polyline: ['points'],
  line: ['x1', 'y1', 'x2', 'y2'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
}

const attrOf = (tag: string, name: string): string | null => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`))
  return m ? m[1] : null
}

function subsOf(el: string, tag: string): Sub[] {
  const n = (k: string) => Number(attrOf(tag, k) ?? 0)
  switch (el) {
    case 'path':
      return pathToSubs(attrOf(tag, 'd') ?? '')
    case 'polygon':
    case 'polyline': {
      const v = (attrOf(tag, 'points') ?? '').match(NUM)?.map(Number) ?? []
      const pts: P[] = []
      for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]])
      return pts.length >= 2 ? [{ pts, closed: el === 'polygon' }] : []
    }
    case 'line':
      return [{ pts: [[n('x1'), n('y1')], [n('x2'), n('y2')]], closed: false }]
    case 'circle':
      return n('r') > 0 ? [{ pts: ellipsePts(n('cx'), n('cy'), n('r'), n('r')), closed: true }] : []
    case 'ellipse':
      return n('rx') > 0 && n('ry') > 0 ? [{ pts: ellipsePts(n('cx'), n('cy'), n('rx'), n('ry')), closed: true }] : []
    case 'rect': {
      const x = n('x')
      const y = n('y')
      const w = n('width')
      const h = n('height')
      return w > 0 && h > 0 ? [{ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true }] : []
    }
  }
  return []
}

/**
 * SVG 조각 안 도형 요소를 손그림 선으로 바꾼다 (글자·data-ui 요소·보이지 않는 누를 자리는 그대로).
 * seed가 같고 조각이 같으면 결과도 늘 같다.
 */
export function sketchSvg(svg: string, seed: string, opts: SketchOpts = {}): string {
  const o: Required<SketchOpts> = { amp: opts.amp ?? 1.4, overshoot: opts.overshoot ?? 3.5 }
  let idx = 0
  return svg.replace(/<(path|polygon|polyline|line|circle|ellipse|rect)\b([^>]*?)(\/?)>/g, (whole, el: string, attrs: string, selfClose: string) => {
    // 자식이 있는 요소(<rect …></rect>)는 그대로 — 기호 그림은 모두 빈 요소(…/>)로 씀
    if (!selfClose) return whole
    const tag = ` ${attrs}`
    // 편집 화면 전용(보이지 않는 누를 자리·고른 표시)은 건드리지 않고 차례에도 넣지 않음 — 편집 화면과 내보낸 파일이 같은 모양이 되게
    if (/\sdata-ui=/.test(tag)) return whole
    const subs = subsOf(el, tag)
    if (!subs.length) return whole
    const rnd = seededRandom(hashSeed(`${seed}:${idx++}`))
    const d = subs.map((s) => roughSub(s, rnd, o)).join('')
    if (!d) return whole
    let rest = GEOM_ATTRS[el].reduce((a, k) => a.replace(new RegExp(`\\s${k}="[^"]*"`), ''), tag).trim()
    // 채움 없이 그은 열린 선(<line>·채움 칸 없는 선)은 흔들면 생기는 틈이 검게 채워지지 않게
    if (!/\sfill="/.test(tag) && subs.every((s) => !s.closed)) rest = `fill="none"${rest ? ` ${rest}` : ''}`
    return `<path d="${d}"${rest ? ` ${rest}` : ''}/>`
  })
}

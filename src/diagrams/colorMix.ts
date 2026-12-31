// 색 조합 하나로 (2026-12-31 사용자 요청: "테마색·포인트색과 단색의 장점만 모아 하나만 남기자, 유연하면서도 매력적인 색을 빨리").
// 조합 = 주색 + 포인트색 + 바탕 + (한 색 / 여러 색). 단색 묶음·기본 묶음·테마색·단계색 고르기가 모두 이 네 가지로 표현된다.
// - 한 색: 모든 도판을 주색의 농담과 회색으로, 대지만 포인트색 (oneColor)
// - 여러 색: 층수·밀도 같은 단계는 주색, 용도·업종은 뜻이 있는 여러 색
// - 손으로 다듬은 묶음(SEEDS)의 주색·바탕이면 다듬은 값을 그대로 쓰고, 그 밖의 색은 계산으로 짠다
// 예전에 저장된 테마(one이 없음)는 여기를 지나지 않고 themePalette로 예전 그대로 그린다.

import type { DiagramSettings, PaletteId, PanelStyle, ThemeSpec } from '../model/types'
import { mix } from './colorMath'
import { oneColor } from './oneColor'
import { PALETTES, paletteOf, type Palette } from './palette'
import { contrast, deNormal, hexToOklch, oklchToHex } from './themePalette'

export type Tone = ThemeSpec['tone']
/** 조합 하나 */
export interface Mix {
  color: string
  point: string
  tone: Tone
  one: boolean
}

export const TONES: [Tone, string][] = [
  ['light', '흰색'],
  ['paper', '미색'],
  ['pastel', '옅은 색'],
  ['dark', '어둡게'],
]

const seed = (id: PaletteId, tone: Tone, one: boolean, color?: string): [PaletteId, Mix] => {
  const p = PALETTES.find((x) => x.id === id)!
  return [id, { color: color ?? p.seq[3], point: p.accent, tone, one }]
}

let seeds: Map<PaletteId, Mix> | null = null
/** 손으로 다듬은 묶음과 그 조합 (palette.ts와 서로 부르므로 처음 쓸 때 만듦) */
export function seedMixes(): Map<PaletteId, Mix> {
  seeds ??= new Map([
    seed('oneCobalt', 'light', true),
    seed('oneRed', 'light', true),
    seed('oneTerra', 'paper', true),
    seed('oneForest', 'light', true),
    seed('oneOchre', 'light', true),
    seed('oneSepia', 'paper', true),
    seed('oneFog', 'pastel', true),
    seed('oneBlack', 'light', true),
    seed('oneBlueprint', 'dark', true, '#34509b'),
    seed('std', 'light', false),
    seed('vivid', 'light', false),
    seed('cream', 'paper', false),
    // 어두운 바탕은 단계색이 뒤집혀 있어 밝은 바탕에서의 주색으로
    seed('dark', 'dark', false, '#3b6c9f'),
    seed('cvd', 'light', false),
  ])
  return seeds
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const sameMix = (a: Mix, b: Mix) => same(a.color, b.color) && same(a.point, b.point) && a.tone === b.tone && a.one === b.one

/** 이 조합과 똑같은 다듬은 묶음 */
export function presetOf(m: Mix): PaletteId | undefined {
  return [...seedMixes()].find(([, s]) => sameMix(s, m))?.[0]
}

/** 화면에 늘어놓는 조합: 계산으로 짜는 것 셋을 더함 */
const EXTRA: { name: string; color: string; point: string; tone: Tone }[] = [
  { name: '청록', color: '#1f7a7a', point: '#ec6a50', tone: 'light' },
  { name: '세이지', color: '#6f8f72', point: '#c4673f', tone: 'paper' },
  { name: '와인', color: '#7a2e4a', point: '#d99a2b', tone: 'light' },
  // 인쇄용: 대지까지 검정. 예전 묶음 '흑백(인쇄)'은 종합 기호·항공사진에 색이 남아 이것으로 바꿈
  { name: '흑백', color: '#5a5a5a', point: '#000000', tone: 'light' },
]
const ONE_IDS: PaletteId[] = ['oneCobalt', 'oneRed', 'oneTerra', 'oneForest', 'oneOchre', 'oneSepia', 'oneFog', 'oneBlack', 'oneBlueprint']

export interface Combo {
  name: string
  mix: Mix
}

/** 견본: 한 색 13가지 / 여러 색 5가지. 한 색에서 고른 뒤 '여러 색'으로 바꾸면 그 주색이 단계색이 됨 */
export function combosFor(one: boolean): Combo[] {
  const named = (id: PaletteId): Combo => ({ name: paletteOf(id).label, mix: seedMixes().get(id)! })
  if (!one) return (['std', 'vivid', 'cream', 'dark', 'cvd'] as PaletteId[]).map(named)
  return [...ONE_IDS.map(named), ...EXTRA.map(({ name, ...m }) => ({ name, mix: { ...m, one } }))]
}

/** 포인트색: 고른 색 그대로, 바탕에서 안 보일 때만 밝기를 옮김 */
function fitPoint(point: string, paper: string, dark: boolean): string {
  let out = point
  const [L0, C, H] = hexToOklch(point)
  // 먹색·흰색은 조금 옮기면 어중간한 회색이 되므로 반대쪽 끝으로
  if (C < 0.03 && contrast(out, paper) < 3.05) return oklchToHex(dark ? 0.98 : 0.22, C, H)
  for (let L = L0; contrast(out, paper) < 3.05 && L > 0.05 && L < 1; L += dark ? 0.02 : -0.02) out = oklchToHex(L, C, H)
  return out
}

/** 한 색의 바탕·글자·단계색을 주색에서 짬. 밝은 바탕에서는 고른 색이 단계색 한 칸에 그대로 들어감 */
function toneBase(color: string, tone: Tone): Pick<Palette, 'paper' | 'ink' | 'subtle' | 'seq' | 'dark'> {
  const [L0, C0, H] = hexToOklch(color)
  const C = C0 < 0.012 ? 0 : C0
  const X = oklchToHex
  if (tone === 'dark') {
    // 청사진처럼 바탕 자체가 주색의 깊은 색
    const paper = X(0.27 + Math.min(0.05, C * 0.3), Math.min(0.11, C * 0.75), H)
    const Ls = [0.45, 0.58, 0.71, 0.84, 0.97]
    return { dark: true, paper, ink: X(0.96, Math.min(0.012, C * 0.1), H), subtle: X(0.79, Math.min(0.05, C * 0.35), H), seq: Ls.map((L, i) => X(L, C * [0.9, 0.85, 0.65, 0.4, 0.08][i], H)) }
  }
  const pastel = tone === 'pastel'
  const paper = pastel ? X(0.955, Math.min(0.02, C * 0.16), H) : tone === 'paper' ? X(0.95, 0.018, 85) : X(0.988, Math.min(0.004, C * 0.05), H)
  const first = pastel || tone === 'paper' ? 0.875 : 0.915
  const last = 0.31
  // 고른 색이 들어갈 칸: 너무 밝거나 어두우면 단계가 서지 않아 조금 당김
  const main = Math.max(0.27, Math.min(first - 0.095, L0))
  let k = 1
  for (let i = 2; i <= 4; i++) {
    const at = (j: number) => first + ((last - first) * j) / 4
    if (Math.abs(at(i) - main) < Math.abs(at(k) - main)) k = i
  }
  const end = k === 4 ? main : Math.min(last, main - 0.095 * (4 - k))
  const L = [0, 1, 2, 3, 4].map((i) => (i <= k ? first + ((main - first) * i) / k : main + ((end - main) * (i - k)) / (4 - k)))
  const seq = L.map((l, i) => {
    if (i === k) return main === L0 ? color.toLowerCase() : X(main, C, H)
    // 밝은 쪽은 옅게. 노랑은 어두워질수록 갈색 쪽으로 (그대로 두면 탁한 풀색이 됨)
    const c = i < k ? C * (0.28 + 0.72 * ((first - l) / Math.max(0.01, first - main))) : C * 0.85
    const h = H > 65 && H < 118 && l < main ? H - Math.min(H - 60, (main - l) * 70) : H
    return X(l, c, h)
  })
  const ink = X(0.25, Math.min(0.035, C * 0.3), H)
  let subtle = X(0.54, Math.min(0.03, C * 0.22), H)
  for (let l = 0.52; contrast(subtle, paper) < 4.5; l -= 0.02) subtle = X(l, Math.min(0.03, C * 0.22), H)
  return { dark: false, paper, ink, subtle, seq }
}

/** 조합 → 도판 색 묶음 */
export function mixPalette(m: Mix): Palette {
  const near = [...seedMixes()].filter(([, s]) => same(s.color, m.color) && s.tone === m.tone)
  // '색약 친화'의 단계색은 노랑 → 보라 여러 색이라 한 색으로는 쓰지 않음
  const hit = near.find(([, s]) => s.one === m.one) ?? near.find(([id]) => id !== 'cvd')
  const from = hit && paletteOf(hit[0])
  if (from && hit[1].one === m.one) {
    if (same(from.accent, m.point)) return from
    const p = { ...from, accent: fitPoint(m.point, from.paper, !!from.dark), custom: true }
    // 단색은 종합 방향색이 포인트색을 따라가게 다시
    return m.one ? oneColor(p) : p
  }
  const label = `${m.color} + ${m.point}`
  if (m.one) {
    const b = from ? { paper: from.paper, ink: from.ink, subtle: from.subtle, seq: from.seq, dark: from.dark } : toneBase(m.color, m.tone)
    const accent = fitPoint(m.point, b.paper, !!b.dark)
    return oneColor({ id: 'theme', label, group: '테마색', kind: 'color', custom: true, ...b, base: b.paper, unknown: b.paper, water: b.paper, green: b.paper, accent, cat: [], div: [] })
  }
  // 여러 색: 종류를 가르는 색은 다듬어 둔 '표준'(어두운 바탕은 '다크')의 차분한 색 그대로, 단계·바탕·글자·대지만 고른 색으로
  const calm = paletteOf(m.tone === 'dark' ? 'dark' : 'std')
  const b = from && !from.dark ? from : toneBase(m.color, m.tone)
  if (m.tone === 'dark') return { ...calm, id: 'theme', label, group: '테마색', custom: true, seq: b.seq, accent: fitPoint(m.point, calm.paper, true) }
  return { ...calm, id: 'theme', label, group: '테마색', custom: true, paper: b.paper, ink: b.ink, subtle: b.subtle, seq: b.seq, base: mix(b.paper, b.ink, 0.15), unknown: mix(b.paper, b.ink, 0.25), accent: fitPoint(m.point, b.paper, false) }
}

type ColorChoice = Pick<DiagramSettings, 'palette' | 'theme' | 'ramp'>

/** 예전 방식으로 고른 색인지 (예전 묶음 · 따로 고른 단계색 · 예전 테마색) — 그림은 그대로 두고, 화면에 '쓰던 색'으로 보임 */
export function isOldChoice(s: Partial<ColorChoice>): boolean {
  if (s.ramp && s.ramp !== 'auto') return !(s.theme && s.theme.one !== undefined)
  return s.theme ? s.theme.one === undefined : !!s.palette && !seedMixes().has(s.palette)
}

/** 저장된 고르기 → 조합 (예전 방식이면 가장 가까운 조합) */
export function mixOf(s: Partial<ColorChoice>, now: Palette): Mix {
  if (s.theme?.point) return { color: s.theme.color, point: s.theme.point, tone: s.theme.tone, one: !!s.theme.one }
  const known = s.theme || (s.ramp && s.ramp !== 'auto') ? undefined : seedMixes().get(s.palette ?? 'std')
  if (known) return known
  // 어두운 바탕의 단계색은 뒤집혀 있어 둘째 칸이 밝은 바탕의 진한 칸
  return { color: s.theme?.color ?? now.seq[now.dark ? 1 : 3], point: now.accent, tone: now.dark ? 'dark' : s.theme?.tone ?? 'light', one: !!now.single || now.kind === 'mono' }
}

/** 조합 → 저장할 값: 다듬은 묶음과 같으면 묶음 이름으로, 아니면 테마로 */
export function mixToTheme(m: Mix): ThemeSpec {
  return { color: m.color.toLowerCase(), point: m.point.toLowerCase(), tone: m.tone, one: m.one, harmony: 'complement', variant: 0 }
}

/** 주색에 어울리는 포인트색 넷: 반대색과 그 옆, 레드라인, 글자색 — 주색·서로와 뚜렷이 다른 것만 */
export function suggestPoints(m: Mix): string[] {
  const p = mixPalette(m)
  const [, C, H] = hexToOklch(m.color)
  const dark = !!p.dark
  const at = (h: number, l: number, c = 0.19) => fitPoint(oklchToHex(dark ? Math.max(l, 0.78) : l, c, (h + 360) % 360), p.paper, dark)
  const hues = C < 0.03 ? [30, 255, 75, 160, 340] : [H + 180, H + 150, H + 215, 30, H + 120, 75, 255, 340, 160]
  const cands = [...hues.map((h) => at(h, h % 360 > 60 && h % 360 < 110 ? 0.74 : 0.64)), p.ink]
  const out: string[] = []
  for (const c of cands) {
    if (out.length >= 4) break
    if ([m.color, p.seq[1], p.seq[2], p.seq[3]].every((o) => deNormal(c, o) >= 12) && out.every((o) => deNormal(o, c) >= 9)) out.push(c)
  }
  return out
}

/** 보드 전체의 예전 단계색을 지울 때, 그 단계색을 물려받던 도판(예전 방식으로 따로 고른 것)의 그림이 바뀌지 않게 도판에 남김 */
export function keepRamp(ps: PanelStyle, ramp: DiagramSettings['ramp']): PanelStyle {
  if (!ramp || ramp === 'auto' || ps.ramp || !(ps.palette || ps.theme) || (ps.theme && ps.theme.one !== undefined)) return ps
  return { ...ps, ramp }
}

/** 보드 전체에 같은 단계색이 돌아오면 도판에 남긴 것은 지움 (처음 설정과 똑같아지게) */
export function dropRamp(ps: PanelStyle, ramp: DiagramSettings['ramp']): PanelStyle {
  if (!ps.ramp || ps.ramp !== ramp) return ps
  const { ramp: _same, ...rest } = ps
  return rest
}

// 단색 (2026-12-31 사용자: "단계색을 정해도 적용이 안 되는 부분이 많다"): 색 하나를 고르면 도판의 모든 색이
// 그 색의 농담 + 회색 + 대지 강조색으로만 그려지는지. 딴 색이 하나라도 남으면 어느 도판인지 알려 줌.
import { describe, expect, test } from 'vitest'
import { aerialTones, toneMap } from '../src/diagrams/aerial'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { poiGroups } from '../src/diagrams/icons'
import { applyPaletteEdit, paletteFor, paletteKey, PALETTES, paletteOf, speedColors, sunPathColors, zoningColor, type Palette } from '../src/diagrams/palette'
import { aspectColors, ORDERED_PANELS } from '../src/diagrams/panels'
import { sunHourColors } from '../src/diagrams/panelsEnv'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { makeFrame } from '../src/diagrams/frame'
import { synthItemsSvg } from '../src/diagrams/synthSymbols'
import { contrast, deCvd, deNormal, hexToOklch, themePalette } from '../src/diagrams/themePalette'
import { combosFor, dropRamp, isOldChoice, keepRamp, mixOf, mixPalette, mixToTheme, presetOf, seedMixes, suggestPoints, TONES, type Mix } from '../src/diagrams/colorMix'
import type { DiagramSettings } from '../src/model/types'
import { fakeSiteProject } from './fixtures/fakeSite'

const SINGLES = PALETTES.filter((p) => p.group === '단색')
/** 학생이 아무 색이나 골랐을 때 (한 색): 밝은 노랑·형광·아주 어두운 색·회색까지 × 바탕 넷 */
const PICKS = ['#7a2e4a', '#ffd400', '#00c2a8', '#ff4fa0', '#101820', '#8a8a8a', '#c9e265', '#5b2bd9', '#f3c9b0', '#e60012', '#0a3d2e']
const FREE: Mix[] = PICKS.flatMap((color) => TONES.map(([tone]) => ({ color, tone, point: '#e8472b', one: true })))
const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

/** 그림 속 색 가운데 이 단색 묶음의 것이 아닌 것 */
function strangers(svg: string, seq: string[], accent: string): string[] {
  const hues = seq.map(hexToOklch).filter((c) => c[1] > 0.03).map((c) => c[2])
  const aH = hexToOklch(accent)
  return [...new Set([...svg.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase()))].filter((c) => {
    const [, C, H] = hexToOklch(c)
    if (C < 0.045) return false // 회색
    if (hues.some((h) => hueGap(h, H) < 28)) return false
    return !(aH[1] > 0.03 && hueGap(aH[2], H) < 28) // 대지 강조와 그 옅은 색
  })
}

async function check(st: Partial<DiagramSettings>) {
  const d = buildDiagramData(fakeSiteProject()) as DiagramData
  const s = { ...DEFAULT_SETTINGS, ...st }
  const bad: string[] = []
  let drawn = 0
  for (const def of ORDERED_PANELS) {
    const pal = paletteFor(s, def.id)
    const r = await renderPanel(def, d, s, '', '2026-12-01', null)
    if (r.out.empty) continue
    drawn++
    const x = strangers(r.svg, pal.seq, pal.accent)
    if (x.length) bad.push(`${def.id}: ${x.join(' ')}`)
  }
  expect(drawn).toBeGreaterThanOrEqual(27)
  expect(bad).toEqual([])
}

describe('한 색만', () => {
  test.each(SINGLES.map((p) => p.id))('단색 묶음 %s — 모든 도판', (palette) => check({ palette }))
  test('표준·다크·색약에서 한 색으로, 직접 고른 색으로도', async () => {
    for (const id of ['std', 'dark', 'cvd'] as const) await check({ theme: mixToTheme({ ...seedMixes().get(id)!, one: true }) })
    for (const m of FREE.filter((_, i) => i % 9 === 0)) await check({ theme: mixToTheme(m) })
  })
})

describe('읽히는지', () => {
  test.each(SINGLES)('$label: 글자·대지·단계·이웃 칸', (p) => {
    expect(contrast(p.ink, p.paper)).toBeGreaterThan(9)
    expect(contrast(p.subtle, p.paper)).toBeGreaterThan(4.3)
    expect(contrast(p.accent, p.paper)).toBeGreaterThan(3)
    const L = p.seq.map((c) => hexToOklch(c)[0])
    for (let i = 1; i < 5; i++) expect(Math.abs(L[i] - L[i - 1])).toBeGreaterThan(0.08)
    expect(deNormal(p.seq[0], p.paper)).toBeGreaterThan(6)
    // 건물 용도 7색은 이웃하지 않아도 지도에서 맞닿으므로 모든 짝을 봄
    const near = (cs: string[]) => cs.flatMap((a, i) => cs.slice(i + 1).map((b) => deNormal(a, b)))
    expect(Math.min(...near(p.use!))).toBeGreaterThan(5)
    // 대지 강조는 단계색 가운데 칸들과 뚜렷이 다름
    for (const c of p.seq.slice(1, 4)) expect(deNormal(p.accent, c)).toBeGreaterThan(15)
  })
})

// 검토(2026-12-31)에서 나온 것: 밝기가 거꾸로이거나 꺾임, 칸이 겹침, 흰 기호가 안 보임
const EVERY: [string, Palette][] = [
  ...SINGLES.map((p) => [p.label, p] as [string, Palette]),
  ...[...combosFor(true), ...combosFor(false)].flatMap((c) => TONES.map(([tone, t]) => [`${c.name} ${t}`, mixPalette({ ...c.mix, tone, one: true })] as [string, Palette])),
  ...FREE.map((m) => [`${m.color} ${m.tone}`, mixPalette(m)] as [string, Palette]),
]
const L = (c: string) => hexToOklch(c)[0]
const minPair = (cs: string[]) => Math.min(...cs.flatMap((a, i) => cs.slice(i + 1).map((b) => deNormal(a, b))))
const oneWay = (cs: string[]) => {
  const d = cs.slice(1).map((c, i) => Math.sign(L(c) - L(cs[i])))
  return d.every((x) => x === d[0] && x !== 0)
}

describe('단색의 칸이 갈리고 차례가 맞음', () => {
  test.each(EVERY)('%s', (_n, p) => {
    const sun = sunHourColors(p, 8)
    expect(oneWay(sun)).toBe(true)
    expect(L(sun[0])).toBeLessThan(L(sun[7])) // 해가 적은 곳이 어두움
    expect(oneWay(speedColors(p))).toBe(true)
    expect(minPair(speedColors(p))).toBeGreaterThan(4)
    expect(minPair(p.div)).toBeGreaterThan(7)
    expect(minPair(aspectColors(p))).toBeGreaterThan(3)
    expect(minPair(Object.values(sunPathColors(p)))).toBeGreaterThan(8)
    expect(minPair(Object.values(p.tones!))).toBeGreaterThan(7)
    for (const g of poiGroups(p)) expect(contrast(g.color, g.on!), g.label).toBeGreaterThan(2.7)
  })
})

test.each(EVERY)('종합 방향색이 갈리고 읽힘 — %s', (_n, p) => {
  expect(minPair(Object.values(p.tones!))).toBeGreaterThan(7)
  expect(contrast(p.tones!.keep, p.paper)).toBeGreaterThan(2.55)
})

test('어두운 단색: 종합 기호의 흰 칸이 바탕색으로', () => {
  const p = paletteOf('oneBlueprint')
  const f = makeFrame(126.9, 35.15, 500, 'fill')
  const items = [{ id: 'a', kind: 'point', sym: 'star', tone: 'neutral', label: '입구', pts: [[126.9, 35.15]] }] as never
  const svg = synthItemsSvg(items, f, {}, null, false, p.ink, undefined, { tones: p.tones, paper: p.paper })
  expect(svg).toContain(p.paper)
  expect(svg).not.toContain('#ffffff')
})

test('예전에 고른 색은 그대로: 단계색은 단계 도판만, 예전 테마색은 예전 계산', () => {
  const s = { ...DEFAULT_SETTINGS, ramp: 'cool' as const }
  expect(paletteFor(s).cat).toEqual(paletteOf('std').cat)
  expect(paletteFor(s).seq).not.toEqual(paletteOf('std').seq)
  const old = { color: '#2f4b7c', point: '#e8713a', harmony: 'complement', tone: 'light', variant: 0 } as const
  expect(paletteFor({ ...DEFAULT_SETTINGS, theme: old })).toEqual(themePalette(old))
  expect([isOldChoice(s), isOldChoice({ palette: 'std', theme: old }), isOldChoice({ palette: 'brick' }), isOldChoice(DEFAULT_SETTINGS)]).toEqual([true, true, true, false])
  // 전체에 예전 단계색이 있어도 도판 하나를 새 조합 '표준'으로 고르면 표준 그대로
  expect(paletteFor({ ...s, panelStyles: { use: { theme: mixToTheme(seedMixes().get('std')!) } } }, 'use')).toEqual(paletteOf('std'))
})

test('전체의 예전 단계색을 지워도 따로 고른 도판은 그림이 그대로', () => {
  const old = { color: '#2f4b7c', point: '#e8713a', harmony: 'complement', tone: 'light', variant: 0 } as const
  for (const ps of [{ palette: 'std' as const }, { palette: 'cvd' as const }, { palette: 'default' as const }, { theme: old }, { palette: 'vivid' as const, colors: { seq: ['', '#123456', '', '', ''] } }]) {
    const was = { ...DEFAULT_SETTINGS, ramp: 'plum' as const, panelStyles: { speed: ps } }
    const kept = keepRamp(ps, 'plum')
    const now = { ...DEFAULT_SETTINGS, palette: 'oneCobalt' as const, panelStyles: { speed: kept } }
    expect(paletteFor(now, 'speed')).toEqual(paletteFor(was, 'speed'))
    expect(speedColors(paletteFor(now, 'speed'))).toEqual(speedColors(paletteFor(was, 'speed')))
    expect(dropRamp(kept, 'plum')).toEqual(ps)
  }
})

test('한 색 견본은 모두 정말 한 색: 단계색의 색상이 한 갈래, 흑백은 색이 없음', () => {
  for (const m of [...combosFor(true).map((c) => c.mix), { ...seedMixes().get('cvd')!, one: true }]) {
    const p = mixPalette(m)
    expect(p.single).toBe(true)
    const hs = p.seq.map(hexToOklch).filter((c) => c[1] > 0.03).map((c) => c[2])
    expect(Math.max(0, ...hs.flatMap((a) => hs.map((b) => hueGap(a, b))))).toBeLessThan(45)
  }
  const bw = mixPalette(combosFor(true).find((c) => c.name === '흑백')!.mix)
  for (const c of [bw.paper, bw.accent, ...bw.seq, ...bw.cat, ...Object.values(bw.tones!)]) expect(hexToOklch(c)[1]).toBeLessThan(0.01)
})

describe('색 조합 하나로', () => {
  test('다듬은 묶음은 조합으로 바꿔도 같은 색', () => {
    for (const [id, m] of seedMixes()) {
      expect(presetOf(m)).toBe(id)
      expect(mixPalette(m)).toBe(paletteOf(id))
      expect(mixOf({ palette: id }, paletteOf(id))).toEqual(m)
    }
  })
  test('한 색 ↔ 여러 색을 오가면 처음으로 돌아옴', () => {
    const std = seedMixes().get('std')!
    expect(mixPalette({ ...std, one: true }).single).toBe(true)
    expect(mixPalette({ ...std, one: true }).seq).toEqual(paletteOf('std').seq)
    expect(presetOf({ ...std, one: false })).toBe('std')
  })
  test('포인트색만 바꾸면 나머지 색은 그대로', () => {
    for (const id of ['std', 'oneCobalt', 'cvd'] as const) {
      const p = mixPalette({ ...seedMixes().get(id)!, point: '#008060' })
      expect(p.accent).toBe('#008060')
      expect([p.paper, p.seq, p.cat, p.kind]).toEqual([paletteOf(id).paper, paletteOf(id).seq, paletteOf(id).cat, paletteOf(id).kind])
      expect(paletteKey({ ...DEFAULT_SETTINGS, theme: mixToTheme({ ...seedMixes().get(id)!, point: '#008060' }) })).not.toBe(id)
    }
  })
  test('고른 주색이 그림에 그대로 들어감 (너무 밝거나 어둡지 않으면)', () => {
    for (const color of ['#7a2e4a', '#00a08a', '#5b2bd9', '#e60012']) expect(mixPalette({ color, point: '#222222', tone: 'light', one: true }).seq).toContain(color)
  })
  test.each(FREE.map((m) => [`${m.color} ${m.tone}`, m] as [string, Mix]))('아무 색이나 골라도 읽힘 — %s', (_n, m) => {
    const p = mixPalette(m)
    expect(contrast(p.ink, p.paper)).toBeGreaterThan(8)
    expect(contrast(p.subtle, p.paper)).toBeGreaterThan(4.3)
    expect(contrast(p.accent, p.paper)).toBeGreaterThan(3)
    expect(deNormal(p.seq[0], p.paper)).toBeGreaterThan(5)
    expect(oneWay(p.seq)).toBe(true)
    for (let i = 1; i < 5; i++) expect(Math.abs(L(p.seq[i]) - L(p.seq[i - 1]))).toBeGreaterThan(0.07)
    expect(minPair(p.use!)).toBeGreaterThan(4)
    const s = suggestPoints(m)
    expect(s.length).toBeGreaterThanOrEqual(3)
    for (const c of s) expect(contrast(c, p.paper)).toBeGreaterThan(3)
  })
  test.each([...combosFor(true).flatMap((c) => TONES.map(([tone, t]) => [`${c.name} ${t}`, { ...c.mix, tone }] as [string, Mix])), ...FREE.map((m) => [`${m.color} ${m.tone}`, m] as [string, Mix])])('여러 색으로 바꿔도 종류가 갈리고 단계는 주색 — %s', (_n, one) => {
    const p = mixPalette({ ...one, one: false })
    expect(p.single).toBeFalsy()
    for (let i = 0; i < 7; i++) {
      expect(deNormal(p.cat[i], p.cat[i + 1])).toBeGreaterThan(14)
      expect(deCvd(p.cat[i], p.cat[i + 1])).toBeGreaterThan(6)
    }
    for (const c of p.use!) expect(deNormal(c, p.paper)).toBeGreaterThan(5)
    expect(contrast(p.accent, p.paper)).toBeGreaterThan(3)
    expect(oneWay(p.seq)).toBe(true)
  })
})

test('단색에서 단계색을 직접 고치면 용도·업종 색도 따라옴', () => {
  const p = SINGLES[0]
  const e = applyPaletteEdit(p, { seq: ['', '', '', '#0a7d5a', ''] })
  expect(e.use).toContain('#0a7d5a')
  expect(e.cat).toContain('#0a7d5a')
  expect(zoningColor('일반상업지역', e)).not.toBe(zoningColor('제2종일반주거지역', e))
})

test('색 열쇠: 단색으로 바꾸면 다시 그려야 함으로, 고치지 않은 표준은 예전 그대로', () => {
  expect(paletteKey(DEFAULT_SETTINGS)).toBe('std')
  expect(paletteKey({ ...DEFAULT_SETTINGS, ramp: 'cool' })).toBe('std~cool')
  expect(paletteKey({ ...DEFAULT_SETTINGS, theme: mixToTheme({ ...seedMixes().get('std')!, one: true }) })).not.toBe('std')
})

test('항공사진: 어두운 곳은 글자색, 밝은 곳은 바탕색', () => {
  const p = SINGLES[0]
  const px = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255])
  toneMap(px, aerialTones(p))
  const hex = (i: number) => '#' + [...px.slice(i, i + 3)].map((v) => v.toString(16).padStart(2, '0')).join('')
  expect([hex(0), hex(4)]).toEqual([p.ink, p.paper])
})

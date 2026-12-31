// 단색 (2026-12-31 사용자: "단계색을 정해도 적용이 안 되는 부분이 많다"): 색 하나를 고르면 도판의 모든 색이
// 그 색의 농담 + 회색 + 대지 강조색으로만 그려지는지. 딴 색이 하나라도 남으면 어느 도판인지 알려 줌.
import { describe, expect, test } from 'vitest'
import { aerialTones, toneMap } from '../src/diagrams/aerial'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { poiGroups } from '../src/diagrams/icons'
import { applyPaletteEdit, paletteFor, paletteKey, PALETTES, paletteOf, RAMPS, speedColors, sunPathColors, themeOf, withRamp, zoningColor, type Palette } from '../src/diagrams/palette'
import { aspectColors, ORDERED_PANELS } from '../src/diagrams/panels'
import { sunHourColors } from '../src/diagrams/panelsEnv'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { makeFrame } from '../src/diagrams/frame'
import { synthItemsSvg } from '../src/diagrams/synthSymbols'
import { contrast, deNormal, hexToOklch, THEME_PAIRS } from '../src/diagrams/themePalette'
import type { DiagramSettings, RampId } from '../src/model/types'
import { fakeSiteProject } from './fixtures/fakeSite'

const SINGLES = PALETTES.filter((p) => p.group === '단색')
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
  test.each(Object.keys(RAMPS) as RampId[])('단계색 %s 고르면 모든 도판이 따라옴', (ramp) => check({ ramp }))
  test('다크·색약 묶음에서도', async () => {
    await check({ palette: 'dark', ramp: 'green' })
    await check({ palette: 'cvd', ramp: 'cool' })
    await check({ theme: { color: '#7a2e4a', point: '#2fb39a', harmony: 'complement', tone: 'light', variant: 0, one: true } })
  })
  test("예전처럼 '단계 도판만'도 됨", () => {
    const only = paletteFor({ ...DEFAULT_SETTINGS, ramp: 'cool', rampScope: 'seq' })
    expect(only.seq.slice(1)).toEqual(RAMPS.cool.slice(1))
    expect(only.cat).toEqual(paletteFor(DEFAULT_SETTINGS).cat)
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
  ...(['std', 'vivid', 'cream', 'dark', 'cvd'] as const).flatMap((id) => (Object.keys(RAMPS) as RampId[]).map((r) => [`${id}+${r}`, withRamp(paletteOf(id), r)] as [string, Palette])),
]
const PASTEL = THEME_PAIRS.map((t) => [`파스텔 ${t.name}`, themeOf({ color: t.color, point: t.point, harmony: 'complement', tone: 'pastel', variant: 0, one: true })] as [string, Palette])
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

test.each([...EVERY, ...PASTEL])('종합 방향색이 갈리고 읽힘 — %s', (_n, p) => {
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

test('도판 하나만 고른 묶음은 전체 단계색에 덮이지 않음', () => {
  const s = { ...DEFAULT_SETTINGS, ramp: 'cool' as const, panelStyles: { use: { palette: 'vivid' as const } } }
  expect(paletteFor(s, 'use').cat).toEqual(paletteOf('vivid').cat)
  expect(paletteFor(s, 'height').single).toBe(true)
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
  expect(paletteKey({ ...DEFAULT_SETTINGS, ramp: 'cool' })).not.toBe('std~cool')
  expect(paletteKey({ ...DEFAULT_SETTINGS, ramp: 'cool', rampScope: 'seq' })).toBe('std~cool')
})

test('항공사진: 어두운 곳은 글자색, 밝은 곳은 바탕색', () => {
  const p = SINGLES[0]
  const px = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255])
  toneMap(px, aerialTones(p))
  const hex = (i: number) => '#' + [...px.slice(i, i + 3)].map((v) => v.toString(16).padStart(2, '0')).join('')
  expect([hex(0), hex(4)]).toEqual([p.ink, p.paper])
})

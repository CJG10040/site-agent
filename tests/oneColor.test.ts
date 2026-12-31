// 단색 (2026-12-31 사용자: "단계색을 정해도 적용이 안 되는 부분이 많다"): 색 하나를 고르면 도판의 모든 색이
// 그 색의 농담 + 회색 + 대지 강조색으로만 그려지는지. 딴 색이 하나라도 남으면 어느 도판인지 알려 줌.
import { describe, expect, test } from 'vitest'
import { aerialTones, toneMap } from '../src/diagrams/aerial'
import { buildDiagramData, type DiagramData } from '../src/diagrams/data'
import { applyPaletteEdit, paletteFor, paletteKey, PALETTES, RAMPS, zoningColor } from '../src/diagrams/palette'
import { ORDERED_PANELS } from '../src/diagrams/panels'
import { DEFAULT_SETTINGS, renderPanel } from '../src/diagrams/render'
import { contrast, deNormal, hexToOklch } from '../src/diagrams/themePalette'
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

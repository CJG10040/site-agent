// 단색 (2026-12-31 사용자 요청: "단계색을 정해도 적용이 안 되는 부분이 많다 · 핀터레스트의 단색 패널처럼").
// 색 하나의 농담(단계색 5칸)과 글자색에서 만든 회색만으로 도판의 모든 색표를 짠다 —
// 범주(업종·시설)·건물 용도·양쪽 단계(바람·더위·소음)·물·녹지·용도지역·종합 다이어그램 방향까지. 대지 강조색 하나만 따로.
// 규칙: ① 눈길이 가야 할 것(집·가게·물·큰 값)은 색의 농담, 덜 중요한 것(공공·공장·기타·찬 쪽)은 회색
//       ② 색이 하나라 이웃한 칸은 밝기로 가름 (tests/oneColor.test.ts에서 잼)

import { mix, ramp } from './colorMath'
import type { Palette } from './palette'
import { contrast, deNormal, hexToOklch } from './themePalette'

/** 글자색을 바탕에 섞은 회색 (0 바탕 ~ 1 글자색) */
function gray(p: Pick<Palette, 'paper' | 'ink'>, t: number): string {
  return mix(p.paper, p.ink, t)
}

/** 두 단계색 사이 밝기의 회색 — 채도가 낮은 색(안개·먹)에서도 회색 칸과 색 칸이 밝기로 갈림 */
function between(p: Pick<Palette, 'paper' | 'ink'>, a: string, b: string): string {
  const want = (hexToOklch(a)[0] + hexToOklch(b)[0]) / 2
  let best = p.ink
  let gap = Infinity
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = gray(p, t)
    const d = Math.abs(hexToOklch(c)[0] - want)
    if (d < gap) {
      gap = d
      best = c
    }
  }
  return best
}

/** 소음·더위처럼 면 전체를 칠하는 단계 n개: 끝색(가장 진함)까지 가면 판이 무거워 조금 앞에서 멈춤 */
export function fieldSteps(p: Palette, n: number): string[] {
  return ramp([mix(p.paper, p.seq[0], 0.75), p.seq[1], p.seq[2], p.seq[3], mix(p.seq[3], p.seq[4], 0.3)], n)
}

/** 양쪽 단계(차가움 · 중간 · 뜨거움): 회색 → 바탕 → 색. 색이 거의 없는 묶음(먹)은 회색과 색이 갈리지 않아 옅음 → 진함 한 방향으로.
 *  바람·향처럼 면을 넓게 칠하는 데 쓰므로 가장 센 칸도 끝색까지 가지 않음 */
function twoWay(p: Palette): string[] {
  const hot = mix(p.seq[3], p.seq[4], 0.3)
  const d = [gray(p, 0.6), gray(p, 0.3), gray(p, 0.06), p.seq[2], hot]
  const apart = d.every((a, i) => d.slice(i + 1).every((b) => deNormal(a, b) >= 9))
  return apart ? d : [mix(p.paper, p.seq[0], 0.6), p.seq[1], p.seq[2], p.seq[3], mix(p.seq[3], p.seq[4], 0.8)].map((c, i) => (i === 1 ? mix(p.seq[0], p.seq[1], 0.8) : c))
}

/** 시설 여섯 묶음의 원 색: 흰(어두운 바탕이면 바탕색) 기호가 원 위에서 읽히게 */
export function iconColors(p: Palette): { colors: string[]; on: string } {
  const on = p.dark ? p.paper : '#ffffff'
  const read = (c: string) => {
    let out = c
    for (let t = 0.08; contrast(out, on) < 2.8 && t < 1; t += 0.08) out = mix(c, p.dark ? '#ffffff' : p.seq[4], t)
    return out
  }
  return { colors: [p.seq[4], p.seq[2], gray(p, 0.82), p.seq[3], gray(p, 0.66), gray(p, 0.5)].map(read), on }
}

/** 종합 다이어그램 방향 네 색 + 조건(글자색) — 서로 갈리고 바탕에서 읽히게 */
function toneSet(p: Palette): NonNullable<Palette['tones']> {
  const [, s1, s2, s3, s4] = p.seq
  // 포인트색이 글자색이나 주색과 비슷하면 '피할 것'을 단계색의 양 끝에서, 다른 방향색과 가장 먼 것으로
  const gap = (c: string) => Math.min(...[s2, s3, p.ink].map((o) => deNormal(c, o)))
  const ends = [s4, mix(s3, s4, 0.5), s1, mix(s1, s2, 0.4)].filter((c) => contrast(c, p.paper) >= 1.6)
  // '보존할 것'은 회색: 바탕과 2.6:1 넘는 것 가운데 다른 색과 가장 먼 밝기
  const grayFor = (avoid: string) => {
    let best = { c: gray(p, 0.6), far: -1 }
    for (let t = 0.3; t <= 0.85; t += 0.03) {
      const c = gray(p, t)
      const far = Math.min(gap(c), deNormal(c, avoid))
      if (contrast(c, p.paper) >= 2.6 && far > best.far) best = { c, far }
    }
    return best
  }
  const score = (c: string) => Math.min(gap(c), grayFor(c).far)
  const avoid = gap(p.accent) >= 12 ? p.accent : ends.reduce((a, b) => (score(b) > score(a) + 0.5 ? b : a), ends[0] ?? s4)
  const keep = grayFor(avoid).c
  return { keep, reveal: s2, avoid, transform: s3, neutral: p.ink }
}

/** 바탕·글자·단계색·강조색만 믿고 나머지 색표를 모두 다시 짬 */
export function oneColor(p: Palette): Palette {
  const [s0, s1, s2, s3, s4] = p.seq
  const g = (t: number) => gray(p, t)
  const m12 = between(p, s1, s2)
  const m23 = between(p, s2, s3)
  const m34 = between(p, s3, s4)
  return {
    ...p,
    kind: 'color',
    single: true,
    base: g(p.dark ? 0.2 : 0.13),
    unknown: g(p.dark ? 0.3 : 0.22),
    water: s2,
    green: g(p.dark ? 0.42 : 0.3),
    // 0 낮·밝음 · 1 · 2 · 3 · 4 · 5 밤 · 6 기타 · 7
    cat: [s1, s3, m12, s4, s2, m34, g(0.2), m23],
    // 단독 · 공동 · 근생 · 판매업무 · 문화교육 · 공장창고 · 기타
    use: [s1, s2, s3, s4, m34, m23, m12],
    div: twoWay(p),
    tones: toneSet(p),
    zones: { residential: s1, commercial: s4, industrial: g(0.6), green: g(0.2), other: s0 },
  }
}

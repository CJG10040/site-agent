// 철도 (2026-12-03 사용자 결정: 바탕도·교통 도판에 선로·승강장, 3D에 자갈 둑·레일·승강장·지붕).
// 수치지도 철도 이름은 축척·도엽마다 적는 법이 달라(광주 9개 묶음에서 확인) 노선 이름으로 맞춘다:
//  광주지하철1호선 · 광주1호선 · 지하철1호선 · 광주도시철도1호선 → 광주도시철도 1호선
//  호남고속철도호남선 · '호남고속철도,호남선' → 호남고속철도 + 호남선, KTX호남선SRT수서고속철도 → 호남고속철도

export type RailKind = 'high' | 'normal' | 'metro' | 'special' | 'mono'

/** 수치지도 '구분' → 종류 */
export function railKind(kind: string): RailKind {
  if (/고속/.test(kind)) return 'high'
  if (/지하철|도시철도/.test(kind)) return 'metro'
  if (/모노/.test(kind)) return 'mono'
  if (/특수/.test(kind)) return 'special'
  return 'normal'
}

export const RAIL_KIND_LABEL: Record<RailKind, string> = {
  high: '고속철도',
  normal: '일반철도',
  metro: '도시철도 (지상 구간)',
  special: '특수철도 (화물·군용 등)',
  mono: '모노레일',
}

/** 수치지도 철도 이름 → 노선 이름들 (도시철도의 도시 이름을 모르면 '도시철도 1호선' — railLinesFill로 채움) */
export function railLines(raw: string, kind: string): string[] {
  let n = raw.replace(/\s/g, '')
  if (!n) return []
  const metro = n.match(/(\d+)호선/)
  if (metro && (/지하철|도시철도/.test(kind + n) || /^[가-힣]{2,3}\d+호선$/.test(n))) {
    const city = n.replace(/(지하철|도시철도)?\d+호선.*$/, '')
    return [`${city}도시철도 ${metro[1]}호선`]
  }
  const out: string[] = []
  // KTX○○선 → ○○고속철도, SRT수서고속철도는 같은 선로라 뺌
  n = n.replace(/KTX([가-힣]+?)선/g, (_, a: string) => {
    out.push(`${a}고속철도`)
    return ','
  })
  n = n.replace(/SRT[가-힣]*고속철도/g, ',')
  n = n.replace(/([가-힣]+?)고속철도/g, (_, a: string) => {
    out.push(`${a}고속철도`)
    return ','
  })
  for (const t of n.split(/[,/·・]+/)) {
    const s = t.trim()
    if (s) out.push(s)
  }
  return [...new Set(out)]
}

/** 도시 이름 없는 도시철도('도시철도 1호선')를 같은 번호의 다른 이름(광주도시철도 1호선)으로 채움 */
export function railLinesFill(names: string[][]): string[][] {
  const city = new Map<string, string>()
  for (const ns of names)
    for (const s of ns) {
      const m = s.match(/^(.+)도시철도 (\d+)호선$/)
      if (m) city.set(m[2], s)
    }
  return names.map((ns) => [...new Set(ns.map((s) => (/^도시철도 (\d+)호선$/.test(s) ? (city.get(s.match(/(\d+)/)![1]) ?? s) : s)))])
}

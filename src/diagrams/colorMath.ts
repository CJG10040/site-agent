// 색 섞기 셈 (다른 도판 파일을 부르지 않는 맨 아래 파일 — 색 파일끼리 서로 부르는 차례가 꼬이지 않게)

function hex(c: string): [number, number, number] {
  const h = c.replace('#', '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function toHex([r, g, b]: number[]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`
}

export function luminance(c: string): number {
  const [r, g, b] = hex(c).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function mix(a: string, b: string, t: number): string {
  const A = hex(a)
  const B = hex(b)
  return toHex(A.map((v, i) => v + (B[i] - v) * t))
}

/** 여러 색을 이어 n단계로 */
export function ramp(stops: string[], n: number): string[] {
  if (n <= 1) return [stops[Math.floor(stops.length / 2)]]
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * (stops.length - 1)
    const k = Math.min(Math.floor(t), stops.length - 2)
    return mix(stops[k], stops[k + 1], t - k)
  })
}

// 색 조합 견본: 작은 지도 그림. 왼쪽은 종류(용도), 오른쪽(wide)은 단계(층수)를 칠한 모습 — 지어낸 가구라 어느 프로젝트에서나 같다.

import type { Palette } from '../diagrams/palette'

/** 건물 [x, y, 폭, 높이, 용도 칸, 단계 칸] */
const BLOCKS: [number, number, number, number, number, number][] = [
  [3, 3, 11, 8, 0, 0],
  [16, 3, 8, 8, 2, 1],
  [3, 13, 8, 11, 1, 2],
  [13, 13, 11, 5, 0, 0],
  [33, 3, 9, 13, 3, 4],
  [44, 3, 13, 6, 2, 3],
  [44, 11, 6, 5, 4, 1],
  [52, 11, 5, 5, 0, 0],
  [3, 31, 9, 6, 0, 1],
  [14, 31, 10, 6, 5, 2],
  [33, 31, 7, 6, 2, 3],
  [42, 31, 15, 6, 1, 2],
]

function Half({ pal, by }: { pal: Palette; by: 4 | 5 }) {
  const use = pal.use ?? [pal.cat[0], pal.cat[1], pal.cat[2], pal.cat[4], pal.cat[3], pal.cat[5]]
  return (
    <>
      <rect width="60" height="40" fill={pal.paper} />
      <path d="M0 27.5H60M28.5 0V40" stroke={pal.base} strokeWidth="4" />
      {BLOCKS.map((b, i) => (
        <rect key={i} x={b[0]} y={b[1]} width={b[2]} height={b[3]} fill={by === 4 ? use[b[4]] : pal.seq[b[5]]} />
      ))}
      <rect x="14" y="19.5" width="10" height="5" fill={pal.accent} />
      <rect x="34" y="19" width="9" height="5" fill={pal.green} />
      <path d="M46 24C50 20 53 21 57 19" stroke={pal.water} strokeWidth="2.4" fill="none" />
    </>
  )
}

export function PaletteMap({ pal, wide = false }: { pal: Palette; wide?: boolean }) {
  return (
    <svg className={`pal-map${wide ? ' wide' : ''}`} viewBox={wide ? '0 0 122 40' : '0 0 60 40'} role={wide ? 'img' : undefined} aria-label={wide ? '지금 색 미리보기: 왼쪽은 용도, 오른쪽은 층수' : undefined} aria-hidden={wide ? undefined : true}>
      <Half pal={pal} by={4} />
      {wide && (
        <g transform="translate(62 0)">
          <Half pal={pal} by={5} />
        </g>
      )}
    </svg>
  )
}

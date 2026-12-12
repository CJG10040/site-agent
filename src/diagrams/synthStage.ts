// ⑧ 종합 다이어그램 편집 화면: 도판 그림 위에 겹치는 그리기 층의 크기 (2026-12-13 고침).
// 2026-12-03부터 도판 기본 판형이 A3 가로(1414 × 1000, 지도는 왼쪽)인데 편집기의 그리기 층은 폭을 1000으로 두어,
// 층이 가운데로 맞춰지며 기호가 바탕 지도보다 오른쪽으로 약 207만큼 밀려 보였음(사용자 지적: 분석 후보 위치가 안 맞음).
// 그리기 층의 viewBox를 바탕 그림의 viewBox(폭·높이)와 똑같이 두면 같은 좌표(MAP_CX…)로 그린 기호가 지도에 정확히 겹친다.
import { SHEET_W } from './frame'

/** SVG 글의 viewBox 폭·높이 (없으면 세로 판형 기본값) */
export function svgViewSize(svg: string): { W: number; H: number } {
  const m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)
  return m ? { W: Number(m[1]), H: Number(m[2]) } : { W: SHEET_W, H: 1300 }
}

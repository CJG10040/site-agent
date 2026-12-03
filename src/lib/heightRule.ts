// 건물 높이 규칙 (2026-12-03 사용자 결정 — 고라니에서 배움). 도판(diagrams/data.ts)과 3D(export/modelDims.ts)가 같이 쓰는 작은 모듈
// (3D 일꾼이 도판 자료 코드를 통째로 불러오지 않게 따로 둠).
// 층수 → 높이 = 용도별 a + b × 층수 (고라니가 실측 높이 2.3만 동에서 맞춘 값), 층당 2.5~8m로 자름.
// 식이 없는 용도(판매·의료·숙박 등)는 예전 층고 그대로(비주거 4m·공장·창고 5m).

export type UseClass = 'detached' | 'apt' | 'nbhd1' | 'nbhd2' | 'office' | 'edu' | 'relig' | 'factory' | 'other' | 'unknown'

/** 용도 코드(건축물대장 주용도 앞 두 자리) → 높이 식 묶음 */
export function useClassOf(use: string): UseClass {
  const u = use.trim().slice(0, 2)
  if (!u) return 'unknown'
  return ({ '01': 'detached', '02': 'apt', '03': 'nbhd1', '04': 'nbhd2', '14': 'office', '10': 'edu', '06': 'relig', '17': 'factory', '18': 'factory' } as Record<string, UseClass>)[u] ?? 'other'
}

/** 높이 = a + b × 층수 (m) */
export type FloorRules = Record<UseClass, { a: number; b: number }>
export const FLOOR_RULES: FloorRules = {
  detached: { a: 2.4, b: 2.4 },
  apt: { a: 1.1, b: 2.8 },
  nbhd1: { a: 0, b: 3.3 },
  nbhd2: { a: 0.7, b: 3.1 },
  office: { a: 1.0, b: 3.4 },
  edu: { a: 1.4, b: 3.7 },
  relig: { a: 0, b: 4.2 },
  factory: { a: 0, b: 5.0 },
  other: { a: 0, b: 4.0 },
  unknown: { a: 1.5, b: 2.8 },
}

/** 층수 → 높이 (용도별 식, 층당 2.5~8m로 자름, 0.1m 단위) */
export function heightOfFloors(floors: number, use: string, rules: FloorRules = FLOOR_RULES): number {
  const r = rules[useClassOf(use)]
  const h = Math.max(2.5 * floors, Math.min(8 * floors, r.a + r.b * floors))
  return Math.round(h * 10) / 10
}

export type HeightGrade = 'A' | 'B' | 'C' | 'D'
export const HEIGHT_GRADE_LABEL: Record<HeightGrade, string> = { A: '실측 높이', B: '두 자료 층수가 같음', C: '층수 자료 하나', D: '층수 모름' }

/** 건축물대장 건축면적이 발자국의 이 비율보다 작으면 엉뚱한 대장이 붙은 것으로 봄 (고라니: 아파트 층수 오류의 72%) */
export const WRONG_REG_RATIO = 0.5

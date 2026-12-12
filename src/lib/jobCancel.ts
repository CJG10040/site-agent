// 일꾼에서 도는 긴 계산을 학생이 '멈추기'로 그만둔 것 (2026-12-12 화면 멈춤 줄이기) — 오류로 알리지 않음.

export class JobCancelled extends Error {
  constructor() {
    super('멈춤')
    this.name = 'JobCancelled'
  }
}

export const isCancelled = (e: unknown): boolean => e instanceof JobCancelled

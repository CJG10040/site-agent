// 미리보기의 부드러운 명암 (2026-12-23 사용자: 땅·도로가 조각조각 각져 보임).
// 삼각형마다 따로 빛을 받게 두면 몇 cm짜리 높낮이도 조각으로 보임 → 땅을 따라가는 면은 꼭짓점마다 땅의 기울기로 빛을 받게 함
// (라이노 파일은 원래 이어진 꼭짓점의 평균으로 그렇게 보임). 옹벽·단처럼 뚝 꺾인 데는 삼각형 그대로.

/** 이보다 크게 꺾이면(35°) 삼각형 방향 그대로 */
const KEEP = Math.cos((35 * Math.PI) / 180)

/** 양쪽 기울기 중 완만한 쪽 (방향이 반대면 0) — 벽 바로 옆 평지가 기울어 보이지 않게 */
const calm = (a: number, b: number) => (a * b <= 0 ? 0 : Math.abs(a) < Math.abs(b) ? a : b)

/** 높이 함수 z를 따라가는 면의 꼭짓점 방향. h = 기울기를 재는 거리 (m) */
export function slopeNormal(z: (x: number, y: number) => number, x: number, y: number, h: number): [number, number, number] {
  const v = z(x, y)
  const gx = calm((z(x + h, y) - v) / h, (v - z(x - h, y)) / h)
  const gy = calm((z(x, y + h) - v) / h, (v - z(x, y - h)) / h)
  const L = Math.hypot(gx, gy, 1)
  return Number.isFinite(L) ? [-gx / L, -gy / L, 1 / L] : [0, 0, 0]
}

/** 지형 격자(북쪽 줄부터)의 꼭짓점 방향, 칸마다 셋씩 */
export function gridNormals(t: { cols: number; rows: number; cell: number; z: ArrayLike<number> }): Float32Array {
  const { cols, rows, cell, z } = t
  const out = new Float32Array(cols * rows * 3)
  const slope = (a: number, v: number, b: number) => {
    const [p, q] = [(b - v) / cell, (v - a) / cell]
    return Number.isNaN(p) ? (Number.isNaN(q) ? 0 : q) : Number.isNaN(q) ? p : calm(p, q)
  }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c
      const v = z[i]
      if (Number.isNaN(v)) continue
      const gx = slope(c ? z[i - 1] : NaN, v, c + 1 < cols ? z[i + 1] : NaN)
      const gy = slope(r + 1 < rows ? z[i + cols] : NaN, v, r ? z[i - cols] : NaN)
      const L = Math.hypot(gx, gy, 1)
      out[i * 3] = -gx / L
      out[i * 3 + 1] = -gy / L
      out[i * 3 + 2] = 1 / L
    }
  return out
}

/** 면 방향(normal)을 꼭짓점 방향(soft)으로 바꿈. soft가 0이거나 비었거나 크게 다르면 그대로 */
export function soften(normal: Float32Array, soft: ArrayLike<number>): void {
  for (let i = 0; i + 2 < soft.length; i += 3) {
    const d = normal[i] * soft[i] + normal[i + 1] * soft[i + 1] + normal[i + 2] * soft[i + 2]
    if (!(d > KEEP)) continue
    normal[i] = soft[i]
    normal[i + 1] = soft[i + 1]
    normal[i + 2] = soft[i + 2]
  }
}

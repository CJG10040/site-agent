// 다리·고가 위에 찍힌 표고점으로 상판 높이 맞추기 (2026-12-27 사용자 "현실과 비슷하게" — 무진대로 유촌 네거리 고가: 표고점 31m, 모형 23m).
// 수치지도 표고점은 하늘에서 찍은 사진으로 재므로, 다리 자리 안의 점은 거의 다 상판 윗면 높이 (땅에서는 빼고 — lib/structures).
// 드물게 섞인 밑 도로 점(고가가 생기기 전 측량)과 틀린 점은 여기서 거름.
// 2026-12-13에 한 번 넣었다가 되돌렸음: 그때는 다리 자리의 길·인도·차선이 모두 상판을 따라 들렸기 때문 — 지금은 밑길을 가려내 땅에 둠(roadNet.underPaths).

export interface ZPt {
  x: number
  y: number
  z: number
}

/** 이보다 가파르게 이어지면 틀린 점으로 봄 */
const STEEP = 0.12
/** 이만큼 안 어긋나면 경사를 따지지 않음 (m) */
const TOL = 1.5
/** 경사를 잴 때 가장 짧은 거리 (m) */
const RUN = 12
/** 밑 도로 점: 상판이 HIGH m 넘게 떠야 하는 자리인데 땅에서 LOW m 안 */
const HIGH = 4.5
const LOW = 2.5

/**
 * 맞닿은 두 다리 조각의 이음매 높이: 양쪽에서 가장 가까운 표고점을 거리로 섞음 — 두 조각이 같은 값을 써야 턱이 안 짐
 * @param seam 이음매 가운데, a·b 두 조각의 표고점
 */
export function seamHeight(seam: { x: number; y: number }, a: ZPt[], b: ZPt[], reach = 80): number | null {
  const near = (v: ZPt[]) => v.map((p) => ({ z: p.z, d: Math.max(1, Math.hypot(p.x - seam.x, p.y - seam.y)) })).filter((q) => q.d < reach).sort((p, q) => p.d - q.d)[0]
  const [p, q] = [near(a), near(b)]
  if (!p || !q) return p?.z ?? q?.z ?? null
  return (p.z * q.d + q.z * p.d) / (p.d + q.d)
}

/**
 * @param spots 상판 자리 안의 표고점
 * @param ground 그 자리의 땅 높이 (다리 밑)
 * @param guess 표고점을 모를 때의 상판 높이
 * @param under 다리 밑으로 길이 지나는지 (그러면 땅 가까이 찍힌 점은 밑길)
 */
export function pickDeckSpots(spots: ZPt[], ground: (x: number, y: number) => number, guess: (x: number, y: number) => number, under: boolean): ZPt[] {
  let keep = spots.filter((p) => {
    const g = ground(p.x, p.y)
    const h = p.z - g
    if (h < -0.7 || h > 70) return false
    return !(h < LOW && (under || guess(p.x, p.y) - g > HIGH))
  })
  // 다른 점들과 너무 가파르게 어긋나는 점을 가장 심한 것부터 하나씩 뺌 (둘뿐이면 땅에서 더 뜬 쪽을 남김)
  for (;;) {
    let [worst, at] = [STEEP, -1]
    keep.forEach((p, i) => {
      const s = keep
        .filter((_, j) => j !== i)
        .map((q) => ({ d: Math.hypot(p.x - q.x, p.y - q.y), dz: Math.abs(p.z - q.z) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 3)
        .map((q) => (q.dz <= TOL ? 0 : q.dz / Math.max(RUN, q.d)))
        .sort((a, b) => a - b)
      if (!s.length) return
      const v = s[(s.length - 1) >> 1]
      // (땅 가까이 찍힌 쪽이 밑길)
      const tie = keep.length === 2 ? 1e-3 / Math.max(0.1, p.z - ground(p.x, p.y)) : 0
      if (v > STEEP && v + tie > worst) [worst, at] = [v + tie, i]
    })
    if (at < 0) return keep
    keep = keep.filter((_, i) => i !== at)
  }
}

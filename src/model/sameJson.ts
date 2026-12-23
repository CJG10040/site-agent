/** 같은 내용인지 (JSON으로 같게 보이는지) — 고치지 않은 항목은 예전 물건을 그대로 쓰려고. 다른 곳을 찾으면 바로 멈춤 */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
    // JSON에서 NaN·무한대는 null로 같음
    return typeof a === 'number' && typeof b === 'number' && !Number.isFinite(a) && !Number.isFinite(b)
  }
  const pa = Object.getPrototypeOf(a)
  const pb = Object.getPrototypeOf(b)
  if (pa !== pb) return false
  if (Array.isArray(a)) {
    const bb = b as unknown[]
    if (a.length !== bb.length) return false
    for (let i = 0; i < a.length; i++) if (!sameJson(a[i], bb[i])) return false
    return true
  }
  // 보통 물건만 속을 비교 (Blob·날짜 같은 것은 같은 물건일 때만 같음)
  if (pa !== Object.prototype && pa !== null) return false
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  // 값이 undefined인 칸은 JSON에서 없는 칸과 같음
  let na = 0
  for (const k in ra) {
    if (ra[k] === undefined) continue
    na++
    if (!sameJson(ra[k], rb[k])) return false
  }
  let nb = 0
  for (const k in rb) if (rb[k] !== undefined) nb++
  return na === nb
}

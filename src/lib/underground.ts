/**
 * 지하만 있는 시설(지하상가·지하철역 등): 지상층이 없고, 이름에 '지하'가 있거나 '역'으로 끝나거나,
 * 지하층은 있는데 건축면적이 0. (예: 금남지하상가·충금지하상가·문화전당역 — 건물통합정보와 도로명주소 건물 양쪽에 있음)
 */
export function isUnderground(floors: number | null, name: string, ugrnd: number | null, archarea: number | null): boolean {
  if (floors && floors > 0) return false
  if (/지하/.test(name) || /역$/.test(name.trim())) return true
  return (ugrnd ?? 0) > 0 && !((archarea ?? 0) > 0)
}

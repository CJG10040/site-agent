// ⑩ 면 품질 (2026-12-23 사용자: "가볍게 하니 품질이 떨어질 때도 있어, 품질의 정도를 내가 고르게"): 보통 · 높음 · 최고, 펼치면 부분별로 따로.
// '디테일 단계'는 무엇을 넣을지, 여기는 넣은 것을 얼마나 곱게 나눌지.
//   땅: 지형 칸 크기 — 하천 둔치·제방·물가·옹벽 자리도 이 칸으로 다듬으므로 모양이 가장 많이 달라짐
//   도로: 도로·인도·다리 면이 실제 높이·굽은 테두리와 어긋나도 되는 정도 (보통 2cm)
//   나무: 수관을 나눈 수 (블록이라 라이노 파일은 거의 안 커짐)

import type { MeshQuality, QualityPart, RenderModelSettings } from '../model/types'

export type Quality = Record<QualityPart, MeshQuality>

export const QUALITIES: { id: MeshQuality; label: string }[] = [
  { id: 'normal', label: '보통' },
  { id: 'high', label: '높음' },
  { id: 'max', label: '최고' },
]
export const QUALITY_PARTS: { id: QualityPart; label: string }[] = [
  { id: 'ground', label: '땅·하천 둔치' },
  { id: 'road', label: '도로·인도·다리 면' },
  { id: 'tree', label: '나무' },
]
export const qualityLabel = (q: MeshQuality) => QUALITIES.find((x) => x.id === q)!.label

/** 부분마다 쓸 품질: 따로 고른 것 → 단계 → 보통 */
export function qualityOf(r: Pick<RenderModelSettings, 'quality' | 'qualityBy'> | undefined): Quality {
  const q = r?.quality ?? 'normal'
  return { ground: q, road: q, tree: q, ...r?.qualityBy }
}

/** 부분 하나를 바꾼 설정 (단계와 같아지면 따로 고른 표시를 지움) */
export function withPart<R extends RenderModelSettings>(r: R, part: QualityPart, q: MeshQuality): R {
  const by = { ...r.qualityBy }
  if (q === (r.quality ?? 'normal')) delete by[part]
  else by[part] = q
  return { ...r, qualityBy: Object.keys(by).length ? by : undefined }
}

/** 지형 칸 [반경 이하, 보통, 높음, 최고] (m). 하천 둘레를 다듬으려면 5m 이하여야 하고, 최고도 백만 칸 안팎을 넘지 않게 */
const CELLS: [number, number, number, number][] = [
  [300, 2, 1.5, 1],
  [600, 4, 2, 1.5],
  [1000, 5, 3, 2],
  [1500, 10, 5, 3],
  [2000, 10, 5, 4],
  [Infinity, 10, 5, 5],
]
export function groundCell(half: number, q: MeshQuality = 'normal'): number {
  const row = CELLS.find(([h]) => half <= h)!
  return row[1 + QUALITIES.findIndex((x) => x.id === q)]
}

/** 도로 면 허용치에 곱하는 값 */
export const ROAD_FIT: Record<MeshQuality, number> = { normal: 1, high: 0.5, max: 0.25 }

/** 고른 품질이 무엇을 뜻하는지 한 줄 (화면). fine = 수치지도·실측이 있어 땅을 잘게 나눌 수 있음 */
export function qualityNote(part: QualityPart, q: MeshQuality, half: number, fine: boolean): string {
  if (part === 'ground') return fine ? `${groundCell(half, q)}m 칸` : '공개 지형 그대로 (수치지도를 올리면 고를 수 있음)'
  if (part === 'road') return `높이 오차 ${2 * ROAD_FIT[q]}cm 안`
  return q === 'normal' ? '각진 덩어리' : q === 'high' ? '둥근 덩어리' : '더 둥근 덩어리 (미리보기는 높음까지)'
}

/** 수관(정이십면체)을 반씩 나누는 횟수 */
export const TREE_SPLIT: Record<MeshQuality, number> = { normal: 1, high: 2, max: 3 }

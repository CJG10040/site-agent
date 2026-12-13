// 모형 만들기 공통 (15-A 작업대 · 15-B 콘타): 지형 격자 고르기 + 대지 모형(일꾼) + 물체 수·예상 크기.

import { railTieCount } from './railMesh'
import type { DiagramData } from '../diagrams/data'
import { wgs84ToUtmk } from '../lib/proj'
import { terrainAround, type TerrainGrid } from '../lib/terrain'
import { compositeGrid, fineHalfFor } from '../lib/terrainFine'
import { fineTerrainAsync } from '../lib/terrainFineAsync'
import { buildModelInWorker, JobCancelled } from './modelJob'
import { allLevels, modelDataOf, ringArea, type Poly, type SiteModel } from './siteModel'

/** 대지 경계 꼭짓점이 대지 중심에서 가장 먼 거리 (x·y 중 큰 쪽) — 내보낼 정사각형 범위의 최소값 */
export function siteFarOf(d: Pick<DiagramData, 'center' | 'boundary'>): number {
  const [X0, Y0] = wgs84ToUtmk(d.center[0], d.center[1])
  const polys = (d.boundary.type === 'Polygon' ? [d.boundary.coordinates] : d.boundary.coordinates) as number[][][][]
  let far = 0
  for (const p of polys)
    for (const [lo, la] of p[0]) {
      const [x, y] = wgs84ToUtmk(lo, la)
      far = Math.max(far, Math.abs(x - X0), Math.abs(y - Y0))
    }
  return far
}

/**
 * 3D 모형 범위 (반경 = 정사각 반쪽, m): 대지가 다 들어가는 가장 작은 값(50m 단위) ~ 수집 반경.
 * 2026-11-18 사용자 결정: 주변 조사 반경과 통일 — 반경으로 표시하고 조사 반경(최대 3km)까지, 슬라이더로
 */
export function halfRangeFor(d: Pick<DiagramData, 'center' | 'boundary' | 'R'>): { min: number; max: number } {
  const far = siteFarOf(d)
  const min = Math.max(150, Math.ceil((far + 20) / 50) * 50)
  return { min, max: Math.max(min, d.R) }
}

/** 처음 고를 범위 (반경 300m = 가로·세로 600m 안팎) */
export function defaultHalfIn(r: { min: number; max: number }): number {
  return Math.min(r.max, Math.max(r.min, 300))
}

/** 범위(정사각 반쪽)에 맞춘 지형 격자로 대지 모형을 만든다. 수치지도를 올렸으면 대지 주변 2m + 그 밖 10m를 섞은 격자 (범위가 크면 칸을 키움) */
/** @param opts.dims 어림 치수 (고친 것만, 하천 깊이 강조 포함) — 렌더링 모델·콘타 모형이 같은 값 */
/** @param opts.signal 멈추기 (2026-12-12: 모형 계산은 일꾼에서 — 화면이 멈추지 않음. 멈추면 JobCancelled) */
export async function buildModelFor(
  data: DiagramData,
  half: number,
  opts: { dims?: Partial<Record<string, number>> | null; envelope?: SiteModel['envelope']; signal?: AbortSignal; onStep?: (label: string) => void } = {},
): Promise<SiteModel> {
  opts.onStep?.('지형 격자 준비')
  let grid: TerrainGrid | null
  if (data.ngii) {
    // 2m 지형 격자(일꾼)와 바탕 지형을 함께 받음
    const [fine, base] = await Promise.all([fineTerrainAsync(data.ngii, data.center, fineHalfFor(data.R)), terrainAround(data.center[0], data.center[1], data.R).catch(() => null)])
    // 칸: 반경 300m까지 2m · 600m까지 4m · 1km까지 5m · 그보다 넓으면 10m (반경 3km에서 지형 면이 수백 MB가 되지 않게)
    grid = compositeGrid(base, fine, data.center, half + 20, half <= 300 ? 2 : half <= 600 ? 4 : half <= 1000 ? 5 : 10)
  } else {
    // 수치지도가 없으면 공개 지형 (예전엔 buildSiteModel 안에서 같은 값으로 받음 — 일꾼은 타일을 받지 않아 여기서)
    grid = await terrainAround(data.center[0], data.center[1], data.R).catch(() => null)
  }
  if (opts.signal?.aborted) throw new JobCancelled()
  opts.onStep?.('지형·도로·건물 모형 계산')
  return buildModelInWorker(modelDataOf(data), half, grid, opts)
}

export interface ModelStats {
  /** 라이노 파일에 들어갈 물체 수 (어림) */
  objects: number
  /** 예상 .3dm 크기 (MB, 어림) */
  mb: number
  /** 항목별 개수 (화면 표) */
  rows: { label: string; n: number; unit: string }[]
  /** 무거우면 이유 */
  warn: string | null
}

const areaOf = (ps: Poly[]) => ps.reduce((s, p) => s + Math.abs(ringArea(p.outer)), 0)
const lenOf = (pts: [number, number][]) => pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0)

/**
 * 물체 수와 파일 크기 어림. 상수는 유스퀘어 주변 600m 시험(2026-11-12)으로 맞춤:
 * 2m 지형 면 9.1MB(디테일 없이), 디테일(얹은 면·차선·나무 등) +3.4MB → 12.5MB.
 */
export function modelStats(m0: SiteModel): ModelStats {
  // 다리·고가 밑 것까지 (2026-12-13)
  const m = allLevels(m0)
  const cell = m.terrain?.cell ?? 10
  const terrainCells = m.terrain ? m.terrain.cols * m.terrain.rows : 0
  const drapeEdge = Math.min(6, Math.max(3, cell * 1.5))
  const draped = [m.roads, m.walks, m.crosswalks, m.marks, m.arrows, m.hdPaths, ...m.parks.map((a) => a.polys), ...m.rivers.map((a) => a.polys), ...m.banks.map((a) => a.polys), m.roadsOnDeck.map((o) => o.poly), m.walksOnDeck.map((o) => o.poly)]
  const drapedArea = draped.reduce((s, ps) => s + areaOf(ps), 0)
  const dashLen = m.lanes.filter((l) => l.dashed).reduce((s, l) => s + lenOf(l.pts) * (l.double ? 2 : 1), 0)
  const lanePieces = m.lanes.filter((l) => !l.dashed).reduce((s, l) => s + (l.double ? 2 : 1), 0) + Math.ceil(dashLen / 8)
  const bldParts = m.buildings.reduce((s, b) => s + b.parts.length, 0)
  const objects =
    1 + (m.terrain ? 1 : 0) + m.contours.length + bldParts + m.mapContours.length + m.spots.length + m.walls.length * 2 + m.cutfill.length + m.minor.length +
    draped.filter((ps) => ps.length).length + m.roadCenters.length + m.parcels.reduce((s, p) => s + p.polys.length, 0) +
    m.parks.reduce((s, a) => s + a.polys.length, 0) + m.rivers.reduce((s, a) => s + a.polys.length, 0) + m.site.length +
    m.decks.length * 2 + m.rails.length * (m.railTies ? 3 : 2) + m.platforms.length + m.platformRoofs.length + m.roadsOnDeck.length + m.walksOnDeck.length + m.banks.reduce((s, a) => s + a.polys.length, 0) +
    (m.curbs.length ? 1 : 0) + new Set(m.lanes.map((l) => l.color)).size + m.fences.length + m.trees.length + m.stops.length * 3 + (m.lamps.length ? 1 : 0) +
    new Set(m.safety.map((s) => s.kind)).size + (m.poles.length ? 1 : 0) + (m.signals.length ? 1 : 0) + (m.signs.length ? 4 : 0) + (m.barriers.length ? 1 : 0) + (m.bumps.length ? 2 : 0) + (m.yellowMarks.length ? 1 : 0) + (m.envelope?.slabs.length ?? 0)
  // 크기: 지형 칸당 약 92B, 얹은 면 1㎡당 약 (2/드레이프 변²)개 삼각형 × 65B, 물체마다 약 420B (300·600·800m 실측에 맞춰 조금 넉넉히), 건물 꼭짓점·선 점은 물체 몫에 포함
  // 차선·연석 띠(2m마다 꼭짓점 2~4개), 쉘터·가로등 상자(꼭짓점 8·면 6), 나무는 블록 놓기 + 이름·사용자 문자 4개로 그루당 약 890B(400m 945그루 실측)
  const ribbonLen = m.lanes.reduce((s, l) => s + lenOf(l.pts) * (l.double ? 2 : 1), 0) + m.curbs.reduce((s, c) => s + lenOf(c) * 3, 0)
  const bytes =
    terrainCells * 92 + drapedArea * (2 / (drapeEdge * drapeEdge)) * 65 + objects * 420 + m.trees.length * 470 + (m.trees.length ? 20000 : 0) + ribbonLen * 45 + m.lamps.length * 900 + m.stops.length * 3000 +
    // 다리·고가: 상판 넓이 1㎡당 약 6B + 난간·교각 (2026-11-16 어림)
    m.decks.reduce((s, d) => s + d.L * d.W * 4 * 6 + d.L * 2 * 400 + d.piers.length * 600, 0) +
    // 철도: 선로 2m마다 자갈 둑(꼭짓점 4·삼각형 6) + 레일(꼭짓점 8·삼각형 12) 약 1.2kB (2026-12-03 어림)
    m.rails.reduce((s, r) => s + r.pts.length * 1200, 0) +
    // 침목 (켰을 때): 하나에 삼각형 10개 약 650B
    (m.railTies ? m.rails.reduce((s, r) => s + railTieCount(r, m.dims.railTieGap), 0) * 650 : 0) +
    m.poles.length * 400 + m.signals.length * 300 + m.signs.length * 1800 + m.barriers.reduce((s, b) => s + lenOf(b.pts), 0) * 180 + m.bumps.length * 9000 + m.arrows.length * 280 +
    // 15-D 지붕: 파라펫(꼭짓점마다 약 160B)·경사 지붕(벽 메시 + 지붕 면, 꼭짓점마다 약 260B)
    m.buildings.reduce((s, b) => s + (b.roof ? b.parts.reduce((t, p) => t + p.outer.length, 0) * (b.roof.kind === 'flat' ? 160 : 260) : 0), 0)
  const mb = bytes / 1e6
  const rows = [
    { label: '지형 면', n: terrainCells, unit: `칸 (${cell}m)` },
    { label: '건물', n: m.buildings.length, unit: '동' },
    ...(m.envelope?.slabs.length ? [{ label: '법규 가능 영역 (⑪, 참고용)', n: m.envelope.slabs.length, unit: '단' }] : []),
    { label: '등고선', n: m.contours.length + m.mapContours.length, unit: '줄' },
    { label: '도로·인도·공원·하천 면', n: Math.round(drapedArea / 100) * 100, unit: '㎡' },
    { label: '다리·고가', n: m.decks.length, unit: `곳 (교각 ${m.decks.reduce((s, d) => s + d.piers.length, 0)}개${m.decks.some((d) => d.zNote?.startsWith('실측')) ? ` · 상판 높이 실측 ${m.decks.filter((d) => d.zNote?.startsWith('실측')).length}곳` : ''})` },
    { label: '철도 선로', n: m.rails.length, unit: `줄 (승강장 ${m.platforms.length}·지붕 ${m.platformRoofs.length}${m.railTies && m.rails.length ? `·침목 ${m.rails.reduce((s, r) => s + railTieCount(r, m.dims.railTieGap), 0).toLocaleString('ko-KR')}개` : ''})` },
    { label: '옹벽·석축·제방', n: m.walls.length, unit: '곳' },
    { label: '지하주차장 출입구 표시', n: m.garages.length, unit: '곳' },
    { label: '나무 (블록)', n: m.trees.length, unit: '그루' },
    { label: '정류장', n: m.stops.length, unit: '곳' },
    { label: '가로등', n: m.lamps.length, unit: '개' },
    { label: '횡단보도', n: m.crosswalks.length, unit: '곳 (줄무늬)' },
    { label: '교통섬·안전지대', n: m.safety.length, unit: '곳' },
    { label: '신호등', n: m.signals.length, unit: '개' },
    { label: '교통안전표지', n: m.signs.length, unit: '개' },
    { label: '지주', n: m.poles.length, unit: '개' },
    { label: '방호시설', n: m.barriers.length, unit: '줄' },
    { label: '과속방지턱', n: m.bumps.length, unit: '개' },
    { label: '담장·가드레일', n: m.fences.length, unit: '줄' },
    { label: '차선', n: m.lanes.length, unit: `줄 (점선 조각 포함 ${lanePieces})` },
    { label: '노면표시', n: m.marks.length + m.arrows.length, unit: '개 (화살표는 조각 수)' },
  ].filter((r) => r.n > 0)
  const warn = mb > 60 ? `파일이 약 ${Math.round(mb)}MB로 커서 라이노가 느릴 수 있습니다 — 범위를 줄이세요` : objects > 40000 ? `물체가 ${objects.toLocaleString('ko-KR')}개로 많습니다 — 범위를 줄이세요` : null
  return { objects, mb, rows, warn }
}

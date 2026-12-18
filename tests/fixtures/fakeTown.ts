// 3D 예상 파일 크기 시험용 가짜 동네 (2026-12-18): 반경만큼 바둑판 길·건물·인도·하천·언덕을 식으로 지어낸다.
// 실제 장소·국토지리정보원·유스퀘어 자료 아님 — 모양만 수치지도·브이월드 응답과 같게.
import { buildDiagramData, type DiagramData } from '../../src/diagrams/data'
import type { CollectedLayer } from '../../src/model/types'
import { fakeSiteProject } from './fakeSite'
import { fakeNgii, ll, type XY } from './fakeTerrain'

const rect = (x0: number, y0: number, x1: number, y1: number) => ({ type: 'Polygon' as const, coordinates: [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]] })
const lineOf = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
const layer = (id: string, features: { geometry: unknown; properties: Record<string, unknown> }[]): CollectedLayer => ({
  dataset_id: id,
  retrieved_at: '2026-12-01T00:00:00Z',
  features: features.map((f) => ({ type: 'Feature', geometry: f.geometry as CollectedLayer['features'][number]['geometry'], properties: f.properties })),
})

/** 0~1 사이 고른 가짜 난수 (같은 i면 같은 값 — 시험이 늘 같게) */
const rnd = (i: number) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

/**
 * 반경 R(m) 가짜 동네: 길 간격 block m(가운데 길 폭 12m, 양옆 인도 3m), 블록마다 건물 2×2(층수·L자 섞임), 필지,
 * 동서로 흐르는 하천(물 30m·둔치 70m)과 길이 하천을 건너는 다리, 물결 비탈 등고선, 가로수·가로등·횡단보도·교통섬.
 */
export function fakeTown(R: number, block = 100): DiagramData {
  const p = fakeSiteProject()
  p.site = { ...p.site!, radiusM: R }
  p.collectedRadiusM = R
  const n = Math.ceil(R / block)
  const lines: number[] = []
  for (let k = -n; k <= n; k++) lines.push(k * block)
  const riverY = Math.round(R * 0.45)
  const bld: { geometry: unknown; properties: Record<string, unknown> }[] = []
  const parcels: { geometry: unknown; properties: Record<string, unknown> }[] = []
  let id = 0
  for (const x0 of lines)
    for (const y0 of lines) {
      if (x0 + block > R || y0 + block > R) continue
      // 하천 둔치 안 블록은 비움
      if (y0 + block > riverY - 35 && y0 < riverY + 35) continue
      const bx = x0 + 6 + 3
      const by = y0 + 6 + 3
      const inner = block - 18
      const half = inner / 2
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++) {
          id++
          const ax = bx + i * half + 4
          const ay = by + j * half + 4
          const w = half - 8 - rnd(id) * 8
          const h = half - 8 - rnd(id + 7) * 8
          const floors = 1 + Math.floor(rnd(id + 3) * 14)
          // 셋 중 하나는 L자
          const geom =
            id % 3 === 0
              ? { type: 'Polygon' as const, coordinates: [[ll(ax, ay), ll(ax + w, ay), ll(ax + w, ay + h / 2), ll(ax + w / 2, ay + h / 2), ll(ax + w / 2, ay + h), ll(ax, ay + h), ll(ax, ay)]] }
              : rect(ax, ay, ax + w, ay + h)
          bld.push({ geometry: geom, properties: { bld_nm: '', grnd_flr: floors, ugrnd_flr: 0, height: null, usability: floors > 5 ? '공동주택' : '단독주택', useapr_day: '20000101', archarea: w * h } })
          parcels.push({ geometry: rect(bx + i * half, by + j * half, bx + (i + 1) * half, by + (j + 1) * half), properties: { pnu: `00000000001${String(id).padStart(8, '0')}`, jibun: `${id} 대` } })
        }
    }
  p.collected = {
    ...p.collected,
    LT_C_BLDGINFO: layer('LT_C_BLDGINFO', bld),
    LP_PA_CBND_BUBUN: layer('LP_PA_CBND_BUBUN', parcels),
    LT_L_N3A0020000: layer('LT_L_N3A0020000', [
      ...lines.map((x) => ({ geometry: lineOf([[x, -R], [x, R]]), properties: { rvwd: 12, rdln: 2, onsd: 'ITH002' } })),
      ...lines.map((y) => ({ geometry: lineOf([[-R, y], [R, y]]), properties: { rvwd: 12, rdln: 2, onsd: 'ITH002' } })),
    ]),
  }
  const d = buildDiagramData(p) as DiagramData
  // 땅: 북쪽으로 오르는 물결 비탈(100m에 3m, 좌우로 출렁임) — 2m 간격 등고선이 범위 전체를 덮음
  // (높낮이가 고르게 있어야 라이노 파일 압축이 실제 동네와 비슷함 — 평평하면 파일이 훨씬 작아짐)
  const contours: { pts: XY[]; z: number }[] = []
  const E = R + 300
  const slopeY = (x: number, z: number) => (z - 4 * Math.sin(x / 170) - 2.5 * Math.cos(x / 63 + 1)) / 0.03
  for (let z = -0.03 * E - 8; z <= 0.03 * E + 8; z += 2) {
    const zr = Math.round(z / 2) * 2
    // 범위 밖으로 나간 곳에서 끊어 여러 줄로
    let run: XY[] = []
    for (let x = -E; x <= E; x += 15) {
      const y = slopeY(x, zr)
      if (Math.abs(y) <= E) run.push([x, y])
      else if (run.length) {
        if (run.length > 1) contours.push({ pts: run, z: zr })
        run = []
      }
    }
    if (run.length > 1) contours.push({ pts: run, z: zr })
  }
  const ngii = fakeNgii({ contours, sheetHalf: R + 400 })
  const W = 6
  ngii.roads = [...lines.map((x) => rect(x - W, -R, x + W, R)), ...lines.map((y) => rect(-R, y - W, R, y + W))]
  ngii.walks = lines.flatMap((x) => [rect(x - W - 3, -R, x - W, R), rect(x + W, -R, x + W + 3, R)])
  ngii.water = [
    { geom: rect(-R, riverY - 15, R, riverY + 15), kind: 'water' },
    { geom: rect(-R, riverY - 35, R, riverY + 35), kind: 'bank' },
  ]
  ngii.bridges = lines.map((x, i) => ({ geom: rect(x - W, riverY - 40, x + W, riverY + 40), name: `시험${i}교`, kind: '도로교', length: 80, width: 12, height: null, deck: 'bridge' as const, river: '시험천' }))
  ngii.crosswalks = lines.flatMap((x) => lines.map((y) => rect(x + W + 1, y - 2, x + W + 5, y + 2)))
  ngii.safety = lines.filter((_, i) => i % 3 === 0).map((x) => ({ geom: rect(x - 2, -R * 0.6, x + 2, -R * 0.6 + 20), kind: '교통섬' }))
  ngii.trees = []
  ngii.lamps = []
  for (const x of lines)
    for (let y = -R; y <= R; y += 20) {
      const [lon, lat] = ll(x + W + 1.5, y)
      ngii.trees.push({ lon, lat, kind: '가로수', species: '은행나무', h: 8 + rnd(y + x) * 4 })
      if (y % 40 === 0) {
        const [lo2, la2] = ll(x - W - 1.5, y)
        ngii.lamps.push({ lon: lo2, lat: la2, kind: '가로등' })
      }
    }
  ngii.fences = lines.map((y) => ({ geom: lineOf([[-R, y + W + 4], [R, y + W + 4]]), kind: '담장' }))
  return { ...d, ngii }
}

// 도판 그림 비교용 가짜 대지: 브이월드 응답과 같은 모양(레이어 이름·속성 이름)으로 직접 지어낸 작은 동네.
// 건물·필지·도로·용도지역·공원 모두 지어낸 것 — 실제 장소·국토지리정보원 자료·유스퀘어 자료 아님.
import { createProject } from '../../src/model/project'
import type { CollectedLayer, Project } from '../../src/model/types'
import { ll, type XY } from './fakeTerrain'

const rect = (x0: number, y0: number, x1: number, y1: number) => ({ type: 'Polygon' as const, coordinates: [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]] })
const line = (pts: XY[]) => ({ type: 'LineString' as const, coordinates: pts.map(([x, y]) => ll(x, y)) })
const layer = (id: string, features: { geometry: unknown; properties: Record<string, unknown> }[]): CollectedLayer => ({
  dataset_id: id,
  retrieved_at: '2026-12-01T00:00:00Z',
  features: features.map((f) => ({ type: 'Feature', geometry: f.geometry as CollectedLayer['features'][number]['geometry'], properties: f.properties })),
})

/** 건물: [서, 남, 동, 북(대지 중심 기준 m), 층수, 용도, 사용승인일] */
const BUILDINGS: [number, number, number, number, number, string, string][] = [
  [-120, 40, -90, 70, 2, '단독주택', '19850310'],
  [-80, 40, -50, 65, 3, '제2종근린생활시설', '19920501'],
  [-40, 45, -10, 75, 5, '공동주택', '20050812'],
  [40, 40, 80, 80, 12, '업무시설', '20180120'],
  [90, 30, 130, 60, 4, '제1종근린생활시설', '19980707'],
  [-130, -80, -90, -40, 15, '공동주택', '20120303'],
  [-70, -90, -30, -50, 1, '단독주택', '19781111'],
  [40, -90, 100, -40, 7, '판매시설', '20101010'],
  [110, -80, 150, -50, 2, '종교시설', '19950505'],
  [-160, 100, -120, 140, 3, '교육연구시설', '20000301'],
  [150, 100, 200, 150, 20, '공동주택', '20210601'],
  // 북동 모서리: 반경 300m 원 밖, 반경을 감싼 정사각형 안 (2026-12-19 정사각형 수집 — 사각 틀 도판엔 보이고 '반경 안' 숫자엔 안 셈)
  [235, 235, 285, 285, 3, '제2종근린생활시설', '20000101'],
]

export function fakeSiteProject(): Project {
  const p = createProject()
  p.id = 'test-site'
  p.createdAt = p.updatedAt = '2026-12-01T00:00:00Z'
  p.brief.projectName = '[시험] 가짜 대지'
  p.site = { parcels: [], drawn: rect(-20, -15, 20, 15), boundaryMode: 'drawn', radiusM: 300, address: { road: '시험로 1' } }
  p.collectedAt = '2026-12-01T00:00:00Z'
  p.collectedRadiusM = 300
  p.collected = {
    LT_C_BLDGINFO: layer(
      'LT_C_BLDGINFO',
      BUILDINGS.map(([x0, y0, x1, y1, floors, use, day], i) => ({
        geometry: rect(x0, y0, x1, y1),
        properties: { bld_nm: `건물${i + 1}`, grnd_flr: floors, ugrnd_flr: floors > 6 ? 1 : 0, height: null, usability: use, useapr_day: day, archarea: (x1 - x0) * (y1 - y0) * 0.9 },
      })),
    ),
    LP_PA_CBND_BUBUN: layer('LP_PA_CBND_BUBUN', [
      { geometry: rect(-20, -15, 20, 15), properties: { pnu: '0000000000100010000', jibun: '1 대' } },
      { geometry: rect(-140, 30, -45, 90), properties: { pnu: '0000000000100020000', jibun: '2 대' } },
      { geometry: rect(30, 30, 140, 90), properties: { pnu: '0000000000100030000', jibun: '3 대' } },
      { geometry: rect(-140, -100, -20, -30), properties: { pnu: '0000000000100040000', jibun: '4 대' } },
      { geometry: rect(30, -100, 160, -30), properties: { pnu: '0000000000100050000', jibun: '5 대' } },
      { geometry: rect(-250, -250, -170, -150), properties: { pnu: '0000000000100060000', jibun: '6 전' } },
      // 북동 모서리 (원 밖·정사각형 안)
      { geometry: rect(225, 225, 295, 295), properties: { pnu: '0000000000100070000', jibun: '7 대' } },
    ]),
    LT_L_N3A0020000: layer('LT_L_N3A0020000', [
      { geometry: line([[-300, 25], [300, 25]]), properties: { rvwd: 20, rdln: 4, onsd: 'ITH002' } },
      { geometry: line([[30, -300], [30, 300]]), properties: { rvwd: 12, rdln: 2, onsd: 'ITH002' } },
      { geometry: line([[-300, -20], [-30, -20]]), properties: { rvwd: 6, rdln: 1, onsd: 'ITH001' } },
    ]),
    LT_C_UQ111: layer('LT_C_UQ111', [{ geometry: rect(-300, -300, 30, 300), properties: { uname: '제2종일반주거지역' } }]),
    LT_C_UQ112: layer('LT_C_UQ112', [{ geometry: rect(30, -300, 300, 300), properties: { uname: '일반상업지역' } }]),
    LT_C_UQ162: layer('LT_C_UQ162', [{ geometry: rect(-250, 150, -150, 250), properties: { uname: '시험어린이공원' } }]),
    LT_C_UQ121: layer('LT_C_UQ121', [{ geometry: rect(-300, 100, 0, 300), properties: { uname: '자연경관지구' } }]),
    LT_C_UPISUQ152: layer('LT_C_UPISUQ152', [{ geometry: rect(-300, 15, 300, 35), properties: { dgm_nm: '시험대로', mls_nam: '도로' } }]),
    'kakao:poi': layer('kakao:poi', [
      { geometry: pt(30, 20), properties: { code: 'SW8', name: '시험역', label: '지하철역' } },
      { geometry: pt(-60, 30), properties: { code: 'CS2', name: '가짜편의점', label: '편의점' } },
      { geometry: pt(120, -20), properties: { code: 'HP8', name: '가짜의원', label: '병원' } },
      { geometry: pt(-200, -120), properties: { code: 'SC4', name: '가짜초등학교', label: '학교' } },
    ]),
    'tago:stops': layer('tago:stops', [
      { geometry: pt(-100, 32), properties: { nodenm: '시험정류장', nodeno: '1001', routes: '1, 2' } },
      { geometry: pt(150, 18), properties: { nodenm: '가짜시장앞', nodeno: '1002', routes: '1' } },
    ]),
    'sbiz:stores': layer(
      'sbiz:stores',
      [
        [-70, 45, '음식', '한식'],
        [-60, 60, '음식', '카페'],
        [50, 50, '소매', '편의점'],
        [60, -60, '소매', '의류'],
        [100, 40, '생활서비스', '미용실'],
        [-110, -60, '교육', '학원'],
        [255, 270, '음식', '한식'], // 북동 모서리 (원 밖·정사각형 안)
      ].map(([x, y, l, m], i) => ({ geometry: pt(x as number, y as number), properties: { name: `가게${i + 1}`, lcls: l, mcls: m } })),
    ),
    'sgis:statsarea': layer('sgis:statsarea', [
      { geometry: rect(-300, -300, 0, 0), properties: { adm_cd: 'T1', ppltn_dnsty: 8200, year: 2024 } },
      { geometry: rect(0, -300, 300, 0), properties: { adm_cd: 'T2', ppltn_dnsty: 3100, year: 2024 } },
      { geometry: rect(-300, 0, 0, 300), properties: { adm_cd: 'T3', ppltn_dnsty: 12500, year: 2024 } },
      { geometry: rect(0, 0, 300, 300), properties: { adm_cd: 'T4', ppltn_dnsty: 600, year: 2024 } },
    ]),
  }
  return p
}

function pt(x: number, y: number) {
  return { type: 'Point' as const, coordinates: ll(x, y) }
}

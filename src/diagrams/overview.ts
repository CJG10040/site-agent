// 대지 개요: 대지와 같은 반경 안의 주요 숫자를 한눈에.

import { areaM2 } from '../lib/geo'
import { siteRangeText, type TerrainAnalysis } from '../lib/terrainSite'
import { useName } from '../model/codes'
import type { Project } from '../model/types'
import type { DiagramData } from './data'
import { centroidOf } from './frame'
import { siteZones } from './panelsLaw'
import { parcelAreaOf } from '../law/envelopeData'
import { limitOf } from '../law/plan'
import { limitRegion, regionOf, type OrdinanceTable } from '../law/ordinances'

export interface OverviewItem {
  label: string
  value: string
  note?: string
}

const fmt = (n: number, d = 0) => n.toLocaleString('ko-KR', { maximumFractionDigits: d })

const LIMIT_LABEL = '건폐율·용적률 상한'

/** table: 조례 표 — 없으면(undefined) 아직 받는 중, null이면 받지 못함(법 상한으로) */
export function siteOverview(project: Project, d: DiagramData, terrain: TerrainAnalysis | null = null, table?: OrdinanceTable | null): { site: OverviewItem[]; around: OverviewItem[]; note: string } {
  const site: OverviewItem[] = []
  const around: OverviewItem[] = []
  const a = areaM2(d.boundary)
  site.push({ label: '대지 면적', value: `${fmt(a)}㎡`, note: `약 ${fmt(a / 3.3058)}평 (도형 계산)` })
  // ⑪ 법규 검토와 같은 셈: 조례 값(없으면 법 상한), 여러 용도지역이면 면적 비율로 나눈 평균
  const zones = siteZones(d)
  if (zones.length) {
    site.push({ label: '용도지역', value: zones.map((z) => z.name).join('·') })
    const region = limitRegion(table ? regionOf(table, project) : null)
    const bcr = limitOf('bcr', zones, region)
    const far = limitOf('far', zones, region)
    if (table === undefined) site.push({ label: LIMIT_LABEL, value: '조례 불러오는 중' })
    else if (bcr && far) {
      const rows = [...bcr.zones, ...far.zones]
      const articles = [...new Set(rows.filter((r) => r.fromOrdinance).map((r) => r.article).filter(Boolean))].join('·')
      const mark = rows.every((r) => r.fromOrdinance) ? '' : rows.some((r) => r.fromOrdinance) ? ' (일부 법 상한)' : ' (법 상한)'
      const from = rows.every((r) => r.fromOrdinance)
        ? `${region?.urban?.name} ${articles}`.trim()
        : rows.some((r) => r.fromOrdinance)
          ? `${region?.urban?.name} ${articles}, 조례 표에 없는 용도지역은 법 상한`
          : '국토계획법 시행령 상한 — 조례로 더 낮을 수 있음'
      const land = parcelAreaOf(project) ?? a
      site.push({ label: LIMIT_LABEL, value: `${fmt(bcr.pct, 1)}% · ${fmt(far.pct, 1)}%${mark}`, note: `${from}${zones.length > 1 ? ' · 여러 용도지역이라 면적 비율로 나눈 평균' : ''} · 지구단위계획이 있으면 그것이 먼저` })
      site.push({ label: '최대 건축면적·연면적 (상한 기준)', value: `${fmt((land * bcr.pct) / 100)}㎡ · ${fmt((land * far.pct) / 100)}㎡`, note: '대지 면적 × 상한, 지상층만 · 참고용' })
    }
  }
  const priced = project.site.parcels.filter((p) => p.jiga && p.jiga > 0)
  if (priced.length) {
    const prices = priced.map((p) => p.jiga as number)
    site.push({ label: '개별공시지가', value: `㎡당 ${fmt(Math.min(...prices))}${Math.max(...prices) !== Math.min(...prices) ? `~${fmt(Math.max(...prices))}` : ''}원` })
  }

  // 현황 수치: 보는 설계안의 덩어리는 넣지 않음
  const inside = d.buildings.filter((b) => {
    if (b.src === 'design') return false
    const c = centroidOf(b.geom)
    if (!c) return false
    const dx = (c[0] - d.center[0]) * 111320 * Math.cos((d.center[1] * Math.PI) / 180)
    const dy = (c[1] - d.center[1]) * 110574
    return Math.hypot(dx, dy) <= d.R
  })
  if (inside.length) {
    around.push({ label: '건물', value: `${fmt(inside.length)}동` })
    const fl = inside.map((b) => b.floors).filter((n): n is number => n !== null)
    if (fl.length) around.push({ label: '평균 층수', value: `${fmt(fl.reduce((x, y) => x + y, 0) / fl.length, 1)}층`, note: `최고 ${Math.max(...fl)}층, 층수 미상 제외` })
    const years = inside.map((b) => b.year).filter((y): y is number => y !== null)
    if (years.length) {
      const cut = new Date().getFullYear() - 30
      around.push({
        label: '평균 사용승인 연도',
        value: `${Math.round(years.reduce((x, y) => x + y, 0) / years.length)}년`,
        note: `30년 넘은 건물 ${Math.round((years.filter((y) => y < cut).length / years.length) * 100)}%`,
      })
    }
    const uses = new Map<string, number>()
    for (const b of inside) if (b.use) uses.set(b.use, (uses.get(b.use) ?? 0) + 1)
    const top = [...uses.entries()].sort((x, y) => y[1] - x[1])[0]
    if (top) around.push({ label: '가장 많은 용도', value: useName(top[0]), note: `용도 확인 건물의 ${Math.round((top[1] / [...uses.values()].reduce((x, y) => x + y, 0)) * 100)}%` })
  }
  const st = d.stations
    .map((p) => ({ p, d: Math.hypot((p.lon - d.center[0]) * 111320 * Math.cos((d.center[1] * Math.PI) / 180), (p.lat - d.center[1]) * 110574) }))
    .sort((x, y) => x.d - y.d)[0]
  if (st) around.push({ label: '가장 가까운 역', value: st.p.name.replace(/\s.*$/, ''), note: `대지 중심에서 약 ${fmt(Math.round(st.d / 10) * 10)}m` })
  if (d.stops.length) around.push({ label: '버스정류소', value: `${d.stops.length}곳`, note: '대지 중심 약 500m' })
  if (terrain) {
    const sign = (v: number) => `${v > 0 ? '+' : ''}${fmt(v, 0)}`
    site.push({
      label: '대지 안 높낮이 차',
      value: siteRangeText(terrain).replace(/ \((10m 격자 기준|수치지도 2m 지형 기준|실측 반영)\)/, '').replace('약 ', ''),
      note: `평균 경사 ${fmt(terrain.site.meanSlope, 1)}°${terrain.grid.source === 'terrarium' || terrain.grid.source === 'mapterhorn' ? ' · 공개 지형(30m)' : terrain.grid.source === 'map' ? ' · 수치지도 2m' : ''}${terrain.fine?.survey ? ' · 실측 반영' : ''}`,
    })
    if (terrain.high && terrain.low)
      around.push({ label: '높이 (대지 중심 = 0m)', value: `${sign(terrain.low.rel)} ~ ${sign(terrain.high.rel)}m`, note: `기복 약 ${fmt(terrain.high.rel - terrain.low.rel, 0)}m` })
  }

  return {
    site,
    around,
    note: `반경 ${d.R}m · 평균은 값이 있는 건물만으로 계산 · 건폐율·용적률은 도시계획 조례 값(표에 없으면 법 상한)`,
  }
}

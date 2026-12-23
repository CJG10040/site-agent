// ④ 하천은 늘 새 자료, 한 겹만 (2026-12-23 사용자: "하천은 최신값을 쓰는 게 맞는지, 아직도 옛날 데이터를 가져와 도로까지 파여 있고 면이 겹쳐 있다"): 지어낸 도엽 두 해로 봄.
import { area, featureCollection, feature, intersect } from '@turf/turf'
import type { Polygon } from 'geojson'
import { describe, expect, test } from 'vitest'
import { pickState, selectNgii, sourcesFor } from '../src/model/sourcePick'
import type { Project } from '../src/model/types'
import { fakeSiteProject } from './fixtures/fakeSite'
import { ll } from './fixtures/fakeTerrain'

type Box = [number, number, number, number]
const rect = ([x0, y0, x1, y1]: Box): Polygon => ({ type: 'Polygon', coordinates: [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]] })
const sheet = (code: string, scale: number, year: string, [x0, y0, x1, y1]: Box) => feature(rect([x0, y0, x1, y1]), { code, scale, year, v: 9, bounds: [...ll(x0, y0), ...ll(x1, y1)] })
const water = (sheetCode: string, b: Box) => feature(rect(b), { sheet: sheetCode, kind: 'water' })

/** 1:1,000 도엽은 서쪽(-600~0), 1:5,000 도엽은 wide 범위 — 하천은 동서로 길게 두 도엽에 걸침 */
function project(y1000: string, y5000: string, wide: Box, pick?: string): Project {
  const p = fakeSiteProject()
  const layer = (features: unknown[]) => ({ ...Object.values(p.collected)[0], type: 'FeatureCollection', features }) as (typeof p.collected)[string]
  p.collected = {
    'ngii:sheets': layer([sheet('A1000', 1000, y1000, [-600, -400, 0, 400]), sheet('B5000', 5000, y5000, wide)]),
    // 옛 하천은 도엽 밖으로 조금 넘어감, 새 하천은 제 도엽 안에서만
    'ngii:water': layer([water('A1000', [-500, -20, 60, 40]), water('B5000', [Math.max(wide[0], -300), 0, 550, 30])]),
  }
  if (pick) p.sourcePick = { water: pick } as Project['sourcePick']
  return p
}
const picked = (p: Project) => selectNgii(p, pickState(p), 'water')
const m2 = (fs: { geometry: unknown }[]) => fs.reduce((s, f) => s + area(feature(f.geometry as Polygon)), 0)

describe('하천 자료', () => {
  test('새 1:5,000이 있으면 예전에 1:1,000을 골라 둔 프로젝트도 새 하천으로 (고르는 단추에서도 빠짐)', () => {
    const p = project('2020', '2025', [-600, -400, 600, 400], '1000')
    const st = pickState(p)
    expect(sourcesFor('water', st.ctx)).toEqual(['5000', 'off'])
    expect(st.picks.water).toBe('5000')
    expect(picked(p).map((f) => f.properties.sheet)).toEqual(['B5000'])
    // 안 씀은 그대로, 다른 항목은 그대로 고를 수 있음
    expect(picked(project('2020', '2025', [-600, -400, 600, 400], 'off'))).toEqual([])
    expect(sourcesFor('road', st.ctx)).toContain('1000')
  })

  test('새 도엽이 덮지 않는 데는 옛 하천을 도엽 선에서 잘라 이음 — 두 해가 겹치지 않음', () => {
    const fs = picked(project('2020', '2025', [-200, -400, 600, 400]))
    expect(fs.map((f) => f.properties.sheet)).toEqual(['A1000', 'B5000'])
    const [a, b] = fs.map((f) => feature(f.geometry as Polygon))
    const both = intersect(featureCollection([a, b]))
    // (도엽 범위는 경위도 네모라 m 격자와 조금 비스듬함 → 도엽 선에서 3m쯤은 겹칠 수 있음)
    expect(both ? area(both) : 0).toBeLessThan(3 * 30)
    // 옛 하천은 새 도엽 밖(-500 ~ -200)만 남음
    expect(m2([fs[0]])).toBeGreaterThan(300 * 60 * 0.98)
    expect(m2([fs[0]])).toBeLessThan(300 * 60 * 1.02)
  })

  test('1:1,000이 더 새 것이면 도엽 안은 1:1,000만, 밖은 1:5,000 — 예전엔 큰 면이 통째로 겹쳤음', () => {
    const fs = picked(project('2025', '2020', [-600, -400, 600, 400]))
    expect(fs.map((f) => f.properties.sheet).sort()).toEqual(['A1000', 'B5000'])
    const five = fs.find((f) => f.properties.sheet === 'B5000')!
    // 새(5000) 하천 850m 가운데 도엽 밖 550m만
    expect(m2([five])).toBeGreaterThan(550 * 30 * 0.98)
    expect(m2([five])).toBeLessThan(550 * 30 * 1.02)
  })
})

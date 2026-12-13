// ⑩ '나무' 칸이 세는 조사 반경 안 나무 (2026-12-13 단계 옮길 때 버벅임 없애기).
// 같은 자료면 한 번만 셈 — 예전에는 ⑩에 들어갈 때마다 다시 세어(반경 1.5km 약 0.1~0.2초) 화면이 멈췄음.
// 쉬는 틈 미리 하기(lib/warmup)도 이것을 불러 둠.

import type { DiagramData } from '../diagrams/data'
import { utmkToWgs84, wgs84ToUtmk } from '../lib/proj'
import { buildTrees, type TreeResult } from './trees'

const memo = new WeakMap<DiagramData, TreeResult>()

/** 조사 반경 안 나무 (3D 모형과 같은 계산, UTM-K 기준) */
export function treesOf(data: DiagramData): TreeResult {
  const hit = memo.get(data)
  if (hit) return hit
  const [X0, Y0] = wgs84ToUtmk(data.center[0], data.center[1])
  const res = buildTrees(
    data,
    ([lo, la]) => {
      const [x, y] = wgs84ToUtmk(lo, la)
      return [x - X0, y - Y0]
    },
    ([x, y]) => utmkToWgs84(x + X0, y + Y0),
    data.R,
  )
  memo.set(data, res)
  return res
}

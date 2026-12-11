// 수치지도 → 대지 주변 2m 지형 격자를 화면이 멈추지 않게 따로 만든다 (2026-12-12 최적화 — 한 번에 0.4~2초 걸려 리포트·도판·3D 들어갈 때 화면이 멈췄음).
// 계산은 lib/terrainFine의 fineTerrain 그대로 — 결과는 화면에서 만든 것과 같음.

import type { NgiiData } from '../diagrams/data'
import type { TerrainGrid } from './terrain'
import { fineTerrain } from './terrainFine'

export interface FineJob {
  id: number
  n: NgiiData
  center: [number, number]
  half: number
}

export type FineReply = { id: number; ok: true; grid: TerrainGrid | null } | { id: number; ok: false; message: string }

self.onmessage = (ev: MessageEvent<FineJob>) => {
  const { id, n, center, half } = ev.data
  const post = (m: FineReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer)
  try {
    const grid = fineTerrain(n, center, half)
    post({ id, ok: true, grid }, grid ? [grid.z.buffer] : [])
  } catch (e) {
    post({ id, ok: false, message: e instanceof Error ? e.message : String(e) })
  }
}

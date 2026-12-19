// ⑥ 도판 일꾼(panel.worker.ts)이 하는 일 — 일꾼 밖(시험)에서도 그대로 부를 수 있게 따로 둠 (2026-12-12 화면 멈춤 줄이기).
// 도판 자료(DiagramData)·지형 분석·설계안 자료처럼 큰 것은 '도판 생성' 한 번에 한 번만 받아 두고(번호로 가리킴), 도판마다 renderPanel 그대로.
// 칸 그림(PNG)은 픽셀만 모아 돌려보냄 — 화면이 PNG로 바꿈 (rasterPng.ts).

import type { TerrainAnalysis } from '../lib/terrainSite'
import type { DiagramData } from './data'
import { ORDERED_PANELS } from './panels'
import { collectRasters, type Pixels } from './rasterPng'
import { renderPanel, type RenderedPanel, type RenderExtra } from './render'
import type { DiagramSettings } from '../model/types'

/** 큰 자료: 처음 넘길 때만 value를 붙이고, 그다음부터는 번호만 */
export interface Ref<T> {
  id: number
  value?: T
}

export interface PanelJob {
  panelId: string
  data: Ref<DiagramData>
  settings: DiagramSettings
  vworldKey: string
  date: string
  terrain: Ref<TerrainAnalysis> | null
  extra: Omit<RenderExtra, 'scenarios'> & { scenarios?: { id: string; name: string; d: Ref<DiagramData>; envStale?: boolean }[] }
}

export type PanelReply = { type: 'done'; panel: RenderedPanel; rasters: Pixels[] } | { type: 'error'; message: string }

/** 이 일꾼이 받아 둔 큰 자료 */
const store = new Map<number, unknown>()

function deref<T>(r: Ref<T>): T {
  if ('value' in r) store.set(r.id, r.value)
  if (!store.has(r.id)) throw new Error(`도판 일꾼에 자료 ${r.id}번이 없습니다`)
  return store.get(r.id) as T
}

export async function runPanelJob(job: PanelJob): Promise<{ reply: PanelReply; transfer: Transferable[] }> {
  const def = ORDERED_PANELS.find((p) => p.id === job.panelId)
  if (!def) throw new Error(`없는 도판: ${job.panelId}`)
  const data = deref(job.data)
  const terrain = job.terrain ? deref(job.terrain) : null
  const { scenarios, ...rest } = job.extra
  const extra: RenderExtra = scenarios ? { ...rest, scenarios: scenarios.map((s) => ({ ...s, d: deref(s.d) })) } : rest
  const { value, rasters } = await collectRasters(() => renderPanel(def, data, job.settings, job.vworldKey, job.date, terrain, extra))
  return { reply: { type: 'done', panel: value, rasters }, transfer: rasters.map((r) => r.data.buffer) }
}

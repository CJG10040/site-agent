// ⑩ 모형 일꾼(siteModel.worker.ts)이 하는 일 — 일꾼 밖(시험)에서도 그대로 부를 수 있게 따로 둠 (2026-12-12).

import type { TerrainGrid } from '../lib/terrain'
import { packModel, unpackModel, type PackedModel } from './modelTransfer'
import type { PreviewSpec } from './previewMesh'
import { previewSpec, specTransfer } from './previewScene'
import type { Quality } from './modelQuality'
import { drapeCountsOf } from './modelSize'
import { buildSiteModel, type ModelData, type SiteModel } from './siteModel'

export type ModelJob =
  | {
      type: 'build'
      data: ModelData
      half: number
      /** 지형 격자 (화면에서 받아 둔 것 — 일꾼에서는 타일을 받지 않음) */
      grid: TerrainGrid | null
      dims?: Partial<Record<string, number>> | null
      /** 대지를 경계에서 가장 낮은 높이로 평평하게 */
      siteFlat?: boolean
      /** 면 품질 (땅 칸은 grid에 이미 들어 있음) */
      quality?: Quality
      envelope?: SiteModel['envelope']
      /** 예상 파일 크기용 삼각형 수도 셈 (렌더링 모델 — 콘타 모형은 안 씀) */
      sizes?: boolean
    }
  | { type: 'preview'; model: PackedModel }

export type ModelReply = { type: 'built'; model: PackedModel } | { type: 'preview'; spec: PreviewSpec } | { type: 'error'; message: string }

/** 일꾼이 하는 일 (시험에서도 그대로 부름) */
export async function runModelJob(job: ModelJob): Promise<{ reply: ModelReply; transfer: Transferable[] }> {
  if (job.type === 'build') {
    const m = await buildSiteModel(job.data, job.half, { grid: job.grid, dims: job.dims, siteFlat: job.siteFlat, envelope: job.envelope })
    if (job.quality) m.quality = job.quality
    if (job.sizes) m.drapeCounts = drapeCountsOf(m)
    return { reply: { type: 'built', model: packModel(m) }, transfer: [] }
  }
  const spec = previewSpec(unpackModel(job.model))
  return { reply: { type: 'preview', spec }, transfer: specTransfer(spec) }
}

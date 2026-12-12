// ⑩ 모형 일꾼(siteModel.worker.ts) — 화면 쪽 도우미 (2026-12-12 화면 멈춤 줄이기).
// 일 하나마다 일꾼을 띄우고 끝나면 닫는다(콘타·라이노 일꾼과 같은 방식). 멈추기 = 일꾼째 닫기.
// 일꾼에서 난 오류는 그대로 알림 — 화면 쪽에서 몰래 다시 계산하지 않음 (예전에 그런 대체 경로가 다리 상판을 못 넘기는 문제를 가렸음).

import type { TerrainGrid } from '../lib/terrain'
import { packModel, unpackModel } from './modelTransfer'
import type { ModelJob, ModelReply } from './modelWork'
import type { PreviewSpec } from './previewMesh'
import type { ModelData, SiteModel } from './siteModel'

/** 학생이 '멈추기'를 눌러 그만둔 일 (오류로 알리지 않음) */
export class JobCancelled extends Error {
  constructor() {
    super('멈춤')
    this.name = 'JobCancelled'
  }
}

export const isCancelled = (e: unknown): boolean => e instanceof JobCancelled

function runJob(job: ModelJob, signal?: AbortSignal): Promise<ModelReply> {
  return new Promise<ModelReply>((resolve, reject) => {
    if (signal?.aborted) return reject(new JobCancelled())
    let w: Worker
    try {
      w = new Worker(new URL('./siteModel.worker.ts', import.meta.url), { type: 'module' })
    } catch (e) {
      return reject(new Error(`모형 일꾼을 띄우지 못했습니다: ${e instanceof Error ? e.message : String(e)}`))
    }
    let settled = false
    const end = () => {
      settled = true
      w.terminate()
      signal?.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      if (settled) return
      end()
      reject(new JobCancelled())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    w.onmessage = (ev: MessageEvent<ModelReply>) => {
      if (settled) return
      end()
      if (ev.data.type === 'error') reject(new Error(ev.data.message))
      else resolve(ev.data)
    }
    w.onmessageerror = () => {
      if (settled) return
      end()
      reject(new Error('모형 일꾼이 보낸 자료를 읽지 못했습니다'))
    }
    w.onerror = (ev) => {
      if (settled) return
      ev.preventDefault()
      end()
      reject(new Error(`모형 일꾼 오류: ${ev.message || '일꾼 파일을 불러오지 못했습니다'}`))
    }
    try {
      w.postMessage(job)
    } catch (e) {
      // 넘길 수 없는 값(함수 등)이 섞임 — 고쳐야 할 버그라 그대로 알림
      end()
      reject(new Error(`모형 자료를 일꾼에 넘기지 못했습니다: ${e instanceof Error ? e.message : String(e)}`))
    }
  })
}

/** 대지 모형을 일꾼에서 (buildSiteModel 그대로 — 지형 격자는 화면에서 받아 넘김) */
export async function buildModelInWorker(
  data: ModelData,
  half: number,
  grid: TerrainGrid | null,
  opts: { dims?: Partial<Record<string, number>> | null; envelope?: SiteModel['envelope']; signal?: AbortSignal } = {},
): Promise<SiteModel> {
  const r = await runJob({ type: 'build', data, half, grid, dims: opts.dims, envelope: opts.envelope }, opts.signal)
  if (r.type !== 'built') throw new Error('모형 일꾼이 엉뚱한 답을 보냈습니다')
  return unpackModel(r.model)
}

/** 3D 미리보기 장면 자료를 일꾼에서 (previewSpec 그대로) */
export async function previewSpecInWorker(m: SiteModel, signal?: AbortSignal): Promise<PreviewSpec> {
  const r = await runJob({ type: 'preview', model: packModel(m) }, signal)
  if (r.type !== 'preview') throw new Error('모형 일꾼이 엉뚱한 답을 보냈습니다')
  return r.spec
}

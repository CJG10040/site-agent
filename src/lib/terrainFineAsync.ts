// 대지 주변 2m 지형 격자를 일꾼(Web Worker)에서 만들어 lib/terrainFine의 캐시에 넣는다 (2026-12-12 최적화).
// 그 뒤로는 fineTerrainCached가 바로 캐시를 돌려줌.
// 일꾼이 못 뜨거나 실패하면 알림 글(오류)로 돌려줌 — 화면에서 몰래 다시 계산하지 않음 (2026-12-13, 화면이 0.4~2초 멈췄음)

import type { NgiiData } from '../diagrams/data'
import type { TerrainGrid } from './terrain'
import { fineCacheGet, fineCachePut, fineKey } from './terrainFine'
import type { FineJob, FineReply, FitJob } from './terrainFine.worker'
import { workerLoadFailed } from './siteVersion'

let worker: Worker | null = null
let seq = 0
const waiting = new Map<number, { resolve: (g: TerrainGrid | null) => void; reject: (e: Error) => void }>()
/** 같은 열쇠를 만드는 중이면 그 약속을 함께 씀 */
const pending = new Map<string, Promise<TerrainGrid | null>>()

/** 2m 지형 일꾼 오류 글 (화면에 그대로 보임) */
export function fineWorkerError(message: string): Error {
  return new Error(`2m 지형 일꾼 오류: ${message}`)
}

function dropWorker(err: Error): void {
  worker?.terminate()
  worker = null
  for (const w of waiting.values()) w.reject(err)
  waiting.clear()
}

function getWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./terrainFine.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (ev: MessageEvent<FineReply>) => {
    const m = ev.data
    const job = waiting.get(m.id)
    if (!job) return
    waiting.delete(m.id)
    if (m.ok) job.resolve(m.grid)
    else job.reject(fineWorkerError(m.message))
  }
  w.onmessageerror = () => dropWorker(fineWorkerError('보낸 자료를 읽지 못했습니다'))
  w.onerror = (e) => {
    e.preventDefault?.()
    // 이 일꾼은 닫고, 다음에 부르면 새로 띄워 봄
    dropWorker(fineWorkerError(e.message || workerLoadFailed('2m 지형')))
  }
  worker = w
  return w
}

/** 일꾼에 일 하나를 맡김 */
function ask(work: Omit<FineJob, 'id'> | Omit<FitJob, 'id'>): Promise<TerrainGrid | null> {
  const id = ++seq
  return new Promise<TerrainGrid | null>((resolve, reject) => {
    let w: Worker
    try {
      w = getWorker()
    } catch (e) {
      console.error(e)
      reject(fineWorkerError(workerLoadFailed('2m 지형')))
      return
    }
    waiting.set(id, { resolve, reject })
    try {
      w.postMessage({ id, ...work })
    } catch (e) {
      waiting.delete(id)
      reject(fineWorkerError(e instanceof Error ? e.message : String(e)))
    }
  })
}

/** 격자에 실어 둔 잰 높이(surveyIn)를 일꾼에서 맞춤 — 큰 대지에서 화면이 멈추지 않게 */
export function fitSurveyAsync(grid: TerrainGrid): Promise<TerrainGrid | null> {
  return ask({ fit: grid })
}

/** fineTerrainCached와 같은 결과를, 화면을 멈추지 않고. 일꾼이 실패하면 오류로 끝남 (화면에서 다시 계산하지 않음) */
export function fineTerrainAsync(n: NgiiData | null, center: [number, number], half: number): Promise<TerrainGrid | null> {
  if (!n) return Promise.resolve(null)
  const key = fineKey(n, center, half)
  const hit = fineCacheGet(key)
  if (hit !== undefined) return Promise.resolve(hit)
  const p0 = pending.get(key)
  if (p0) return p0
  const p = ask({ n, center, half })
    .then((grid) => {
      fineCachePut(key, grid)
      return fineCacheGet(key) ?? null
    })
    .catch((e: unknown) => {
      console.error(e)
      throw e
    })
    .finally(() => pending.delete(key))
  pending.set(key, p)
  return p
}

// 대지 주변 2m 지형 격자를 일꾼(Web Worker)에서 만들어 lib/terrainFine의 캐시에 넣는다 (2026-12-12 최적화).
// 그 뒤로는 fineTerrainCached가 바로 캐시를 돌려줌. 일꾼을 못 쓰면 화면에서 만듦(예전처럼).

import type { NgiiData } from '../diagrams/data'
import type { TerrainGrid } from './terrain'
import { fineCacheGet, fineCachePut, fineKey, fineTerrainCached } from './terrainFine'
import type { FineJob, FineReply } from './terrainFine.worker'
import { workerLoadFailed } from './siteVersion'

let worker: Worker | null = null
let broken = false
let seq = 0
const waiting = new Map<number, { resolve: (g: TerrainGrid | null) => void; reject: (e: Error) => void }>()
/** 같은 열쇠를 만드는 중이면 그 약속을 함께 씀 */
const pending = new Map<string, Promise<TerrainGrid | null>>()

function getWorker(): Worker | null {
  if (broken) return null
  if (worker) return worker
  try {
    worker = new Worker(new URL('./terrainFine.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (ev: MessageEvent<FineReply>) => {
      const m = ev.data
      const w = waiting.get(m.id)
      if (!w) return
      waiting.delete(m.id)
      if (m.ok) w.resolve(m.grid)
      else w.reject(new Error(m.message))
    }
    worker.onerror = (e) => {
      // 일꾼이 아예 못 뜨면 화면에서 만들게 바꿈
      broken = true
      worker?.terminate()
      worker = null
      for (const w of waiting.values()) w.reject(new Error(e.message || workerLoadFailed('지형')))
      waiting.clear()
    }
    return worker
  } catch {
    broken = true
    return null
  }
}

/** fineTerrainCached와 같은 결과를, 화면을 멈추지 않고 */
export function fineTerrainAsync(n: NgiiData | null, center: [number, number], half: number): Promise<TerrainGrid | null> {
  if (!n) return Promise.resolve(null)
  const key = fineKey(n, center, half)
  const hit = fineCacheGet(key)
  if (hit !== undefined) return Promise.resolve(hit)
  const p0 = pending.get(key)
  if (p0) return p0
  const w = getWorker()
  if (!w) return Promise.resolve(fineTerrainCached(n, center, half))
  const id = ++seq
  const p = new Promise<TerrainGrid | null>((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    const job: FineJob = { id, n, center, half }
    w.postMessage(job)
  })
    .then((grid) => {
      fineCachePut(key, grid)
      return fineCacheGet(key) ?? null
    })
    // 일꾼에서 실패하면 화면에서 한 번 더 (예전과 같은 결과·오류)
    .catch(() => fineTerrainCached(n, center, half))
    .finally(() => pending.delete(key))
  pending.set(key, p)
  return p
}
